// Tiger News front end. No framework: a hash router and functions that
// return HTML strings.
//
// Screens:
//   #/football                      last-used section of a sport (Scores by default)
//   #/football/scores|news|recruiting|videos|social
//   #/game/football/<id>            one game: score, highlight clips, ESPN link
//   #/schedule/football             whole season
//   #/story/<id>                    one story (where headline-based recruiting alerts land)
//   #/recruit/<id>                  one football commitment or prospect: photo, size, ranks, school, news
//   #/recruit/basketball/<id>       the same for basketball
//   #/settings

import { socialLinks } from './social.js';
import { watchForUpdate } from './update.js';

const SPORTS = ['football', 'basketball'];
const LABEL = { football: 'Football', basketball: 'Basketball' };
const SECTIONS = ['scores', 'news', 'recruiting', 'videos', 'social'];
const SECTION_LABEL = { scores: 'Scores', news: 'News', recruiting: 'Recruiting', videos: 'Videos', social: 'Social Media' };
const PREF_KEYS = ['final', 'start', 'recruiting', 'football', 'basketball'];
const PREF_LABEL = {
  final: 'Final scores',
  start: 'Game starting soon',
  recruiting: 'New recruiting commitments',
  football: 'Football',
  basketball: 'Basketball',
};
// Recruiting shorthand spelled out, for the recruit details page.
const POSITION_NAME = {
  QB: 'Quarterback', RB: 'Running back', APB: 'All-purpose back', FB: 'Fullback', WR: 'Wide receiver',
  TE: 'Tight end', OT: 'Offensive tackle', IOL: 'Interior offensive line', OG: 'Offensive guard',
  OC: 'Center', OL: 'Offensive line', EDGE: 'Edge rusher', DL: 'Defensive line', DT: 'Defensive tackle',
  DE: 'Defensive end', LB: 'Linebacker', ILB: 'Inside linebacker', OLB: 'Outside linebacker',
  CB: 'Cornerback', S: 'Safety', DB: 'Defensive back', ATH: 'Athlete (more than one position)',
  K: 'Kicker', P: 'Punter', LS: 'Long snapper',
  // ESPN's own codes, on players from later classes
  'QB-PP': 'Quarterback (passer)', 'QB-DT': 'Quarterback (runs and passes)', 'TE-H': 'Tight end', 'TE-Y': 'Tight end',
};
const HOOPS_POSITION_NAME = {
  PG: 'Point guard', SG: 'Shooting guard', SF: 'Small forward', PF: 'Power forward', C: 'Center', G: 'Guard', F: 'Forward',
};
const STATE_NAME = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'Washington, D.C.', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
const SCHOOL_TYPE = { HighSchool: 'High school', JUCO: 'Junior college', PrepSchool: 'Prep school' };

// YouTube channels (keys match src/config.js): Auburn's own on the Videos tab,
// the shows on the Social Media tab.
const VIDEO_CHANNELS = [
  { key: 'official', title: "From Auburn's YouTube", more: 'Show more Auburn videos' },
];
const SOCIAL_CHANNELS = [
  { key: 'lockedon', title: 'Locked On Auburn', more: 'Show more Locked On Auburn', empty: 'No new Locked On Auburn shows right now.' },
  { key: 'pate', title: 'Josh Pate on Auburn', more: 'Show more from Josh Pate', note: 'Only the shows where Josh Pate talks about Auburn.',
    empty: "Josh Pate hasn't talked about Auburn in the last month. His Auburn shows appear here when he does." },
];

const FIRST_SHOWN = 10;
const SCALE_MIN = 1.0;
const SCALE_MAX = 2.4;
const SCALE_STEP = 0.15;

const main = document.getElementById('main');

// ---------- saved settings ----------
const saved = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(`tn.${key}`);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`tn.${key}`, JSON.stringify(value));
    } catch {}
  },
};

function applyLook() {
  document.documentElement.style.setProperty('--scale', saved.get('scale', 1.3));
  document.documentElement.dataset.theme = saved.get('theme', 'auto');
}

