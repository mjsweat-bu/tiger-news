import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildData, classifySport, isRecruiting, isTarget, asProfile, toVideo, cleanVideoTitle, longVideoKind, gameForVideo, attachLongVideos, recruitingDue, stripSourceSuffix, dedupeStories, toStory } from '../src/build.js';
import { EXCLUDE_RE, YOUTUBE_CHANNELS, LONG_VIDEO_CHANNELS } from '../src/config.js';
import { fakeFetch } from './helpers.js';

const NOW = new Date('2026-12-14T03:00:00Z');

test('sorts mixed-sport titles into the right tab', () => {
  assert.equal(classifySport('Courtside Cam - Auburn vs. Alabama State'), 'basketball');
  assert.equal(classifySport('In The Booth - Auburn @ Alabama (91st Iron Bowl)'), 'football');
  assert.equal(classifySport('Auburn softball fall recap'), null);
});

test('recruiting filter: catches roster news, ignores road games', () => {
  assert.ok(isRecruiting('Four-star WR commits to Auburn'));
  assert.ok(isRecruiting('Auburn roster snapshot: Two more players entering portal'));
  assert.ok(isRecruiting('Auburn re-signs Keshaun Singleton for the 2027 season'));
  assert.ok(!isRecruiting('Auburn visits Clemson Tuesday in SEC/ACC Challenge'));
  assert.ok(!isRecruiting('Auburn routs Alabama State 88-44'));
});

test('excludes women\'s basketball and other Auburns', () => {
  assert.ok(EXCLUDE_RE.test("Auburn women's basketball beats Troy"));
  assert.ok(EXCLUDE_RE.test('Auburn High football wins state title'));
  assert.ok(!EXCLUDE_RE.test('Auburn basketball beats Troy'));
});

test('removes the outlet name Google News appends to headlines', () => {
  assert.equal(stripSourceSuffix('Auburn wins - AL.com', 'AL.com'), 'Auburn wins');
  assert.equal(stripSourceSuffix('Auburn wins - big', 'On3'), 'Auburn wins - big');
});

test('drops a summary that only repeats the headline', () => {
  const s = toStory({ title: 'Auburn wins big - On3', summary: 'Auburn wins big On3', url: 'https://x/1', source: 'On3' });
  assert.equal(s.title, 'Auburn wins big');
  assert.equal(s.summary, null);
});

test('dedupes the same story from different outlets, keeps the newest', () => {
  const out = dedupeStories([
    { title: 'Auburn re-signs Keshaun Singleton for the 2027 season', url: 'https://a', published: '2026-12-13T10:00Z' },
    { title: 'Auburn re-signs top wide receiver Keshaun Singleton for the 2027 season', url: 'https://b', published: '2026-12-13T12:00Z' },
    { title: 'Auburn basketball routs Alabama State', url: 'https://c', published: '2026-12-13T11:00Z' },
  ]);
  assert.deepEqual(out.map((s) => s.url), ['https://b', 'https://c']);
});

test('buildData assembles both tabs from all sources', async () => {
  const d = await buildData({ now: NOW, fetchImpl: fakeFetch() });
  assert.deepEqual(d.errors, []);
  const fb = d.sports.football;
  const bb = d.sports.basketball;
  assert.equal(fb.games.length, 4);
  assert.ok(fb.lastId && fb.nextId);
  assert.ok(bb.games.length >= 3);
  // Official-site basketball story lands in basketball, not football.
  const routs = (s) => [...s.news, ...s.recruiting].some((n) => /routs Alabama State/.test(n.title));
  assert.ok(routs(bb));
  assert.ok(!routs(fb));
  // Equestrian/volleyball stories from the official feed are dropped.
  for (const s of [fb, bb]) assert.ok(![...s.news, ...s.recruiting].some((n) => /equestrian|volleyball/i.test(n.title)));
  // Videos are split by sport.
  assert.ok(bb.videos.every((v) => /Courtside/.test(v.title)));
  assert.ok(fb.videos.every((v) => !/Courtside/.test(v.title)));
  for (const s of [fb, bb]) for (const n of s.news) assert.match(n.id, /^[a-z0-9]+$/);
});

