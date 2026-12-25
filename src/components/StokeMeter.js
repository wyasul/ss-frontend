import React, { useEffect, useState } from "react";
import axios from "axios";

const API_BASE_URL =
  process.env.REACT_APP_API_BASE_URL || "https://stravastalker-05fece4b00b5.herokuapp.com";

// Distinct, dark-theme-readable line per region.
const PLACE_COLORS = {
  "Salt Lake City, UT": "#ff6a3d",
  "Jackson, WY": "#4ea1ff",
  "Rogers Pass, BC": "#b580ff",
  "Hokkaido, Japan": "#ff4d8d",
};

// Mirror of the server's stokeWord() so the legend word matches the value we
// show (the latest plotted point), not the 7-day overall aggregate.
const stokeWord = (s) => {
  if (s == null) return "No data";
  if (s >= 85) return "Sending";
  if (s >= 70) return "Stoked";
  if (s >= 55) return "Psyched";
  if (s >= 40) return "Decent";
  if (s >= 25) return "Meh";
  return "Bleak";
};

// The most recent day that actually has a value — this is the point at the far
// right of each line, so the legend reads off the graph.
const latestStoke = (series) => {
  for (let i = (series || []).length - 1; i >= 0; i--) {
    if (series[i]?.stoke != null) return series[i].stoke;
  }
  return null;
};

// SVG geometry
const W = 320, H = 130;
const PAD_L = 26, PAD_R = 10, PAD_T = 12, PAD_B = 26;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;

// Catmull-Rom → cubic bezier. Low tension so a real dip still reads, but the
// hard zigzag between daily points is softened into a gentle curve.
const smoothPath = (pts, tension = 0.16) => {
  if (!pts.length) return "";
  if (pts.length < 3) return "M" + pts.map((p) => `${p[0]},${p[1]}`).join(" L");
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) * tension;
    const c1y = p1[1] + (p2[1] - p0[1]) * tension;
    const c2x = p2[0] - (p3[0] - p1[0]) * tension;
    const c2y = p2[1] - (p3[1] - p1[1]) * tension;
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d;
};

const StokeMeter = ({ activity, place, days = 7 }) => {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setErr(false);
    axios
      .get(`${API_BASE_URL}/api/stoke/${encodeURIComponent(activity)}?days=${days}`)
      .then((res) => { if (!cancelled) setData(res.data); })
      .catch(() => { if (!cancelled) setErr(true); });
    return () => { cancelled = true; };
  }, [activity, days]);

  if (err) return null;
  const places = data?.places || [];
  const withData = places.filter((p) => (p.series || []).some((d) => d.stoke != null));
  if (data && withData.length === 0) return null;

  const n = data ? (places[0]?.series?.length || 0) : 0;
  const x = (i) => PAD_L + (n <= 1 ? PLOT_W / 2 : (i / (n - 1)) * PLOT_W);
  const y = (v) => PAD_T + (1 - v / 100) * PLOT_H;

  // Split a series into continuous segments (break the line across missing days)
  const segmentsFor = (series) => {
    const segs = [];
    let cur = [];
    series.forEach((d, i) => {
      if (d.stoke == null) {
        if (cur.length) segs.push(cur);
        cur = [];
      } else {
        cur.push([x(i), y(d.stoke)]);
      }
    });
    if (cur.length) segs.push(cur);
    return segs;
  };

  const series0 = places[0]?.series || [];
  const firstLabel = series0[0]?.date?.slice(5).replace("-", "/");
  const lastLabel = series0[series0.length - 1]?.date?.slice(5).replace("-", "/");

  return (
    <div className="stoke-meter">
      <div className="stoke-head">
        <span className="stoke-title">Stoke meter</span>
        <span className="stoke-sub">
          {data ? `last ${data.days} days · skier sentiment` : "reading the room…"}
        </span>
      </div>

      {!data ? (
        <div className="stoke-loading">Gauging stoke…</div>
      ) : (
        <>
          <svg className="stoke-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Stoke over the last several days">
            {/* gridlines + y labels at 0 / 50 / 100 */}
            {[0, 50, 100].map((g) => (
              <g key={g}>
                <line x1={PAD_L} x2={W - PAD_R} y1={y(g)} y2={y(g)} className="stoke-grid" />
                <text x={PAD_L - 6} y={y(g) + 3} className="stoke-axis" textAnchor="end">{g}</text>
              </g>
            ))}
            {/* x range labels */}
            <text x={PAD_L} y={H - 8} className="stoke-axis" textAnchor="start">{firstLabel}</text>
            <text x={W - PAD_R} y={H - 8} className="stoke-axis" textAnchor="end">{lastLabel}</text>

            {/* one line per place */}
            {places.map((p) => {
              const color = PLACE_COLORS[p.place] || "#9ca3af";
              const segs = segmentsFor(p.series || []);
              const active = p.place === place;
              // Full path through every day that HAS data (skipping gaps),
              // drawn dashed underneath — it only shows in the gaps, since the
              // solid segments cover the rest. Signals "no data that day"
              // without pretending the line plunged to zero.
              const bridge = (p.series || [])
                .map((d, i) => (d.stoke == null ? null : [x(i), y(d.stoke)]))
                .filter(Boolean);
              // Point indices that actually have data (for endpoint dot on
              // faded lines — we skip per-day dots there to cut clutter).
              const pts = (p.series || [])
                .map((d, i) => (d.stoke == null ? null : [i, d.stoke]))
                .filter(Boolean);
              const last = pts[pts.length - 1];
              return (
                <g key={p.place} opacity={active || !place ? 1 : 0.42}>
                  {bridge.length > 1 && (
                    <path
                      d={smoothPath(bridge)}
                      fill="none"
                      stroke={color}
                      strokeWidth={active ? 1.5 : 1.1}
                      strokeDasharray="2 4"
                      strokeLinecap="round"
                      opacity="0.4"
                    />
                  )}
                  {segs.map((seg, si) => (
                    <path
                      key={si}
                      d={smoothPath(seg)}
                      fill="none"
                      stroke={color}
                      strokeWidth={active ? 2.6 : 1.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}
                  {/* Dots: every day on the active line; just the endpoint on
                      faded lines, so the upper band isn't a field of dots. */}
                  {active
                    ? pts.map(([i, v]) => (
                        <circle key={i} cx={x(i)} cy={y(v)} r={2.6} fill={color} />
                      ))
                    : last && (
                        <circle cx={x(last[0])} cy={y(last[1])} r={2.2} fill={color} />
                      )}
                </g>
              );
            })}
          </svg>

          <div className="stoke-legend-row">
            {places.map((p) => {
              const color = PLACE_COLORS[p.place] || "#9ca3af";
              const active = p.place === place;
              const latest = latestStoke(p.series);
              return (
                <div key={p.place} className={`stoke-legend-item${active ? " stoke-legend-active" : ""}`}>
                  <span className="stoke-dot" style={{ background: color }} />
                  <span className="stoke-legend-label">{p.label}</span>
                  <span className="stoke-legend-val" style={{ color }}>
                    {latest == null ? "—" : latest}
                  </span>
                  <span className="stoke-legend-word">{stokeWord(latest)}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

export default StokeMeter;
