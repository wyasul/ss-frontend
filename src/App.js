import React, { useState, useEffect } from "react";
import { auth } from "./firebase";
import { onAuthStateChanged, sendEmailVerification } from "firebase/auth";
import Login from "./components/Login";
import Report from "./components/Report";
import ErrorBoundary from "./components/ErrorBoundary";
import StokeMeter from "./components/StokeMeter";
import "./App.css";
import moment from "moment-timezone";
import { isMobileDevice } from "./utils";
import { inject } from '@vercel/analytics';
import { trackEvent, identifyUser } from './analytics';

// Inject Vercel Analytics
inject();

// Toggle off for now; keep modal/button code in place for when we need it again.
const SHOW_HELP_CTA = false;

const API_BASE_URL =
  process.env.REACT_APP_API_BASE_URL || 'https://stravastalker-05fece4b00b5.herokuapp.com';

// Deep links: ?place=..&activity=..&date=YYYY-MM-DD (validated; bad values ignored)
const VALID_PLACES = ['Jackson, WY', 'Salt Lake City, UT', 'Rogers Pass, BC', 'Hokkaido, Japan'];
const VALID_ACTIVITIES = ['trail run', 'backcountry ski'];
const urlParams = new URLSearchParams(window.location.search);
const urlPlace = VALID_PLACES.includes(urlParams.get('place')) ? urlParams.get('place') : null;
const urlActivity = VALID_ACTIVITIES.includes(urlParams.get('activity')) ? urlParams.get('activity') : null;
const urlDate = /^\d{4}-\d{2}-\d{2}$/.test(urlParams.get('date') || '') ? urlParams.get('date') : null;

const DANGER_LABELS = { '-1': 'No rating', 1: 'Low', 2: 'Moderate', 3: 'Considerable', 4: 'High', 5: 'Extreme' };

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// Continuous scale relative to the busiest day in view. The extremes come from
// hue (deep red-orange → warm yellow-orange) and opacity (translucent → solid),
// not brightness — so quiet days read faint & reddish, busy days bold & golden.
const skierColor = (n, max) => {
  if (n <= 0) return 'rgba(255,255,255,0.06)';
  const t = max > 0 ? Math.pow(Math.min(1, n / max), 0.7) : 0;
  const r = Math.round(201 + 54 * t); // 201 → 255
  const g = Math.round(66 + 106 * t); // 66 → 172
  const b = Math.round(18 + 12 * t);  // 18 → 30
  const a = (0.4 + 0.6 * t).toFixed(2); // 0.40 → 1.00
  return `rgba(${r},${g},${b},${a})`;
};

// Rectangular grid date picker: fixed 7 rows, column-major, newest bottom-right.
const CalendarPicker = ({ byDay, selected, onSelect, weeks = 14 }) => {
  const ROWS = 7;
  const total = weeks * ROWS;
  const today = new Date();
  // Scale the color ramp to a typical busy day (90th percentile of active days),
  // not the absolute max — otherwise one freak day (e.g. a 299-skier powder
  // Saturday) washes out the ramp and every normal day looks dim. Outliers above
  // this cap just clamp to the brightest color (see Math.min in skierColor).
  const active = Object.values(byDay).map((d) => d.skiers || 0).filter((n) => n > 0).sort((a, b) => a - b);
  const p90 = active.length ? active[Math.min(active.length - 1, Math.floor(active.length * 0.9))] : 0;
  const maxSkiers = Math.max(1, p90);

  const days = [];
  for (let i = total - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = ymd(d);
    days.push({ key, skiers: byDay[key]?.skiers || 0, conditions: byDay[key]?.conditions || null, label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) });
  }

  const cols = [];
  for (let i = 0; i < days.length; i += ROWS) cols.push(days.slice(i, i + ROWS));

  return (
    <div className="cal-grid">
      {cols.map((col, ci) => (
        <div key={ci} className="cal-col">
          {col.map((d) => (
            <button
              key={d.key}
              type="button"
              className={`cal-cell${d.key === selected ? ' cal-cell-selected' : ''}${d.skiers > 0 ? ' cal-cell-active' : ''}`}
              style={{ background: skierColor(d.skiers, maxSkiers) }}
              data-tip={`${d.label}, ${d.skiers} skier${d.skiers === 1 ? '' : 's'}${d.conditions ? `: ${d.conditions}` : ''}`}
              onClick={() => onSelect(d.key)}
            />
          ))}
        </div>
      ))}
    </div>
  );
};