// ---------- helpers ----------
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const safeUrl = (u) => (/^https?:\/\//i.test(u ?? '') ? u : '#');

function dayOffset(date) {
  const a = new Date(date);
  const b = new Date();
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  return Math.round((a - b) / 86400000);
}

function fmtDay(iso, { long = true } = {}) {
  const off = dayOffset(iso);
  if (off === 0) return 'Today';
  if (off === 1) return 'Tomorrow';
  if (off === -1) return 'Yesterday';
  return new Date(iso).toLocaleDateString(undefined, { weekday: long ? 'long' : 'short', month: 'short', day: 'numeric' });
}

const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function ago(iso) {
  if (!iso) return '';
  const mins = Math.round((Date.now() - new Date(iso)) / 60000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins} minutes ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return hrs === 1 ? '1 hour ago' : `${hrs} hours ago`;
  if (dayOffset(iso) === -1) return 'Yesterday';
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function fmtDuration(seconds) {
  if (!Number.isFinite(seconds)) return '';
  const m = Math.floor(seconds / 60);
  const s = String(Math.round(seconds % 60)).padStart(2, '0');
  return `${m}:${s}`;
}

const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// ---------- data ----------
let data = null;
let loadError = null;
let lastLoaded = 0;
let renderWaiting = false; // new data arrived while a video was open
const shown = {}; // list key -> how many items are visible
const classYear = {}; // sport -> class year picked in the drop-down (none = the current one)

const videoOpen = () => Boolean(main.querySelector('video'));
const pickerOpen = () => document.activeElement?.id === 'class-year';

async function loadData({ force = false } = {}) {
  try {
    const res = await fetch('/api/data', { cache: 'no-store' });
    if (res.status === 503) throw Object.assign(new Error('Not gathered yet'), { warming: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
    loadError = null;
    lastLoaded = Date.now();
  } catch (err) {
    loadError = err;
  }
  // Never yank a video (or an open drop-down) away because new scores arrived.
  if ((videoOpen() || pickerOpen()) && !force) renderWaiting = true;
  else render({ keepScroll: true });
}

const gameById = (sport, id) => data?.sports?.[sport]?.games?.find((g) => g.id === id) ?? null;

function findStory(id) {
  for (const sport of SPORTS) {
    const s = data?.sports?.[sport];
    for (const list of ['news', 'recruiting', 'targets', 'videos']) {
      const item = s?.[list]?.find((x) => x.id === id);
      if (item) return { ...item, sport };
    }
  }
  return null;
}

function findClip(sport, gameId, clipId) {
  return gameById(sport, gameId)?.highlights?.find((c) => c.id === clipId) ?? null;
}

const anyLive = () => SPORTS.some((s) => data?.sports?.[s]?.liveId);

// Most recent finished (or live) games that have highlight clips, newest first.
function gamesWithHighlights(sport, limit = 3) {
  const games = data?.sports?.[sport]?.games ?? [];
  return games.filter((g) => (g.completed || g.state === 'in') && (g.highlights?.length || g.longVideos?.length)).slice(-limit).reverse();
}

// ---------- routing ----------
const lastSection = (sport) => {
  const s = saved.get(`section.${sport}`, 'scores');
  return SECTIONS.includes(s) ? s : 'scores';
};

function route() {
  const [a, b, c] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (a === 'game' && SPORTS.includes(b)) return { view: 'game', sport: b, id: c };
  if (a === 'schedule' && SPORTS.includes(b)) return { view: 'schedule', sport: b };
  if (a === 'story') return { view: 'story', id: b };
  if (a === 'recruit' && b === 'basketball') return { view: 'recruit', sport: 'basketball', id: c && decodeURIComponent(c) };
  if (a === 'recruit') return { view: 'recruit', sport: 'football', id: b && decodeURIComponent(b) };
  if (a === 'settings') return { view: 'settings' };
  const sport = SPORTS.includes(a) ? a : saved.get('tab', 'football');
  const section = SECTIONS.includes(b) ? b : lastSection(sport);
  return { view: 'sport', sport, section };
}

// ---------- push alerts ----------
const push = { status: 'checking', subscription: null };

async function refreshPushStatus() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) push.status = 'insecure';
  else if (isIOS() && !isStandalone()) push.status = 'needs-install';
  else if (!('PushManager' in window) || !('Notification' in window)) push.status = 'unsupported';
  else if (Notification.permission === 'denied') push.status = 'denied';
  else {
    try {
      const reg = await navigator.serviceWorker.ready;
      push.subscription = await reg.pushManager.getSubscription();
      push.status = push.subscription && Notification.permission === 'granted' ? 'on' : 'off';
    } catch {
      push.status = 'off';
    }
  }
}

function urlBase64ToUint8Array(b64) {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

const alertPrefs = () => {
  const p = saved.get('alertPrefs', {});
  return Object.fromEntries(PREF_KEYS.map((k) => [k, p[k] !== false]));
};

async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function turnOnAlerts() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    await refreshPushStatus();
    return render({ keepScroll: true });
  }
  const { vapidPublicKey } = await (await fetch('/api/config')).json();
  if (!vapidPublicKey) throw new Error('Alerts are not set up on the server yet');
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) }));
  await postJson('/api/subscribe', { subscription: sub.toJSON(), prefs: alertPrefs() });
  await refreshPushStatus();
  render({ keepScroll: true });
}

async function turnOffAlerts() {
  if (push.subscription) {
    await postJson('/api/unsubscribe', { endpoint: push.subscription.endpoint }).catch(() => {});
    await push.subscription.unsubscribe().catch(() => {});
  }
  await refreshPushStatus();
  render({ keepScroll: true });
}

async function savePrefs() {
  if (push.subscription) await postJson('/api/subscribe', { subscription: push.subscription.toJSON(), prefs: alertPrefs() });
}

// ---------- pieces ----------
function gameLabel(g, fallback) {
  if (g.state === 'in') return `<span class="badge live">LIVE</span> ${esc(g.detail ?? '')}`;
  if (g.completed) {
    const badge = g.result === 'W' ? '<span class="badge win">WIN</span>' : g.result === 'L' ? '<span class="badge loss">LOSS</span>' : '<span class="badge tie">TIE</span>';
    return `${badge} ${esc(fallback)}`;
  }
  return esc(fallback);
}

const oppName = (g) => (g.opponent.rank ? `No. ${g.opponent.rank} ${g.opponent.name}` : g.opponent.name);
const usName = (g) => (g.us.rank ? `No. ${g.us.rank} Auburn` : 'Auburn');
const matchupText = (g) => `${usName(g)} ${g.location === 'away' ? 'at' : 'vs.'} ${oppName(g)}`;
const resultText = (g) =>
  g.completed ? `${g.result === 'W' ? 'Won' : g.result === 'L' ? 'Lost' : 'Tied'} ${g.us.score}–${g.opponent.score}` : '';

function scoreLines(g) {
  // Auburn always on top, so there's never a need to hunt for it.
  return [
    { name: usName(g), pts: g.us.score, lost: g.result === 'L' },
    { name: oppName(g), pts: g.opponent.score, lost: g.result === 'W' },
  ]
    .map((l) => `<div class="scoreline${l.lost ? ' loser' : ''}"><span class="tm">${esc(l.name)}</span><span class="pts">${esc(l.pts ?? '–')}</span></div>`)
    .join('');
}

function gameCard(g, label, { link = true } = {}) {
  const tag = link ? 'a' : 'div';
  const href = link ? ` href="#/game/${g.sport}/${esc(g.id)}"` : '';
  let body;
  if (g.state === 'in' || g.completed) {
    body = `
      ${scoreLines(g)}
      <span class="meta">${esc(fmtDay(g.date))}${g.completed ? ` · ${esc(g.detail || 'Final')}` : ''}${g.state === 'in' && g.tv ? ` · TV: ${esc(g.tv)}` : ''}</span>`;
  } else {
    const postponed = g.state === 'post' && !g.completed;
    body = `
      <div class="matchup">${esc(matchupText(g))}</div>
      <div class="when">${postponed ? esc(g.detail || 'Postponed') : `${esc(fmtDay(g.date))}<br>${g.timeTBD ? 'Time not set yet' : esc(fmtTime(g.date))}`}</div>
      ${g.tv ? `<span class="meta">TV: ${esc(g.tv)}</span>` : ''}
      ${g.note ? `<span class="meta">${esc(g.note)}</span>` : ''}`;
  }
  return `<${tag} class="card game"${href}><div class="game-label">${gameLabel(g, label)}</div>${body}</${tag}>`;
}

