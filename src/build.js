// Fetches every source and assembles the one JSON document the app reads.
// If a source fails, that section keeps its previous contents instead of going blank.
import {
  SPORTS, OFFICIAL_FEED, YOUTUBE_CHANNELS, SPORT_KEYWORDS, RECRUITING_RE, EXCLUDE_RE, TARGET_RE, DECIDED_RE,
  RECRUITING_REFRESH_HOURS, PROFILE_SOURCE, PROFILE_RE, AUBURN_VIDEO_RE, MAX_VIDEOS_PER_CHANNEL, LONG_VIDEO_CHANNELS, NEWS_MAX_AGE_DAYS, VIDEO_MAX_AGE_DAYS, MAX_ITEMS_PER_SECTION, googleNewsUrl,
} from './config.js';
import { parseFeed } from './rss.js';
import { fetchGames, summarizeGames, fetchHighlights } from './espn.js';
import { fetchRecruits, currentClassYear } from './cfbd.js';
import { fetchText, hashId, titleTokens, titleSimilarity, DAY_MS } from './util.js';

export function classifySport(text) {
  const f = SPORT_KEYWORDS.football.test(text);
  const b = SPORT_KEYWORDS.basketball.test(text);
  if (f && !b) return 'football';
  if (b && !f) return 'basketball';
  return null;
}

export const isRecruiting = (title) => RECRUITING_RE.test(title);

// A recruiting headline about a player who is still deciding (offers, visits,
// top-school lists) that names Auburn: "former Tennessee target" stories don't count.
export const isTarget = (title) => /\b(auburn|tigers)\b/i.test(title) && TARGET_RE.test(title) && !DECIDED_RE.test(title);