test('a failed source keeps the previous data instead of going blank', async () => {
  const first = await buildData({ now: NOW, fetchImpl: fakeFetch() });
  const second = await buildData({
    now: NOW,
    prev: first,
    fetchImpl: fakeFetch({ 'site.api.espn.com': 503, 'news.google.com': 503, 'auburntigers.com': 503 }),
  });
  assert.equal(second.errors.length, 2 + 6 + 1); // ESPN per sport, 6 Google queries, official site
  assert.deepEqual(second.sports.football.videos, first.sports.football.videos); // YouTube still worked
  assert.deepEqual(second.sports.football.games, first.sports.football.games);
  assert.deepEqual(second.sports.basketball.news, first.sports.basketball.news);
});

test('"considering Auburn" headlines: still-deciding players, not finished commitments', () => {
  assert.ok(isTarget('Four-star QB sets official visit to Auburn'));
  assert.ok(isTarget('Five-star LB includes Auburn in his top five'));
  assert.ok(isTarget('Auburn offers 2028 in-state running back'));
  assert.ok(isTarget('Elite DL sets commitment date, Auburn among finalists'));
  assert.ok(!isTarget('Four-star WR commits to Auburn after official visit'));
  assert.ok(!isTarget('Auburn lands four-star DL'));
  assert.ok(!isTarget('Signee James Pace III signs with Auburn'));
  assert.ok(!isTarget('Florida safety, former Tennessee target plans to enter transfer portal'));
  // Recruiting words only count in recruiting headlines (build.js checks isRecruiting first).
  assert.ok(isRecruiting('Five-star LB includes Auburn in his top five'));
  assert.ok(isRecruiting('Elite DL sets commitment date, Auburn among finalists'));
});

test('recruiting class is fetched at most every 4 hours (CFBD free plan)', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  assert.ok(recruitingDue(null, now));
  assert.ok(!recruitingDue({ year: 2027, fetchedAt: '2026-12-14T09:00:00Z' }, now));
  assert.ok(recruitingDue({ year: 2027, fetchedAt: '2026-12-14T08:00:00Z' }, now));
  assert.ok(recruitingDue({ year: 2027 }, now)); // saved before fetchedAt existed
  assert.ok(recruitingDue({ year: 2026, fetchedAt: '2026-12-14T11:59:00Z' }, now)); // class year rolled over
});

test('buildData adds the class rank and only asks CFBD again when due', async () => {
  const fetch1 = fakeFetch();
  const first = await buildData({ now: NOW, fetchImpl: fetch1, cfbdKey: 'k' });
  const rc = first.sports.football.recruitClass;
  assert.equal(rc.year, 2027);
  assert.deepEqual(rc.players.map((p) => p.name), ['James Pace III', 'Chance Gilbert']);
  assert.equal(rc.fetchedAt, NOW.toISOString());
  // Alabama's two commits outscore Auburn's two; Auburn's two beat Georgia's and Ohio State's one each.
  assert.deepEqual(rc.rank, { national: 2, sec: 2, points: rc.rank.points, estimated: true });
  assert.equal(first.sports.basketball.recruitClass, null);
  assert.ok(Array.isArray(first.sports.football.targets));
  assert.equal(fetch1.calls.filter((c) => c.url.includes('collegefootballdata')).length, 4); // 2 for this class, 2 for last year's

  const fetch2 = fakeFetch();
  const later = new Date(NOW.getTime() + 60 * 60e3);
  const second = await buildData({ now: later, fetchImpl: fetch2, cfbdKey: 'k', prev: first });
  assert.equal(fetch2.calls.filter((c) => c.url.includes('collegefootballdata')).length, 0);
  assert.deepEqual(second.sports.football.recruitClass, rc);
});

test('247Sports player pages become profile links, not news', () => {
  const story = { title: 'James Pace III, DeMatha Catholic , Edge', source: '247Sports', url: 'https://x/1' };
  assert.deepEqual(asProfile(story), { name: 'James Pace III', school: 'DeMatha Catholic', url: 'https://x/1' });
  assert.equal(asProfile({ ...story, source: 'On3' }), null);
  assert.equal(asProfile({ ...story, title: 'Meet Auburn\'s 2027 signing class' }), null);
  assert.ok(isRecruiting("Meet Auburn's 2027 signing class"));
  assert.ok(isRecruiting('Early Signing Period Tracker 2027: Who has signed with the Auburn Tigers?'));
  assert.ok(isTarget("Remaining Targets, Where Auburn Stands in Tigers' 2027 Signing Class"));
});