const highlightsButton = (g) =>
  g?.highlights?.length
    ? `<a class="btn primary" href="#/game/${g.sport}/${esc(g.id)}">▶ Watch highlights</a>`
    : '';

function storyCard(s) {
  return `<a class="card story" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">
    <span class="headline">${esc(s.title)}</span>
    <span class="meta">${esc(s.source)} · ${esc(ago(s.published))}</span>
  </a>`;
}

// "Tiger Talk TV · 12:04 long · 3 hours ago" for a hashtag video (anyone can
// post one, so the channel name matters); just the time for the shows we follow.
function videoMeta(v) {
  if (v.channel !== 'hashtag') return ago(v.published);
  const len = fmtDuration(v.seconds);
  return [v.source, len && `${len} long`, ago(v.published)].filter(Boolean).join(' · ');
}

function videoCard(v) {
  const img = v.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/hqdefault.jpg` : v.image;
  return `<a class="card story video" href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener">
    ${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}
    <span class="headline">${esc(v.title)}</span>
    ${v.chapter ? `<span class="chapter">Auburn part starts at ${esc(v.chapter.at)}: “${esc(v.chapter.title)}”</span>` : ''}
    <span class="meta">${esc(videoMeta(v))}</span>
  </a>`;
}

// A highlight clip: tapping the picture swaps in a real video player. On
// iPhone it then plays full screen with Apple's big controls and captions.
function clipCard(g, clip) {
  const len = fmtDuration(clip.seconds);
  return `<div class="card clip">
    <button class="clip-play" data-act="play" data-sport="${g.sport}" data-game="${esc(g.id)}" data-clip="${esc(clip.id)}" aria-label="Play video: ${esc(clip.title)}">
      ${clip.thumb ? `<img src="${esc(clip.thumb)}" alt="">` : '<span class="clip-blank"></span>'}
      <span class="play-badge" aria-hidden="true">▶</span>
    </button>
    <span class="headline">${esc(clip.title)}</span>
    <span class="meta">${len ? `${len} · ` : ''}Tap the picture to play</span>
  </div>`;
}

// Long game videos from YouTube (SEC, ESPN College Football), attached to each game.
const LONG_KIND_LABEL = {
  condensed: 'Condensed game: the whole game, shortened',
  full: 'Full game highlights',
  highlights: 'Game highlights',
};

function longVideoCard(v) {
  return `<a class="card story video" href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener">
    <img src="https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/hqdefault.jpg" alt="" loading="lazy">
    <span class="headline">▶ ${esc(LONG_KIND_LABEL[v.kind] ?? v.title)}</span>
    <span class="meta">${esc(v.channel)} on YouTube</span>
  </a>`;
}

// Until a long video turns up (or for games played before the app watched for them).
function youtubeSearchButton(g) {
  if (!g.completed || g.longVideos?.length) return '';
  const q = `Auburn vs ${g.opponent?.name ?? ''} ${new Date(g.date).getFullYear()} full game highlights`;
  return `<a class="btn" href="https://www.youtube.com/results?search_query=${encodeURIComponent(q)}" target="_blank" rel="noopener">Find longer highlights on YouTube</a>`;
}

function listSection(key, title, items, cardFn, moreLabel, note = '', first = FIRST_SHOWN) {
  if (!items?.length) return '';
  const n = shown[key] ?? first;
  const more = items.length > n
    ? `<button class="btn secondary" data-act="more" data-key="${key}" data-first="${first}">${esc(moreLabel)}</button>`
    : '';
  return `<section aria-label="${esc(title)}"><h2>${esc(title)}</h2>${note ? `<p class="section-note">${esc(note)}</p>` : ''}${items.slice(0, n).map(cardFn).join('')}${more}</section>`;
}

const starsHtml = (n) => (n ? `<span class="stars" aria-label="${n} stars">${'★'.repeat(n)}</span>` : '');

// "Jason Gardner" -> "JG", shown until (or instead of) a photo.
const initials = (name) => {
  const words = name.replace(/,?\s+(jr\.?|sr\.?|ii|iii|iv|v)$/i, '').trim().split(/\s+/);
  return (words[0]?.[0] ?? '') + (words.length > 1 ? words[words.length - 1][0] : '');
};

// The photo sits on top of the initials; one that won't load removes itself.
const face = (p) => `<span class="face" aria-hidden="true">${esc(initials(p.name))}${p.photo ? `<img src="${esc(safeUrl(p.photo))}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;

const recruitHref = (sport, id) => `#/recruit/${sport === 'basketball' ? 'basketball/' : ''}${encodeURIComponent(id)}`;

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// One tappable name in a class or prospect list.
function recruitRow(p, sport) {
  const text = `<span class="recruit-text"><span class="name">${esc(p.name)}</span>${p.position ? ` · ${esc(p.position)}` : ''}${p.stars ? ` · ${starsHtml(p.stars)}` : ''}<span class="meta">${esc([p.school, p.hometown].filter(Boolean).join(' · '))}</span></span>`;
  return `<li><a class="recruit-row" href="${recruitHref(sport, p.id)}">
        <span class="recruit-main">${face(p)}${text}</span>
        <span class="chevron" aria-hidden="true">›</span>
      </a></li>`;
}

function recruitClass(rc, sport) {
  if (!rc?.players?.length) return '';
  const key = `recruit-class-${sport}-${rc.year}`;
  const n = shown[key] ?? 5;
  const rows = rc.players
    .slice(0, n)
    .map((p) => recruitRow(p, sport))
    .join('');
  const more = rc.players.length > n ? `<button class="btn secondary" data-act="more" data-key="${key}" data-first="${rc.players.length}">Show the whole class</button>` : '';
  return `<div class="card"><strong>${esc(rc.year)} class: ${count(rc.players.length, 'commitment')}</strong>
    <p class="meta tap-hint">Tap a name for his details.</p><ul class="recruit-list">${rows}</ul>${more}</div>`;
}

const numbered = (n) => `No. ${n}`;

// ESPN grades fewer players than the ranking services do, so a rank worked out
// from its grades can be 10 places off: "About No. 41".
const roughRank = (rc) => rc.rank.estimated && rc.source === 'ESPN';
const classRankText = (rc, n) => `${roughRank(rc) ? 'About ' : ''}${numbered(n)}`;

// The big "where does our class rank" marker at the top of Recruiting.
function classRankBadge(rc) {
  const r = rc?.rank;
  if (!r?.national) return '';
  const estimate = rc.source === 'ESPN'
    ? "Estimated from ESPN's player grades"
    : 'Estimated from player ratings until the official team ranking is posted';
  return `<div class="rank-badge" role="group" aria-label="${esc(rc.year)} recruiting class rank">
    <span class="rank-label">${esc(rc.year)} Recruiting Class</span>
    <span class="rank-big">${classRankText(rc, r.national)}<span class="rank-in${roughRank(rc) ? ' own-line' : ''}"> in the nation</span></span>
    ${r.sec ? `<span class="rank-sec">${classRankText(rc, r.sec)} in the SEC</span>` : ''}
    <span class="meta">${count(rc.players.length, 'commitment')}${r.estimated ? ` · ${estimate}` : ''}</span>
  </div>`;
}

const classRankLine = (rc, sport) =>
  rc?.rank?.national
    ? `<a class="rank-line" href="#/${sport}/recruiting">${esc(rc.year)} recruiting class: <strong>${classRankText(rc, rc.rank.national)}</strong> in the nation ›</a>`
    : '';

function sectionNav(sport, current, { heading = '' } = {}) {
  const links = SECTIONS.map(
    (s) => `<a class="section-btn" href="#/${sport}/${s}"${s === current ? ' aria-current="page"' : ''}>${SECTION_LABEL[s]}</a>`,
  ).join('');
  return `${heading}<nav class="sections" aria-label="${LABEL[sport]} sections">${links}</nav>`;
}

function banners() {
  if (isIOS() && !isStandalone() && !saved.get('hideInstall', false)) {
    return `<div class="notice">
      <p><strong>Put Tiger News on your Home Screen</strong></p>
      <ol>
        <li>Tap the <strong>Share</strong> button (the square with an arrow) at the bottom of Safari.</li>
        <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
        <li>Tap <strong>Add</strong>. Then open Tiger News from its new icon.</li>
      </ol>
      <button class="btn secondary" data-act="hide-install">Hide this</button>
    </div>`;
  }
  if (push.status === 'off' && !saved.get('hideAlertsBanner', false)) {
    return `<div class="notice">
      <p><strong>Get a notification when Auburn's game ends?</strong></p>
      <button class="btn primary" data-act="alerts-on">Turn on alerts</button>
      <button class="btn secondary" data-act="hide-alerts-banner">Not now</button>
    </div>`;
  }
  return '';
}

function footer() {
  const checked = data?.checkedAt ?? data?.updatedAt;
  return `
    <p class="updated">${checked ? `Checked for news ${esc(ago(checked).toLowerCase())}` : ''}</p>
    <button class="btn secondary" data-act="reload">Check for new stories</button>
    <a class="btn secondary" href="#/settings">Settings: text size &amp; alerts</a>`;
}

function notReady() {
  if (loadError?.warming && !data) {
    return `<div class="notice"><p><strong>Tiger News is gathering the news for the first time.</strong></p><p>This takes a few minutes. Try again shortly.</p>
      <button class="btn primary" data-act="reload">Try again</button></div>`;
  }
  if (loadError && !data) {
    return `<div class="notice"><p><strong>Can't reach the news right now.</strong></p><p>Check the internet connection, then try again.</p>
      <button class="btn primary" data-act="reload">Try again</button></div>`;
  }
  return '<p class="loading">Loading the latest Auburn news…</p>';
}

// ---------- sport sections ----------
function scoresSection(sport, s) {
  const live = s.liveId && gameById(sport, s.liveId);
  const last = s.lastId && gameById(sport, s.lastId);
  const next = s.nextId && gameById(sport, s.nextId);
  const record = [s.record && `Record: ${s.record}`, s.standing].filter(Boolean).join(' · ');
  const parts = [];
  if (live) parts.push(gameCard(live, 'Live now'), highlightsButton(live));
  else if (last) parts.push(gameCard(last, 'Last game'), highlightsButton(last));
  if (next && next.id !== live?.id) parts.push(gameCard(next, 'Next game'));
  return `
    ${banners()}
    ${parts.join('') || '<p class="empty">No games on the schedule yet.</p>'}
    ${record ? `<p class="record">${esc(record)}</p>` : ''}
    ${classRankLine(classFor(s), sport)}
    <a class="btn" href="#/schedule/${sport}">See the full ${LABEL[sport].toLowerCase()} schedule</a>`;
}

function newsSection(sport, s) {
  return listSection(`${sport}-news`, 'Top Stories', s.news, storyCard, 'Show more stories') || '<p class="empty">No new stories right now.</p>';
}

// Every class year there is data for. (Football's current class on its own is
// what news saved before the drop-down existed looks like.)
const classesOf = (s) =>
  s?.recruitClasses ?? (s?.recruitClass ? { year: s.recruitClass.year, classes: [{ ...s.recruitClass, prospects: [] }] } : null);

// The class for a year: the current one unless another is asked for.
const classFor = (s, year = null) => {
  const all = classesOf(s);
  return all?.classes.find((c) => c.year === year) ?? all?.classes.find((c) => c.year === all.year) ?? null;
};

// Drop-down of class years. Each choice says what's in it, so there's no need
// to open them all.
function classYearPicker(s, selected) {
  const { year: current, classes } = classesOf(s);
  const years = classes.filter((c) => c.year === current || c.players.length || c.prospects.length);
  if (years.length < 2) return '';
  const label = (c) =>
    `${c.year}: ${c.players.length ? count(c.players.length, 'commitment') : count(c.prospectCount ?? c.prospects.length, 'prospect')}`;
  return `<label class="picker"><span>Choose a class year</span>
    <select id="class-year">${years.map((c) => `<option value="${c.year}"${c.year === selected.year ? ' selected' : ''}>${esc(label(c))}</option>`).join('')}</select>
  </label>`;
}

function prospectList(rc, sport) {
  if (!rc.prospects.length) return '';
  const key = `prospects-${sport}-${rc.year}`;
  const n = shown[key] ?? FIRST_SHOWN;
  const total = rc.prospectCount ?? rc.prospects.length;
  const top = total > rc.prospects.length ? ` These are the ${rc.prospects.length} highest rated of ${total}.` : '';
  return `<section aria-label="Prospects Considering Auburn"><h2>Prospects Considering Auburn</h2>
    <p class="section-note">${esc(rc.year)} players who haven't picked a school yet and have Auburn on their list.${top}</p>
    <div class="card"><p class="meta tap-hint">Tap a name for his details.</p>
    <ul class="recruit-list">${rc.prospects.slice(0, n).map((p) => recruitRow(p, sport)).join('')}</ul>
    ${rc.prospects.length > n ? `<button class="btn secondary" data-act="more" data-key="${key}">Show more prospects</button>` : ''}</div></section>`;
}

function recruitingSection(sport, s) {
  const rc = classFor(s, classYear[sport]);
  let cls = '';
  let prospects = '';
  if (rc) {
    cls = classYearPicker(s, rc) + classRankBadge(rc)
      + `<h2>Signing Class</h2>${recruitClass(rc, sport) || `<p class="empty">No one has committed to Auburn's ${esc(rc.year)} class yet.</p>`}`;
    prospects = prospectList(rc, sport);
  }
  const targets = listSection(`${sport}-targets`, prospects ? 'Prospect News' : 'Prospects Considering Auburn', s.targets, storyCard, 'Show more prospects',
    "Players who haven't picked a school yet: Auburn offers, visits, and top-school lists.");
  const news = listSection(`${sport}-recruiting`, cls ? 'Recruiting News' : 'Recruiting & Roster News', s.recruiting, storyCard, 'Show more recruiting news');
  return cls + prospects + targets + news || '<p class="empty">No recruiting news right now.</p>';
}

function videosSection(sport, s) {
  const games = gamesWithHighlights(sport);
  const highlights = games.length
    ? `<h2>Game Highlights</h2>${games
        .map((g) => {
          const head = `${g.location === 'away' ? 'at' : 'vs.'} ${oppName(g)} · ${fmtDay(g.date, { long: false })}${g.completed ? ` · ${resultText(g)}` : ' · LIVE'}`;
          const clips = g.highlights ?? [];
          const more = clips.length > 1
            ? `<a class="btn secondary" href="#/game/${sport}/${esc(g.id)}">All ${clips.length} short clips from this game</a>`
            : '';
          return `<h3>${esc(head)}</h3>${(g.longVideos ?? []).map(longVideoCard).join('')}${youtubeSearchButton(g)}${clips.length ? clipCard(g, clips[0]) : ''}${more}`;
        })
        .join('')}`
    : '';
  const yt = VIDEO_CHANNELS.map((c) =>
    listSection(`${sport}-videos-${c.key}`, c.title, channelVideos(s, c.key), videoCard, c.more, c.note, 4),
  ).join('');
  return highlights + yt || '<p class="empty">No videos right now. Highlights show up here after each game.</p>';
}

const channelVideos = (s, key) => (s.videos ?? []).filter((v) => (v.channel ?? 'official') === key);

// Auburn shows and #Auburn videos from YouTube, then links out to Reddit
// (the app can't show Reddit's posts itself: see social.js).
function socialSection(sport, s) {
  // The shows keep their heading when empty, so they don't seem to have vanished.
  const shows = SOCIAL_CHANNELS.map((c) =>
    listSection(`${sport}-social-${c.key}`, c.title, channelVideos(s, c.key), videoCard, c.more, c.note, 4)
      || (sport === 'football' ? `<section aria-label="${esc(c.title)}"><h2>${esc(c.title)}</h2><p class="empty">${esc(c.empty)}</p></section>` : ''),
  ).join('');
  const tagged = listSection(`${sport}-social-hashtag`, '#Auburn on YouTube', s.hashtagVideos, videoCard, 'Show more #Auburn videos',
    `Newest videos tagged ${sport === 'basketball' ? '#auburnbasketball' : '#auburnfootball'}, #WDE or #WarEagle, posted by anyone on YouTube.`, 4);
  const cards = socialLinks(sport)
    .map((l) => `<a class="card story social" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener">
    <span class="headline">${esc(l.title)} ›</span>
    <span class="meta">${esc(l.meta)}</span>
  </a>`)
    .join('');
  return `${shows}${tagged}<section aria-label="Social Media Posts"><h2>Fans on Reddit</h2>
    <p class="section-note">What Auburn fans are saying on Reddit. Each button opens Reddit in Safari or the Reddit app.</p>
    ${cards}</section>`;
}

function sportView(sport, section) {
  if (!data) return notReady();
  const s = data.sports[sport];
  const body =
    section === 'news' ? newsSection(sport, s)
    : section === 'recruiting' ? recruitingSection(sport, s)
    : section === 'videos' ? videosSection(sport, s)
    : section === 'social' ? socialSection(sport, s)
    : scoresSection(sport, s);
  return `
    <h1 class="sr-only">Auburn ${LABEL[sport]}: ${SECTION_LABEL[section]}</h1>
    ${sectionNav(sport, section)}
    ${body}
    ${sectionNav(sport, section, { heading: `<h2>More Auburn ${LABEL[sport]}</h2>` })}
    ${footer()}`;
}

// ---------- other screens ----------
const backButton = (sport) => {
  const sp = sport ?? saved.get('tab', 'football');
  return `<a class="btn secondary back" href="#/${sp}">‹ Back to ${LABEL[sp]}</a>`;
};

function gameView(sport, id) {
  if (!data) return notReady();
  const g = gameById(sport, id);
  if (!g) return `${backButton(sport)}<p class="empty">That game isn't on the schedule anymore.</p>`;
  const label = g.state === 'in' ? 'Live now' : g.completed ? 'Final' : 'Upcoming game';
  // The card already shows date, time, TV and bowl name for upcoming games.
  const facts = [
    g.state !== 'pre' && g.note && esc(g.note),
    g.venue && `Where: <strong>${esc(g.venue)}</strong>`,
  ].filter(Boolean);
  const long = (g.longVideos ?? []).map(longVideoCard).join('') + youtubeSearchButton(g);
  const short = g.highlights?.length ? g.highlights.map((c) => clipCard(g, c)).join('') : '';
  const clips = long || short
    ? `<h2>Highlights</h2>${long}${short && long ? '<h3>Short clips</h3>' : ''}${short}`
    : '';
  const noClipsYet = !clips && g.completed && Date.now() - new Date(g.date) < 2 * 86400000
    ? '<p class="empty">Highlights usually show up here within a few hours of the final whistle.</p>'
    : '';
  return `
    ${backButton(sport)}
    ${gameCard(g, label, { link: false })}
    ${g.state !== 'pre' ? `<p class="matchup" style="font-size:1.1em">${esc(matchupText(g))}</p>` : ''}
    ${clips}${noClipsYet}
    ${facts.length ? `<h2>About this game</h2>${facts.map((f) => `<p>${f}</p>`).join('')}` : ''}
    ${g.espnUrl ? `<a class="btn" href="${esc(safeUrl(g.espnUrl))}" target="_blank" rel="noopener">${g.completed || g.state === 'in' ? 'See the box score on ESPN' : 'See game page on ESPN'}</a>` : ''}
    ${backButton(sport)}`;
}

function scheduleView(sport) {
  if (!data) return notReady();
  const games = data.sports[sport].games;
  const row = (g) => {
    const label = g.state === 'in' ? 'Live now' : fmtDay(g.date, { long: false });
    let line;
    if (g.completed) line = `<span class="when">${esc(resultText(g))}${g.highlights?.length ? ' · ▶ highlights' : ''}</span>`;
    else if (g.state === 'in') line = `<span class="when">${esc(g.us.score ?? 0)}–${esc(g.opponent.score ?? 0)} · ${esc(g.detail ?? '')}</span>`;
    else if (g.state === 'post') line = `<span class="when">${esc(g.detail || 'Postponed')}</span>`;
    else line = `<span class="when">${g.timeTBD ? 'Time TBA' : esc(fmtTime(g.date))}${g.tv ? ` · ${esc(g.tv)}` : ''}</span>`;
    return `<a class="card game" href="#/game/${sport}/${esc(g.id)}">
      <div class="game-label">${gameLabel(g, label)}</div>
      <div class="matchup" style="font-size:1.1em">${g.location === 'away' ? 'at' : 'vs.'} ${esc(oppName(g))}</div>
      ${line}
    </a>`;
  };
  // Upcoming games first (soonest on top), then results (most recent on top).
  const upcoming = games.filter((g) => !g.completed && g.state !== 'post');
  const results = games.filter((g) => g.completed || g.state === 'post').reverse();
  return `
    ${backButton(sport)}
    <h1>${LABEL[sport]} Schedule${data.sports[sport].season ? ` ${esc(data.sports[sport].season)}` : ''}</h1>
    ${upcoming.length ? `<h2>Coming up</h2>${upcoming.map(row).join('')}` : ''}
    ${results.length ? `<h2>Results</h2>${results.map(row).join('')}` : ''}
    ${games.length ? '' : '<p class="empty">No games yet.</p>'}
    ${backButton(sport)}`;
}

// "James Pace III" -> 6'2½" etc.
function fmtHeight(inches) {
  if (!Number.isFinite(inches) || inches <= 0) return '';
  const ft = Math.floor(inches / 12);
  const rest = inches - ft * 12;
  return `${ft}′${Math.floor(rest)}${rest % 1 >= 0.5 ? '½' : ''}″`;
}

// Stories that mention him by name (suffixes like "III" or "Jr." left off).
function storiesAbout(p, sport) {
  const name = p.name.replace(/,?\s+(jr\.?|sr\.?|ii|iii|iv|v)$/i, '').trim();
  if (name.split(/\s+/).length < 2) return [];
  const pattern = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const re = new RegExp(`\\b${pattern}\\b`, 'i');
  const s = data?.sports?.[sport] ?? {};
  const seen = new Set();
  return [...(s.recruiting ?? []), ...(s.targets ?? []), ...(s.news ?? [])]
    .filter((x) => re.test(`${x.title} ${x.summary ?? ''}`) && !seen.has(x.id) && seen.add(x.id))
    .sort((a, b) => new Date(b.published ?? 0) - new Date(a.published ?? 0));
}

// Some players list 30 schools; the first eight and a count is plenty.
const schoolList = (names) => (names.length > 9 ? `${names.slice(0, 8).join(', ')} and ${names.length - 8} more schools` : names.join(', '));

const RECRUIT_STATUS = {
  signed: 'Signed with Auburn', committed: 'Committed to Auburn', roster: 'On the team now', left: "Signed, but not on Auburn's roster now", considering: "Hasn't picked a school yet",
};

function recruitView(id, sport) {
  const hoops = sport === 'basketball';
  const backToRecruiting = `<a class="btn secondary back" href="#/${sport}/recruiting">‹ Back to Recruiting</a>`;
  if (!data) return notReady();
  const inClass = (c) => [...(c?.players ?? []), ...(c?.prospects ?? [])].find((x) => x.id === id);
  const rc = classesOf(data.sports?.[sport])?.classes.find(inClass);
  const p = inClass(rc);
  if (!p) return `${backToRecruiting}<p class="empty">That player isn't on Auburn's recruiting list right now.</p>`;
  const state = STATE_NAME[p.state] ?? p.state;
  const fromEspn = rc.source === 'ESPN' || p.id.startsWith('e') || hoops; // football prospects are always ESPN's
  const posName = (hoops ? HOOPS_POSITION_NAME : POSITION_NAME)[p.position];
  const facts = [
    ['Position', p.position && (posName ? `${posName} (${p.position})` : p.position)],
    ['Size', [fmtHeight(p.heightIn), p.weightLb && `${Math.round(p.weightLb)} pounds`].filter(Boolean).join(', ')],
    [p.type === 'JUCO' ? 'College' : 'School', p.school],
    ['Hometown', p.hometown],
    ['Also considering', p.status === 'considering' ? schoolList(p.considering ?? []) : ''],
    ['Coming from', SCHOOL_TYPE[p.type] && p.type !== 'HighSchool' ? SCHOOL_TYPE[p.type] : ''],
  ].filter(([, v]) => v);
  const ranks = [
    p.rank && `<strong>${numbered(p.rank)}</strong> player in the country`,
    p.positionRank && p.position && `<strong>${numbered(p.positionRank)}</strong> ${esc(posName ? posName.toLowerCase().replace(/ \(.*\)$/, '') : p.position)} in the country`,
    p.stateRank && state && `<strong>${numbered(p.stateRank)}</strong> player in ${esc(state)}`,
    Number.isFinite(p.rating) && (fromEspn
      ? `ESPN grade: <strong>${Math.round(p.rating * 100)}</strong> out of 100`
      : `Recruiting rating: <strong>${(p.rating * 100).toFixed(1)}</strong> out of 100`),
  ].filter(Boolean);
  const stories = storiesAbout(p, sport);
  const simple = (n) => n.toLowerCase().replace(/,?\s+(jr\.?|sr\.?|ii|iii|iv|v)$/, '').replace(/[^a-z]/g, '');
  const profile = data.sports[sport].profiles?.find((x) => simple(x.name) === simple(p.name));
  const search = `https://www.google.com/search?q=${encodeURIComponent(`"${p.name}" Auburn ${sport}`)}`;
  return `
    ${backToRecruiting}
    ${p.photo ? `<img class="recruit-photo" src="${esc(safeUrl(p.photo))}" alt="Photo of ${esc(p.name)}" onerror="this.remove()">` : ''}
    <h1 class="recruit-name">${esc(p.name)}</h1>
    <p class="recruit-sub">${p.stars ? `${starsHtml(p.stars)} ${p.stars}-star · ` : ''}${RECRUIT_STATUS[p.status] ?? 'Committed to Auburn'} · ${esc(rc.year)} class</p>
    <div class="card"><dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>
    ${ranks.length ? `<h2>How he ranks</h2><div class="card"><ul class="rank-list">${ranks.map((r) => `<li>${r}</li>`).join('')}</ul>
      <p class="meta">Rankings for the ${esc(rc.year)} class, from ${fromEspn ? 'ESPN' : 'CollegeFootballData.com'}.</p></div>` : ''}
    ${stories.length ? `<h2>News about him</h2>${stories.map(storyCard).join('')}` : ''}
    ${p.story ? `<a class="btn primary" href="${esc(safeUrl(p.story.url))}" target="_blank" rel="noopener">${hoops ? "Read Auburn's story about him" : "See his page on Auburn's website"}</a>` : ''}
    ${profile ? `<a class="btn primary" href="${esc(safeUrl(profile.url))}" target="_blank" rel="noopener">His 247Sports profile: offers, visits &amp; ratings</a>` : ''}
    ${p.espnUrl ? `<a class="btn" href="${esc(safeUrl(p.espnUrl))}" target="_blank" rel="noopener">See his ESPN recruiting page</a>` : ''}
    <a class="btn" href="${esc(search)}" target="_blank" rel="noopener">Search the web for ${esc(p.name)}</a>
    ${backToRecruiting}`;
}

function storyView(id) {
  if (!data) return notReady();
  const s = findStory(id);
  if (!s) return `${backButton()}<p class="empty">That story has dropped off the list. Here are the latest ones instead.</p><a class="btn" href="#/${saved.get('tab', 'football')}/news">See the latest news</a>`;
  return `
    ${backButton(s.sport)}
    <article class="story-full">
      <p class="headline-big">${esc(s.title)}</p>
      <span class="meta">${esc(s.source)} · ${esc(ago(s.published))}</span>
      ${s.summary ? `<p class="summary">${esc(s.summary)}</p>` : ''}
    </article>
    <a class="btn primary" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">Read the full story</a>
    ${backButton(s.sport)}`;
}

function alertsPanel() {
  const prefs = alertPrefs();
  switch (push.status) {
    case 'checking':
      return '<p>Checking…</p>';
    case 'insecure':
      return '<p>Alerts will work once Tiger News is opened from its real web address (the one that starts with https).</p>';
    case 'needs-install':
      return `<p>Alerts only work after Tiger News is on the Home Screen:</p>
        <ol><li>Tap <strong>Share</strong> in Safari.</li><li>Tap <strong>Add to Home Screen</strong>.</li><li>Open Tiger News from the new icon and come back here.</li></ol>`;
    case 'unsupported':
      return "<p>This phone's software is too old for alerts. Updating the iPhone (iOS 16.4 or newer) adds them.</p>";
    case 'denied':
      return `<p>Alerts are blocked. To allow them:</p>
        <ol><li>Open the iPhone <strong>Settings</strong> app.</li><li>Tap <strong>Notifications</strong>, then <strong>Tiger News</strong>.</li><li>Turn on <strong>Allow Notifications</strong>.</li></ol>`;
    case 'on':
      return `<p class="status-on">✓ Alerts are on</p>
        <p>Send me an alert for:</p>
        ${['final', 'start', 'recruiting'].map((k) => toggle(k, prefs)).join('')}
        <p>Which sports:</p>
        ${['football', 'basketball'].map((k) => toggle(k, prefs)).join('')}
        <button class="btn" data-act="alerts-test">Send me a test alert</button>
        <button class="btn secondary" data-act="alerts-off">Turn off all alerts</button>`;
    default:
      return `<p>Get a notification when a game is about to start, when it ends, and when a recruit commits. Tapping the notification opens the score or story.</p>
        <button class="btn primary" data-act="alerts-on">Turn on alerts</button>`;
  }
}

const toggle = (k, prefs) =>
  `<label class="toggle"><input type="checkbox" data-pref="${k}" ${prefs[k] ? 'checked' : ''}> ${esc(PREF_LABEL[k])}</label>`;

function settingsView() {
  const theme = saved.get('theme', 'auto');
  const themeBtn = (value, label) =>
    `<button class="btn secondary" data-act="theme" data-value="${value}" aria-pressed="${theme === value}">${label}</button>`;
  return `
    ${backButton()}
    <h1>Settings</h1>
    <h2>Text size</h2>
    <p class="sample">This is how big the words will look.</p>
    <div class="btn-row">
      <button class="btn" data-act="smaller" aria-label="Make text smaller">A− Smaller</button>
      <button class="btn" data-act="bigger" aria-label="Make text bigger">A+ Bigger</button>
    </div>
    <h2>Colors</h2>
    ${themeBtn('light', 'Light background')}
    ${themeBtn('dark', 'Dark background')}
    ${themeBtn('auto', 'Match the iPhone')}
    <h2>Alerts</h2>
    <div id="alerts-panel">${alertsPanel()}</div>
    <h2>About</h2>
    <p>News from AuburnTigers.com and Google News, scores, highlights and basketball recruiting from ESPN, football recruiting from CollegeFootballData.com and ESPN, videos from Auburn's YouTube channel, Locked On Auburn and Josh Pate's College Football Show, and YouTube videos tagged #auburnfootball, #WDE and similar. Tiger News is a personal app and is not made by Auburn University.</p>
    ${backButton()}`;
}

// ---------- render ----------
let lastViewKey = '';

function render({ keepScroll = false } = {}) {
  renderWaiting = false;
  const r = route();
  const story = r.view === 'story' ? findStory(r.id) : null;
  const activeSport = r.sport ?? story?.sport ?? null;
  if (r.view === 'sport') {
    saved.set('tab', r.sport);
    saved.set(`section.${r.sport}`, r.section);
  }

  for (const sport of SPORTS) {
    const tab = document.getElementById(`tab-${sport}`);
    if (activeSport === sport) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }

  const html =
    r.view === 'game' ? gameView(r.sport, r.id)
    : r.view === 'schedule' ? scheduleView(r.sport)
    : r.view === 'story' ? storyView(r.id)
    : r.view === 'recruit' ? recruitView(r.id, r.sport)
    : r.view === 'settings' ? settingsView()
    : sportView(r.sport, r.section);

  const viewKey = `${r.view}/${r.sport ?? ''}/${r.section ?? ''}/${r.id ?? ''}`;
  main.innerHTML = html;
  document.title = r.view === 'sport' ? `Tiger News · ${LABEL[r.sport]} ${SECTION_LABEL[r.section]}` : 'Tiger News';
  if (!keepScroll || viewKey !== lastViewKey) window.scrollTo(0, 0);
  lastViewKey = viewKey;
}

function playClip(btn) {
  const clip = findClip(btn.dataset.sport, btn.dataset.game, btn.dataset.clip);
  if (!clip) return;
  const video = document.createElement('video');
  video.className = 'clip-video';
  video.controls = true;
  video.preload = 'auto';
  if (clip.thumb) video.poster = clip.thumb;
  // Safari/iPhone play Apple's HLS format natively (adaptive quality + captions).
  const hls = clip.hls && video.canPlayType('application/vnd.apple.mpegurl');
  video.src = hls ? clip.hls : clip.mp4 || clip.hls;
  video.setAttribute('aria-label', clip.title);
  btn.replaceWith(video);
  video.play().catch(() => {}); // iPhone goes full screen on play
}

// ---------- events ----------
main.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  try {
    if (act === 'play') {
      playClip(el);
    } else if (act === 'more') {
      shown[el.dataset.key] = (shown[el.dataset.key] ?? Number(el.dataset.first || FIRST_SHOWN)) + 10;
      render({ keepScroll: true });
    } else if (act === 'reload') {
      el.textContent = 'Checking…';
      await loadData({ force: true });
    } else if (act === 'bigger' || act === 'smaller') {
      const cur = saved.get('scale', 1.3);
      const next = Math.min(SCALE_MAX, Math.max(SCALE_MIN, +(cur + (act === 'bigger' ? SCALE_STEP : -SCALE_STEP)).toFixed(2)));
      saved.set('scale', next);
      applyLook();
    } else if (act === 'theme') {
      saved.set('theme', el.dataset.value);
      applyLook();
      render({ keepScroll: true });
    } else if (act === 'hide-install') {
      saved.set('hideInstall', true);
      render({ keepScroll: true });
    } else if (act === 'hide-alerts-banner') {
      saved.set('hideAlertsBanner', true);
      render({ keepScroll: true });
    } else if (act === 'alerts-on') {
      el.textContent = 'Turning on…';
      await turnOnAlerts();
    } else if (act === 'alerts-off') {
      await turnOffAlerts();
    } else if (act === 'alerts-test') {
      el.textContent = 'Sending…';
      await postJson('/api/test-push', { endpoint: push.subscription?.endpoint });
      el.textContent = 'Sent! It should arrive in a few seconds.';
    }
  } catch (err) {
    el.textContent = 'Something went wrong. Tap to try again.';
    console.error(err);
  }
});