const App = () => {
  const [activity, setActivity] = useState(urlActivity || "backcountry ski");
  const [place, setPlace] = useState(urlPlace || "Salt Lake City, UT");
  const [date, setDate] = useState(urlDate || "");
  const [avy, setAvy] = useState(null);
  const [generalConditions, setGeneralConditions] = useState(null);
  const [loading, setLoading] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [user, setUser] = useState(null);
  const [unverifiedUser, setUnverifiedUser] = useState(null);
  const [verifyDismissed, setVerifyDismissed] = useState(false);
  const [verifyResent, setVerifyResent] = useState(false);
  const [calendar, setCalendar] = useState({});
  const honoredUrlDate = React.useRef(Boolean(urlDate));
  const [showLastSkied, setShowLastSkied] = useState(false);
  const [showAllRoutes, setShowAllRoutes] = useState(false);
  const [showPhotoWall, setShowPhotoWall] = useState(false);
  const [showBiggestSketchball, setShowBiggestSketchball] = useState(false);
  const [showReportsFeed, setShowReportsFeed] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  // Liability disclaimer: show a blocking acknowledgment on first visit.
  // Default to showing it if storage can't be read (conservative).
  const [disclaimerAck, setDisclaimerAck] = useState(() => {
    try { return localStorage.getItem('ss_disclaimer_ack') === '1'; } catch (e) { return false; }
  });
  const acknowledgeDisclaimer = () => {
    try { localStorage.setItem('ss_disclaimer_ack', '1'); } catch (e) { /* ignore */ }
    setDisclaimerAck(true);
  };
  const [helpModalVisible, setHelpModalVisible] = useState(false);
  const [helpModalShouldShow, setHelpModalShouldShow] = useState(false);
  const [pulseDone, setPulseDone] = useState(false);
  const [helpVideoOk, setHelpVideoOk] = useState(true);

  const helpVideoSrc =
    process.env.REACT_APP_HELP_VIDEO_SRC || `${process.env.PUBLIC_URL}/help.mp4`;
  const helpVideoFallbackMov = `${process.env.PUBLIC_URL}/help.mov`;

  useEffect(() => {
    if (isMobileDevice()) {
      setIsMobile(true);
    }
    
    // Get current time in MST
    const nowMST = moment().tz('America/Denver');
    const hour = nowMST.hour();
    
    // If it's 8pm (20:00) or later, show today, otherwise show yesterday.
    // A date from the URL (deep link) wins over the default.
    const fallback = hour >= 20
      ? nowMST.format("YYYY-MM-DD")
      : nowMST.subtract(1, 'days').format("YYYY-MM-DD");
    setDate((prev) => prev || fallback);
  }, []);

  // Keep the URL shareable: reflect place/activity/date as query params
  useEffect(() => {
    if (!date) return;
    const params = new URLSearchParams({ place, activity, date });
    window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
  }, [place, activity, date]);

  // Activity calendar for the grid picker; default to the latest day with data
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/activity-calendar/${encodeURIComponent(place)}/${encodeURIComponent(activity)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.days) return;
        const byDay = {};
        data.days.forEach((d) => { byDay[d.date] = d; });
        setCalendar(byDay);
        const latest = data.days.length ? data.days[data.days.length - 1].date : null;
        if (!latest) return;
        // Honor a deep-linked date once; otherwise snap to the newest day with data
        if (honoredUrlDate.current && urlDate && byDay[urlDate]) {
          honoredUrlDate.current = false;
        } else {
          setDate(latest);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [place, activity]);

  // Today's avalanche forecast for the selected place (cached server-side)
  useEffect(() => {
    let cancelled = false;
    setAvy(null);
    fetch(`${API_BASE_URL}/api/avalanche/${encodeURIComponent(place)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setAvy(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [place]);

  // One-line "general conditions" blurb consolidating the day's route reports.
  // Server generates it from the stored report (LLM, cached) — null when the
  // day has no usable conditions, in which case we render nothing.
  useEffect(() => {
    let cancelled = false;
    setGeneralConditions(null);
    const dateParam = date ? `?date=${encodeURIComponent(date)}` : '';
    fetch(`${API_BASE_URL}/api/general-conditions/${encodeURIComponent(place)}/${encodeURIComponent(activity)}${dateParam}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && data.summary) setGeneralConditions(data.summary);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [place, activity, date]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (authUser) => {
      // Soft gate: everyone who authenticates is let in. Password accounts that
      // haven't verified their email still get access, but we flag them so the
      // app can show a dismissible "please verify" reminder. (Google/OAuth
      // accounts report emailVerified=true, so they never see it.)
      if (authUser) {
        setUser(authUser);
        setUnverifiedUser(authUser.emailVerified ? null : authUser);
        identifyUser(authUser.uid, authUser.email);
      } else {
        setUnverifiedUser(null);
        setUser(null);
      }
    });

    return () => unsubscribe();
  }, []);


  useEffect(() => {
    if (!showHelpModal) return;
    const handleEsc = (e) => {
      if (e.key === 'Escape') setShowHelpModal(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [showHelpModal]);

  // Show modal when requested
  useEffect(() => {
    if (showHelpModal) {
      setHelpModalVisible(true);
      requestAnimationFrame(() => setHelpModalShouldShow(true)); // force reflow for fade-in
    } else {
      setHelpModalShouldShow(false);
      setTimeout(() => setHelpModalVisible(false), 400); // match CSS transition
    }
  }, [showHelpModal]);

  useEffect(() => {
    setPulseDone(false);
    const timer = setTimeout(() => setPulseDone(true), 2400);
    return () => clearTimeout(timer);
  }, []);

  const handleActivityChange = (e) => {
    setActivity(e.target.value);
    trackEvent('select_activity', { activity: e.target.value });
  };

  const handlePlaceChange = (e) => {
    setPlace(e.target.value);
    trackEvent('select_place', { place: e.target.value });
  };

  const handleDateChange = (e) => {
    const selectedDate = moment(e.target.value).format("YYYY-MM-DD");
    setDate(selectedDate);
    trackEvent('select_date', { date: selectedDate });

    if (isMobile) {
      e.target.blur();
    }
  };

  // Fade-out logic
  const handleCloseHelpModal = () => {
    setShowHelpModal(false);
    setTimeout(() => setHelpModalVisible(false), 200); // match CSS transition
  };

  if (!user) {
    return <Login />;
  }

  const showVerifyBanner = unverifiedUser && !verifyDismissed;

  const isSelectedDateYesterday = date === moment().tz('America/Denver').subtract(1, 'days').format("YYYY-MM-DD");

  return (
    <div className="app-container">
      {/* Soft email-verification reminder (dismissible, non-blocking) */}
      {showVerifyBanner && (
        <div className="verify-banner" role="status">
          <span className="verify-banner-text">
            Your email isn’t verified yet.{' '}
            {verifyResent
              ? 'Verification link sent — check your inbox (and spam).'
              : <>Check <strong>{unverifiedUser.email}</strong> for a verification link.</>}
          </span>
          <span className="verify-banner-actions">
            {!verifyResent && (
              <button
                type="button"
                className="verify-banner-btn"
                onClick={() => { sendEmailVerification(unverifiedUser).catch(() => {}); setVerifyResent(true); }}
              >
                Resend link
              </button>
            )}
            <button
              type="button"
              className="verify-banner-dismiss"
              aria-label="Dismiss"
              onClick={() => setVerifyDismissed(true)}
            >
              ✕
            </button>
          </span>
        </div>
      )}
      {/* First-visit liability disclaimer — must be acknowledged */}
      {!disclaimerAck && (
        <div className="disclaimer-overlay" role="dialog" aria-modal="true" aria-label="Disclaimer">
          <div className="disclaimer-modal">
            <h2 className="disclaimer-title">Before you use StravaStalker</h2>
            <p className="disclaimer-body">
              This website provides historical recreational activity information for
              informational purposes only. Recent activity on a route does not establish
              current conditions, accessibility, or safety. Conditions can change rapidly.
              Users are solely responsible for independently evaluating terrain, weather,
              avalanche hazards, and other risks.
            </p>
            <button type="button" className="disclaimer-ack-btn" onClick={acknowledgeDisclaimer}>
              I understand
            </button>
          </div>
        </div>
      )}
      {/* Help Modal */}
      {helpModalVisible && (
        <div
          className={`help-modal-overlay${showHelpModal ? ' help-modal-overlay-show' : ' help-modal-overlay-hidden'}`}
          onClick={handleCloseHelpModal}
        >
          <div
            className={`help-modal-content${showHelpModal ? ' help-modal-content-show' : ' help-modal-content-hidden'}`}
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={handleCloseHelpModal}
              aria-label="Close"
            >
              ×
            </button>
            <h1 style={{
              color: "#ff6b00",
              fontSize: window.innerWidth < 768 ? "1.5rem" : "2rem",
              marginBottom: "2rem",
              textAlign: "center",
              maxWidth: "1200px",
              margin: "1.5rem auto",
              padding: window.innerWidth < 768 ? "0 1rem" : "0"
            }}>
              Strava has limited data scraping, and I need your help.
            </h1>
            <div style={{
              display: "flex",
              flexDirection: window.innerWidth < 768 ? "column" : "row",
              maxWidth: "1600px",
              margin: "0 auto",
              gap: window.innerWidth < 768 ? "2rem" : "3rem",
              padding: window.innerWidth < 768 ? "0 1rem" : "0 2rem",
              alignItems: "flex-start"
            }}>
              {/* Left column - Video */}
              {helpVideoOk && (
                <div style={{
                  flex: window.innerWidth < 768 ? "1" : "1.5",
                  width: "100%"
                }}>
                  <video
                    controls
                    width="100%"
                    style={{
                      borderRadius: "8px",
                      boxShadow: "0 4px 6px rgba(0, 0, 0, 0.1)",
                      backgroundColor: "rgba(0, 0, 0, 0.2)",
                      minHeight: window.innerWidth < 768 ? "200px" : "auto",
                      objectFit: "cover",
                      border: window.innerWidth < 768 ? "2px solid #ff6b00" : "none"
                    }}
                    preload="metadata"
                    playsInline
                    onError={() => setHelpVideoOk(false)}
                  >
                    <source
                      src={helpVideoSrc}
                      type={helpVideoSrc.toLowerCase().endsWith(".mov") ? "video/quicktime" : "video/mp4"}
                    />
                    <source src={helpVideoFallbackMov} type="video/quicktime" />
                    Your browser does not support the video tag.
                  </video>
                </div>
              )}
              {/* Right column - Instructions */}
              <div style={{
                flex: "1",
                color: "#ff6b00",
                fontSize: window.innerWidth < 768 ? "0.9rem" : "1.1rem",
                lineHeight: "1.6",
                textAlign: "left",
                width: window.innerWidth < 768 ? "100%" : "auto"
              }}>
                <h2 style={{
                  marginTop: 0,
                  marginBottom: "1rem",
                  textAlign: "left",
                  fontSize: window.innerWidth < 768 ? "1.2rem" : "1.5rem"
                }}>
                  HOW TO SAVE STRAVASTALKER (with a premium account):
                </h2>
                <ol style={{
                  paddingLeft: "1.5rem",
                  margin: 0,
                  textAlign: "left",
                  paddingRight: window.innerWidth < 768 ? "1rem" : "0"
                }}>
                  <li>Go to strava.com on Google Chrome browser, and log in to your premium account</li>
                  <li>Right-click anywhere on the page and select "Inspect" (or press Ctrl+Shift+I)</li>
                  <li>Click on the "Application" tab in the developer tools</li>
                  <li>In the left panel, expand "Cookies"</li>
                  <li>Click on "https://www.strava.com" (or "https://strava.com")</li>
                  <li>In the cookie table, use the filter/search box and type "strava4"</li>
                  <li>Click the "_strava4_session" row</li>
                  <li>Copy the entire cookie value</li>
                  <li>Email the cookie to{" "}
                    <a href="mailto:wyattsullivan02@gmail.com"
                      style={{ color: "#ff6b00", textDecoration: "underline" }}>
                      wyattsullivan02@gmail.com
                    </a>
                    {" "}or text it to{" "}
                    <a href="sms:3076992974"
                      style={{ color: "#ff6b00", textDecoration: "underline" }}>
                      307-699-2974
                    </a>
                  </li>
                </ol>
                <p style={{
                  marginTop: "1rem",
                  fontSize: window.innerWidth < 768 ? "0.8rem" : "1rem",
                  opacity: 0.9,
                  textAlign: "left"
                }}>
                  Your cookie will be used in a rotation with other premium accounts to keep this site running. Premium accounts are the only ones that can scrape the public data this site relies on. I'd rather not buy multiple premium accounts, so this is the only way.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {SHOW_HELP_CTA && (
        <button
          type="button"
          className="help-me-out-btn help-cta-button"
          onClick={() => setShowHelpModal(true)}
          disabled={loading}
        >
          Strava stalker is dying and needs help
        </button>
      )}

      <div className="select-container-wrapper">
        <div className="radio-groups">
          <div className="radio-group">
            <div className="radio-group-label">Activity</div>
            {/* Trail running deactivated — option stays visible but greyed out */}
            <div className="radio-option radio-option-disabled">
              <input
                type="radio"
                id="trail-run"
                name="activity"
                value="trail run"
                checked={activity === "trail run"}
                onChange={handleActivityChange}
                disabled
              />
              <label htmlFor="trail-run">Trail Running</label>
            </div>
            <div className="radio-option">
              <input
                type="radio"
                id="backcountry-ski"
                name="activity"
                value="backcountry ski"
                checked={activity === "backcountry ski"}
                onChange={handleActivityChange}
                disabled={loading}
              />
              <label htmlFor="backcountry-ski">Backcountry Skiing</label>
            </div>
          </div>
          <div className="radio-group">
            <div className="radio-group-label">Place</div>
            <div className="radio-option">
              <input
                type="radio"
                id="jackson"
                name="place"
                value="Jackson, WY"
                checked={place === "Jackson, WY"}
                onChange={handlePlaceChange}
                disabled={loading}
              />
              <label htmlFor="jackson">Jackson, WY</label>
            </div>
            <div className="radio-option">
              <input
                type="radio"
                id="slc"
                name="place"
                value="Salt Lake City, UT"
                checked={place === "Salt Lake City, UT"}
                onChange={handlePlaceChange}
                disabled={loading}
              />
              <label htmlFor="slc">Salt Lake City, UT</label>
            </div>
            <div className={`radio-option${activity === "trail run" ? " radio-option-disabled" : ""}`}>
              <input
                type="radio"
                id="rogers-pass"
                name="place"
                value="Rogers Pass, BC"
                checked={place === "Rogers Pass, BC"}
                onChange={handlePlaceChange}
                disabled={loading || activity === "trail run"}
              />
              <label htmlFor="rogers-pass">Rogers Pass, BC</label>
            </div>
            <div className={`radio-option${activity === "trail run" ? " radio-option-disabled" : ""}`}>
              <input
                type="radio"
                id="hokkaido"
                name="place"
                value="Hokkaido, Japan"
                checked={place === "Hokkaido, Japan"}
                onChange={handlePlaceChange}
                disabled={loading || activity === "trail run"}
              />
              <label htmlFor="hokkaido">Hokkaido, Japan</label>
            </div>
          </div>
        </div>
        {isMobile ? (
          <div className="date-select">
            <input
              type="date"
              value={date}
              onChange={handleDateChange}
              disabled={loading}
            />
            {isSelectedDateYesterday && (
              <div className="date-relative-label">(yesterday)</div>
            )}
          </div>
        ) : (
          <div className="cal-picker-wrap">
            <div className="cal-selected-label">
              {date ? moment(date).format('ddd, MMM D, YYYY') : 'Select a day'}
              {isSelectedDateYesterday && <span className="cal-yesterday"> · yesterday</span>}
            </div>
            <CalendarPicker byDay={calendar} selected={date} onSelect={(d) => !loading && setDate(d)} />
            <div className="cal-hint">Tap a day · brighter = busier · newest on the right</div>
          </div>
        )}
        <div className="cta-row">
          <button
            type="button"
            className="last-skied-cta"
            onClick={() => setShowLastSkied(true)}
            disabled={loading}
          >
            When was it last skied?
          </button>
          <button
            type="button"
            className="last-skied-cta"
            onClick={() => setShowAllRoutes(true)}
            disabled={loading}
          >
            All routes
          </button>
          <button
            type="button"
            className="last-skied-cta"
            onClick={() => setShowPhotoWall(true)}
            disabled={loading}
          >
            All photos
          </button>
          <button
            type="button"
            className="last-skied-cta"
            onClick={() => setShowBiggestSketchball(true)}
            disabled={loading}
          >
            💀 Sketchball of the Day
          </button>
          <button
            type="button"
            className="last-skied-cta"
            onClick={() => setShowReportsFeed(true)}
            disabled={loading}
          >
            💬 Trip reports
          </button>
        </div>
        {avy && (
          <a
            className={`avy-banner avy-level-${avy.dangerLevel}`}
            href={avy.link}
            target="_blank"
            rel="noreferrer"
            title={avy.travelAdvice || ''}
          >
            <div className="avy-summary">
              <span className="avy-dot" />
              <span>
                Avalanche danger today:{' '}
                <strong>{DANGER_LABELS[avy.dangerLevel] || avy.danger}</strong>
                {avy.dangerLevel > 0 && ` (${avy.dangerLevel}/5)`}
                {' '}— {avy.zone} · {avy.source}
              </span>
            </div>
            {avy.roseImage && (
              <img className="avy-rose-img" src={avy.roseImage} alt="UAC danger rose" />
            )}
          </a>
        )}
        {generalConditions && (
          <div className="general-conditions" role="note">
            <span className="general-conditions-label">General conditions</span>
            <p className="general-conditions-body">{generalConditions}</p>
          </div>
        )}
        <StokeMeter activity={activity} place={place} days={14} />
      </div>
      <ErrorBoundary resetKey={`${place}|${activity}|${date}`} context="report">
      <Report
        activity={activity}
        place={place}
        date={date}
        setLoading={setLoading}
        loading={loading}
        isMobile={isMobile}
        hideNavbar={showHelpModal}
        submitterEmail={user?.email ?? null}
        userUid={user?.uid ?? null}
        onSelectDate={setDate}
        showLastSkied={showLastSkied}
        setShowLastSkied={setShowLastSkied}
        showAllRoutes={showAllRoutes}
        setShowAllRoutes={setShowAllRoutes}
        showPhotoWall={showPhotoWall}
        setShowPhotoWall={setShowPhotoWall}
        showReportsFeed={showReportsFeed}
        setShowReportsFeed={setShowReportsFeed}
        showBiggestSketchball={showBiggestSketchball}
        setShowBiggestSketchball={setShowBiggestSketchball}
        avyDanger={avy?.dangerLevel ?? null}
      />
      </ErrorBoundary>
      <footer className="site-disclaimer">
        Historical recreational activity, for informational purposes only. Recent
        activity does <strong>not</strong> establish current conditions, accessibility,
        or safety — conditions change rapidly. You are solely responsible for
        independently evaluating terrain, weather, avalanche hazards, and other risks.
      </footer>
    </div>
  );
};

export default App;
