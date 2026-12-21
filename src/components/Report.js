import React, { useEffect, useLayoutEffect, useState, useRef, useMemo } from 'react';
import axios from 'axios';
import { FiMaximize2 } from 'react-icons/fi';
import { FaStrava, FaInstagram } from 'react-icons/fa';
import Map from './Map';
import mapboxgl from 'mapbox-gl';
import Hls from 'hls.js';

// Creator profile links shown in the "Who created this site?" modal.
const SULLY_STRAVA_URL = 'https://www.strava.com/athletes/41656166';
const SULLY_INSTAGRAM_URL = 'https://www.instagram.com/saltysull/';

// Strava motion clips are short HLS (.m3u8) streams. Safari plays HLS natively;
// other browsers need hls.js. Autoplay muted + loop so they feel like live photos.
const VideoTile = ({ src, poster, className, onClick }) => {
  const wrapRef = useRef(null);
  const ref = useRef(null);
  const [loading, setLoading] = useState(false);
  const [inView, setInView] = useState(false);

  // Only mount the HLS stream while the tile is actually on screen. Many tiles
  // all autoplaying at once spins up a MediaSource buffer per video and crashes
  // mobile Safari; this caps active decoders to what's visible.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof IntersectionObserver === 'undefined') {
      setInView(true); // no IO support → fall back to old always-on behavior
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => setInView(e.isIntersecting)),
      { rootMargin: '300px 0px', threshold: 0 }
    );
    io.observe(wrap);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const video = ref.current;
    if (!video || !src || !inView) return undefined;
    setLoading(true);
    // Muted autoplay only fires if we call play() ourselves once media is ready.
    // With hls.js the source attaches after mount, so the `autoplay` attribute
    // alone never triggers.
    const tryPlay = () => { const p = video.play(); if (p && p.catch) p.catch(() => {}); };
    let hls;
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src; // Safari / iOS native HLS
      video.addEventListener('loadedmetadata', tryPlay);
      // preload="none" means the browser won't fetch metadata on its own, so
      // loadedmetadata never fires and the video sits dead — kick it manually.
      video.load();
    } else if (Hls.isSupported()) {
      // Keep buffers small so memory stays flat across many tiles.
      hls = new Hls({ enableWorker: false, maxBufferLength: 10, backBufferLength: 0 });
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, tryPlay);
    }
    return () => {
      video.removeEventListener('loadedmetadata', tryPlay);
      if (hls) hls.destroy();
      // Release the decoder + buffers when the tile scrolls away.
      try { video.removeAttribute('src'); video.load(); } catch (e) { /* ignore */ }
    };
  }, [src, inView]);

  return (
    <span className="video-tile" ref={wrapRef}>
      <video
        ref={ref}
        className={className}
        poster={poster}
        muted
        loop
        playsInline
        preload="none"
        onPlaying={() => setLoading(false)}
        onCanPlay={() => setLoading(false)}
        onClick={onClick}
      />
      {loading && inView && <span className="video-spinner" aria-label="Loading video" />}
    </span>
  );
};
import { isMobileDevice } from '../utils';
import { trackEvent } from '../analytics';
import { db, auth } from '../firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import doIt from '../assets/sounds/do-it.wav';
import rightOn from '../assets/sounds/right-on.wav';
import yesScience from '../assets/sounds/yes-science.wav';
import tooRisky from '../assets/sounds/too-risky.wav';
import scarface from '../assets/sounds/scarface.wav';
import whateverMan from '../assets/sounds/whatever-man.wav';
import tacoCabeza from '../assets/sounds/taco-cabeza.wav';
import helloSir from '../assets/sounds/hello-sir.wav';
import slingingDope from '../assets/sounds/slinging-dope.wav';
import gunOnMe from '../assets/sounds/gun-on-me.wav';
import methFairies from '../assets/sounds/meth-fairies.wav';
import properDump from '../assets/sounds/proper-dump.wav';
import fatStacks from '../assets/sounds/fat-stacks.wav';
import openedMyEyes from '../assets/sounds/opened-my-eyes.wav';
import haveAPlan from '../assets/sounds/have-a-plan.wav';
import myMinerals from '../assets/sounds/my-minerals.wav';

// Kill switch for the hover sound easter eggs (clips stay wired for later)
const ROUTE_SOUNDS_ENABLED = false;

// Per-route hover clips. `match` gets the lowercased route name (big-map names
// are "Route: Activity", so substring/word-boundary matches cover both).
const ROUTE_CLIPS = [
  { key: 'do-it', src: doIt, match: (n) => n.includes('tanner') || n.includes('do it') },
  { key: 'right-on', src: rightOn, match: (n) => n.includes('grunge') },
  { key: 'yes-science', src: yesScience, match: (n) => n.includes('cold fusion') },
  { key: 'too-risky', src: tooRisky, match: (n) => n.includes('medusa') },
  { key: 'scarface', src: scarface, match: (n) => /\bthe y\b/.test(n) },
  { key: 'whatever-man', src: whateverMan, match: (n) => n.includes('pfeiff') },
  { key: 'taco-cabeza', src: tacoCabeza, match: (n) => n.includes('pipeline') },
  { key: 'hello-sir', src: helloSir, match: (n) => n.includes('memorial') },
  { key: 'slinging-dope', src: slingingDope, match: (n) => n.includes('little pine') },
  // word-boundary: bare 'aire' would also match e.g. "prairie"
  { key: 'gun-on-me', src: gunOnMe, match: (n) => /\baire\b/.test(n) },
  { key: 'meth-fairies', src: methFairies, match: (n) => n.includes('coalpit') },
  { key: 'proper-dump', src: properDump, match: (n) => n.includes('patsy') || n.includes('poop chute') },
  { key: 'my-minerals', src: myMinerals, match: (n) => n.includes('mineral fork') },
  { key: 'fat-stacks', src: fatStacks, match: (n) => n.includes('tallboy') || n.includes('skillet') },
  { key: 'have-a-plan', src: haveAPlan, match: (n) => n.includes('springtime') },
  { key: 'opened-my-eyes', src: openedMyEyes, match: (n) => n.includes('northern teton') },
];

const emojiSets = {
  'trail run': ["🏃‍♂️", "🏃‍♀️"],
  'backcountry ski': ["⛷️", "🏂"],
  'mountain bike': ["🚵‍♂️", "🚵‍♀️"],
};

// Conditions block: use data[route].routeConditions (or routeCondition) from backend.
// activityInfo is only { date, activityUrls }; no per-activity conditions.
const getRouteConditionsText = (routeData) => {
  if (!routeData || typeof routeData !== 'object') return null;
  const s = routeData.routeConditions ?? routeData.routeCondition;
  if (s == null) return null;
  const t = String(s).trim();
  return t === '' ? null : t;
};

// Show conditions block only when we have real text (hide when value is N/A or empty).
const shouldShowConditions = (routeData) => {
  const t = getRouteConditionsText(routeData);
  return t != null && t.toUpperCase() !== 'N/A';
};

const reportHasActivityData = (report, reportOrder) => {
  if (!report || typeof report !== 'object' || !Array.isArray(reportOrder)) return false;
  return reportOrder.some((routeName) => {
    const r = report[routeName];
    if (!r || typeof r !== 'object') return false;
    const urlCount = Array.isArray(r.activityInfo)
      ? r.activityInfo.reduce(
          (n, info) => n + (Array.isArray(info?.activityUrls) ? info.activityUrls.length : 0),
          0
        )
      : 0;
    const photoCount = Array.isArray(r.photos) ? r.photos.length : 0;
    return urlCount > 0 || photoCount > 0;
  });
};

const FEATURE_REQUEST_TO =
  process.env.REACT_APP_FEATURE_REQUEST_EMAIL || 'wyattsullivan02@gmail.com';

// Local dev: REACT_APP_API_BASE_URL=http://localhost:3000 npm start
const API_BASE_URL =
  process.env.REACT_APP_API_BASE_URL || 'https://stravastalker-05fece4b00b5.herokuapp.com';

// Strava CloudFront photos end in "-WxH.jpg" and also serve ÷4 / ÷8 presets.
// Full res is ~420KB; a ÷8 thumb is ~15KB. Use thumbs for tiles, full for the
// lightbox. onError (below) falls back to full if a computed preset 404/403s.
const thumbUrl = (url, div = 8) => {
  if (typeof url !== 'string') return url;
  const m = url.match(/^(.*)-(\d+)x(\d+)(\.[a-zA-Z]+)$/);
  if (!m) return url;
  const w = Math.round(Number(m[2]) / div);
  const h = Math.round(Number(m[3]) / div);
  if (!w || !h) return url;
  return `${m[1]}-${w}x${h}${m[4]}`;
};
const onThumbError = (fullUrl) => (e) => {
  if (e.target.src !== fullUrl) e.target.src = fullUrl; // graceful fallback
};

// "2026-11-22T07:00:00Z" (MST start-of-day) → "2026-11-22"
const lastSkiedDateStr = (lastSkied) => String(lastSkied).slice(0, 10);

const lastSkiedLabel = (lastSkied) => {
  const dateStr = lastSkiedDateStr(lastSkied);
  const daysAgo = Math.round(
    (Date.parse(getTodayLocalYYYYMMDD()) - Date.parse(dateStr)) / 86400000
  );
  if (daysAgo <= 0) return 'today';
  if (daysAgo === 1) return 'yesterday';
  return `${daysAgo} days ago`;
};

/** Inclusive YYYY-MM-DD range (string compare is valid for ISO dates). */
const isSiteMaintenanceWindow2026 = (dateStr) =>
  dateStr >= '2026-04-22' && dateStr <= '2026-04-26';

const BIG_MAP_ROUTE_KEY = '__big_map__';
const BIG_MAP_MAP_ID = 'big-map';

const isValidCoordinate = (point) =>
  Array.isArray(point) &&
  point.length >= 2 &&
  Number.isFinite(Number(point[0])) &&
  Number.isFinite(Number(point[1]));