main.addEventListener('change', async (e) => {
  if (e.target.id === 'class-year') {
    classYear[route().sport] = Number(e.target.value);
    render({ keepScroll: true });
    document.getElementById('class-year')?.focus({ preventScroll: true }); // stay put for VoiceOver
    return;
  }
  const key = e.target.dataset?.pref;
  if (!key) return;
  saved.set('alertPrefs', { ...alertPrefs(), [key]: e.target.checked });
  try {
    await savePrefs();
  } catch (err) {
    console.error(err);
  }
});

// A newer version of the app itself: loaded when he comes back to the app or
// goes to another page, never in the middle of reading or watching something.
const update = watchForUpdate({
  get: async (path) => {
    const res = await fetch(path, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  },
  storage: sessionStorage,
  reload: () => location.reload(),
});

window.addEventListener('hashchange', () => {
  if (!update.apply()) render();
});

// Reload when the app comes back to the screen, and keep scores fresh while open.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (Date.now() - lastLoaded > 60_000) {
    loadData();
    update.check().then(() => {
      if (!videoOpen() && !pickerOpen()) update.apply();
    });
  } else if (renderWaiting && !videoOpen()) render({ keepScroll: true });
});
setInterval(() => {
  if (document.visibilityState !== 'visible') return;
  const age = Date.now() - lastLoaded;
  if ((anyLive() && age > 60_000) || age > 5 * 60_000) {
    loadData();
    update.check();
  }
}, 30_000);

// ---------- start ----------
applyLook();
render();

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch((err) => console.error('Service worker failed', err));
  // Tapping a notification while the app is open: the service worker tells us where to go.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'navigate' && e.data.url) {
      const target = new URL(e.data.url, location.origin);
      if (target.hash && target.hash !== location.hash) location.hash = target.hash;
    }
  });
}

refreshPushStatus().then(() => {
  if (!videoOpen()) render({ keepScroll: true });
});
loadData();
