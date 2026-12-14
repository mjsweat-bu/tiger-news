import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, parseChapters } from '../src/rss.js';
import { normalizeEvent, summarizeGames, fetchGames } from '../src/espn.js';
import { SPORTS } from '../src/config.js';
import { currentClassYear, normalizeRecruit, classPlayers, classRank, teamPoints } from '../src/cfbd.js';
import { fixture, fakeFetch, cfbdRows } from './helpers.js';

test('parses Google News RSS (title, link, outlet, date)', () => {
  const items = parseFeed(fixture('google-news.xml'));
  assert.equal(items.length, 5);
  for (const it of items) {
    assert.ok(it.title.length > 5);
    assert.match(it.url, /^https:\/\/news\.google\.com\//);
    assert.ok(it.source, 'Google News items name their outlet');
    assert.ok(!Number.isNaN(Date.parse(it.published)));
  }
});

test('parses the official site feed including its sport tag and summary', () => {
  const items = parseFeed(fixture('official.xml'));
  assert.equal(items.length, 8);
  const sports = new Set(items.map((i) => i.sports));
  assert.ok(sports.has("Men's Basketball"), 'XML entity in tag is decoded');
  assert.ok(sports.has('Football'));
  assert.ok(items.every((i) => i.url.startsWith('https://auburntigers.com/')));
  assert.ok(items.some((i) => i.summary && !i.summary.includes('<')), 'summaries are plain text');
});

test('parses YouTube Atom feed with video ids', () => {
  const items = parseFeed(fixture('youtube.xml'));
  assert.equal(items.length, 4);
  assert.ok(items.every((v) => /^[\w-]{11}$/.test(v.videoId)));
  assert.ok(items.every((v) => v.url.includes('youtube.com/watch')));
});

test('rejects things that are not feeds', () => {
  assert.throws(() => parseFeed('<html><body>nope</body></html>'));
});

test('normalizes an ESPN final (Iron Bowl, away win, ranked opponent)', () => {
  const d = JSON.parse(fixture('espn-football-regular.json'));
  const g = normalizeEvent(d.events.at(-1), 'football');
  assert.equal(g.completed, true);
  assert.equal(g.result, 'W');
  assert.equal(g.location, 'away');
  assert.equal(g.us.score, '30');
  assert.equal(g.opponent.name, 'Alabama');
  assert.equal(g.opponent.score, '23');
  assert.equal(g.opponent.rank, 6);
  assert.match(g.espnUrl, /^https:\/\/www\.espn\.com\//);
});

test('normalizes an upcoming bowl game (neutral site, TV, bowl name)', () => {
  const d = JSON.parse(fixture('espn-football-post.json'));
  const g = normalizeEvent(d.events[0], 'football');
  assert.equal(g.state, 'pre');
  assert.equal(g.location, 'neutral');
  assert.equal(g.tv, 'ESPN');
  assert.match(g.note, /Bowl/);
  assert.equal(g.result, null);
});

test('fetchGames merges regular season + postseason and picks last/next', async () => {
  const r = await fetchGames('football', SPORTS.football, { fetchImpl: fakeFetch() });
  assert.equal(r.games.length, 4);
  const s = summarizeGames(r.games, new Date('2026-12-13T20:00:00Z'));
  assert.equal(s.liveId, null);
  assert.equal(r.games.find((g) => g.id === s.lastId).opponent.name, 'Alabama');
  assert.equal(r.games.find((g) => g.id === s.nextId).opponent.name, 'Louisville');
});

test('fetchGames keeps working if one of the two ESPN calls fails', async () => {
  const r = await fetchGames('football', SPORTS.football, { fetchImpl: fakeFetch({ 'seasontype=3': 500 }) });
  assert.equal(r.games.length, 3);
});

test('summarizeGames reports a game in progress as live', () => {
  const games = [
    { id: '1', state: 'post', completed: true, date: '2026-11-01T00:00Z' },
    { id: '2', state: 'in', completed: false, date: '2026-11-08T00:00Z' },
  ];
  assert.equal(summarizeGames(games).liveId, '2');
});

test('recruiting class year rolls over after February signing day', () => {
  assert.equal(currentClassYear(new Date('2026-12-13')), 2027);
  assert.equal(currentClassYear(new Date('2027-01-20')), 2027);
  assert.equal(currentClassYear(new Date('2027-03-02')), 2028);
});

test('normalizes a CFBD recruit row', () => {
  const r = normalizeRecruit({
    athleteId: '123', name: 'Test Player', position: 'WR', stars: 4, ranking: 88,
    school: 'Central High', city: 'Phenix City', stateProvince: 'AL', recruitType: 'HighSchool',
  });
  assert.deepEqual(r, {
    id: '123', name: 'Test Player', position: 'WR', stars: 4, rank: 88, rating: null, heightIn: null, weightLb: null,
    school: 'Central High', hometown: 'Phenix City, AL', state: 'AL', type: 'HighSchool',
  });
});

test("each commitment gets his rank at his position and in his state", () => {
  const [pace, gilbert] = classPlayers(cfbdRows, 'Auburn');
  assert.equal(pace.name, 'James Pace III');
  assert.equal(pace.positionRank, 2); // behind Alabama's EDGE, ahead of the uncommitted one
  assert.equal(pace.stateRank, 1); // best in Maryland
  assert.equal(pace.heightIn, 74.5);
  assert.equal(gilbert.positionRank, 2); // Georgia's safety is rated higher
  assert.equal(gilbert.stateRank, 2);
});

test('class rank: CFBD\'s published ranking when there is one, an estimate until then', () => {
  const est = classRank(cfbdRows, [], 'Auburn');
  assert.equal(est.estimated, true);
  assert.equal(est.national, 2);
  assert.equal(est.sec, 2);

  const official = [
    { year: 2027, team: 'Georgia', rank: 1, points: 310 },
    { year: 2027, team: 'Ohio State', rank: 2, points: 300 },
    { year: 2027, team: 'Auburn', rank: 14, points: 250.123 },
    { year: 2027, team: 'Alabama', rank: 3, points: 290 },
  ];
  assert.deepEqual(classRank(cfbdRows, official, 'Auburn'), { national: 14, sec: 3, points: 250.12, estimated: false });
  assert.equal(classRank(cfbdRows.filter((r) => r.committedTo !== 'Auburn'), [], 'Auburn'), null);
});

test('team points: later commits count less (247-style)', () => {
  assert.ok(Math.abs(teamPoints([0.9]) - 20) < 1e-9);
  assert.ok(teamPoints([0.9, 0.9]) < 40);
  assert.equal(teamPoints([0.9, 0.95]), teamPoints([0.95, 0.9]));
});

test('reads chapter times from a YouTube description', () => {
  assert.deepEqual(parseChapters('Intro text\n(0:00) Show Intro\n(37:15) Most Disappointing Teams\n1:02:30 - Auburn QB plan\nTwitter: x'), [
    { seconds: 0, title: 'Show Intro' },
    { seconds: 2235, title: 'Most Disappointing Teams' },
    { seconds: 3750, title: 'Auburn QB plan' },
  ]);
  const pate = parseFeed(fixture('youtube-pate.xml'));
  assert.ok(pate.some((v) => v.chapters.some((c) => c.title === 'Most Disappointing Teams in 2026' && c.seconds === 2235)));
});