const channel = (key) => YOUTUBE_CHANNELS.find((c) => c.key === key);
const item = (title, extra = {}) => ({ title, url: 'https://www.youtube.com/watch?v=abc', videoId: 'abc', published: '2026-12-13T00:00:00Z', summary: '', chapters: [], ...extra });

test('Josh Pate: only videos about Auburn, starting at the Auburn chapter', () => {
  const pate = channel('pate');
  assert.equal(toVideo(item('Michigan Hires Jake Dickert...FULL Reaction'), pate, 'football'), null);
  // Auburn named only in the episode blurb isn't enough.
  assert.equal(toVideo(item('CFP Predictions', { summary: 'Are Auburn, Oregon, and Ohio State in the mix?' }), pate, 'football'), null);
  const t = toVideo(item('Is Alex Golesh Building a Contender at Auburn?'), pate, 'football');
  assert.equal(t.url, 'https://www.youtube.com/watch?v=abc');
  assert.equal(t.chapter, null);
  assert.equal(t.channel, 'pate');
  const ch = toVideo(item('CFB Mailbag Special', { chapters: [{ seconds: 0, title: 'Show Intro' }, { seconds: 3735, title: "Auburn's QB Plan for 2027" }] }), pate, 'football');
  assert.equal(ch.url, 'https://www.youtube.com/watch?v=abc&t=3735s');
  assert.deepEqual(ch.chapter, { title: "Auburn's QB Plan for 2027", at: '1:02:15' });
  assert.equal(toVideo(item('Auburn and the Iron Bowl'), pate, 'basketball'), null);
});

test('Locked On Auburn: everything, football unless it is clearly basketball', () => {
  const lo = channel('lockedon');
  assert.equal(toVideo(item('Auburn Got Some Great News This Weekend'), lo, 'football').channel, 'lockedon');
  assert.equal(toVideo(item('Bruce Pearl? No, Steven Pearl has Auburn hoops rolling'), lo, 'basketball').channel, 'lockedon');
  assert.equal(toVideo(item('Bruce Pearl? No, Steven Pearl has Auburn hoops rolling'), lo, 'football'), null);
  const blurb = 'Locked On Auburn: daily podcast on Auburn Football and Basketball';
  assert.equal(toVideo(item('Three Potential Transfer Portal Targets', { summary: blurb }), lo, 'football').channel, 'lockedon');
  // The official channel still skips videos that fit neither sport.
  assert.equal(toVideo(item('Auburn softball fall recap'), channel('official'), 'football'), null);
});

test('video titles drop trailing hashtags', () => {
  assert.equal(cleanVideoTitle("Auburn's Pass Rush Just Got a LOT Better #Shorts"), "Auburn's Pass Rush Just Got a LOT Better");
  assert.equal(cleanVideoTitle('How Alex Golesh is building the CULTURE at Auburn #auburnfootball #alexgolesh'), 'How Alex Golesh is building the CULTURE at Auburn');
  assert.equal(cleanVideoTitle('#1 pick?'), '#1 pick?');
});

