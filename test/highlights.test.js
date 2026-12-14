import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeVideo, fetchHighlights } from '../src/espn.js';
import { attachHighlights, buildData } from '../src/build.js';
import { SPORTS } from '../src/config.js';
import { fakeFetch, fixture } from './helpers.js';

const raw = JSON.parse(fixture('espn-summary.json')).videos;

test('normalizes an ESPN clip with HLS + MP4 links and marks full highlights', () => {
  const full = normalizeVideo(raw.find((v) => /Full Highlights/.test(v.headline)));
  assert.match(full.hls, /^https:\/\/.+\.m3u8$/);
  assert.match(full.mp4, /^https:\/\/.+\.mp4$/);
  assert.match(full.thumb, /^https:\/\/.+\.jpg$/);
  assert.equal(full.full, true);
  assert.equal(typeof full.seconds, 'number');
  assert.equal(normalizeVideo(raw[0]).full, false);
});

test('clips with no playable link, or non-https links, are skipped', () => {
  assert.equal(normalizeVideo({ id: 1, headline: 'x', links: { source: {} } }), null);
  assert.equal(normalizeVideo({ id: 1, headline: 'x', links: { source: { href: 'http://insecure/x.mp4' } } }), null);
});

test('fetchHighlights puts "Full Highlights" first', async () => {
  const clips = await fetchHighlights(SPORTS.football, '401856757', { fetchImpl: fakeFetch() });
  assert.equal(clips.length, 4);
  assert.match(clips[0].title, /Full Highlights/);
});

function harness(fetchImpl) {
  const errors = [];
  const settle = async (label, p) => {
    try {
      return await p;
    } catch (e) {
      errors.push(label);
      return null;
    }
  };
  return { errors, ctx: (now) => ({ now, opts: { fetchImpl }, settle, label: 'test' }) };
}

const game = (id, date, extra = {}) => ({ id, sport: 'football', date, state: 'post', completed: true, ...extra });

test('only recent finished games are looked up, and results are reused between runs', async () => {
  const fetchImpl = fakeFetch();
  const { ctx } = harness(fetchImpl);
  const now = new Date('2026-11-29T12:00:00Z');
  const games = [
    game('old', '2026-10-01T00:00:00Z'),
    game('recent', '2026-11-29T00:30:00Z'),
    { id: 'next', sport: 'football', date: '2026-12-30T16:30:00Z', state: 'pre', completed: false },
  ];
  await attachHighlights(SPORTS.football, games, [], ctx(now));
  const lookedUp = fetchImpl.calls.map((c) => c.url).filter((u) => u.includes('summary'));
  assert.deepEqual(lookedUp.map((u) => u.split('event=')[1]), ['recent']);
  assert.equal(games[1].highlights.length, 4);
  assert.equal(games[0].highlights, undefined);

  // 10 minutes later: reuse, no new request (re-check interval is 20 min for fresh games).
  const fetch2 = fakeFetch();
  const games2 = games.map(({ highlights, highlightsCheckedAt, ...g }) => g);
  await attachHighlights(SPORTS.football, games2, games, harness(fetch2).ctx(new Date(now.getTime() + 10 * 60e3)));
  assert.equal(fetch2.calls.length, 0);
  assert.equal(games2[1].highlights.length, 4);
});

test('a live game is checked for new clips on every refresh', async () => {
  const fetchImpl = fakeFetch();
  const now = new Date('2026-11-29T02:00:00Z');
  const live = { id: 'live', sport: 'football', date: '2026-11-29T00:30:00Z', state: 'in', completed: false, highlightsCheckedAt: now.toISOString() };
  await attachHighlights(SPORTS.football, [live], [live], harness(fetchImpl).ctx(now));
  assert.equal(fetchImpl.calls.length, 1);
});

test('an ESPN error keeps the clips found earlier', async () => {
  const fetchImpl = fakeFetch({ 'summary?event=': 500 });
  const { ctx, errors } = harness(fetchImpl);
  const now = new Date('2026-11-29T12:00:00Z');
  const before = [game('g', '2026-11-29T00:30:00Z', { highlights: [{ id: 'c1' }], highlightsCheckedAt: '2026-11-29T05:00:00Z' })];
  const games = [game('g', '2026-11-29T00:30:00Z')];
  await attachHighlights(SPORTS.football, games, before, ctx(now));
  assert.equal(errors.length, 1);
  assert.deepEqual(games[0].highlights, [{ id: 'c1' }]);
});

test('buildData attaches highlights to the last football game', async () => {
  const d = await buildData({ now: new Date('2026-11-29T12:00:00Z'), fetchImpl: fakeFetch() });
  const fb = d.sports.football;
  const ironBowl = fb.games.find((g) => g.opponent.name === 'Alabama');
  assert.equal(ironBowl.highlights.length, 4);
});
