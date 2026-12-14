// Football recruiting from CollegeFootballData.com. Optional: only used when a
// CFBD_API_KEY is configured.
//
// One check costs 2 API calls: every player in the class (to list Auburn's
// commitments, rank each one by position and state, and estimate the class
// rank) plus CFBD's published team rankings. The free plan has 1,000 calls a
// month, so build.js only checks every few hours (RECRUITING_REFRESH_HOURS).
import { fetchJson } from './util.js';
import { SEC_TEAMS } from './config.js';

// The class that is "being recruited" right now: in Dec 2026 that's 2027,
// and after February signing day it rolls to the next year.
export function currentClassYear(now = new Date()) {
  return now.getMonth() >= 2 ? now.getFullYear() + 1 : now.getFullYear();
}

export function normalizeRecruit(r) {
  return {
    id: String(r.athleteId ?? r.id ?? `${r.name}-${r.year}`),
    name: r.name,
    position: r.position ?? null,
    stars: r.stars ?? null,
    rank: r.ranking ?? null,
    rating: r.rating ?? null,
    heightIn: r.height ?? null,
    weightLb: r.weight ?? null,
    school: r.school ?? null,
    hometown: [r.city, r.stateProvince].filter(Boolean).join(', ') || null,
    state: r.stateProvince ?? null,
    type: r.recruitType ?? null, // HighSchool | JUCO | PrepSchool
  };
}

const byRating = (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (a.ranking ?? 1e9) - (b.ranking ?? 1e9);

// 247Sports-style team score: each commit's rating (0-100 scale, minus 70)
// counts less the further down the class he is. Checked against CFBD's
// published 2026 ranks: within about 1.5 places for the top 50 teams.
const DECAY = 13;
export function teamPoints(ratings) {
  return [...ratings]
    .sort((a, b) => b - a)
    .reduce((sum, r, i) => sum + (100 * r - 70) * Math.exp(-((i / DECAY) ** 2)), 0);
}

// Place of `team` in a list of { team, points }; SEC place among SEC_TEAMS.
function placeOf(team, rows) {
  const sorted = [...rows].sort((a, b) => b.points - a.points);
  const national = sorted.findIndex((r) => r.team === team) + 1;
  const sec = sorted.filter((r) => SEC_TEAMS.includes(r.team)).findIndex((r) => r.team === team) + 1;
  return { national: national || null, sec: SEC_TEAMS.includes(team) ? sec || null : null };
}

export function classRank(rows, teamRanks, team) {
  // CFBD's own ranking once it's published for the year; until then, an estimate.
  const official = Array.isArray(teamRanks) ? teamRanks.filter((r) => r.team && Number.isFinite(r.points)) : [];
  if (official.some((r) => r.team === team)) {
    const own = official.find((r) => r.team === team);
    const { sec } = placeOf(team, official);
    return { national: own.rank ?? placeOf(team, official).national, sec, points: Math.round(own.points * 100) / 100, estimated: false };
  }
  const ratings = new Map();
  for (const r of rows) {
    if (!r.committedTo || !Number.isFinite(r.rating)) continue;
    if (!ratings.has(r.committedTo)) ratings.set(r.committedTo, []);
    ratings.get(r.committedTo).push(r.rating);
  }
  if (!ratings.has(team)) return null;
  const points = [...ratings].map(([t, list]) => ({ team: t, points: teamPoints(list) }));
  const { national, sec } = placeOf(team, points);
  return { national, sec, points: Math.round(teamPoints(ratings.get(team)) * 100) / 100, estimated: true };
}

// Auburn's commitments, each with where he ranks at his position and in his state.
export function classPlayers(rows, team) {
  const ranked = rows.filter((r) => Number.isFinite(r.rating)).sort(byRating);
  const posRank = new Map();
  const stateRank = new Map();
  const seenPos = {};
  const seenState = {};
  for (const r of ranked) {
    if (r.position) posRank.set(r, (seenPos[r.position] = (seenPos[r.position] ?? 0) + 1));
    if (r.stateProvince) stateRank.set(r, (seenState[r.stateProvince] = (seenState[r.stateProvince] ?? 0) + 1));
  }
  return rows
    .filter((r) => r.committedTo === team)
    .sort(byRating)
    .map((r) => ({ ...normalizeRecruit(r), positionRank: posRank.get(r) ?? null, stateRank: stateRank.get(r) ?? null }))
    .sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0) || (a.rank ?? 1e9) - (b.rank ?? 1e9));
}

export async function fetchRecruits({ apiKey, now = new Date(), team = 'Auburn', ...opts }) {
  const year = currentClassYear(now);
  const headers = { Authorization: `Bearer ${apiKey}` };
  const base = 'https://api.collegefootballdata.com/recruiting';
  const [rows, teamRanks] = await Promise.all([
    fetchJson(`${base}/players?year=${year}`, { ...opts, headers, timeoutMs: 30000 }),
    // The rank is a nice extra: without it the class list still shows.
    fetchJson(`${base}/teams?year=${year}`, { ...opts, headers }).catch(() => null),
  ]);
  const all = Array.isArray(rows) ? rows : [];
  return {
    year,
    fetchedAt: now.toISOString(),
    players: classPlayers(all, team),
    rank: classRank(all, teamRanks, team),
  };
}
