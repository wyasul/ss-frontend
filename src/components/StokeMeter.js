import React, { useEffect, useState } from "react";
import axios from "axios";

const API_BASE_URL =
  process.env.REACT_APP_API_BASE_URL || "https://stravastalker-05fece4b00b5.herokuapp.com";

// Color ramp from bleak (cold blue) to sending (hot magenta/orange)
const stokeColor = (s) => {
  if (s == null) return "#6b7280";
  if (s >= 85) return "#ff2d78";
  if (s >= 70) return "#ff6a3d";
  if (s >= 55) return "#ffab2e";
  if (s >= 40) return "#ffd23f";
  if (s >= 25) return "#7dd3fc";
  return "#60a5fa";
};

// A cross-location stoke meter: trailing sentiment of conditions scores per
// region, so you can see at a glance whether SLC or Jackson is firing.
function StokeMeter({ activity, place, days = 7 }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setErr(false);
    axios
      .get(`${API_BASE_URL}/api/stoke/${encodeURIComponent(activity)}?days=${days}`)
      .then((res) => {
        if (!cancelled) setData(res.data);
      })
      .catch(() => {
        if (!cancelled) setErr(true);
      });
    return () => {
      cancelled = true;
    };
  }, [activity, days]);

  if (err) return null;
  const places = data?.places || [];
  const withData = places.filter((p) => p.stoke != null);
  // Nothing to show until at least one region has scored conditions
  if (data && withData.length === 0) return null;

  const leader = withData.reduce(
    (best, p) => (best == null || p.stoke > best.stoke ? p : best),
    null
  );

  return (
    <div className="stoke-meter">
      <div className="stoke-head">
        <span className="stoke-title">🔥 Stoke meter</span>
        <span className="stoke-sub">
          {data ? `last ${data.days} days · skier sentiment` : "reading the room…"}
        </span>
      </div>
      {!data ? (
        <div className="stoke-loading">Gauging stoke…</div>
      ) : (
        <div className="stoke-rows">
          {places.map((p) => {
            const active = p.place === place;
            const isLeader = leader && p.place === leader.place && withData.length > 1;
            const pct = p.stoke == null ? 0 : Math.max(2, p.stoke);
            return (
              <div
                key={p.place}
                className={`stoke-row${active ? " stoke-row-active" : ""}`}
              >
                <div className="stoke-label">
                  {p.label}
                  {isLeader && <span className="stoke-crown"> 👑</span>}
                </div>
                <div className="stoke-track">
                  <div
                    className="stoke-fill"
                    style={{
                      width: `${pct}%`,
                      background: stokeColor(p.stoke),
                    }}
                  />
                </div>
                <div className="stoke-val" style={{ color: stokeColor(p.stoke) }}>
                  {p.stoke == null ? "—" : p.stoke}
                  <span className="stoke-word">{p.word}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default StokeMeter;