test('buildData: videos from all three channels, and older ones are kept', async () => {
  const now = new Date('2026-12-14T03:00:00Z');
  const first = await buildData({ now, fetchImpl: fakeFetch() });
  const fb = first.sports.football.videos;
  const lo = fb.filter((v) => v.channel === 'lockedon');
  assert.ok(lo.length >= 10);
  assert.ok(lo.every((v) => !/#shorts/i.test(v.title)));
  // None of Josh Pate's 15 latest shows (in the saved feed) are about Auburn.
  assert.equal(fb.filter((v) => v.channel === 'pate').length, 0);
  assert.ok(fb.some((v) => v.channel === 'official'));

  // Next run: Pate's feed has moved on, but an earlier Auburn show stays.
  const prev = structuredClone(first);
  prev.sports.football.videos.push({ id: 'x', title: 'Auburn is BACK', url: 'https://www.youtube.com/watch?v=old', videoId: 'old', published: '2026-12-01T00:00:00Z', channel: 'pate', chapter: null });
  const second = await buildData({ now, prev, fetchImpl: fakeFetch() });
  assert.ok(second.sports.football.videos.some((v) => v.videoId === 'old'));
  // ...until it's more than a month old.
  const third = await buildData({ now: new Date('2027-01-05T00:00:00Z'), prev: second, fetchImpl: fakeFetch() });
  assert.ok(!third.sports.football.videos.some((v) => v.videoId === 'old'));
});

// ---- long game videos (SEC condensed games, ESPN full game highlights) ----
const [SEC, ESPNCFB] = LONG_VIDEO_CHANNELS;
const ironBowl = { id: 'ib', date: '2026-11-28T20:30:00Z', completed: true, opponent: { name: 'Alabama' } };
const msState = { id: 'ms', date: '2026-11-14T17:00:00Z', completed: true, opponent: { name: 'Mississippi State' } };
const yt = (title, published, videoId = 'v1') => ({ title, published, videoId, url: `https://www.youtube.com/watch?v=${videoId}` });

test('long video kinds: condensed game, full game highlights, game highlights', () => {
  assert.equal(longVideoKind('Auburn Tigers vs. Alabama Crimson Tide | Condensed Game | 2026 SEC Football'), 'condensed');
  assert.equal(longVideoKind('IRON BOWL: Auburn Tigers vs. Alabama Crimson Tide | Full Game Highlights | ESPN College Football'), 'full');
  assert.equal(longVideoKind('Auburn Tigers vs. Alabama Crimson Tide | Game Highlights | 2026 SEC Football'), 'highlights');
  assert.equal(longVideoKind('Byrum Brown SEC Co-Newcomer of the Year | Auburn Tigers | 2026 SEC Football'), null);
  assert.equal(longVideoKind('Ellis Robinson Regular Season Highlights | Georgia Bulldogs | 2026 SEC Football'), null);
});

test('a long video is matched to the right game', () => {
  const games = [msState, ironBowl];
  const condensed = yt('Auburn Tigers vs. Alabama Crimson Tide | Condensed Game | 2026 SEC Football', '2026-11-29T15:00:00Z');
  assert.equal(gameForVideo(condensed, SEC, 'football', games)?.id, 'ib');
  const espn = yt('IRON BOWL: Auburn Tigers vs. Alabama Crimson Tide | Full Game Highlights | ESPN College Football', '2026-11-29T03:00:00Z');
  assert.equal(gameForVideo(espn, ESPNCFB, 'football', games)?.id, 'ib');
  // Too long after the game, another sport, someone else's game, or "Alabama State".
  assert.equal(gameForVideo({ ...condensed, published: '2026-12-08T00:00:00Z' }, SEC, 'football', games), null);
  assert.equal(gameForVideo(condensed, SEC, 'basketball', games), null);
  assert.equal(gameForVideo(yt('Texas Longhorns vs. Georgia Bulldogs | Condensed Game | 2026 SEC Football', '2026-11-29T15:00:00Z'), SEC, 'football', games), null);
  assert.equal(gameForVideo(yt("Auburn vs. Alabama State | Game Highlights | SEC Men's Basketball", '2026-11-29T15:00:00Z'), SEC, 'basketball', [ironBowl]), null);
  // SEC titles must say the sport; ESPN College Football is always football.
  assert.equal(gameForVideo(yt('Auburn vs. Alabama | Game Highlights', '2026-11-29T15:00:00Z'), SEC, 'football', games), null);
  assert.equal(gameForVideo(yt('Auburn vs. Alabama | Game Highlights', '2026-11-29T15:00:00Z'), ESPNCFB, 'football', games)?.id, 'ib');
});

test('long videos are kept once found, condensed game first', () => {
  const feeds = [
    [yt('Auburn Tigers vs. Alabama Crimson Tide | Game Highlights | 2026 SEC Football', '2026-11-29T05:00:00Z', 'hl'),
     yt('Auburn Tigers vs. Alabama Crimson Tide | Condensed Game | 2026 SEC Football', '2026-11-29T15:00:00Z', 'cg')],
    [yt('IRON BOWL: Auburn Tigers vs. Alabama Crimson Tide | Full Game Highlights | ESPN College Football', '2026-11-29T03:00:00Z', 'fg')],
  ];
  const games = attachLongVideos([structuredClone(ironBowl), structuredClone(msState)], [], feeds, 'football');
  assert.deepEqual(games[0].longVideos.map((v) => [v.videoId, v.kind, v.channel]), [
    ['cg', 'condensed', 'SEC'], ['fg', 'full', 'ESPN College Football'], ['hl', 'highlights', 'SEC'],
  ]);
  assert.equal(games[1].longVideos, undefined);
  // Later the feeds have moved on: the videos stay with the game.
  const later = attachLongVideos([structuredClone(ironBowl)], games, [[], []], 'football');
  assert.equal(later[0].longVideos.length, 3);
});