// "Auburn's Pass Rush Just Got Better #Shorts #auburnfootball" -> "Auburn's Pass Rush Just Got Better"
export const cleanVideoTitle = (t) => t.replace(/(?:\s*#[\w-]+)+\s*$/u, '').replace(/\s+#[\w-]+/gu, '').trim() || t;

const fmtClock = (sec) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

// One YouTube feed item -> a video for `sport`, or null if it doesn't belong there.
// A national show (auburnOnly) needs Auburn in the title, or a chapter about
// Auburn; then the link starts the video at that chapter.
export function toVideo(item, channel, sport) {
  // Channels with a usual sport go by the title alone: Locked On's descriptions
  // all carry the same "Auburn Football and Basketball" blurb.
  const itemSport = channel.sport === 'auto'
    ? classifySport(`${item.title} ${item.summary ?? ''}`)
    : classifySport(item.title) ?? channel.sport;
  if (itemSport !== sport) return null;
  let url = item.url;
  let chapter = null;
  if (channel.auburnOnly && !AUBURN_VIDEO_RE.test(item.title)) {
    const ch = (item.chapters ?? []).find((c) => AUBURN_VIDEO_RE.test(c.title));
    if (!ch) return null;
    chapter = { title: ch.title, at: fmtClock(ch.seconds) };
    url = `${item.url}${item.url.includes('?') ? '&' : '?'}t=${ch.seconds}s`;
  }
  const story = toStory({ ...item, url }, channel.name);
  return { ...story, title: cleanVideoTitle(story.title), videoId: item.videoId, channel: channel.key, chapter };
}

// ---- long game videos (condensed games, full game highlights) ----
const LONG_KIND_ORDER = ['condensed', 'full', 'highlights'];
export function longVideoKind(title) {
  if (/condensed game/i.test(title)) return 'condensed';
  if (/full game highlights|extended highlights/i.test(title)) return 'full';
  if (/\bgame highlights\b/i.test(title)) return 'highlights';
  return null; // player reels, press conferences, shorts...
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Which of our games a long video is from: Auburn and the opponent in the
// title, posted within 5 days after kickoff.
export function gameForVideo(item, channel, sport, games) {
  const title = item.title ?? '';
  if (!/\bauburn\b/i.test(title) || EXCLUDE_RE.test(title) || !longVideoKind(title)) return null;
  if ((classifySport(title) ?? channel.sport) !== sport) return null;
  const posted = new Date(item.published).getTime();
  const fits = games.filter((g) => {
    const start = new Date(g.date).getTime();
    const name = g.opponent?.name;
    return name && posted >= start && posted - start <= 5 * DAY_MS && new RegExp(`\\b${escRe(name)}\\b`, 'i').test(title);
  });
  if (!fits.length) return null;
  const longest = Math.max(...fits.map((g) => g.opponent.name.length));
  const named = fits.filter((g) => g.opponent.name.length === longest);
  if (named.length > 1) return null;
  // Playing "Alabama", a title about "Alabama State" isn't ours.
  const name = named[0].opponent.name;
  if (!/(state|a&m|tech)$/i.test(name) && new RegExp(`\\b${escRe(name)}\\s+(state|a&m|tech)\\b`, 'i').test(title)) return null;
  return named[0];
}

// Adds newly found long videos to their games, keeping ones found earlier.
export function attachLongVideos(games, previousGames, feeds, sport) {
  const prevById = new Map((previousGames ?? []).map((g) => [g.id, g]));
  for (const g of games) g.longVideos = prevById.get(g.id)?.longVideos ?? [];
  LONG_VIDEO_CHANNELS.forEach((channel, i) => {
    for (const item of feeds[i] ?? []) {
      const g = gameForVideo(item, channel, sport, games);
      if (!g || !item.videoId || g.longVideos.some((v) => v.videoId === item.videoId)) continue;
      g.longVideos.push({
        videoId: item.videoId,
        title: item.title,
        url: item.url,
        kind: longVideoKind(item.title),
        channel: channel.name,
        published: item.published,
      });
    }
  });
  for (const g of games) {
    g.longVideos.sort((a, b) => LONG_KIND_ORDER.indexOf(a.kind) - LONG_KIND_ORDER.indexOf(b.kind));
    if (!g.longVideos.length) delete g.longVideos;
  }
  return games;
}

// "James Pace III, DeMatha Catholic , Edge" from 247Sports -> { name, url }.
export function asProfile(story) {
  if (story.source !== PROFILE_SOURCE) return null;
  const m = PROFILE_RE.exec(story.title);
  return m ? { name: m[1].trim(), school: m[2].trim(), url: story.url } : null;
}

// Google News' recruiting results include other schools' recruiting news;
// keep the ones that name Auburn (the official site is always about Auburn).
const aboutAuburn = (s) => s.source === OFFICIAL_FEED.name || /\b(auburn|tigers|golesh|war eagle)\b/i.test(s.title);

// The recruiting class changes slowly and CFBD's free plan is 1,000 calls a
// month, so only ask again every few hours (or when the class year rolls over).
export function recruitingDue(prevClass, now = new Date()) {
  if (!prevClass?.fetchedAt || prevClass.year !== currentClassYear(now)) return true;
  return now - new Date(prevClass.fetchedAt) >= RECRUITING_REFRESH_HOURS * 3600e3;
}

// "Auburn wins big - AL.com" -> "Auburn wins big" (Google News appends the outlet).
export function stripSourceSuffix(title, source) {
  if (source && title.endsWith(` - ${source}`)) return title.slice(0, -(source.length + 3)).trim();
  return title;
}

export function toStory(raw, fallbackSource) {
  const source = raw.source || fallbackSource;
  const title = stripSourceSuffix(raw.title, raw.source);
  let summary = raw.summary || '';
  // Google News "summaries" just repeat the headline and outlet; drop those.
  if (summary && (titleSimilarity(summary, title) > 0.5 || summary.startsWith(title))) summary = '';
  if (summary.length > 400) summary = summary.slice(0, 397).replace(/\s+\S*$/, '') + '…';
  return {
    id: hashId(raw.url || title),
    title,
    source,
    url: raw.url,
    published: raw.published,
    summary: summary || null,
    image: raw.image || null,
  };
}

// Newest first; drop near-duplicate headlines (same story from several outlets).
export function dedupeStories(stories, threshold = 0.55) {
  const sorted = [...stories].sort((a, b) => new Date(b.published ?? 0) - new Date(a.published ?? 0));
  const kept = [];
  const seenUrls = new Set();
  for (const s of sorted) {
    if (!s.url || seenUrls.has(s.url)) continue;
    const tokens = titleTokens(s.title);
    if (kept.some((k) => titleSimilarity(k._tokens, tokens) >= threshold)) continue;
    seenUrls.add(s.url);
    kept.push({ ...s, _tokens: tokens });
  }
  return kept.map(({ _tokens, ...s }) => s);
}

const fresh = (now, days) => (s) => !s.published || now - new Date(s.published) <= days * DAY_MS;

async function loadFeed(url, opts) {
  return parseFeed(await fetchText(url, opts));
}

const HIGHLIGHT_KEEP_DAYS = 45; // clips stay attached to a game this long
const HIGHLIGHT_LOOKUP_DAYS = 30; // only look for clips on games this recent (covers bowl-season gaps)
const HIGHLIGHT_GAMES = 3; // ...and at most this many of them per refresh

// How long to wait before asking ESPN for a game's clips again.
function highlightRecheckMs(game, now) {
  if (game.state === 'in') return 0; // clips appear during the game
  const age = now - new Date(game.date);
  if (age < 2 * DAY_MS) return 20 * 60e3;
  return 6 * 3600e3;
}

// Adds `highlights` (video clips) to recent games, reusing what was found before.
export async function attachHighlights(cfg, games, previousGames, { now, opts, settle, label }) {
  const prevById = new Map((previousGames ?? []).map((g) => [g.id, g]));
  for (const g of games) {
    const p = prevById.get(g.id);
    if (p?.highlights?.length && now - new Date(g.date) < HIGHLIGHT_KEEP_DAYS * DAY_MS) {
      g.highlights = p.highlights;
    }
    if (p?.highlightsCheckedAt) g.highlightsCheckedAt = p.highlightsCheckedAt;
  }
  const candidates = games
    .filter((g) => (g.completed || g.state === 'in') && now - new Date(g.date) < HIGHLIGHT_LOOKUP_DAYS * DAY_MS)
    .slice(-HIGHLIGHT_GAMES);
  await Promise.all(
    candidates.map(async (g) => {
      const since = g.highlightsCheckedAt ? now - new Date(g.highlightsCheckedAt) : Infinity;
      if (since < highlightRecheckMs(g, now)) return;
      const clips = await settle(`${label} highlights ${g.id}`, fetchHighlights(cfg, g.id, opts));
      if (clips) {
        g.highlightsCheckedAt = now.toISOString();
        if (clips.length) g.highlights = clips;
      }
    }),
  );
  return games;
}

export async function buildData({ now = new Date(), fetchImpl = fetch, cfbdKey = null, prev = null, log = () => {} } = {}) {
  const opts = { fetchImpl };
  const errors = [];
  const settle = async (label, p) => {
    try {
      return await p;
    } catch (err) {
      errors.push(`${label}: ${err.message}`);
      log(`[source failed] ${label}: ${err.message}`);
      return null;
    }
  };

  const sportKeys = Object.keys(SPORTS);
  const prevClass = prev?.sports?.football?.recruitClass ?? null;
  const askCfbd = cfbdKey && recruitingDue(prevClass, now);
  const [official, videosRaw, longFeeds, recruits, ...perSport] = await Promise.all([
    settle('AuburnTigers.com', loadFeed(OFFICIAL_FEED.url, opts)),
    Promise.all(
      YOUTUBE_CHANNELS.map((c) =>
        settle(`YouTube ${c.name}`, loadFeed(`https://www.youtube.com/feeds/videos.xml?channel_id=${c.id}`, opts)),
      ),
    ),
    Promise.all(
      LONG_VIDEO_CHANNELS.map((c) =>
        settle(`YouTube ${c.name}`, loadFeed(`https://www.youtube.com/feeds/videos.xml?channel_id=${c.id}`, opts)),
      ),
    ),
    askCfbd ? settle('CFBD recruiting', fetchRecruits({ apiKey: cfbdKey, now, ...opts })) : null,
    ...sportKeys.map((sport) =>
      Promise.all([
        settle(`ESPN ${sport}`, fetchGames(sport, SPORTS[sport], opts)),
        Promise.all(
          SPORTS[sport].googleQueries.map((q, i) => settle(`Google News ${sport} #${i + 1}`, loadFeed(googleNewsUrl(q), opts))),
        ),
      ]),
    ),
  ]);

  const out = { updatedAt: now.toISOString(), sports: {}, errors };

  // Highlights need the fresh schedule, so they're a second, small round of requests.
  await Promise.all(
    sportKeys.map((sport, i) => {
      const games = perSport[i][0];
      if (!games) return null;
      attachLongVideos(games.games, prev?.sports?.[sport]?.games, longFeeds, sport);
      return attachHighlights(SPORTS[sport], games.games, prev?.sports?.[sport]?.games, { now, opts, settle, label: `ESPN ${sport}` });
    }),
  );

  sportKeys.forEach((sport, i) => {
    const cfg = SPORTS[sport];
    const before = prev?.sports?.[sport] ?? {};
    const [games, googleFeeds] = perSport[i];

    // --- stories ---
    const candidates = [];
    if (official) {
      for (const it of official) if (it.sports === cfg.officialSport) candidates.push(toStory(it, OFFICIAL_FEED.name));
    }
    for (const feed of googleFeeds) for (const it of feed ?? []) candidates.push(toStory(it, 'Google News'));

    const anyNewsSource = official || googleFeeds.some(Boolean);
    let news = before.news ?? [];
    let recruiting = before.recruiting ?? [];
    let targets = before.targets ?? [];
    let profiles = before.profiles ?? [];
    if (anyNewsSource) {
      const all = candidates.filter((s) => s.title && s.url && !EXCLUDE_RE.test(s.title));
      // Player profile pages aren't dated news, so they skip the freshness check.
      profiles = all.map(asProfile).filter(Boolean).filter((p, i, a) => a.findIndex((q) => q.name === p.name) === i);
      const stories = dedupeStories(all.filter((s) => !asProfile(s)).filter(fresh(now, NEWS_MAX_AGE_DAYS)));
      news = stories.filter((s) => !isRecruiting(s.title)).slice(0, MAX_ITEMS_PER_SECTION);
      // "Auburn eyes a bowl bid" isn't recruiting: only recruiting headlines can be targets.
      const recruitingAll = stories.filter((s) => isRecruiting(s.title) && aboutAuburn(s));
      targets = recruitingAll.filter((s) => isTarget(s.title)).slice(0, MAX_ITEMS_PER_SECTION);
      recruiting = recruitingAll.filter((s) => !isTarget(s.title)).slice(0, MAX_ITEMS_PER_SECTION);
    }

    // --- videos ---
    // A channel's feed only lists its newest 15 uploads (Josh Pate posts several
    // a day), so videos found earlier are kept until they're a month old.
    const videos = YOUTUBE_CHANNELS.flatMap((channel, c) => {
      const earlier = (before.videos ?? []).filter((v) => (v.channel ?? 'official') === channel.key);
      const found = (videosRaw[c] ?? []).map((it) => toVideo(it, channel, sport)).filter(Boolean);
      const seen = new Set();
      return [...found, ...earlier]
        .filter((v) => !seen.has(v.videoId ?? v.url) && seen.add(v.videoId ?? v.url))
        .filter(fresh(now, VIDEO_MAX_AGE_DAYS))
        .sort((a, b) => new Date(b.published) - new Date(a.published))
        .slice(0, MAX_VIDEOS_PER_CHANNEL);
    });

    // --- games ---
    const g = games ?? { record: before.record, standing: before.standing, season: before.season, games: before.games ?? [] };

    out.sports[sport] = {
      label: cfg.label,
      record: g.record ?? null,
      standing: g.standing ?? null,
      season: g.season ?? null,
      games: g.games,
      ...summarizeGames(g.games, now),
      news,
      recruiting,
      targets,
      profiles,
      videos,
      recruitClass: sport === 'football' ? (recruits ?? before.recruitClass ?? null) : null,
    };
  });

  return out;
}
