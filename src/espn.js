// Scores and schedules from ESPN's public site API (no key needed).
import { TEAM_ID, TEAM_NAME } from './config.js';
import { fetchJson } from './util.js';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports';

const scoreOf = (k) => {
  const s = k?.score;
  if (s == null) return null;
  if (typeof s === 'object') return s.displayValue ?? (s.value != null ? String(s.value) : null);
  return String(s);
};

const rankOf = (k) => {
  const r = k?.curatedRank?.current ?? k?.rank;
  return Number.isInteger(r) && r >= 1 && r <= 25 ? r : null;
};

export function normalizeEvent(event, sport) {
  const comp = event?.competitions?.[0];
  if (!comp?.competitors?.length) return null;
  const us = comp.competitors.find((k) => String(k.id ?? k.team?.id) === TEAM_ID);
  const them = comp.competitors.find((k) => k !== us);
  if (!us || !them) return null;

  const type = comp.status?.type ?? event.status?.type ?? {};
  const completed = Boolean(type.completed);
  const usScore = scoreOf(us);
  const themScore = scoreOf(them);
  let result = null;
  if (completed) {
    if (us.winner === true) result = 'W';
    else if (them.winner === true) result = 'L';
    else if (usScore != null && usScore === themScore) result = 'T';
  }

  const espnUrl =
    (event.links ?? []).map((l) => l.href).find((h) => typeof h === 'string' && h.startsWith('https://')) ?? null;

  return {
    id: String(event.id),
    sport,
    date: event.date,
    timeTBD: event.timeValid === false,
    state: type.state ?? 'pre', // pre | in | post
    completed,
    statusName: type.name ?? null, // e.g. STATUS_FINAL, STATUS_POSTPONED
    detail: type.detail ?? null, // e.g. "Final", "Final/OT", "5:32 - 2nd Quarter"
    shortDetail: type.shortDetail ?? null,
    location: comp.neutralSite ? 'neutral' : us.homeAway === 'home' ? 'home' : 'away',
    us: { name: TEAM_NAME, score: usScore, rank: rankOf(us) },
    opponent: {
      name: them.team?.location ?? them.team?.shortDisplayName ?? them.team?.displayName ?? 'Opponent',
      fullName: them.team?.displayName ?? null,
      score: themScore,
      rank: rankOf(them),
    },
    result,
    tv: [...new Set((comp.broadcasts ?? []).map((b) => b.media?.shortName).filter(Boolean))].join(', ') || null,
    venue: comp.venue?.fullName ?? null,
    note: comp.notes?.[0]?.headline ?? null, // bowl or tournament name
    espnUrl,
  };
}

// ---- highlights ----------------------------------------------------------------
// ESPN's game summary lists the game's video clips with plain MP4 and HLS
// (Apple's streaming format, with captions) links that play without a login.
const https = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : null);

export function normalizeVideo(v) {
  const src = v?.links?.source ?? {};
  const hls = https(src.HLS?.HD?.href) ?? https(src.HLS?.href);
  const mp4 = https(src.full?.href) ?? https(src.href) ?? https(src.mezzanine?.href);
  if (!hls && !mp4) return null;
  const title = String(v.headline ?? v.title ?? 'Highlight').trim();
  return {
    id: String(v.id ?? hls ?? mp4),
    title,
    seconds: Number.isFinite(v.duration) ? v.duration : null,
    thumb: https(v.thumbnail) ?? https(v.posterImages?.default?.href),
    hls,
    mp4,
    full: /full highlights|game highlights|^highlights/i.test(title),
  };
}

export const MAX_CLIPS_PER_GAME = 8;

export async function fetchHighlights(cfg, gameId, opts = {}) {
  const d = await fetchJson(`${BASE}/${cfg.espnPath}/summary?event=${encodeURIComponent(gameId)}`, opts);
  const clips = (d.videos ?? []).map(normalizeVideo).filter(Boolean);
  // "Full Highlights" first, otherwise keep ESPN's order.
  clips.sort((a, b) => Number(b.full) - Number(a.full));
  return clips.slice(0, MAX_CLIPS_PER_GAME);
}

// Picks the games the home screen cares about.
export function summarizeGames(games, now = new Date()) {
  const t = now.getTime();
  const live = games.find((g) => g.state === 'in') ?? null;
  const done = games.filter((g) => g.completed);
  const last = done.length ? done[done.length - 1] : null;
  const next =
    games.find((g) => g.state === 'pre' && !g.completed && new Date(g.date).getTime() > t - 6 * 3600e3) ?? null;
  return { liveId: live?.id ?? null, lastId: last?.id ?? null, nextId: next?.id ?? null };
}

export async function fetchGames(sport, cfg, opts = {}) {
  const urls = cfg.seasonTypes.map(
    (t) => `${BASE}/${cfg.espnPath}/teams/${TEAM_ID}/schedule?seasontype=${t}`,
  );
  const results = await Promise.allSettled(urls.map((u) => fetchJson(u, opts)));
  const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!ok.length) throw results[0].reason;

  // Only keep events from the newest season returned (ESPN can return last year's postseason).
  const seasonYear = Math.max(...ok.map((d) => d.requestedSeason?.year ?? d.season?.year ?? 0));
  const byId = new Map();
  let team = null;
  for (const d of ok) {
    const year = d.requestedSeason?.year ?? d.season?.year ?? seasonYear;
    if (year !== seasonYear) continue;
    team = team ?? d.team ?? null;
    for (const e of d.events ?? []) {
      const g = normalizeEvent(e, sport);
      if (g) byId.set(g.id, g);
    }
  }
  const games = [...byId.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
  return {
    record: team?.recordSummary || null,
    standing: team?.standingSummary || null,
    season: ok[0].season?.displayName ?? null,
    games,
  };
}
