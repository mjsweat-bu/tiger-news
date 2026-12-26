// #Auburn videos from the YouTube Data API (Social Media tab).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildData, hashtagVideo, hashtagDue } from '../src/build.js';
import { searchVideos, isoSeconds } from '../src/youtube-search.js';
import { fakeFetch, fixture } from './helpers.js';

const NOW = new Date('2026-12-14T03:00:00Z');
const KEY = 'test-youtube-key-123';
const results = async () => searchVideos({ apiKey: KEY, query: '#auburnfootball|#wde', now: NOW, fetchImpl: fakeFetch() });

test('video lengths from YouTube\'s "PT1H2M5S" format', () => {
  assert.equal(isoSeconds('PT1H2M5S'), 3725);
  assert.equal(isoSeconds('PT45S'), 45);
  assert.equal(isoSeconds('PT12M'), 720);
  assert.equal(isoSeconds('P0D'), 0);
  assert.equal(isoSeconds(undefined), null);
});

test('search: newest first, the last 14 days, and the key never in a URL', async () => {
  const f = fakeFetch();
  const items = await searchVideos({ apiKey: KEY, query: '#auburnfootball|#wde', now: NOW, fetchImpl: f });
  assert.equal(items.length, 8);
  assert.equal(f.calls.length, 2); // one search (100 units) + one details lookup (1 unit)
  const search = new URL(f.calls[0].url);
  assert.equal(search.searchParams.get('q'), '#auburnfootball|#wde');
  assert.equal(search.searchParams.get('order'), 'date');
  assert.equal(search.searchParams.get('type'), 'video');
  assert.equal(search.searchParams.get('publishedAfter'), '2026-11-30T03:00:00.000Z');
  for (const c of f.calls) {
    assert.ok(!c.url.includes(KEY), 'key stays out of URLs (they show up in error messages)');
    assert.equal(c.init.headers['X-Goog-Api-Key'], KEY);
  }
  const fan = items.find((v) => v.videoId === 'fan1');
  assert.equal(fan.url, 'https://www.youtube.com/watch?v=fan1');
  assert.equal(fan.channelTitle, 'Tiger Film Room');
  assert.equal(fan.seconds, 724);
});

test('search: nothing found means no details lookup', async () => {
  const f = fakeFetch({ 'youtube/v3/search': '{"items":[]}' });
  assert.deepEqual(await searchVideos({ apiKey: KEY, query: '#wde', now: NOW, fetchImpl: f }), []);
  assert.equal(f.calls.length, 1);
});

test('hashtag filter: Auburn in the title, right sport, no other Auburns', async () => {
  const items = await results();
  const ids = (sport) => items.map((it) => hashtagVideo(it, sport)).filter(Boolean).map((v) => v.videoId);
  // fan1: #auburnfootball. fan2: "#wareagle" in the title, Golesh says football.
  assert.deepEqual(ids('football'), ['fan1', 'fan2']);
  // hoops1: only the description's #auburnbasketball says the sport.
  assert.deepEqual(ids('basketball'), ['hoops1']);
  // Left out: auburn hair (no sport), an Alabama video with #auburn tacked on,
  // Locked On (has its own section), an upcoming live show, and Auburn High.
});

test('hashtag videos: clean titles, channel name and length for the card', async () => {
  const fan2 = hashtagVideo((await results()).find((v) => v.videoId === 'fan2'), 'football');
  assert.equal(fan2.title, 'Golesh just landed ANOTHER one');
  assert.equal(fan2.source, 'War Eagle Daily');
  assert.equal(fan2.seconds, 45);
  assert.equal(fan2.channel, 'hashtag');
});

test('hashtag search runs at most once an hour (free quota is 10,000 units a day)', () => {
  assert.ok(hashtagDue(null, NOW));
  assert.ok(!hashtagDue('2026-12-14T02:10:00Z', NOW));
  assert.ok(hashtagDue('2026-12-14T02:00:00Z', NOW));
});

const apiCalls = (f) => f.calls.filter((c) => c.url.includes('googleapis.com'));

test('buildData: no YouTube key, no hashtag searches and an empty list', async () => {
  const f = fakeFetch();
  const data = await buildData({ now: NOW, fetchImpl: f });
  assert.equal(apiCalls(f).length, 0);
  assert.deepEqual(data.sports.football.hashtagVideos, []);
  assert.equal(data.hashtagCheckedAt, undefined);
});

test('buildData: hashtag videos per sport, kept between hourly searches', async () => {
  const f1 = fakeFetch();
  const first = await buildData({ now: NOW, fetchImpl: f1, youtubeKey: KEY });
  assert.equal(apiCalls(f1).length, 4); // search + details, for each sport
  assert.deepEqual(first.sports.football.hashtagVideos.map((v) => v.videoId), ['fan1', 'fan2']);
  assert.deepEqual(first.sports.basketball.hashtagVideos.map((v) => v.videoId), ['hoops1']);
  assert.equal(first.hashtagCheckedAt, NOW.toISOString());
  // The shows stay in `videos`, which the Social Media tab shows by channel.
  assert.ok(first.sports.football.videos.some((v) => v.channel === 'lockedon'));
  assert.ok(!first.errors.some((e) => e.includes('hashtag')));

  // 20 minutes later: not due, so no API calls, same videos.
  const f2 = fakeFetch();
  const second = await buildData({ now: new Date(NOW.getTime() + 20 * 60e3), fetchImpl: f2, youtubeKey: KEY, prev: first });
  assert.equal(apiCalls(f2).length, 0);
  assert.deepEqual(second.sports.football.hashtagVideos, first.sports.football.hashtagVideos);
  assert.equal(second.hashtagCheckedAt, first.hashtagCheckedAt);

  // An hour later the search has moved on; earlier finds stay until 14 days old.
  const f3 = fakeFetch({ 'youtube/v3/search': '{"items":[]}' });
  const third = await buildData({ now: new Date(NOW.getTime() + 61 * 60e3), fetchImpl: f3, youtubeKey: KEY, prev: second });
  assert.equal(apiCalls(f3).length, 2);
  assert.deepEqual(third.sports.football.hashtagVideos.map((v) => v.videoId), ['fan1', 'fan2']);
  const later = await buildData({ now: new Date('2026-12-28T00:00:00Z'), fetchImpl: f3, youtubeKey: KEY, prev: third });
  assert.deepEqual(later.sports.football.hashtagVideos, []);
});

test('buildData: a failed search (used-up quota) keeps the old videos, waits an hour, and hides the key', async () => {
  const first = await buildData({ now: NOW, fetchImpl: fakeFetch(), youtubeKey: KEY });
  const later = new Date(NOW.getTime() + 2 * 3600e3);
  const f = fakeFetch({ 'youtube/v3/search': 403 });
  const failed = await buildData({ now: later, fetchImpl: f, youtubeKey: KEY, prev: first });
  assert.deepEqual(failed.sports.football.hashtagVideos, first.sports.football.hashtagVideos);
  assert.ok(failed.errors.some((e) => e.startsWith('YouTube hashtags football: HTTP 403')));
  assert.ok(!JSON.stringify(failed).includes(KEY), 'the key is never saved with the news');
  assert.equal(failed.hashtagCheckedAt, later.toISOString()); // no retry every 2 minutes
});

test('fixtures are valid API replies', () => {
  assert.equal(JSON.parse(fixture('yt-search.json')).items.length, 8);
});