const getTodayLocalYYYYMMDD = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const Report = ({ activity, place, date, setLoading, loading, isMobile, hideNavbar, submitterEmail, onSelectDate, showLastSkied, setShowLastSkied, showAllRoutes, setShowAllRoutes, showPhotoWall, setShowPhotoWall, showBiggestSketchball, setShowBiggestSketchball, showReportsFeed, setShowReportsFeed, avyDanger, userUid }) => {
  const [report, setReport] = useState(null);
  const [reportOrder, setReportOrder] = useState([]); // explicit order: most photos first, 10420 last
  const [error, setError] = useState(null);
  const [displayImagesState, setDisplayImagesState] = useState({});
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [routeFilter, setRouteFilter] = useState('');
  const [starredRoutes, setStarredRoutes] = useState([]);
  const [photoWall, setPhotoWall] = useState(null); // null = not fetched for this place/activity
  const [photoWallLoading, setPhotoWallLoading] = useState(false);
  const [photoRoute, setPhotoRoute] = useState(null); // non-null = photo wall scoped to one route
  const [showAdmin, setShowAdmin] = useState(false);
  const [adminKey, setAdminKey] = useState(() => localStorage.getItem('ss_admin_key') || '');
  const [adminStats, setAdminStats] = useState(null);
  const [adminError, setAdminError] = useState(null);
  const [adminTopUsers, setAdminTopUsers] = useState(null);
  const [adminFeatureUsage, setAdminFeatureUsage] = useState(null);
  const [segMap, setSegMap] = useState(null);
  const [segMapLoading, setSegMapLoading] = useState(false);
  const segMapContainer = useRef(null);
  const segMapRef = useRef(null);
  const [segAudit, setSegAudit] = useState(null);
  const [segAuditLoading, setSegAuditLoading] = useState(false);
  const segAuditPollRef = useRef(null);
  const [segForm, setSegForm] = useState({ place: 'Salt Lake City, UT', activity: 'backcountry ski', route: '', segmentId: '' });
  const [segCatalog, setSegCatalog] = useState(null); // existing routes for the selected place
  const [segStatus, setSegStatus] = useState(null);
  const [showMap, setShowMap] = useState({}); // State to track map visibility
  const [showActivityDescriptions, setShowActivityDescriptions] = useState({}); // per-route: show Strava description under each activity
  const [showRateLimitInfo, setShowRateLimitInfo] = useState(false);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [showHowToHelp, setShowHowToHelp] = useState(false);
  const [showWhoCreated, setShowWhoCreated] = useState(false);
  const [showFeatureRequest, setShowFeatureRequest] = useState(false);
  const [featureRequestText, setFeatureRequestText] = useState('');
  const [featureRequestSending, setFeatureRequestSending] = useState(false);
  const [featureRequestSent, setFeatureRequestSent] = useState(false);
  const [featureRequestError, setFeatureRequestError] = useState(null);
  const [showOptOut, setShowOptOut] = useState(false);
  const [optOutName, setOptOutName] = useState('');
  const [optOutSending, setOptOutSending] = useState(false);
  const [optOutSent, setOptOutSent] = useState(false);
  const [optOutError, setOptOutError] = useState(null);
  const [expandedPhotoSrc, setExpandedPhotoSrc] = useState(null);
  const [hideBigMap, setHideBigMap] = useState(false);
  const [lastSkiedRoutes, setLastSkiedRoutes] = useState(null); // null = not fetched for this place/activity
  const [lastSkiedLoading, setLastSkiedLoading] = useState(false);
  const [lastSkiedError, setLastSkiedError] = useState(null);
  const [allRoutesData, setAllRoutesData] = useState(null); // null = not fetched for this place/activity
  const [allRoutesLoading, setAllRoutesLoading] = useState(false);
  const [allRoutesError, setAllRoutesError] = useState(null);
  const [routeSearch, setRouteSearch] = useState(''); // filter text for the All routes modal
  const [routeSnow, setRouteSnow] = useState(null); // route -> {past7Cm, next3Cm, elevation}
  const [conditionsTrend, setConditionsTrend] = useState(null); // route -> [{date, adjective, conditions}]
  const routeRefs = useRef({});
  const reportViewRef = useRef(null);
  const lastSoundAtRef = useRef(0);
  const audioCtxRef = useRef(null);
  const routeClipBuffersRef = useRef({});
  console.log(place)

  const bigMapData = useMemo(() => {
    if (!report || !Array.isArray(reportOrder)) {
      return { polylines: [], activityInfo: [], photos: [] };
    }

    const polylines = [];
    const activityInfo = [];
    const photos = [];

    reportOrder.forEach((routeName) => {
      const routeData = report[routeName];
      const routePhotos = Array.isArray(routeData?.photos) ? routeData.photos : [];
      const routeActivityUrls = Array.isArray(routeData?.activityInfo)
        ? routeData.activityInfo.flatMap((info) => (Array.isArray(info?.activityUrls) ? info.activityUrls : []))
        : [];

      routeActivityUrls.forEach((urlData) => {
        if (!Array.isArray(urlData?.polyline) || urlData.polyline.length === 0) return;
        const validPolyline = urlData.polyline.filter(isValidCoordinate);
        if (validPolyline.length === 0) return;

        const polylineIndex = polylines.length;
        const matchingPhotos = routePhotos
          .filter((photo) => photo.activityUrl === urlData.url)
          .map((photo, photoIndex) => ({
            ...photo,
            mapId: BIG_MAP_MAP_ID,
            polylineIndex,
            photoIndex,
          }));

        polylines.push(validPolyline);
        activityInfo.push({
          ...urlData,
          polyline: validPolyline,
          activityName: `${routeName}: ${urlData.activityName || 'Activity'}`,
          photos: matchingPhotos,
        });
        photos.push(...matchingPhotos);
      });
    });

    return { polylines, activityInfo, photos };
  }, [report, reportOrder]);

  // The day's Biggest Sketchball (steepest flagged descent) and its details.
  const biggestSketchball = useMemo(() => {
    if (!report || typeof report !== 'object') return null;
    for (const route of Object.keys(report)) {
      for (const info of report[route]?.activityInfo || []) {
        for (const au of info.activityUrls || []) {
          if (au?.biggestSketchball && Array.isArray(au.polyline) && au.polyline.length) {
            const photos = (report[route]?.photos || []).filter((ph) => ph.activityUrl === au.url);
            return { route, url: au, photos };
          }
        }
      }
    }
    return null;
  }, [report]);

  useEffect(() => {
    setHideBigMap(false);
  }, [report]);

  useEffect(() => {
    if (hideBigMap && selectedRoute === BIG_MAP_ROUTE_KEY) {
      setSelectedRoute(null);
    }
  }, [hideBigMap, selectedRoute]);

  useEffect(() => {
    if (!isMobile || !selectedRoute) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (reportViewRef.current) {
      reportViewRef.current.scrollTop = 0;
    }
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isMobile, selectedRoute]);

  useEffect(() => {
    if (!expandedPhotoSrc) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setExpandedPhotoSrc(null);
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [expandedPhotoSrc]);

  useEffect(() => {
    if (!showFeatureRequest) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setShowFeatureRequest(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showFeatureRequest]);

  // Last-skied data is per place/activity, not per date — refetch only when those change
  useEffect(() => {
    setLastSkiedRoutes(null);
    setLastSkiedError(null);
    setAllRoutesData(null);
    setAllRoutesError(null);
  }, [place, activity]);

  useEffect(() => {
    setRouteFilter('');
  }, [place, activity, date]);

  // Photo firehose: pages of ~100, back as far as the reports go
  useEffect(() => {
    setPhotoWall(null);
    setPhotoRoute(null);
  }, [place, activity]);

  // Open the photo wall scoped to a single route (from the all-routes modal).
  const openRoutePhotos = (routeName) => {
    setPhotoWall(null);
    setPhotoRoute(routeName);
    setShowAllRoutes(false);
    setShowPhotoWall(true);
  };

  // ---- Trip reports (community message board) ----------------------------
  const REPORT_TAGS = ['powder', 'wind', 'crust', 'icy', 'wet', 'corn', 'slab', 'chalk', 'variable', 'tracked-out', 'stable'];
  const [allReports, setAllReports] = useState([]);
  const [reportsLoaded, setReportsLoaded] = useState(false);
  const [reportThreadRoute, setReportThreadRoute] = useState(null); // route whose board is open (per-route)
  const [reportText, setReportText] = useState('');
  const [reportTags, setReportTags] = useState([]);
  const [reportDate, setReportDate] = useState('');
  const [reportPosting, setReportPosting] = useState(false);
  const [reportPostError, setReportPostError] = useState(null);
  // Replies
  const [replyTo, setReplyTo] = useState(null); // top-level report id being replied to
  const [replyText, setReplyText] = useState('');
  const [replyPosting, setReplyPosting] = useState(false);
  // Sidebar badges: per-route { count, latest } + what each route was last seen at.
  const [reportMeta, setReportMeta] = useState({});
  const [reportSeen, setReportSeen] = useState(() => {
    try { return JSON.parse(localStorage.getItem('ss_reports_seen') || '{}'); } catch (e) { return {}; }
  });
  // Inline "add a comment" box shown under each route on the main page.
  const [inlineComment, setInlineComment] = useState({}); // { [route]: text }
  const [inlinePostingRoute, setInlinePostingRoute] = useState(null);
  const [inlineError, setInlineError] = useState({}); // { [route]: message }

  const reportsOpen = showAllRoutes || showReportsFeed || !!reportThreadRoute;

  // Reset the open board whenever the place/activity changes.
  useEffect(() => {
    setAllReports([]);
    setReportsLoaded(false);
    setReportThreadRoute(null);
    setReplyTo(null);
  }, [place, activity]);

  // Full reports (grouped client-side) load only while a board/feed is open.
  useEffect(() => {
    if (!reportsOpen) return;
    let cancelled = false;
    setReportsLoaded(false);
    axios
      .get(`${API_BASE_URL}/api/reports/${encodeURIComponent(place)}/${encodeURIComponent(activity)}?limit=100`)
      .then((res) => { if (!cancelled) { setAllReports(res.data.reports || []); setReportsLoaded(true); } })
      .catch(() => { if (!cancelled) setReportsLoaded(true); });
    return () => { cancelled = true; };
  }, [place, activity, reportsOpen]);

  // Lightweight per-route counts for the sidebar badges — always on.
  useEffect(() => {
    let cancelled = false;
    setReportMeta({});
    axios
      .get(`${API_BASE_URL}/api/reports-counts/${encodeURIComponent(place)}/${encodeURIComponent(activity)}`)
      .then((res) => { if (!cancelled) setReportMeta(res.data.counts || {}); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [place, activity]);

  const reportSeenKey = (route) => `${place}|${activity}|${route}`;
  const markRouteSeen = (route, iso) => {
    setReportSeen((prev) => {
      const next = { ...prev, [reportSeenKey(route)]: iso || new Date().toISOString() };
      try { localStorage.setItem('ss_reports_seen', JSON.stringify(next)); } catch (e) {}
      return next;
    });
  };
  const routeHasUnread = (route) => {
    const m = reportMeta[route];
    if (!m || !m.latest) return false;
    const seen = reportSeen[reportSeenKey(route)];
    return !seen || new Date(m.latest) > new Date(seen);
  };
  // Red count bubble only shows when the latest comment is from today (local day).
  const isLatestToday = (route) => {
    const m = reportMeta[route];
    if (!m || !m.latest) return false;
    return new Date(m.latest).toLocaleDateString('en-CA') === new Date().toLocaleDateString('en-CA');
  };
  // A route's discussion is "fresh" if its latest comment is within 7 days;
  // stale threads are hidden from the UI (same rule as the reports modal).
  const hasRecentDiscussion = (route) => {
    const m = reportMeta[route];
    if (!m || !m.latest) return false;
    return Date.now() - new Date(m.latest).getTime() < 7 * 24 * 60 * 60 * 1000;
  };
  // Bump a route's badge meta after posting so it reflects immediately.
  const bumpReportMeta = (route, createdAt, isTopLevel) => {
    setReportMeta((prev) => {
      const m = prev[route] || { count: 0, latest: null };
      return { ...prev, [route]: { count: m.count + (isTopLevel ? 1 : 0), latest: createdAt } };
    });
    markRouteSeen(route, createdAt); // your own post isn't "new" to you
  };

  // Discussions age out of the UI after a week: keep a thread only if its root or
  // any reply had activity within the last 7 days (data stays in the DB).
  const recentReports = useMemo(() => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const freshRoots = new Set();
    for (const r of allReports) {
      if (new Date(r.createdAt).getTime() >= cutoff) freshRoots.add(r.parentId || r.id);
    }
    return allReports.filter((r) => freshRoots.has(r.parentId || r.id));
  }, [allReports]);

  // Counts shown on route rows = top-level reports only (threads, not replies).
  const reportCountByRoute = useMemo(() => {
    const m = {};
    for (const r of recentReports) if (!r.parentId) m[r.route] = (m[r.route] || 0) + 1;
    return m;
  }, [recentReports]);

  // Replies grouped under their parent, oldest-first (chat order).
  const repliesByParent = useMemo(() => {
    const m = {};
    for (const r of recentReports) {
      if (r.parentId) (m[r.parentId] = m[r.parentId] || []).push(r);
    }
    for (const k of Object.keys(m)) {
      m[k].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    }
    return m;
  }, [recentReports]);

  // Top-level reports (newest-first from the server), optionally scoped to a route.
  const topLevelReports = (route) =>
    recentReports.filter((r) => !r.parentId && (!route || r.route === route));

  const avatarInitials = (name) =>
    (name || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
  const avatarColor = (name) => {
    let h = 0;
    const s = name || '?';
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return `hsl(${h}, 42%, 42%)`;
  };
  const fmtDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const fmtStamp = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  const openReports = (route) => {
    setReportThreadRoute(route);
    setReportText('');
    setReportTags([]);
    setReportPostError(null);
    setReplyTo(null);
    setReportDate(new Date().toLocaleDateString('en-CA')); // YYYY-MM-DD, local day
    markRouteSeen(route, reportMeta[route]?.latest); // opening the board clears its "new" badge
  };

  const toggleReportTag = (t) => {
    setReportTags((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : prev.length < 6 ? [...prev, t] : prev
    );
  };

  const postReport = async (route) => {
    const user = auth.currentUser;
    if (!user) { setReportPostError('Sign in to post a report.'); return; }
    if (!reportText.trim() && reportTags.length === 0) {
      setReportPostError('Add a note or at least one tag.');
      return;
    }
    setReportPosting(true);
    setReportPostError(null);
    try {
      const token = await user.getIdToken();
      const res = await axios.post(
        `${API_BASE_URL}/api/reports`,
        { place, activity, route, text: reportText.trim(), tags: reportTags, date: reportDate || undefined },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setAllReports((prev) => [res.data.report, ...prev]);
      bumpReportMeta(route, res.data.report.createdAt, true);
      setReportText('');
      setReportTags([]);
      trackEvent('trip_report_posted', { place, route });
    } catch (e) {
      setReportPostError(e?.response?.data?.error || 'Could not post — try again.');
    } finally {
      setReportPosting(false);
    }
  };

  // Post a quick comment from the inline box under a route on the main page.
  const postInlineComment = async (route) => {
    const user = auth.currentUser;
    const text = (inlineComment[route] || '').trim();
    if (!user) { setInlineError((p) => ({ ...p, [route]: 'Sign in to add a comment.' })); return; }
    if (!text) { setInlineError((p) => ({ ...p, [route]: 'Write something first.' })); return; }
    setInlinePostingRoute(route);
    setInlineError((p) => ({ ...p, [route]: null }));
    try {
      const token = await user.getIdToken();
      const res = await axios.post(
        `${API_BASE_URL}/api/reports`,
        { place, activity, route, text, tags: [], date: new Date().toLocaleDateString('en-CA') },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setAllReports((prev) => [res.data.report, ...prev]);
      bumpReportMeta(route, res.data.report.createdAt, true);
      setInlineComment((p) => ({ ...p, [route]: '' }));
      trackEvent('trip_report_posted', { place, route, source: 'inline' });
    } catch (e) {
      setInlineError((p) => ({ ...p, [route]: e?.response?.data?.error || 'Could not post — try again.' }));
    } finally {
      setInlinePostingRoute(null);
    }
  };

  const submitReply = async (parent) => {
    const user = auth.currentUser;
    if (!user || !replyText.trim()) return;
    setReplyPosting(true);
    try {
      const token = await user.getIdToken();
      const res = await axios.post(
        `${API_BASE_URL}/api/reports`,
        { place, activity, route: parent.route, text: replyText.trim(), parentId: parent.id },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setAllReports((prev) => [...prev, res.data.report]);
      bumpReportMeta(parent.route, res.data.report.createdAt, false);
      setReplyText('');
      setReplyTo(null);
      trackEvent('trip_report_reply', { place, route: parent.route });
    } catch (e) {
      /* keep the box open on failure so the text isn't lost */
    } finally {
      setReplyPosting(false);
    }
  };

  const deleteReport = async (id) => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const token = await user.getIdToken();
      await axios.delete(`${API_BASE_URL}/api/reports/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      // Drop the report and any replies to it (server cascades; mirror locally).
      setAllReports((prev) => prev.filter((r) => r.id !== id && r.parentId !== id));
    } catch (e) {
      /* leave it; a failed delete just means the row stays */
    }
  };

  // One message card (top-level or reply). showRoute labels it with its route
  // (used in the site-wide feed where threads from many routes are mixed).
  const renderMessage = (r, { isReply = false, showRoute = false } = {}) => (
    <div key={r.id} className={`report-msg${isReply ? ' report-msg-reply' : ''}`}>
      <div className="report-avatar" style={{ background: avatarColor(r.author) }}>
        {avatarInitials(r.author)}
      </div>
      <div className="report-msg-body">
        <div className="report-msg-head">
          <span className="report-author">{r.author || 'Anonymous'}</span>
          <span className="report-date">{isReply ? fmtStamp(r.createdAt) : `skied ${fmtDay(r.date)}`}</span>
          {userUid && r.uid === userUid && (
            <button
              type="button"
              className="report-delete"
              onClick={() => deleteReport(r.id)}
              title="Delete"
              aria-label="Delete your post"
            >
              🗑
            </button>
          )}
        </div>
        {!isReply && showRoute && (
          <button
            type="button"
            className="report-route-chip"
            onClick={() => { setShowReportsFeed(false); openReports(r.route); }}
            title={`Open ${r.route}`}
          >
            {r.route}
          </button>
        )}
        {!isReply && r.tags && r.tags.length > 0 && (
          <div className="report-item-tags">
            {r.tags.map((t) => <span key={t} className="report-item-tag">{t}</span>)}
          </div>
        )}
        {r.text && <p className="report-text">{r.text}</p>}
      </div>
    </div>
  );

  // A thread = one top-level report, its replies, and a reply affordance.
  const renderThread = (top, { showRoute = false } = {}) => {
    const replies = repliesByParent[top.id] || [];
    return (
      <div key={top.id} className="report-thread-group">
        {renderMessage(top, { showRoute })}
        {replies.length > 0 && (
          <div className="report-replies">
            {replies.map((rep) => renderMessage(rep, { isReply: true }))}
          </div>
        )}
        {userUid && (
          replyTo === top.id ? (
            <div className="report-reply-box">
              <textarea
                className="report-textarea report-reply-textarea"
                placeholder="Reply…"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                maxLength={1000}
                autoFocus
              />
              <div className="report-reply-actions">
                <button type="button" className="report-reply-cancel" onClick={() => { setReplyTo(null); setReplyText(''); }}>
                  Cancel
                </button>
                <button type="button" className="report-post-btn report-reply-send" onClick={() => submitReply(top)} disabled={replyPosting}>
                  {replyPosting ? '…' : 'Reply'}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="report-reply-btn" onClick={() => { setReplyTo(top.id); setReplyText(''); }}>
              ↩ Reply
            </button>
          )
        )}
      </div>
    );
  };

  // Compact "add a comment" box shown at the bottom of each route on the main page.
  const renderInlineCommentBox = (route) => {
    const count = reportMeta[route]?.count || 0;
    const posting = inlinePostingRoute === route;
    return (
      <div className="route-comment-box">
        <div className="route-comment-head">
          <span className="route-comment-title">💬 Add a comment</span>
          {count > 0 && hasRecentDiscussion(route) && (
            <button type="button" className="route-comment-viewall" onClick={() => openReports(route)}>
              {count} {count === 1 ? 'comment' : 'comments'} · view all
            </button>
          )}
        </div>
        <textarea
          className="route-comment-input"
          placeholder={`How were conditions on ${route}?`}
          value={inlineComment[route] || ''}
          onChange={(e) => setInlineComment((p) => ({ ...p, [route]: e.target.value }))}
          maxLength={1000}
          rows={2}
        />
        <div className="route-comment-foot">
          {inlineError[route] && <span className="report-error">{inlineError[route]}</span>}
          <button
            type="button"
            className="report-post-btn route-comment-post"
            onClick={() => postInlineComment(route)}
            disabled={posting || !(inlineComment[route] || '').trim()}
          >
            {posting ? 'Posting…' : 'Post comment'}
          </button>
        </div>
      </div>
    );
  };

  const fetchPhotoPage = (before) => {
    setPhotoWallLoading(true);
    axios
      .get(
        `${API_BASE_URL}/api/photos/${encodeURIComponent(place)}/${encodeURIComponent(activity)}` +
          '?' +
          [
            before ? `before=${before}` : '',
            photoRoute ? `route=${encodeURIComponent(photoRoute)}` : '',
          ].filter(Boolean).join('&')
      )
      .then((res) => {
        const incoming = Array.isArray(res.data?.photos) ? res.data.photos : [];
        setPhotoWall((prev) => {
          const existing = new Set((prev?.photos || []).map((p) => p.photo));
          return {
            photos: [...(prev?.photos || []), ...incoming.filter((p) => !existing.has(p.photo))],
            nextBefore: res.data?.nextBefore || null,
          };
        });
      })
      .catch(() => {
        setPhotoWall((prev) => prev || { photos: [], nextBefore: null });
      })
      .finally(() => setPhotoWallLoading(false));
  };

  useEffect(() => {
    if (!showPhotoWall) return;
    trackEvent('open_photo_wall', { place, activity });
    if (!photoWall) fetchPhotoPage();
    // eslint-disable-next-line
  }, [showPhotoWall]);

  // Friendly labels for the admin feature-usage table
  const EVENT_LABELS = {
    view_report: 'Report viewed (main page)',
    select_route: 'Opened a route',
    select_mega_map: 'Opened Mega Map',
    open_all_routes: 'All routes menu',
    open_last_skied: 'When was it last skied',
    open_photo_wall: 'All photos',
    show_heatmap: '1-week heatmap',
    click_strava_activity: 'Clicked through to Strava',
    select_last_skied_route: 'Jumped via last-skied',
    select_all_routes_date: 'Jumped via all-routes grid',
    select_place: 'Changed place',
    select_activity: 'Changed activity',
    select_date: 'Changed date',
    open_how_it_works: 'Opened "How does it work"',
    open_how_to_help: 'Opened "How can I help"',
    open_rate_limit_info: 'Opened rate-limit info',
    open_feature_request: 'Opened feature request',
    open_who_created: 'Opened "Who created this site"',
    open_opt_out: 'Opened opt-out',
    submit_opt_out: 'Submitted opt-out request',
    submit_feature_request: 'Submitted feature request',
    route_sound: 'Route sound played',
    route_fart: 'Route sound played (legacy)',
    star_route: 'Starred a route',
    unstar_route: 'Unstarred a route',
    route_sound_played: 'Route sound played',
  };

  // Admin dashboard (owner emails only)
  const ADMIN_EMAILS = ['wyattsullivan02@gmail.com', 'wyatt.sullivan@synopticdata.com'];
  const isAdmin = ADMIN_EMAILS.includes(String(submitterEmail || '').toLowerCase());

  // Auto-load with the remembered key so the modal doesn't re-prompt every visit
  useEffect(() => {
    if (showAdmin && isAdmin && adminKey && !adminStats && !adminError) {
      loadAdminStats(adminKey);
    }
  }, [showAdmin]);

  // Existing segment catalog for the admin add-segment form
  useEffect(() => {
    if (!showAdmin || !isAdmin || !adminStats || !adminKey) return;
    let cancelled = false;
    setSegCatalog(null);
    axios
      .get(
        `${API_BASE_URL}/api/admin/segments?key=${encodeURIComponent(adminKey)}&place=${encodeURIComponent(segForm.place)}&activity=${encodeURIComponent(segForm.activity)}`
      )
      .then((res) => {
        if (!cancelled) setSegCatalog(res.data?.routes || {});
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line
  }, [showAdmin, adminStats, segForm.place, segForm.activity]);

  // Stable color per route name (for the segment map markers + legend)
  const routeColor = (name) => {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return `hsl(${h}, 75%, 55%)`;
  };

  const segPollRef = useRef(null);
  const loadSegMap = () => {
    setSegMapLoading(true);
    axios
      .get(`${API_BASE_URL}/api/admin/segment-map/${encodeURIComponent(segForm.place)}/${encodeURIComponent(segForm.activity)}?key=${encodeURIComponent(adminKey)}`)
      .then((res) => {
        setSegMap(res.data);
        // Keep fetching until none pending — unless Strava rate-limited us, in
        // which case stop and let the user retry later.
        if (res.data.pending > 0 && !res.data.rateLimited) {
          segPollRef.current = setTimeout(loadSegMap, 1500);
        }
      })
      .catch((e) => setSegStatus(`Map failed: ${e.response?.data?.error || e.message}`))
      .finally(() => setSegMapLoading(false));
  };

  // Auto-load the segment map when admin opens / place/activity changes
  useEffect(() => {
    if (!showAdmin || !isAdmin || !adminStats || !adminKey) return undefined;
    // Tear down the old map so a fresh one builds for the new (remounted)
    // container — otherwise the old instance is orphaned and the canvas is blank.
    if (segMapRef.current) { segMapRef.current.remove(); segMapRef.current = null; }
    if (segPollRef.current) clearTimeout(segPollRef.current);
    setSegMap(null);
    loadSegMap();
    return () => { if (segPollRef.current) clearTimeout(segPollRef.current); };
    // eslint-disable-next-line
  }, [showAdmin, adminStats, segForm.place, segForm.activity]);

  // Render the tracked segments onto a Mapbox map once data + container exist
  const segDataRef = useRef({ type: 'FeatureCollection', features: [] });
  const segFittedRef = useRef(false);
  useEffect(() => {
    const segs = segMap?.segments || [];
    if (!segMapContainer.current || segs.length === 0) return;
    const features = segs.map((s) => ({
      type: 'Feature',
      properties: { route: s.route, id: s.id, color: routeColor(s.route) },
      geometry: { type: 'LineString', coordinates: s.polyline.map((p) => [p[1], p[0]]) },
    }));
    const data = { type: 'FeatureCollection', features };
    segDataRef.current = data;

    // Build the map once; afterwards just push new data to the source (no rebuild)
    if (segMapRef.current) {
      const src = segMapRef.current.getSource('segs');
      if (src) src.setData(data);
      return;
    }
    const bounds = new mapboxgl.LngLatBounds();
    features.forEach((f) => f.geometry.coordinates.forEach((c) => bounds.extend(c)));
    const map = new mapboxgl.Map({
      container: segMapContainer.current,
      style: 'mapbox://styles/mapbox/satellite-streets-v12',
      bounds,
      fitBoundsOptions: { padding: 40 },
    });
    segMapRef.current = map;
    map.on('load', () => {
      map.addSource('segs', { type: 'geojson', data: segDataRef.current });
      map.addLayer({
        id: 'segs',
        type: 'line',
        source: 'segs',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 3.5, 'line-opacity': 0.9 },
      });
      // The modal lays out after the map is created, so its canvas can init at
      // 0×0 (blank). Resize once things have settled, then refit to the data.
      const refit = () => {
        if (!segMapRef.current) return;
        segMapRef.current.resize();
        const b = new mapboxgl.LngLatBounds();
        (segDataRef.current.features || []).forEach((f) => f.geometry.coordinates.forEach((c) => b.extend(c)));
        if (!b.isEmpty()) segMapRef.current.fitBounds(b, { padding: 40, animate: false });
      };
      setTimeout(refit, 150);
      setTimeout(refit, 600);
      map.on('click', 'segs', (e) => {
        const p = e.features[0].properties;
        new mapboxgl.Popup({ closeButton: false })
          .setLngLat(e.lngLat)
          .setHTML(`<div style="color:#fff;font-size:13px;line-height:1.3"><b>${p.route}</b><br/>segment ${p.id}</div>`)
          .addTo(map);
      });
      map.on('mouseenter', 'segs', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'segs', () => { map.getCanvas().style.cursor = ''; });
    });
    // eslint-disable-next-line
  }, [segMap]);

  // Tear the segment map down only when the admin modal closes
  useEffect(() => {
    if (showAdmin) return undefined;
    if (segMapRef.current) { segMapRef.current.remove(); segMapRef.current = null; }
    return undefined;
  }, [showAdmin]);

  const loadSegAudit = () => {
    setSegAuditLoading(true);
    axios
      .get(`${API_BASE_URL}/api/admin/segment-audit/${encodeURIComponent(segForm.place)}/${encodeURIComponent(segForm.activity)}?key=${encodeURIComponent(adminKey)}`)
      .then((res) => {
        setSegAudit(res.data);
        if (res.data.pending > 0 && !res.data.rateLimited) {
          segAuditPollRef.current = setTimeout(loadSegAudit, 1500);
        }
      })
      .catch((e) => setSegStatus(`Audit failed: ${e.response?.data?.error || e.message}`))
      .finally(() => setSegAuditLoading(false));
  };
  useEffect(() => () => { if (segAuditPollRef.current) clearTimeout(segAuditPollRef.current); }, []);

  const removeDeadSegments = () => {
    const ids = segAudit?.deadIds || [];
    if (ids.length === 0) return;
    if (!window.confirm(`Remove ${ids.length} dead segment(s) from the catalog?`)) return;
    axios
      .post(`${API_BASE_URL}/api/admin/remove-segments`, { key: adminKey, place: segForm.place, activity: segForm.activity, ids })
      .then((res) => {
        setSegStatus(`Removed ${res.data.removed} dead segment id(s).`);
        setSegAudit((a) => a && { ...a, rows: a.rows.filter((r) => !r.dead), deadIds: [], segmentCount: a.segmentCount - res.data.removed });
      })
      .catch((e) => setSegStatus(`Remove failed: ${e.response?.data?.error || e.message}`));
  };

  const submitAddSegment = () => {
    setSegStatus('Adding…');
    axios
      .post(`${API_BASE_URL}/api/admin/add-segment`, {
        key: adminKey,
        place: segForm.place,
        activity: segForm.activity,
        route: segForm.route,
        segmentId: segForm.segmentId,
      })
      .then((res) => {
        const d = res.data;
        setSegStatus(
          d.message === 'segment already on route'
            ? `Already on ${d.route} (${d.segments.length} segments).`
            : `Added to ${d.route}${d.newRoute ? ' (new route!)' : ''} — now ${d.segments.length} segment${d.segments.length === 1 ? '' : 's'}. Scraped on the next run.`
        );
        setSegForm((f) => ({ ...f, segmentId: '' }));
        setSegCatalog((c) => ({ ...(c || {}), [d.route]: d.segments }));
      })
      .catch((e) => setSegStatus(`Failed: ${e.response?.data?.error || e.message}`));
  };

  const loadAdminStats = (rawKey) => {
    const key = String(rawKey || '').trim();
    if (!key) return;
    setAdminKey(key);
    localStorage.setItem('ss_admin_key', key); // remember immediately, not only on success
    setAdminError(null);
    setAdminStats(null);
    axios
      .get(`${API_BASE_URL}/api/admin/stats?key=${encodeURIComponent(key)}`)
      .then((res) => {
        setAdminStats(res.data);
      })
      .catch((err) => {
        setAdminError(err.response?.status === 403 ? 'Wrong admin key.' : 'Could not load stats.');
      });
    // All users from Firestore, sorted by usage client-side (an orderBy query
    // would silently drop users with no counter fields yet)
    import('firebase/firestore').then(({ collection, getDocs }) => {
      getDocs(collection(db, 'users'))
        .then((snap) => {
          const users = snap.docs
            .map((d) => {
              const u = d.data();
              const last = u.lastActive?.toDate?.() || u.lastLogin?.toDate?.() || null;
              return {
                email: u.email || d.id,
                totalEvents: u.totalEvents || 0,
                sessionCount: u.sessionCount || 0,
                lastSeen: last ? last.toISOString().slice(0, 10) : '—',
              };
            })
            .sort((a, b) => b.totalEvents - a.totalEvents || b.sessionCount - a.sessionCount);
          setAdminTopUsers(users);

          // Sum per-user eventCounts maps into site-wide feature usage
          const totals = {};
          snap.docs.forEach((d) => {
            const ec = d.data().eventCounts || {};
            for (const [name, n] of Object.entries(ec)) {
              totals[name] = (totals[name] || 0) + (Number(n) || 0);
            }
          });
          setAdminFeatureUsage(
            Object.entries(totals)
              .map(([event, count]) => ({ event, count }))
              .sort((a, b) => b.count - a.count)
          );
        })
        .catch(() => setAdminTopUsers(null));
    });
  };

  // Week-of-tracks for the mega map heat toggle, fetched lazily and cached
  const heatTracksCacheRef = useRef({});
  const getHeatTracks = async () => {
    const key = `${place}|${activity}`;
    if (!heatTracksCacheRef.current[key]) {
      trackEvent('show_heatmap', { place, activity });
      const res = await axios.get(
        `${API_BASE_URL}/api/route-tracks/${encodeURIComponent(place)}/${encodeURIComponent(activity)}?days=7`
      );
      heatTracksCacheRef.current[key] = Array.isArray(res.data?.tracks) ? res.data.tracks : [];
    }
    return heatTracksCacheRef.current[key];
  };

  // Starred routes live on the user's Firestore doc so they follow them
  // across devices. One flat list of route names across places.
  useEffect(() => {
    if (!userUid) return undefined;
    let cancelled = false;
    // Stars live in their own doc (users/{uid}/prefs/stars): the analytics
    // counter writes race page load, and Firestore's pending-write overlay
    // made the shared user doc read back without the stars field.
    getDoc(doc(db, 'users', userUid, 'prefs', 'stars'))
      .then((snap) => {
        const stars = snap.exists() ? snap.data().routes : null;
        console.info('[Stars] loaded for', userUid, '→', Array.isArray(stars) ? stars : '(none saved)');
        if (!cancelled && Array.isArray(stars)) setStarredRoutes(stars);
      })
      .catch((e) => console.warn('[Stars] load failed:', e?.code || e?.message || e));
    return () => {
      cancelled = true;
    };
  }, [userUid]);

  const toggleStar = (routeName) => {
    const wasStarred = starredRoutes.includes(routeName);
    const next = wasStarred
      ? starredRoutes.filter((r) => r !== routeName)
      : [...starredRoutes, routeName];
    setStarredRoutes(next);
    trackEvent(wasStarred ? 'unstar_route' : 'star_route', { place, activity, route: routeName });
    if (userUid) {
      setDoc(doc(db, 'users', userUid, 'prefs', 'stars'), { routes: next })
        .then(() => console.info('[Stars] saved', next.length, 'stars for', userUid))
        .catch((e) => console.warn('[Stars] save failed:', e?.code || e?.message || e));
    } else {
      console.warn('[Stars] not signed in — star not saved');
    }
  };

  const isStarred = (routeName) => starredRoutes.includes(routeName);

  // FLIP: when the navbar list reorders (starring), rows glide to their new
  // spot instead of jumping — measure old vs new positions and animate the delta.
  const navItemRefs = useRef({});
  const modalItemRefs = useRef({});
  const prevNavRectsRef = useRef({});
  const lastStarsKeyRef = useRef('');

  useLayoutEffect(() => {
    const starsKey = starredRoutes.join('|');
    // Only glide on star changes — scrolling or new report data would
    // otherwise produce spurious position deltas.
    const shouldAnimate = lastStarsKeyRef.current !== starsKey;
    lastStarsKeyRef.current = starsKey;

    const prev = prevNavRectsRef.current;
    const next = {};
    const measure = (prefix, map) => {
      for (const [name, el] of Object.entries(map)) {
        if (!el || !el.isConnected) continue;
        const key = prefix + name;
        const rect = el.getBoundingClientRect();
        next[key] = rect.top;
        const oldTop = prev[key];
        if (oldTop != null && shouldAnimate) {
          const dy = oldTop - rect.top;
          if (Math.abs(dy) > 2 && el.animate) {
            el.animate(
              [{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
              { duration: 380, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }
            );
          }
        }
      }
    };
    measure('nav:', navItemRefs.current);
    measure('sec:', routeRefs.current);
    measure('modal:', modalItemRefs.current);
    prevNavRectsRef.current = next;
  });

  // Starred routes float to the top; relative order within each group unchanged
  const displayOrder = useMemo(
    () => [
      ...reportOrder.filter((r) => starredRoutes.includes(r)),
      ...reportOrder.filter((r) => !starredRoutes.includes(r)),
    ],
    [reportOrder, starredRoutes]
  );

  // Per-route snow (Open-Meteo via backend). Used in the route panels and the
  // all-routes modal; failures just leave the snow lines off.
  useEffect(() => {
    let cancelled = false;
    setRouteSnow(null);
    setConditionsTrend(null);
    axios
      .get(`${API_BASE_URL}/api/route-snow/${encodeURIComponent(place)}/${encodeURIComponent(activity)}`)
      .then((res) => {
        if (!cancelled && res.data?.routes) setRouteSnow(res.data.routes);
      })
      .catch(() => {});
    axios
      .get(`${API_BASE_URL}/api/conditions-history/${encodeURIComponent(place)}/${encodeURIComponent(activity)}`)
      .then((res) => {
        if (!cancelled && res.data?.routes) setConditionsTrend(res.data.routes);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [place, activity]);

  const cmToIn = (cm) => Math.round((cm / 2.54) * 10) / 10;

  const renderSnowLine = (routeName) => {
    const snow = routeSnow?.[routeName];
    if (!snow) return null;
    // All snow chips hidden for now — data still flows from the backend;
    // restore by rebuilding the chip markup here (snow has past7Cm, next3Cm,
    // elevation, snotel).
    return null;
  };

  // The open button lives in App (under the date picker); fetch when the modal opens
  useEffect(() => {
    if (!showLastSkied) return undefined;
    trackEvent('open_last_skied', { place, activity });
    if (lastSkiedRoutes) return undefined;
    let cancelled = false;
    (async () => {
      setLastSkiedLoading(true);
      setLastSkiedError(null);
      try {
        const res = await axios.get(
          `${API_BASE_URL}/api/last-skied/${encodeURIComponent(place)}/${encodeURIComponent(activity)}`
        );
        if (!cancelled) setLastSkiedRoutes(Array.isArray(res.data?.routes) ? res.data.routes : []);
      } catch (err) {
        if (!cancelled) setLastSkiedError('Could not load last-skied data. Try again later.');
      } finally {
        if (!cancelled) setLastSkiedLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showLastSkied]);

  useEffect(() => {
    if (!showAllRoutes) return undefined;
    setRouteSearch(''); // fresh search box each open
    trackEvent('open_all_routes', { place, activity });
    if (allRoutesData) return undefined;
    let cancelled = false;
    (async () => {
      setAllRoutesLoading(true);
      setAllRoutesError(null);
      try {
        const res = await axios.get(
          `${API_BASE_URL}/api/route-history/${encodeURIComponent(place)}/${encodeURIComponent(activity)}?days=90`
        );
        if (!cancelled) setAllRoutesData(Array.isArray(res.data?.routes) ? res.data.routes : []);
      } catch (err) {
        if (!cancelled) setAllRoutesError('Could not load route history. Try again later.');
      } finally {
        if (!cancelled) setAllRoutesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showAllRoutes]);

  // Route clicked in the last-skied menu, to navigate to once that date's report loads
  const pendingRouteRef = useRef(null);

  // Easter egg: certain routes toot when hovered. Real recordings, preloaded
  // and decoded into Web Audio buffers at mount so hover playback is instant
  // (a fresh Audio element per play had fetch/decode lag).
  // Recordings (and mp3 encoding itself) carry leading silence that reads as
  // hover lag — find where the sound actually starts so playback can skip it.
  const firstAudibleOffset = (buffer) => {
    const threshold = 0.02;
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      if (Math.abs(data[i]) > threshold) {
        return Math.max(0, i / buffer.sampleRate - 0.005);
      }
    }
    return 0;
  };

  useEffect(() => {
    let cancelled = false;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return undefined;
      const ctx = audioCtxRef.current || (audioCtxRef.current = new AudioCtx());

      const loadSound = (src, store) => {
        fetch(src)
          .then((res) => res.arrayBuffer())
          .then((data) => ctx.decodeAudioData(data))
          .then((buffer) => {
            if (!cancelled) store({ buffer, offset: firstAudibleOffset(buffer) });
          })
          .catch(() => {});
      };
      ROUTE_CLIPS.forEach((clip) =>
        loadSound(clip.src, (sound) => { routeClipBuffersRef.current[clip.key] = sound; })
      );

      // resume() is async; doing it lazily inside playFart delays the first
      // toot. Resume on the first interaction instead, while nothing is listening.
      const resumeCtx = () => {
        if (ctx.state === 'suspended') ctx.resume();
        window.removeEventListener('pointerdown', resumeCtx);
        window.removeEventListener('keydown', resumeCtx);
      };
      window.addEventListener('pointerdown', resumeCtx);
      window.addEventListener('keydown', resumeCtx);
      return () => {
        cancelled = true;
        window.removeEventListener('pointerdown', resumeCtx);
        window.removeEventListener('keydown', resumeCtx);
      };
    } catch {
      // never let the easter egg break anything
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const playSound = (sound) => {
    const now = Date.now();
    if (now - lastSoundAtRef.current < 120) return; // only de-dupe double-fired events
    lastSoundAtRef.current = now;
    try {
      const ctx = audioCtxRef.current;
      if (!ctx || !sound) return;
      if (ctx.state === 'suspended') ctx.resume();
      const source = ctx.createBufferSource();
      source.buffer = sound.buffer;
      const gain = ctx.createGain();
      gain.gain.value = 0.8;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0, sound.offset);
    } catch {
      // never let the easter egg break anything
    }
  };

  const handleRouteHover = (routeName) => {
    if (!ROUTE_SOUNDS_ENABLED) return;
    const name = String(routeName).toLowerCase();
    const clip = ROUTE_CLIPS.find((c) => c.match(name));
    if (clip) {
      trackEvent('route_sound', { place, activity, route: routeName, sound: clip.key });
      playSound(routeClipBuffersRef.current[clip.key]);
    }
  };

  // Deliberate navigation to a route (navbar or last-skied menu) opens its map by default
  const openMapForRoute = (routeName) => {
    setShowMap((prevState) => (prevState[routeName] ? prevState : { ...prevState, [routeName]: true }));
  };

  const navigateToRoute = (routeName) => {
    openMapForRoute(routeName);
    if (isMobile) {
      setSelectedRoute(routeName);
    } else {
      // Refs attach during render; scroll after paint
      requestAnimationFrame(() => {
        routeRefs.current[routeName]?.scrollIntoView({ behavior: 'smooth' });
      });
    }
  };

  // Conditions trend graph: adjectives scored 1 (sketchy) to 5 (powder) and
  // drawn as colored bars, oldest → newest. Checked worst-first so e.g.
  // "breakable crust over powder" scores as crust, not powder.
  const CONDITION_SCORES = [
    [1, /sketchy|terrible|danger|horrible|bony|rocks|avalanch/i],
    [2, /crust|breakable|icy|\bice\b|scratch|tracked out|sticky|heavy|shark|thin|wind/i],
    [5, /powder|blower|pristine|excellent|epic|deep|butter/i],
    [4, /soft|good|fresh|smooth|settled|cream|support|corn/i],
  ];
  const TREND_COLORS = { 1: '#e05252', 2: '#e08952', 3: '#e0c152', 4: '#a3d06a', 5: '#5ee06a' };
  const analyzeConditions = (entry) => {
    // Reports now carry a GPT-rated 1–5 score; the keyword regexes below are
    // only a fallback for history scraped before scores existed.
    if (Number.isInteger(entry.score) && entry.score >= 1 && entry.score <= 5) {
      return { score: entry.score, word: null };
    }
    const text = `${entry.adjective || ''} ${entry.adjective ? '' : entry.conditions || ''}`;
    for (const [score, pattern] of CONDITION_SCORES) {
      const m = text.match(pattern);
      if (m) {
        const word = m[0].replace(/^\W+|\W+$/g, '');
        return { score, word: word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : null };
      }
    }
    return { score: 3, word: null };
  };

  const renderConditionsTrend = (routeName) => {
    // Walk back from the newest entry and stop at the first gap of more than
    // 3 days — an old stale stretch isn't part of the current trend.
    const withConditions = (conditionsTrend?.[routeName] || []).filter(
      (e) => e.adjective || e.conditions
    );
    const run = [];
    for (const e of withConditions) {
      if (run.length > 0) {
        const gapDays =
          (new Date(run[run.length - 1].date) - new Date(e.date)) / 86400000;
        if (gapDays > 3) break;
      }
      run.push(e);
    }
    const entries = run.slice(0, 8).reverse(); // oldest → newest
    if (entries.length < 2) return null; // a single point isn't a trend
    const STEP = 72;
    const PAD = 36;
    const width = (entries.length - 1) * STEP + PAD * 2;
    const yFor = (score) => 52 - (score - 1) * 9; // 1→52 … 5→16
    const points = entries.map((e, i) => {
      const { score, word } = analyzeConditions(e);
      return {
        e,
        score,
        text: e.adjective || word, // keyword fallback so no dot goes unlabeled
        x: PAD + i * STEP,
        label: String(e.date).slice(5, 10).replace('-', '/'),
      };
    });
    return (
      <div className="conditions-trend">
        <div className="conditions-trend-label">conditions trend</div>
        <svg className="trend-graph" width={width} height={84} role="img" aria-label="Conditions trend">
          <line x1={PAD - 16} y1={62} x2={width - PAD + 16} y2={62} className="trend-axis" />
          {points.length > 1 && (
            <polyline
              className="trend-line"
              fill="none"
              points={points.map((p) => `${p.x},${yFor(p.score)}`).join(' ')}
            />
          )}
          {points.map((p) => (
            <g
              key={String(p.e.date)}
              className="trend-point"
              onClick={() => handleRouteDateClick(routeName, p.e.date)}
            >
              <title>
                {`${p.label}${p.e.adjective ? ` — ${p.e.adjective}` : ''}${p.e.conditions ? `\n${p.e.conditions}` : ''}\nClick to open this day`}
              </title>
              <circle cx={p.x} cy={yFor(p.score)} r={10} fill="transparent" />
              <circle cx={p.x} cy={yFor(p.score)} r={5} fill={TREND_COLORS[p.score]} className="trend-dot" />
              {p.text && (
                <text x={p.x} y={yFor(p.score) - 9} textAnchor="middle" className="trend-adjective">
                  {p.text.length > 10 ? `${p.text.slice(0, 9)}…` : p.text}
                </text>
              )}
              <text x={p.x} y={76} textAnchor="middle" className="trend-date">
                {p.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  };

  const handleLastSkiedRouteClick = (routeEntry) => {
    if (!onSelectDate) return;
    const dateStr = lastSkiedDateStr(routeEntry.lastSkied);
    trackEvent('select_last_skied_route', { place, activity, route: routeEntry.route, date: dateStr });
    setShowLastSkied(false);
    if (dateStr === date) {
      // Same date: no refetch will happen, navigate right away
      navigateToRoute(routeEntry.route);
    } else {
      pendingRouteRef.current = routeEntry.route;
      onSelectDate(dateStr);
    }
  };

  // GitHub-style hit grid for the all-routes modal (orange intensity ramp)
  const hitColor = (h) =>
    h >= 10 ? '#f16f0b' : h >= 6 ? '#c7660c' : h >= 3 ? '#8f4e0e' : h >= 1 ? '#5a3310' : 'rgba(255,255,255,0.07)';

  const renderHitGrid = (entry) => {
    const hitsByDay = {};
    for (const d of entry.dates) hitsByDay[lastSkiedDateStr(d.date)] = d.numHits || 0;

    // Size the grid to this route's actual history (whole weeks, 4–13 of
    // them) — a fixed 90 days is mostly empty early season.
    const dayKeys = Object.keys(hitsByDay).sort();
    let span = 28;
    if (dayKeys[0]) {
      const diff = Math.ceil((Date.now() - new Date(`${dayKeys[0]}T12:00:00`).getTime()) / 86400000) + 1;
      span = Math.min(90, Math.max(28, Math.ceil(diff / 7) * 7));
    }

    // GitHub-style alignment: start on the Sunday on/before the window start,
    // so columns are real calendar weeks and rows are weekdays.
    const start = new Date();
    start.setDate(start.getDate() - (span - 1));
    start.setDate(start.getDate() - start.getDay());

    const days = [];
    const today = new Date();
    for (let dt = new Date(start); dt <= today; dt.setDate(dt.getDate() + 1)) {
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const label = dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      days.push({ key, label, hits: hitsByDay[key] || 0 });
    }
    return (
      <div className="hit-grid-wrap">
        <div className="hit-grid-daylabels" aria-hidden="true">
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((l, i) => <span key={i}>{l}</span>)}
        </div>
        <div className="hit-grid" aria-label={`Skier activity since ${days[0]?.label}`}>
          {days.map((d) => (
            <span
              key={d.key}
              className={`hit-cell${d.hits > 0 ? ' hit-cell-active' : ''}`}
              data-tip={`${d.label} — ${d.hits} skier${d.hits === 1 ? '' : 's'}`}
              style={{ background: hitColor(d.hits) }}
              onClick={d.hits > 0 ? () => handleRouteDateClick(entry.route, d.key) : undefined}
            />
          ))}
        </div>
      </div>
    );
  };

  const handleRouteDateClick = (routeName, rawDate) => {
    if (!onSelectDate) return;
    const dateStr = lastSkiedDateStr(rawDate);
    trackEvent('select_all_routes_date', { place, activity, route: routeName, date: dateStr });
    setShowAllRoutes(false);
    if (dateStr === date) {
      navigateToRoute(routeName);
    } else {
      pendingRouteRef.current = routeName;
      onSelectDate(dateStr);
    }
  };

  useEffect(() => {
    const routeName = pendingRouteRef.current;
    if (!routeName || !report) return;
    pendingRouteRef.current = null;
    if (reportOrder.includes(routeName)) {
      navigateToRoute(routeName);
    }
  }, [report, reportOrder]);

  useEffect(() => {
    if (!date) return;

    const fetchReport = async () => {
      setExpandedPhotoSrc(null);
      setLoading(true);
      setError(null);
      try {
        const response = await axios.get(`${API_BASE_URL}/api/report/${place}/${activity}?date=${date}`);
        if (response.data === 'No activities yet today.') {
          setReport({});
          setReportOrder([]);
          setDisplayImagesState({});
          setError(null);
          return;
        }

        // API returns { report: { _id, date, reportNumber, place, activity }, data: { [routeName]: RoutePayload } }
        const body = response.data;
        console.log('[Report] Payload from backend:', body);
        const reportMeta = body?.report ?? null;
        const routePayload = body?.data != null && typeof body.data === 'object' ? body.data : body;

        let processedReport = { ...routePayload };
        Object.keys(processedReport).forEach((route) => {
          const routeData = processedReport[route];
          if (!routeData || typeof routeData !== 'object') {
            processedReport[route] = { activityInfo: [], photos: [] };
            return;
          }

          const activityInfo = Array.isArray(routeData.activityInfo) ? routeData.activityInfo : [];
          const photos = Array.isArray(routeData.photos) ? routeData.photos : [];
          let polylineIndex = 0;

          activityInfo.forEach((act, activityIndex) => {
            const activityUrls = Array.isArray(act?.activityUrls) ? act.activityUrls : [];
            activityUrls.forEach((activityUrl) => {
              activityUrl.polylineIndex = polylineIndex;
              polylineIndex++;

              const filteredPhotos = photos.filter((photo) => photo.activityUrl === activityUrl.url);
              activityUrl.photos = filteredPhotos.map((photo, photoIndex) => ({
                ...photo,
                mapId: route,
                polylineIndex,
                photoIndex,
                activityIndex,
              }));

              activityUrl.photos.forEach((photo) => {
                photo.polylineIndex = activityUrl.polylineIndex;
              });
            });
            polylineIndex++;
          });

          photos.forEach((photo) => {
            const matchingActivityUrl = activityInfo
              .flatMap((info) => (Array.isArray(info?.activityUrls) ? info.activityUrls : []))
              .find((url) => url.url === photo.activityUrl);
            if (matchingActivityUrl) {
              photo.polylineIndex = matchingActivityUrl.polylineIndex;
            }
          });

          processedReport[route].activityInfo = activityInfo
            .filter((info) => info != null && typeof info === 'object')
            .map((info) => ({
              ...info,
              activityUrls: Array.isArray(info.activityUrls) ? info.activityUrls : [],
            }));
          processedReport[route].photos = photos;
        });

        const routesWithPhotoCounts = Object.keys(processedReport).map((route) => {
          const ph = processedReport[route]?.photos;
          const totalPhotos = Array.isArray(ph) ? ph.length : 0;
          return { route, totalPhotos };
        });

        const ROUTE_10420 = '10420';
        routesWithPhotoCounts.sort((a, b) => {
          // Move 10420 to the bottom (API may return route as number or string)
          if (String(a.route) === ROUTE_10420) return 1;
          if (String(b.route) === ROUTE_10420) return -1;
          // Sort by photo count: most photos first, then least
          const aPhotos = a.totalPhotos ?? 0;
          const bPhotos = b.totalPhotos ?? 0;
          return bPhotos - aPhotos;
        });

        const sortedProcessedReport = {};
        const order = [];
        routesWithPhotoCounts.forEach((item) => {
          sortedProcessedReport[item.route] = processedReport[item.route];
          order.push(item.route);
        });

        setReport(sortedProcessedReport);
        setReportOrder(order);
        trackEvent('view_report', { place, activity, date, route_count: order.length });

        const initialDisplayImagesState = {};
        Object.keys(processedReport).forEach((route) => {
          initialDisplayImagesState[route] = true;
        });

        setDisplayImagesState(initialDisplayImagesState);
      } catch (err) {
        console.log(err)
        if (date === new Date().toISOString().split('T')[0]) {
          setReport(null);
          setReportOrder([]);
          setError('No activities yet today, check back later!');
        } else if (err.response && err.response.data && err.response.data.error === 'NoReportFound') {
          setReport({});
          setReportOrder([]);
          setError(null);
        } else {
          setError('An error occurred while fetching the report: ' + err.message);
        }
      } finally {
        setLoading(false);
      }
    };

    fetchReport();
  }, [activity, place, date, setLoading]);

  const openFeatureRequestModal = () => {
    setFeatureRequestText('');
    setFeatureRequestError(null);
    setFeatureRequestSent(false);
    setShowFeatureRequest(true);
  };

  const sendFeatureRequest = async () => {
    const text = featureRequestText.trim();
    if (!text) return;
    setFeatureRequestSending(true);
    setFeatureRequestError(null);
    try {
      const endpoint = `https://formsubmit.co/ajax/${encodeURIComponent(FEATURE_REQUEST_TO)}`;
      const message = [
        text,
        '',
        '---',
        `Place: ${place}`,
        `Activity: ${activity}`,
        `Date: ${date}`,
        submitterEmail ? `Account: ${submitterEmail}` : 'Account: (no email on file)',
      ].join('\n');
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          _subject: 'Routes app — feature request',
          _captcha: 'false',
          ...(submitterEmail ? { _replyto: submitterEmail } : {}),
          message,
        }),
      });
      let data = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }
      if (!res.ok) {
        throw new Error(
          typeof data.message === 'string' ? data.message : `Could not send (${res.status})`
        );
      }
      if (data.error) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Form submit rejected the request');
      }
      trackEvent('submit_feature_request', { place, activity, date });
      setFeatureRequestSent(true);
      setFeatureRequestText('');
    } catch (err) {
      setFeatureRequestError(
        err?.message ||
          'Could not send from the browser. Use the link below to email your idea, or try again later.'
      );
    } finally {
      setFeatureRequestSending(false);
    }
  };

  const openOptOutModal = () => {
    setOptOutName('');
    setOptOutError(null);
    setOptOutSent(false);
    setShowOptOut(true);
  };

  const sendOptOut = async () => {
    const name = optOutName.trim();
    if (!name) return;
    setOptOutSending(true);
    setOptOutError(null);
    try {
      const endpoint = `https://formsubmit.co/ajax/${encodeURIComponent(FEATURE_REQUEST_TO)}`;
      const message = [
        `Please remove this athlete from StravaStalker: ${name}`,
        '',
        '---',
        `Place: ${place}`,
        `Activity: ${activity}`,
        submitterEmail ? `Account: ${submitterEmail}` : 'Account: (no email on file)',
      ].join('\n');
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          _subject: 'StravaStalker — opt-out request',
          _captcha: 'false',
          ...(submitterEmail ? { _replyto: submitterEmail } : {}),
          message,
        }),
      });
      let data = {};
      try { data = await res.json(); } catch { data = {}; }
      if (!res.ok) {
        throw new Error(typeof data.message === 'string' ? data.message : `Could not send (${res.status})`);
      }
      if (data.error) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Form submit rejected the request');
      }
      trackEvent('submit_opt_out');
      setOptOutSent(true);
      setOptOutName('');
    } catch (err) {
      setOptOutError(
        err?.message ||
          'Could not send from the browser. Use the link below to email your request, or try again later.'
      );
    } finally {
      setOptOutSending(false);
    }
  };

  // Rendered on every state (loading, error, empty, loaded) so help is always reachable.
  const helpModals = (
    <>
      {showLastSkied && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setShowLastSkied(false)}
          role="dialog"
          aria-label="Last skied"
        >
          <div
            className="rate-limit-modal-content last-skied-modal-content"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setShowLastSkied(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">Last skied — {place}</h3>
            {lastSkiedLoading && <p className="rate-limit-modal-text">Loading…</p>}
            {lastSkiedError && <p className="rate-limit-modal-text">{lastSkiedError}</p>}
            {!lastSkiedLoading && !lastSkiedError && lastSkiedRoutes && (
              lastSkiedRoutes.length === 0 ? (
                <p className="rate-limit-modal-text">No activity found on any route in the last 90 days.</p>
              ) : (
                <>
                  <p className="rate-limit-modal-text last-skied-hint">
                    Based on activities we've seen on Strava. Click a route to jump to that day's report.
                  </p>
                  <ul className="last-skied-list">
                    {lastSkiedRoutes.map((entry) => (
                      <li key={entry.route}>
                        <button
                          type="button"
                          className="last-skied-row"
                          onClick={() => handleLastSkiedRouteClick(entry)}
                        >
                          <span className="last-skied-route">{entry.route}</span>
                          <span className="last-skied-when">
                            {lastSkiedLabel(entry.lastSkied)}
                            <span className="last-skied-hits">
                              {' '}· {entry.numHits} {entry.numHits === 1 ? 'skier' : 'skiers'}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )
            )}
          </div>
        </div>
      )}
      {showAllRoutes && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setShowAllRoutes(false)}
          role="dialog"
          aria-label="All routes"
        >
          <div
            className="rate-limit-modal-content last-skied-modal-content"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setShowAllRoutes(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">All routes — {place}</h3>
            {allRoutesLoading && <p className="rate-limit-modal-text">Loading…</p>}
            {allRoutesError && <p className="rate-limit-modal-text">{allRoutesError}</p>}
            {!allRoutesLoading && !allRoutesError && allRoutesData && (
              allRoutesData.length === 0 ? (
                <p className="rate-limit-modal-text">No activity found on any route in the last 2 weeks.</p>
              ) : (
                <>
                  <p className="rate-limit-modal-text last-skied-hint">
                    Skier activity by day — click a colored day to open that report.
                  </p>
                  <input
                    type="text"
                    className="all-routes-search"
                    placeholder="Search routes…"
                    value={routeSearch}
                    onChange={(e) => setRouteSearch(e.target.value)}
                    aria-label="Search routes"
                  />
                  {(() => {
                    const q = routeSearch.trim().toLowerCase();
                    const visible = [...allRoutesData]
                      // Starred floats to top only when the route has activity;
                      // a starred-but-dead route stays put in the list
                      .sort((a, b) => {
                        const pinned = (e) => (isStarred(e.route) && e.dates.length > 0 ? 1 : 0);
                        return pinned(b) - pinned(a);
                      })
                      .filter((entry) => !q || entry.route.toLowerCase().includes(q));
                    if (visible.length === 0) {
                      return <p className="rate-limit-modal-text">No routes match “{routeSearch}”.</p>;
                    }
                    return (
                  <ul className="all-routes-list">
                    {visible
                      .map((entry) => (
                      <li
                        key={entry.route}
                        ref={(el) => {
                          if (el) modalItemRefs.current[entry.route] = el;
                          else delete modalItemRefs.current[entry.route];
                        }}
                        className={`all-routes-row${entry.dates.length === 0 ? ' all-routes-row-empty' : ''}`}
                      >
                        <div className="all-routes-name">
                          <button
                            type="button"
                            className={`route-star${isStarred(entry.route) ? ' route-star-active' : ''}`}
                            onClick={() => toggleStar(entry.route)}
                            aria-label={isStarred(entry.route) ? `Unstar ${entry.route}` : `Star ${entry.route}`}
                            title={isStarred(entry.route) ? 'Unstar' : 'Pin to top'}
                          >
                            {isStarred(entry.route) ? '★' : '☆'}
                          </button>
                          <span className="last-skied-route">{entry.route}</span>
                          <span className="all-routes-when">
                            {entry.lastSkied ? lastSkiedLabel(entry.lastSkied) : 'not skied recently'}
                          </span>
                          {entry.dates.length > 0 && (
                            <button
                              type="button"
                              className="all-routes-photos-btn"
                              onClick={() => openRoutePhotos(entry.route)}
                              title={`Photos from ${entry.route}`}
                            >
                              📷 Photos
                            </button>
                          )}
                          <button
                            type="button"
                            className={`all-routes-reports-btn${(reportCountByRoute[entry.route] || 0) > 0 ? ' all-routes-reports-btn-has' : ''}`}
                            onClick={() => openReports(entry.route)}
                            title={`Trip reports for ${entry.route}`}
                          >
                            💬 {(() => {
                              const c = reportCountByRoute[entry.route] || 0;
                              return c > 0 ? `${c} report${c === 1 ? '' : 's'}` : 'Reports';
                            })()}
                          </button>
                        </div>
                        {renderSnowLine(entry.route)}
                        <div className="all-routes-detail">
                          {entry.dates.length > 0 && renderHitGrid(entry)}
                          {renderConditionsTrend(entry.route)}
                        </div>
                      </li>
                    ))}
                  </ul>
                    );
                  })()}
                </>
              )
            )}
          </div>
        </div>
      )}
      {reportThreadRoute && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setReportThreadRoute(null)}
          role="dialog"
          aria-label={`Trip reports for ${reportThreadRoute}`}
        >
          <div
            className="rate-limit-modal-content reports-modal-content"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setReportThreadRoute(null)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">Reports — {reportThreadRoute}</h3>

            {userUid ? (
              <div className="report-composer">
                <textarea
                  className="report-textarea"
                  placeholder="How'd it ski? Snow, hazards, approach, exit…"
                  value={reportText}
                  onChange={(e) => setReportText(e.target.value)}
                  maxLength={1000}
                />
                <div className="report-tag-row">
                  {REPORT_TAGS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`report-tag${reportTags.includes(t) ? ' report-tag-on' : ''}`}
                      onClick={() => toggleReportTag(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div className="report-composer-foot">
                  <label className="report-date-label">
                    Day skied{' '}
                    <input
                      type="date"
                      className="report-date-input"
                      value={reportDate}
                      max={new Date().toLocaleDateString('en-CA')}
                      onChange={(e) => setReportDate(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="report-post-btn"
                    onClick={() => postReport(reportThreadRoute)}
                    disabled={reportPosting}
                  >
                    {reportPosting ? 'Posting…' : 'Post'}
                  </button>
                </div>
                {reportPostError && <p className="report-error">{reportPostError}</p>}
              </div>
            ) : (
              <p className="report-signin-note">Sign in to add a trip report. Anyone can read them.</p>
            )}

            <div className="report-thread">
              {(() => {
                if (!reportsLoaded) return <p className="rate-limit-modal-text">Loading…</p>;
                const tops = topLevelReports(reportThreadRoute);
                if (tops.length === 0) {
                  return <p className="rate-limit-modal-text">No reports yet. Be the first to log this line.</p>;
                }
                return tops.map((top) => renderThread(top));
              })()}
            </div>
          </div>
        </div>
      )}
      {showReportsFeed && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setShowReportsFeed(false)}
          role="dialog"
          aria-label="Trip reports"
        >
          <div
            className="rate-limit-modal-content reports-modal-content"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setShowReportsFeed(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">Trip reports — {place}</h3>
            <p className="report-feed-sub">
              Latest from every route. To start a new one, open{' '}
              <button type="button" className="report-inline-link" onClick={() => { setShowReportsFeed(false); setShowAllRoutes(true); }}>
                All routes
              </button>{' '}and pick a line.
            </p>
            <div className="report-thread">
              {(() => {
                if (!reportsLoaded) return <p className="rate-limit-modal-text">Loading…</p>;
                const tops = topLevelReports(null);
                if (tops.length === 0) {
                  return <p className="rate-limit-modal-text">No reports yet anywhere. Be the first — open All routes and log a line.</p>;
                }
                return tops.map((top) => renderThread(top, { showRoute: true }));
              })()}
            </div>
          </div>
        </div>
      )}
      {showPhotoWall && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => { setShowPhotoWall(false); setPhotoRoute(null); }}
          role="dialog"
          aria-label="Recent photos"
        >
          <div
            className="rate-limit-modal-content photo-wall-modal-content"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => { setShowPhotoWall(false); setPhotoRoute(null); }}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">Photos — {photoRoute || place}</h3>
            {photoWallLoading && (!photoWall || photoWall.photos.length === 0) && (
              <p className="rate-limit-modal-text">Loading…</p>
            )}
            {!photoWallLoading && photoWall && photoWall.photos.length === 0 && (
              <p className="rate-limit-modal-text">No photos found.</p>
            )}
            {photoWall && photoWall.photos.length > 0 && (
              <div className="photo-wall-grid">
                {photoWall.photos.map((p) => (
                  <figure key={p.photo} className="photo-wall-item">
                    {p.type === 'video' ? (
                      <VideoTile src={p.video} poster={thumbUrl(p.photo, 8)} onClick={() => setExpandedPhotoSrc(p)} />
                    ) : (
                      <img
                        src={thumbUrl(p.photo, 8)}
                        alt={p.route}
                        loading="lazy"
                        onError={onThumbError(p.photo)}
                        onClick={() => setExpandedPhotoSrc(p.photo)}
                      />
                    )}
                    <figcaption>
                      <button
                        type="button"
                        className="photo-wall-caption"
                        title="Open this day's report"
                        onClick={() => {
                          setShowPhotoWall(false);
                          setPhotoRoute(null);
                          handleRouteDateClick(p.route, p.date);
                        }}
                      >
                        <span className="photo-wall-caption-route">{p.route}</span>
                        <span className="photo-wall-caption-date">
                          {new Date(`${p.date}T12:00:00`).toLocaleDateString(undefined, {
                            month: 'short', day: 'numeric', year: 'numeric',
                          })}
                        </span>
                      </button>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            {photoWall?.nextBefore && (
              <button
                type="button"
                className="feature-request-send photo-wall-more"
                disabled={photoWallLoading}
                onClick={() => fetchPhotoPage(photoWall.nextBefore)}
              >
                {photoWallLoading ? 'Loading…' : 'Load older photos'}
              </button>
            )}
          </div>
        </div>
      )}
      {showAdmin && isAdmin && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setShowAdmin(false)}
          role="dialog"
          aria-label="Admin"
        >
          <div
            className="rate-limit-modal-content admin-modal-content"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setShowAdmin(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">Admin</h3>
            {!adminStats && (
              <div className="admin-key-row">
                <input
                  type="password"
                  className="route-filter-input"
                  placeholder="Admin key"
                  value={adminKey}
                  onChange={(e) => setAdminKey(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadAdminStats(adminKey)}
                />
                <button type="button" className="feature-request-send" onClick={() => loadAdminStats(adminKey)}>
                  Load
                </button>
              </div>
            )}
            {adminError && <p className="rate-limit-modal-text">{adminError}</p>}
            {adminStats && (
              <div className="admin-stats">
                <h4>Scrape health</h4>
                <table className="admin-table">
                  <thead><tr><th>Place</th><th>Activity</th><th>Last report</th><th>#</th><th>Status</th><th>Routes</th></tr></thead>
                  <tbody>
                    {adminStats.scrapes.map((s2) => (
                      <tr key={`${s2.place}|${s2.activity}`}>
                        <td>{s2.place}</td>
                        <td>{s2.activity}</td>
                        <td>{String(s2.lastReport).slice(0, 10)}</td>
                        <td>{s2.reportNumber}</td>
                        <td>{s2.partial ? `partial ${s2.segmentsDone ?? '?'}/${s2.segmentsTotal ?? '?'}` : 'complete'}</td>
                        <td>{s2.routeCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <h4>LLM usage (gpt-4o-mini)</h4>
                {adminStats.llmUsage.length === 0 ? (
                  <p className="rate-limit-modal-text">No usage recorded yet (tracking started Nov 28).</p>
                ) : (
                  <table className="admin-table">
                    <thead><tr><th>Day</th><th>Calls</th><th>Tokens in</th><th>Tokens out</th><th>~Cost</th></tr></thead>
                    <tbody>
                      {adminStats.llmUsage.map((u) => (
                        <tr key={`${u.day}|${u.model}`}>
                          <td>{u.day}</td>
                          <td>{u.calls}</td>
                          <td>{u.promptTokens?.toLocaleString()}</td>
                          <td>{u.completionTokens?.toLocaleString()}</td>
                          <td>${(((u.promptTokens || 0) * 0.15 + (u.completionTokens || 0) * 0.6) / 1e6).toFixed(3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {adminStats.whoCreatedClicks && (
                  <>
                    <h4>
                      "Who created this site?" clicks — {adminStats.whoCreatedClicks.total} total
                      {adminStats.whoCreatedClicks.uniqueEmails > 0 &&
                        `, ${adminStats.whoCreatedClicks.uniqueEmails} signed-in`}
                    </h4>
                    {adminStats.whoCreatedClicks.recent.length === 0 ? (
                      <p className="rate-limit-modal-text">No clicks recorded yet.</p>
                    ) : (
                      <table className="admin-table">
                        <thead><tr><th>When</th><th>Who</th><th>Place</th></tr></thead>
                        <tbody>
                          {adminStats.whoCreatedClicks.recent.map((c, i) => (
                            <tr key={`${c.ts}|${i}`}>
                              <td>{new Date(c.ts).toLocaleString()}</td>
                              <td>{c.email || '(anonymous)'}</td>
                              <td>{c.place || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                )}
                <h4>Add segment to a route</h4>
                <div className="admin-seg-form">
                  <select
                    className="route-filter-input"
                    value={segForm.place}
                    onChange={(e) => setSegForm((f) => ({ ...f, place: e.target.value }))}
                  >
                    <option>Salt Lake City, UT</option>
                    <option>Jackson, WY</option>
                    <option>Rogers Pass, BC</option>
                    <option>Hokkaido, Japan</option>
                  </select>
                  <select
                    className="route-filter-input"
                    value={segForm.activity}
                    onChange={(e) => setSegForm((f) => ({ ...f, activity: e.target.value }))}
                  >
                    <option>backcountry ski</option>
                    <option>trail run</option>
                  </select>
                  <input
                    className="route-filter-input"
                    list="admin-route-options"
                    placeholder="Route (existing or new)"
                    value={segForm.route}
                    onChange={(e) => setSegForm((f) => ({ ...f, route: e.target.value }))}
                  />
                  <datalist id="admin-route-options">
                    {segCatalog && Object.keys(segCatalog).sort().map((r) => (
                      <option key={r} value={r}>{`${r} (${segCatalog[r].length} seg)`}</option>
                    ))}
                  </datalist>
                  <input
                    className="route-filter-input"
                    type="number"
                    placeholder="Strava segment ID"
                    value={segForm.segmentId}
                    onChange={(e) => setSegForm((f) => ({ ...f, segmentId: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="feature-request-send"
                    disabled={!segForm.route.trim() || !segForm.segmentId}
                    onClick={submitAddSegment}
                  >
                    Add
                  </button>
                </div>
                {segStatus && <p className="rate-limit-modal-text admin-seg-status">{segStatus}</p>}
                <h4>Tracked segments — {segForm.place}</h4>
                {segMap && (
                  <div className="seg-map-block">
                    <p className="rate-limit-modal-text admin-seg-status">
                      {segMap.mapped} of {segMap.segmentCount} segments mapped
                      {segMap.pending === 0
                        ? ' · complete'
                        : segMap.rateLimited
                          ? ` · ${segMap.pending} left (Strava rate-limited — reopen later to continue)`
                          : ` · fetching ${segMap.pending} more from Strava…`}
                    </p>
                    {segMap.unavailable > 0 && (
                      <p className="rate-limit-modal-text admin-seg-status" style={{ opacity: 0.75 }}>
                        ⚠ {segMap.unavailable} dead segment ID{segMap.unavailable === 1 ? '' : 's'} (deleted/private on Strava):{' '}
                        {(segMap.unavailableSegments || []).map((u) => `${u.route} #${u.id}`).join(', ')}
                      </p>
                    )}
                    {segMap.rateLimited && (
                      <button type="button" className="feature-request-send" onClick={loadSegMap} style={{ marginBottom: 8 }}>
                        Retry
                      </button>
                    )}
                    <div ref={segMapContainer} className="seg-map-canvas" />
                    <div className="seg-map-legend">
                      {[...new Set((segMap.segments || []).map((s) => s.route))].sort().map((r) => (
                        <span key={r} className="seg-legend-item">
                          <span className="seg-legend-dot" style={{ background: routeColor(r) }} />
                          {r}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {segCatalog && (
                  <p className="rate-limit-modal-text admin-seg-status">
                    {Object.keys(segCatalog).length} routes, {Object.values(segCatalog).reduce((s2, a) => s2 + a.length, 0)} segments in {segForm.place}.
                  </p>
                )}
                <h4>Feature usage (all users, all time)</h4>
                {adminFeatureUsage && adminFeatureUsage.length > 0 ? (
                  <table className="admin-table">
                    <thead><tr><th>Feature</th><th>Total opens/uses</th></tr></thead>
                    <tbody>
                      {adminFeatureUsage.map((f) => (
                        <tr key={f.event}>
                          <td>{EVENT_LABELS[f.event] || f.event}</td>
                          <td>{f.count.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="rate-limit-modal-text">No feature usage recorded yet.</p>
                )}
                <h4>Segment audit (athletes all-time · dead detection)</h4>
                <button
                  type="button"
                  className="feature-request-send"
                  disabled={segAuditLoading}
                  onClick={loadSegAudit}
                  style={{ marginBottom: 8 }}
                >
                  {segAuditLoading ? 'Auditing…' : segAudit ? 'Refresh audit' : `Run segment audit (${segForm.place})`}
                </button>
                {segAudit && (
                  <>
                    <p className="rate-limit-modal-text admin-seg-status">
                      {segAudit.audited} of {segAudit.segmentCount} audited
                      {segAudit.pending === 0
                        ? ' · complete'
                        : segAudit.rateLimited
                          ? ` · ${segAudit.pending} left (rate-limited; refresh later)`
                          : ` · fetching ${segAudit.pending} more…`}
                      {segAudit.deadIds.length > 0 && ` · ${segAudit.deadIds.length} dead`}
                    </p>
                    {segAudit.deadIds.length > 0 && (
                      <button type="button" className="feature-request-send" onClick={removeDeadSegments} style={{ marginBottom: 8 }}>
                        Remove {segAudit.deadIds.length} dead segment{segAudit.deadIds.length === 1 ? '' : 's'}
                      </button>
                    )}
                    <table className="admin-table">
                      <thead><tr><th>Route</th><th>Segment</th><th>Athletes</th><th></th></tr></thead>
                      <tbody>
                        {segAudit.rows.map((r) => (
                          <tr key={r.id} style={r.dead ? { opacity: 0.6 } : undefined}>
                            <td>{r.route}</td>
                            <td>{r.id}</td>
                            <td>{r.athletes.toLocaleString()}</td>
                            <td>{r.dead ? '⚠ dead' : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
                <h4>Users ({adminTopUsers ? adminTopUsers.length : 0})</h4>
                {adminTopUsers ? (
                  <table className="admin-table">
                    <thead><tr><th>Email</th><th>Events</th><th>Sessions</th><th>Last seen</th></tr></thead>
                    <tbody>
                      {adminTopUsers.map((u) => (
                        <tr key={u.email}>
                          <td>{u.email}</td>
                          <td>{u.totalEvents}</td>
                          <td>{u.sessionCount}</td>
                          <td>{u.lastSeen}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="rate-limit-modal-text">Firestore user list unavailable (rules or no data).</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {showHowItWorks && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setShowHowItWorks(false)}
          role="dialog"
          aria-label="How it works"
        >
          <div className="rate-limit-modal-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setShowHowItWorks(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">How does it work?</h3>
            <p className="rate-limit-modal-text">
              Pick a place (e.g. Jackson, WY), activity type (e.g. backcountry ski), and date. We fetch Strava activities for that day and show you routes with photos and maps. Routes are ordered by how many photos they have. Strava limits how much data we can request, so sometimes not every activity will show up.
            </p>
          </div>
        </div>
      )}
      {showHowToHelp && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setShowHowToHelp(false)}
          role="dialog"
          aria-label="How can I help"
        >
          <div className="rate-limit-modal-content how-to-help-modal" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setShowHowToHelp(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">How can I help?</h3>
            <p className="rate-limit-modal-text">
              StravaStalker runs on Strava premium accounts — they're the only ones that can read the
              public data this site relies on, and Strava rate-limits each one. If you have a premium
              account, sharing your session cookie keeps the site alive. It's used in rotation with
              other accounts, only to read public activity data.
            </p>
            <p className="rate-limit-modal-text">
              Full transparency: Strava is not necessarily chill with this — it's not an officially
              sanctioned use of their data. This is our workaround to surface public conditions, and
              we keep it to reading public activity only.
            </p>
            <div className="how-to-help-warning">
              <strong>Please read first — be honest with yourself about this.</strong> Your
              "_strava4_session" cookie is a logged-in session, not a read-only key. Whoever holds it
              can act as your account on Strava without your password: view your private activities and
              routes (including home/work locations), see your settings, and view or change your
              subscription. It cannot see your full card number (Strava never exposes that), but it is
              real account access.
              <ul>
                <li>Only share it if you personally trust whoever runs this site.</li>
                <li>Prefer a secondary/dedicated Strava account if you have one.</li>
                <li>To revoke access any time: log out of Strava everywhere — that invalidates the cookie.</li>
                <li>Never set your home/work "privacy zones" to your real address while donating.</li>
              </ul>
            </div>
            <ol className="how-to-help-steps">
              <li>Go to strava.com in Google Chrome and log in to your premium account</li>
              <li>Right-click anywhere → "Inspect" (or Ctrl/Cmd+Shift+I)</li>
              <li>Open the "Application" tab in the developer tools</li>
              <li>In the left panel, expand "Cookies" and click "https://www.strava.com"</li>
              <li>In the filter box, type "strava4"</li>
              <li>Click the "_strava4_session" row and copy the entire cookie value</li>
              <li>
                Email it to <a href="mailto:wyattsullivan02@gmail.com">wyattsullivan02@gmail.com</a> or
                text it to <a href="sms:3076992974">307-699-2974</a>
              </li>
            </ol>
            <p className="rate-limit-modal-text how-to-help-footnote">
              Thank you! Every cookie noticeably improves how much of each day we can capture.
            </p>
          </div>
        </div>
      )}
      {showWhoCreated && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setShowWhoCreated(false)}
          role="dialog"
          aria-label="Who created this site"
        >
          <div className="rate-limit-modal-content who-created-modal" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setShowWhoCreated(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">Who created this site?</h3>
            <div className="who-created-header">
              <img
                className="who-created-photo"
                src="/sully-2.jpg"
                alt="Wyatt (Sully) Sullivan"
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
              <div className="who-created-socials">
                <a
                  className="who-created-social who-created-social-strava"
                  href={SULLY_STRAVA_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Strava profile"
                >
                  <FaStrava /> Strava
                </a>
                <a
                  className="who-created-social who-created-social-instagram"
                  href={SULLY_INSTAGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram profile"
                >
                  <FaInstagram /> Instagram
                </a>
              </div>
            </div>
            <p className="rate-limit-modal-text">
              Most people call me Sully. I grew up in Jackson, WY, work
              remotely as a software engineer for a weather data company, and follow storms. I've got a
              bit of an anti-gatekeeping mentality: I figured that the more information people have, the
              better decisions they can make, and the safer the backcountry can be.
            </p>
            <p className="rate-limit-modal-text">
              For planning quick pre-work or post-work jaunts, I found myself looking at the "today"
              leaderboard on Strava to see what has been skied, to figure out if the juice was worth
              the squeeze. This was a pretty good strategy, even for bigger objectives like the Grand
              Teton (e.g., how does the ice look in the Chevy Couloir?).
            </p>
            <p className="rate-limit-modal-text">
              We're all lucky to enjoy these places, so it seems reasonable to share that privilege. So
              I took my habit of personally scraping the today leaderboards on Strava, and made a
              website that scrapes the data publicly for select routes (not all of them… don't worry
              gatekeepers, I'm protecting some spots just for you).
            </p>
            <img
              className="who-created-photo-wide"
              src="/sully-1.jpg"
              alt="Sully climbing in the Tetons"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
            <p className="rate-limit-modal-text">
              One day I hope to add some scraping to Hokkaido, Japan, and select spots in Chile, some
              of my favorite places to ski. Thanks for supporting, and happy conditions sniping!
            </p>
          </div>
        </div>
      )}
      {showOptOut && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => !optOutSending && setShowOptOut(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Opt out"
        >
          <div className="rate-limit-modal-content feature-request-modal-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="rate-limit-modal-close"
              disabled={optOutSending}
              onClick={() => setShowOptOut(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">Want your profile hidden?</h3>
            {optOutSent ? (
              <p className="rate-limit-modal-text">
                Thanks — your request was sent. I'll remove you as soon as I see it. Reach out to{' '}
                <a href={`mailto:${FEATURE_REQUEST_TO}`}>{FEATURE_REQUEST_TO}</a> if you need anything else.
              </p>
            ) : (
              <>
                <p className="rate-limit-modal-text">
                  StravaStalker only ever reads <strong>public</strong> Strava activity — the same data
                  anyone logged into Strava can see on the segment leaderboards. If you'd rather not
                  appear, you have a few options:
                </p>
                <ul className="rate-limit-modal-text" style={{ textAlign: 'left', paddingLeft: 22, lineHeight: 1.55 }}>
                  <li>
                    <strong>On Strava (stops all sites, not just this one):</strong> set your activities to
                    "Followers" or "Only You," or turn on "Hide from leaderboards" in your privacy
                    settings. You then won't show up in any public leaderboard.
                  </li>
                  <li>
                    <strong>Just here:</strong> enter your Strava name below and I'll exclude you from this
                    site. No Strava changes needed.
                  </li>
                </ul>
                <p className="rate-limit-modal-text feature-request-intro">
                  Your Strava display name (exactly as it appears on Strava):
                </p>
                <textarea
                  className="feature-request-textarea"
                  value={optOutName}
                  onChange={(e) => setOptOutName(e.target.value)}
                  placeholder="e.g. Jane Backcountry"
                  rows={2}
                  disabled={optOutSending}
                  maxLength={200}
                />
                {optOutError && (
                  <p className="feature-request-error" role="alert">
                    {optOutError}{' '}
                    <a
                      className="feature-request-mailto"
                      href={`mailto:${FEATURE_REQUEST_TO}?subject=${encodeURIComponent('StravaStalker — opt-out request')}&body=${encodeURIComponent(
                        `Please remove this athlete from StravaStalker: ${optOutName.trim()}`
                      )}`}
                    >
                      Open in email app
                    </a>
                  </p>
                )}
                <div className="feature-request-actions">
                  <button
                    type="button"
                    className="feature-request-cancel"
                    disabled={optOutSending}
                    onClick={() => setShowOptOut(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="feature-request-send"
                    disabled={optOutSending || !optOutName.trim()}
                    onClick={sendOptOut}
                  >
                    {optOutSending ? 'Sending…' : 'Request removal'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {showRateLimitInfo && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setShowRateLimitInfo(false)}
          role="dialog"
          aria-label="Rate limit info"
        >
          <div className="rate-limit-modal-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setShowRateLimitInfo(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">About missing activities</h3>
            <p className="rate-limit-modal-text">
              Strava applies rate limits to web scraping and API access. If you can’t find your activity or an activity you expected on a given day, it may be because of these limits. We only fetch a limited amount of data per request, so some activities might not appear even though they exist on Strava.
            </p>
            <p className="rate-limit-modal-text">
              Also note: routes are refreshed once a day, around 8pm. Activities logged after that won’t show up until the next day’s update.
            </p>
          </div>
        </div>
      )}
      {showFeatureRequest && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => !featureRequestSending && setShowFeatureRequest(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Feature request"
        >
          <div
            className="rate-limit-modal-content feature-request-modal-content"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="rate-limit-modal-close"
              disabled={featureRequestSending}
              onClick={() => setShowFeatureRequest(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">Feature request</h3>
            {featureRequestSent ? (
              <p className="rate-limit-modal-text">Thanks — your idea was sent.</p>
            ) : (
              <>
                <p className="rate-limit-modal-text feature-request-intro">
                  What would you like to see improved or added?
                </p>
                <textarea
                  className="feature-request-textarea"
                  value={featureRequestText}
                  onChange={(e) => setFeatureRequestText(e.target.value)}
                  placeholder="Describe your feature request…"
                  rows={5}
                  disabled={featureRequestSending}
                  maxLength={4000}
                />
                {featureRequestError && (
                  <p className="feature-request-error" role="alert">
                    {featureRequestError}{' '}
                    <a
                      className="feature-request-mailto"
                      href={`mailto:${FEATURE_REQUEST_TO}?subject=${encodeURIComponent('Routes app — feature request')}&body=${encodeURIComponent(
                        `${featureRequestText.trim()}\n\n---\nPlace: ${place}\nActivity: ${activity}\nDate: ${date}${submitterEmail ? `\nAccount: ${submitterEmail}` : ''}`
                      )}`}
                    >
                      Open in email app
                    </a>
                  </p>
                )}
                <div className="feature-request-actions">
                  <button
                    type="button"
                    className="feature-request-cancel"
                    disabled={featureRequestSending}
                    onClick={() => setShowFeatureRequest(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="feature-request-send"
                    disabled={featureRequestSending || !featureRequestText.trim()}
                    onClick={sendFeatureRequest}
                  >
                    {featureRequestSending ? 'Sending…' : 'Send'}
                  </button>
                </div>
              </>
            )}
            {featureRequestSent && (
              <div className="feature-request-actions">
                <button
                  type="button"
                  className="feature-request-send"
                  onClick={() => setShowFeatureRequest(false)}
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );

  const helpButtonsRow = (
    <div className="help-buttons-container">
      {submitterEmail && (
        <span className="signed-in-as" title="Signed-in account">{submitterEmail}</span>
      )}
      {isAdmin && (
        <button
          type="button"
          className="rate-limit-help-button"
          onClick={() => setShowAdmin(true)}
        >
          Admin
        </button>
      )}
      <button
        type="button"
        className="rate-limit-help-button"
        onClick={() => {
          trackEvent('open_how_it_works');
          setShowHowItWorks(true);
        }}
      >
        How does it work?
      </button>
      <button
        type="button"
        className="rate-limit-help-button"
        onClick={() => {
          trackEvent('open_how_to_help');
          setShowHowToHelp(true);
        }}
      >
        How can I help?
      </button>
      <button
        type="button"
        className="rate-limit-help-button"
        onClick={() => {
          trackEvent('open_rate_limit_info');
          setShowRateLimitInfo(true);
        }}
      >
        Not seeing the activities you expected?
      </button>
      <button
        type="button"
        className="rate-limit-help-button"
        onClick={() => {
          trackEvent('open_feature_request');
          openFeatureRequestModal();
        }}
      >
        Feature request?
      </button>
      <button
        type="button"
        className="rate-limit-help-button"
        onClick={() => {
          trackEvent('open_opt_out');
          openOptOutModal();
        }}
      >
        Want your profile hidden?
      </button>
      <button
        type="button"
        className="rate-limit-help-button"
        onClick={() => {
          trackEvent('open_who_created');
          // Also log server-side so the admin console can see who clicked.
          axios.post(`${API_BASE_URL}/api/event`, {
            name: 'open_who_created',
            email: submitterEmail || null,
            place,
            activity,
          }).catch(() => {});
          setShowWhoCreated(true);
        }}
      >
        Who created this site?
      </button>
    </div>
  );

  // Simple states (no route list to be "underneath"): modals + buttons together is fine.
  const helpAndModals = (
    <>
      {helpModals}
      {helpButtonsRow}
    </>
  );

  if (!date) {
    return (
      <>
        {helpAndModals}
        <div className="no-reports-container">
          <h2 className="no-reports-message">Please select a date to view the report.</h2>
        </div>
      </>
    );
  }

  if (loading) {
    return (
      <>
        {helpAndModals}
        <div className="loading-container">
          <div className="loading-spinner"></div>
          <p className="loading-text">Loading...</p>
        </div>
      </>
    );
  }
  if (error) {
    return (
      <>
        {helpAndModals}
        <div className="no-reports-container">
          <h2 className="no-reports-message">{error}</h2>
        </div>
      </>
    );
  }

  if (report === null) {
    return (
      <>
        {helpAndModals}
        <div className="loading-container">
          <div className="loading-spinner"></div>
          <p className="loading-text">Loading...</p>
        </div>
      </>
    );
  }

  if (!reportHasActivityData(report, reportOrder)) {
    const todayStr = getTodayLocalYYYYMMDD();
    const emptyMessage = isSiteMaintenanceWindow2026(date)
      ? 'Site was down for maintenance'
      : date < todayStr
        ? 'No data for this day'
        : 'No activities for this date.';
    return (
      <>
        {helpAndModals}
        <div className="no-reports-container">
          <h2 className="no-reports-message">{emptyMessage}</h2>
        </div>
      </>
    );
  }

  const clearAllHoveredActivities = () => {
    const hoveredElements = document.querySelectorAll('.hovered');
    hoveredElements.forEach((element) => {
      element.classList.remove('hovered');
    });
  };

  const handleLinkClick = (url) => {
    trackEvent('click_strava_activity', { place, activity, date, url });
    const stravaId = url.split('/')[4];
    const appUrl = `strava://activities/${stravaId}`;
    const fallbackUrl = url;

    if (isMobileDevice()) {
      let appOpened = false;
      const start = Date.now();

      // Attempt to open the Strava app using the custom URL scheme
      window.location.href = appUrl;

      // Add an event listener to detect if the page visibility changes
      const handleVisibilityChange = () => {
        if (document.hidden) {
          appOpened = true;
          document.removeEventListener('visibilitychange', handleVisibilityChange);
        }
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);

      // Use a timeout to check if the app opened
      setTimeout(() => {
        // If the time elapsed is less than a threshold, assume the app did not open
        if (!appOpened && Date.now() - start < 1500) {
          window.location.href = fallbackUrl;
        }
      }, 3000);
    } else {
      window.open(url, '_blank');
    }
  };

  let displayActivity = activity;
  if (activity === 'trail run') {
    displayActivity = 'Trail Running';
  }
  if (activity === 'backcountry ski') {
    displayActivity = 'Backcountry Skiing';
  }
  if (activity === 'mountain bike') {
    displayActivity = 'Mountain Biking';
  }

  const toggleMap = (routeName) => {
    setShowMap((prevState) => {
      const next = !prevState[routeName];
      trackEvent(next ? 'show_route_map' : 'hide_route_map', { place, activity, route: routeName });
      return { ...prevState, [routeName]: next };
    });
  };

  const toggleActivityDescriptions = (route) => {
    setShowActivityDescriptions((prev) => {
      const next = !prev[route];
      trackEvent(next ? 'show_descriptions' : 'hide_descriptions', { place, activity, route });
      return { ...prev, [route]: next };
    });
  };

  const getActivityDescription = (url) => {
    if (!url || url.description == null) return null;
    const t = String(url.description).trim();
    return t === '' ? null : t;
  };

  // 🎿💀 Sketchball Award — skied steep terrain on an avalanche-flagged aspect/band.
  const ASPECT_SHORT = { north: 'N', northeast: 'NE', east: 'E', southeast: 'SE', south: 'S', southwest: 'SW', west: 'W', northwest: 'NW' };
  const BAND_LABEL = { upper: 'above treeline', middle: 'near treeline', lower: 'below treeline' };
  const DANGER_NAMES = { 1: 'Low', 2: 'Moderate', 3: 'Considerable', 4: 'High', 5: 'Extreme' };
  const CONSIDERABLE_LEVEL = 3; // award only fires at Considerable (3) and above
  const sanitizeId = (str) => {
    return str.replace(/[^a-z0-9]/gi, '_').toLowerCase();
  };

  const renderPhotoTileSimple = (photo, k) => (
    <div key={k} className="photo-item">
      <button
        type="button"
        className="expand-icon"
        aria-label="Expand photo"
        onClick={(e) => {
          e.stopPropagation();
          setExpandedPhotoSrc(photo.type === "video" ? photo : photo.photo);
        }}
      >
        <FiMaximize2 size={16} aria-hidden />
      </button>
      {photo.type === 'video' ? (
        <VideoTile src={photo.video} poster={thumbUrl(photo.photo, 4)} onClick={() => handleLinkClick(photo.activityUrl)} />
      ) : (
        <img
          src={thumbUrl(photo.photo, 4)}
          alt={`Photo ${k + 1}`}
          loading="lazy"
          onError={onThumbError(photo.photo)}
          onClick={() => handleLinkClick(photo.activityUrl)}
        />
      )}
    </div>
  );

  const renderPhotoTileWithMap = (photo, k, route) => (
    <div
      key={k}
      className="photo-item"
      onMouseEnter={() => {
        const mapElement = document.querySelector(`#map-${sanitizeId(route)}`);
        if (mapElement) {
          const event = new CustomEvent(`mouseenter-photo-${sanitizeId(route)}-${k}`, {
            detail: { photo, mapId: sanitizeId(route), polylineIndex: photo.polylineIndex, photoIndex: k },
          });
          mapElement.dispatchEvent(event);
        }
      }}
      onMouseLeave={() => {
        const mapElement = document.querySelector(`#map-${sanitizeId(route)}`);
        if (mapElement) {
          const event = new CustomEvent(`mouseleave-photo-${sanitizeId(route)}-${k}`, {
            detail: { photo, mapId: sanitizeId(route), polylineIndex: photo.polylineIndex, photoIndex: k },
          });
          mapElement.dispatchEvent(event);
        }
      }}
    >
      <button
        type="button"
        className="expand-icon"
        aria-label="Expand photo"
        onClick={(e) => {
          e.stopPropagation();
          setExpandedPhotoSrc(photo.type === "video" ? photo : photo.photo);
        }}
      >
        <FiMaximize2 size={16} aria-hidden />
      </button>
      {photo.type === 'video' ? (
        <VideoTile src={photo.video} poster={thumbUrl(photo.photo, 4)} onClick={() => handleLinkClick(photo.activityUrl)} />
      ) : (
        <img
          src={thumbUrl(photo.photo, 4)}
          alt={`Photo ${k + 1}`}
          loading="lazy"
          onError={onThumbError(photo.photo)}
          onClick={() => handleLinkClick(photo.activityUrl)}
        />
      )}
    </div>
  );

  return (
    <div className="content-container">
      {helpModals}
      {showBiggestSketchball && (
        <div
          className="rate-limit-modal-overlay"
          onClick={() => setShowBiggestSketchball(false)}
          role="dialog"
          aria-label="Sketchball of the Day"
        >
          <div className="rate-limit-modal-content sketch-modal-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="rate-limit-modal-close"
              onClick={() => setShowBiggestSketchball(false)}
              aria-label="Close"
            >
              ×
            </button>
            <h3 className="rate-limit-modal-title">💀 Sketchball of the Day — {place}</h3>
            {!biggestSketchball ? (
              // On Considerable+ days a clean slate means people genuinely held
              // back. On Low/Moderate days there's simply nothing to flag (the
              // award only fires on Considerable+), so say what the danger was.
              avyDanger >= 1 && avyDanger < CONSIDERABLE_LEVEL ? (
                <p className="rate-limit-modal-text">
                  Avy danger was {DANGER_NAMES[avyDanger]} today — nothing sketchy to flag.
                </p>
              ) : (
                <p className="rate-limit-modal-text">
                  No sketchballs today. Everyone kept it pretty tame.
                </p>
              )
            ) : (() => {
              const au = biggestSketchball.url;
              const i = au.sketchballInfo || {};
              const aspect = ASPECT_SHORT[i.aspect] || i.aspect;
              const band = BAND_LABEL[i.band] || i.band;
              const ft = i.elevation ? `${Math.round(i.elevation * 3.28084).toLocaleString()} ft` : null;
              const dangerName = DANGER_NAMES[i.dangerLevel] || null;
              return (
                <div className="sketch-modal">
                  <p className="sketch-reveal">AND THE SKETCHBALL OF THE DAY IS……</p>
                  <div className="sketch-stat-row">
                    <div className="sketch-stat">
                      <span className="sketch-stat-num">{Math.round(i.slope)}°</span>
                      <span className="sketch-stat-label">slope</span>
                    </div>
                    <div className="sketch-stat">
                      <span className="sketch-stat-num">{aspect}</span>
                      <span className="sketch-stat-label">aspect</span>
                    </div>
                    {dangerName && (
                      <div className="sketch-stat">
                        <span className={`sketch-stat-num danger-level-${i.dangerLevel}`}>{dangerName}</span>
                        <span className="sketch-stat-label">danger</span>
                      </div>
                    )}
                  </div>
                  <p className="sketch-modal-reason">
                    Skied a <strong>{Math.round(i.slope)}°</strong> {band || 'steep'} slope facing <strong>{aspect}</strong>
                    {ft ? ` at ${ft}` : ''}{dangerName ? ` — an aspect rated ${dangerName} that day.` : '.'}
                  </p>
                  <p className="sketch-modal-activity">
                    <a href={au.url} target="_blank" rel="noreferrer">"{au.activityName}"</a>
                    <span className="sketch-modal-route"> · {biggestSketchball.route}</span>
                    {au.athlete && au.athlete.trim() && (
                      <span className="sketch-modal-route"> · {au.athlete.trim()}</span>
                    )}
                  </p>
                  {getActivityDescription(au) && (
                    <p className="sketch-modal-desc">{getActivityDescription(au)}</p>
                  )}
                  <div className="sketch-modal-section">
                    <span className="sketch-modal-section-label">Track</span>
                    <div className="sketch-modal-map">
                      <Map
                        polylines={[au.polyline]}
                        activityInfo={[au]}
                        photos={[]}
                        mapId="sketchball-of-day"
                        size="large"
                        displayImages={false}
                        setDisplayImages={() => {}}
                      />
                    </div>
                  </div>
                  {biggestSketchball.photos.length > 0 && (
                    <div className="sketch-modal-section">
                      <span className="sketch-modal-section-label">Photos</span>
                      <div className="sketch-photo-grid">
                        {biggestSketchball.photos.map((p) => (
                          <figure key={p.photo} className="sketch-photo-item">
                            {p.type === 'video' ? (
                              <VideoTile src={p.video} poster={thumbUrl(p.photo, 8)} onClick={() => setExpandedPhotoSrc(p)} />
                            ) : (
                              <img
                                src={thumbUrl(p.photo, 8)}
                                alt={p.route}
                                loading="lazy"
                                onError={onThumbError(p.photo)}
                                onClick={() => setExpandedPhotoSrc(p.photo)}
                              />
                            )}
                          </figure>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}
      <div className={`navbar${(isMobile && selectedRoute) || hideNavbar ? ' navbar-hidden' : ''}`}>
        <h1>Routes</h1>
        <p style={{ fontSize: '12px', color: '#ffffff', margin: '5px 0' }}>
          {isMobile ? (
            <>
            Routes populate for the day around 7:45pm
            </>
          ) : (
            'Click a route to see who skied it'
          )}
        </p>
        <ul>
          {!isMobile && report && !hideBigMap && bigMapData.polylines.length > 0 && (
            <li>
              <div className="route-bar">
                <a
                  href="#big-map"
                  onClick={(e) => {
                    e.preventDefault();
                    trackEvent('select_mega_map', { place, activity, date });
                    routeRefs.current[BIG_MAP_ROUTE_KEY]?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  Mega Map
                  <span className="route-hit-count">{bigMapData.polylines.length}</span>
                </a>
              </div>
            </li>
          )}
          {isMobile && !hideBigMap && bigMapData.polylines.length > 0 && (
            <li className="mobile-inline-big-map-item">
              <div
                id="big-map"
                className="route-section big-map-section mobile-inline-big-map"
                ref={(el) => (routeRefs.current[BIG_MAP_ROUTE_KEY] = el)}
              >
                <div className="big-map-title-group">
                  <h2>
                    Mega Map
                  </h2>
                  <p className="big-map-subtitle">All routes · tap a line for Strava</p>
                </div>
                <div className="mobile-map-container big-map-container">
                  <Map
                    polylines={bigMapData.polylines}
                    mapId={BIG_MAP_MAP_ID}
                    activityInfo={bigMapData.activityInfo}
                    onPolylineHover={(info) => handleRouteHover(String(info?.activityName || ''))}
                    photos={bigMapData.photos}
                    displayImages={displayImagesState[BIG_MAP_ROUTE_KEY] ?? true}
                    setDisplayImages={(newValue) =>
                      setDisplayImagesState((prev) => ({ ...prev, [BIG_MAP_ROUTE_KEY]: newValue }))
                    }
                    onMapError={() => setHideBigMap(true)}
                    getHeatTracks={getHeatTracks}
                    size="large"
                  />
                </div>
              </div>
            </li>
          )}
          {report && reportOrder.length > 5 && (
            <li className="route-filter-item">
              <input
                type="search"
                className="route-filter-input"
                placeholder="Filter routes…"
                value={routeFilter}
                onChange={(e) => setRouteFilter(e.target.value)}
                aria-label="Filter routes"
              />
            </li>
          )}
          {report &&
            displayOrder
              .filter((routeName) =>
                String(routeName).toLowerCase().includes(routeFilter.trim().toLowerCase())
              )
              .map((routeName, index) => (
              <li
                key={routeName}
                ref={(el) => {
                  if (el) navItemRefs.current[routeName] = el;
                  else delete navItemRefs.current[routeName];
                }}
              >
                <div className="route-bar">
                  <button
                    type="button"
                    className={`route-star${isStarred(routeName) ? ' route-star-active' : ''}`}
                    onClick={() => toggleStar(routeName)}
                    aria-label={isStarred(routeName) ? `Unstar ${routeName}` : `Star ${routeName}`}
                    title={isStarred(routeName) ? 'Unstar' : 'Pin to top'}
                  >
                    {isStarred(routeName) ? '★' : '☆'}
                  </button>
                  <a
                    href={`#${routeName}`}
                    onMouseEnter={() => handleRouteHover(routeName)}
                    onClick={(e) => {
                      e.preventDefault();
                      trackEvent('select_route', { place, activity, date, route: routeName });
                      openMapForRoute(routeName);
                      if (isMobile) {
                        setSelectedRoute(routeName);
                      } else {
                        routeRefs.current[routeName].scrollIntoView({ behavior: 'smooth' });
                      }
                    }}
                  >
                    {routeName}
                    {report[routeName].conditionsAdjective && (
                      <span className="route-adjective">{report[routeName].conditionsAdjective}</span>
                    )}
                    <span className="route-hit-count">{report[routeName].activityInfo.flatMap((info) => info.activityUrls).length}</span>
                  </a>
                  {(reportMeta[routeName]?.count || 0) > 0 && isLatestToday(routeName) && (
                    <button
                      type="button"
                      className={`route-report-badge${routeHasUnread(routeName) ? ' route-report-badge-new' : ''}`}
                      onClick={() => openReports(routeName)}
                      title={`${reportMeta[routeName].count} trip report${reportMeta[routeName].count === 1 ? '' : 's'}${routeHasUnread(routeName) ? ' · new activity' : ''}`}
                      aria-label={`${reportMeta[routeName].count} trip reports for ${routeName}`}
                    >
                      {reportMeta[routeName].count}
                    </button>
                  )}
                  {isMobile && (
                    <button
                      className="more-info-button"
                      onClick={() => {
                        trackEvent('select_route', { place, activity, date, route: routeName });
                        openMapForRoute(routeName);
                        setSelectedRoute(routeName);
                      }}
                    >
                      details
                    </button>
                  )}
                </div>
                {isMobile && (
                  <>
                    {report[routeName].photos.length > 0 && (
                      <div className="photos-slideshow">
                        {report[routeName].photos.map((photo, k) => renderPhotoTileSimple(photo, k))}
                      </div>
                    )}
                    {shouldShowConditions(report[routeName]) && (
                      <div className="description-container">
                        <div className="route-description route-haiku">
                          <span className="haiku-label">🎋 Conditions haiku</span>
                          <span className="haiku-body">{getRouteConditionsText(report[routeName])}</span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </li>
            ))}
        </ul>
      </div>

      {isMobile && selectedRoute && (
        <div ref={reportViewRef} className={`report-view ${selectedRoute ? 'report-view-active' : ''}`}>
          <button className="back-button" onClick={() => setSelectedRoute(null)} aria-label="Back to routes">
            ←
          </button>
          <div className="report-content">
            <div className="route-section" ref={(el) => (routeRefs.current[selectedRoute] = el)}>
              <h2>{selectedRoute}</h2>
              {renderSnowLine(selectedRoute)}
              <div className="mobile-map-button-container">
                <button
                  className="show-map-button mobile-show-map-button"
                  onClick={() => toggleMap(selectedRoute)}
                >
                  {showMap[selectedRoute] ? 'Hide Map' : 'Show Map'}
                </button>
              </div>
              {showMap[selectedRoute] && (
                <div className="mobile-map-container">
                  <Map
                    polylines={report[selectedRoute].activityInfo.flatMap(info =>
                      info.activityUrls
                        .filter((au) => au.polyline && au.polyline.length > 0)
                        .map((au) => au.polyline)
                    )}
                    mapId={sanitizeId(selectedRoute)}
                    activityInfo={report[selectedRoute].activityInfo.flatMap(info =>
                      info.activityUrls.filter((au) => au.polyline && au.polyline.length > 0)
                    )}
                    onPolylineHover={() => handleRouteHover(selectedRoute)}
                    photos={report[selectedRoute].photos}
                    displayImages={displayImagesState[selectedRoute]}
                    setDisplayImages={(newValue) =>
                      setDisplayImagesState((prev) => ({ ...prev, [selectedRoute]: newValue }))
                    }
                  />
                </div>
              )}
              {shouldShowConditions(report[selectedRoute]) && (
                <div className="description-container">
                  <div className="route-description route-haiku">
                    <span className="haiku-label">🎋 Conditions haiku</span>
                    <span className="haiku-body">{getRouteConditionsText(report[selectedRoute])}</span>
                  </div>
                </div>
              )}
              {renderConditionsTrend(selectedRoute)}
              {report[selectedRoute].photos.length > 0 && (
                <div className="photos-slideshow">
                  {report[selectedRoute].photos.map((photo, k) => renderPhotoTileSimple(photo, k))}
                </div>
              )}
              <div className="activity-descriptions-toggle">
                <button
                  type="button"
                  className="description-toggle"
                  onClick={() => toggleActivityDescriptions(selectedRoute)}
                >
                  {showActivityDescriptions[selectedRoute]
                    ? '▼ Hide activities'
                    : `▶ Show activities (${report[selectedRoute].activityInfo.reduce((s, a) => s + (a.activityUrls?.length || 0), 0)})`}
                </button>
              </div>
              {(() => {
                // One map per route (not one per segment): flatten every
                // segment's polyline-bearing activities into a single list so
                // only ONE WebGL context is created and the list items can align
                // to that map's global polyline index (fixes the duplicate
                // #map-<route> id that broke hover on multi-segment routes).
                const sketchRoute = report[selectedRoute];
                const mapUrls = sketchRoute.activityInfo.flatMap((info) =>
                  (info.activityUrls || []).filter((au) => au.polyline && au.polyline.length > 0)
                );
                const urlToMapIndex = {};
                mapUrls.forEach((au, idx) => { urlToMapIndex[au.url] = idx; });
                const routeId = sanitizeId(selectedRoute);
                return (
                  <>
                    {!isMobile && mapUrls.length > 0 && (
                      <Map
                        polylines={mapUrls.map((au) => au.polyline)}
                        mapId={routeId}
                        activityInfo={mapUrls}
                        onPolylineHover={() => handleRouteHover(selectedRoute)}
                        photos={sketchRoute.photos}
                        displayImages={displayImagesState[selectedRoute]}
                        setDisplayImages={(newValue) =>
                          setDisplayImagesState((prev) => ({ ...prev, [selectedRoute]: newValue }))
                        }
                      />
                    )}
                    {showActivityDescriptions[selectedRoute] && sketchRoute.activityInfo.map((activityInfo, i) => (
                      <div key={i} className="activity-info">
                        <h4 className="activity-info-label">{activityInfo.activityUrls.length} {activityInfo.activityUrls.length === 1 ? 'activity' : 'activities'}</h4>
                        <ul>
                          {activityInfo.activityUrls.map((url, j) => {
                            const gi = urlToMapIndex[url.url];
                            const hasLine = gi !== undefined;
                            const dispatchMap = (type) => {
                              if (!hasLine) return;
                              const mapElement = document.querySelector(`#map-${routeId}`);
                              if (mapElement) {
                                mapElement.dispatchEvent(new CustomEvent(`${type}-${routeId}-${gi}`, { detail: { photos: url.photos } }));
                              }
                            };
                            return (
                              <li
                                key={j}
                                id={hasLine ? `activity-${routeId}-${gi}` : `activity-${routeId}-np-${i}-${j}`}
                                onMouseEnter={() => dispatchMap('mouseenter')}
                                onMouseLeave={() => dispatchMap('mouseleave')}
                                onClick={() => handleLinkClick(url.url)}
                              >
                                <a href="#" onClick={(e) => e.preventDefault()} className="activity-row">
                                  <span className="activity-row-title">{url.activityName || 'Untitled activity'}</span>
                                  {url.athlete && <span className="activity-row-athlete">{url.athlete}</span>}
                                </a>
                                {getActivityDescription(url) && (
                                  <div className="activity-strava-description">
                                    {getActivityDescription(url)}
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </>
                );
              })()}
              {renderInlineCommentBox(selectedRoute)}
            </div>
          </div>
        </div>
      )}

      {!isMobile && (
        <div className="report-container">
          <div className="report-content">
                {!hideBigMap && bigMapData.polylines.length > 0 && (
                  <div
                    id="big-map"
                    className="route-section big-map-section"
                    ref={(el) => (routeRefs.current[BIG_MAP_ROUTE_KEY] = el)}
                  >
                    <div className="route-header big-map-header">
                      <div className="big-map-title-group">
                        <h2>
                          Mega Map
                        </h2>
                        <p className="big-map-subtitle">All routes · hover to highlight</p>
                      </div>
                    </div>
                    <div className="map-container big-map-container">
                      <Map
                        polylines={bigMapData.polylines}
                        mapId={BIG_MAP_MAP_ID}
                        activityInfo={bigMapData.activityInfo}
                        onPolylineHover={(info) => handleRouteHover(String(info?.activityName || ''))}
                    onPolylineHover={(info) => handleRouteHover(String(info?.activityName || ''))}
                        photos={bigMapData.photos}
                        displayImages={displayImagesState[BIG_MAP_ROUTE_KEY] ?? true}
                        setDisplayImages={(newValue) =>
                          setDisplayImagesState((prev) => ({ ...prev, [BIG_MAP_ROUTE_KEY]: newValue }))
                        }
                        onMapError={() => setHideBigMap(true)}
                        getHeatTracks={getHeatTracks}
                        size="large"
                      />
                    </div>
                  </div>
                )}
                {displayOrder.map((route, index) => (
                  <div
                    key={index}
                    id={route}
                    className="route-section"
                    ref={(el) => (routeRefs.current[route] = el)}
                  >         
                    <div className="route-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h2>{route}</h2>
                      <button
                        className="show-map-button"
                        onClick={() => toggleMap(route)}
                      >
                        {showMap[route] ? 'Hide Map' : 'Show Map'}
                      </button>
                    </div>
                    {renderSnowLine(route)}
                    <div className="photos-section">
                      <div className="photos-slideshow">
                        {report[route].photos.map((photo, k) => renderPhotoTileWithMap(photo, k, route))}
                      </div>
                    </div>
                    <div className="activities-container">
                      {showMap[route] && (
                        <div className="map-container">
                          <Map
                            polylines={report[route].activityInfo.flatMap(info =>
                              info.activityUrls
                                .filter((au) => au.polyline && au.polyline.length > 0)
                                .map((au) => au.polyline)
                            )}
                            mapId={sanitizeId(route)}
                            activityInfo={report[route].activityInfo.flatMap(info =>
                              info.activityUrls.filter((au) => au.polyline && au.polyline.length > 0)
                            )}
                            onPolylineHover={() => handleRouteHover(route)}
                            photos={report[route].photos}
                            displayImages={displayImagesState[route]}
                            setDisplayImages={(newValue) =>
                              setDisplayImagesState((prev) => ({ ...prev, [route]: newValue }))
                            }
                          />
                        </div>
                      )}
                      {shouldShowConditions(report[route]) && (
                        <div className="description-container">
                          <div className="route-description route-haiku">
                            <span className="haiku-label">🎋 Conditions haiku</span>
                            <span className="haiku-body">{getRouteConditionsText(report[route])}</span>
                          </div>
                        </div>
                      )}
                      {renderConditionsTrend(route)}
                      <div className="activity-descriptions-toggle">
                        <button
                          type="button"
                          className="description-toggle"
                          onClick={() => toggleActivityDescriptions(route)}
                        >
                          {showActivityDescriptions[route]
                            ? '▼ Hide activities'
                            : `▶ Show activities (${report[route].activityInfo.reduce((s, a) => s + (a.activityUrls?.length || 0), 0)})`}
                        </button>
                      </div>
                      {showActivityDescriptions[route] && report[route].activityInfo.map((activityInfo, i) => (
                        <div key={i} className="activity-info">
                          <h4 className="activity-info-label">{activityInfo.activityUrls.length} {activityInfo.activityUrls.length === 1 ? 'activity' : 'activities'}</h4>
                          <ul>
                            {activityInfo.activityUrls.map((url, j) => (
                              <li
                                key={j}
                                id={`activity-${sanitizeId(route)}-${j}`}
                                onMouseEnter={() => {
                                  const mapElement = document.querySelector(`#map-${sanitizeId(route)}`);
                                  if (mapElement) {
                                    const event = new CustomEvent(`mouseenter-${sanitizeId(route)}-${j}`, { detail: { photos: url.photos } });
                                    mapElement.dispatchEvent(event);
                                  }
                                }}
                                onMouseLeave={() => {
                                  const mapElement = document.querySelector(`#map-${sanitizeId(route)}`);
                                  if (mapElement) {
                                    const event = new CustomEvent(`mouseleave-${sanitizeId(route)}-${j}`, { detail: { photos: url.photos } });
                                    mapElement.dispatchEvent(event);
                                  }
                                }}
                                onClick={() => handleLinkClick(url.url)}
                              >
                                <a href="#" onClick={(e) => e.preventDefault()} className="activity-row">
                                  <span className="activity-row-title">{url.activityName || 'Untitled activity'}</span>
                                  {url.athlete && <span className="activity-row-athlete">{url.athlete}</span>}
                                </a>
                                {getActivityDescription(url) && (
                                  <div className="activity-strava-description">
                                    {getActivityDescription(url)}
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                    {renderInlineCommentBox(route)}
                  </div>
                ))}
          </div>
        </div>
      )}
      {/* Contact Info Section */}
      <div className="contact-info" style={{ 
        color: 'white',
        backgroundColor: '#1e1e1e',
        fontSize: '14px',
        border: '2px solid white',
        padding: '15px',
        borderRadius: '5px',
        marginTop: '20px'
      }}>
        <h1>You no likey?</h1>
        <p style={{ fontWeight: 'bold' }}>Email: wyattsullivan02@gmail.com</p>
        <p style={{ fontWeight: 'bold' }}>Phone: (307) 699-2974</p>
      </div>
      {helpButtonsRow}
      {expandedPhotoSrc && (
        <div
          className="photo-lightbox-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded photo"
          onClick={() => setExpandedPhotoSrc(null)}
        >
          <button
            type="button"
            className="photo-lightbox-close"
            aria-label="Close expanded photo"
            onClick={(e) => {
              e.stopPropagation();
              setExpandedPhotoSrc(null);
            }}
          >
            ×
          </button>
          {expandedPhotoSrc && typeof expandedPhotoSrc === 'object' && expandedPhotoSrc.type === 'video' ? (
            <VideoTile
              src={expandedPhotoSrc.video}
              poster={expandedPhotoSrc.photo}
              className="photo-lightbox-img"
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <img
              src={typeof expandedPhotoSrc === 'object' ? expandedPhotoSrc.photo : expandedPhotoSrc}
              alt=""
              className="photo-lightbox-img"
              onClick={(e) => e.stopPropagation()}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default Report;
