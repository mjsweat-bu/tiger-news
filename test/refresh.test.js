import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refresh, nextRefreshMinutes } from '../src/refresh.js';
import { generateVapidKeys, b64urlEncode } from '../src/webpush.js';
import { fakeFetch, fixture, memoryStore } from './helpers.js';

async function subscriber(endpoint, prefs) {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return {
    subscription: { endpoint, keys: { p256dh: b64urlEncode(pub), auth: b64urlEncode(crypto.getRandomValues(new Uint8Array(16))) } },
    prefs,
  };
}

// The Louisville bowl game from the fixture, re-dated so "now" is 30 minutes before kickoff.
function bowlSoon(now) {
  const d = JSON.parse(fixture('espn-football-post.json'));
  d.events[0].date = new Date(now.getTime() + 30 * 60e3).toISOString();
  return JSON.stringify(d);
}

test('first run stays quiet, later runs push new alerts to the right people', async () => {
  const vapid = { ...(await generateVapidKeys()), subject: 'https://example.com' };
  const store = memoryStore({
    subs: [
      await subscriber('https://push.example/dad', {}),
      await subscriber('https://push.example/no-football', { football: false }),
      await subscriber('https://push.example/removed', {}),
    ],
  });
  const pushed = [];
  const pushEndpoint = async (url) => {
    pushed.push(String(url));
    return new Response(null, { status: String(url).endsWith('removed') ? 410 : 201 });
  };

  // Run 1: nothing is new yet; existing results are remembered, not announced.
  const t1 = new Date('2026-12-14T03:00:00Z');
  const r1 = await refresh({ store, vapid, now: t1, fetchImpl: fakeFetch({ 'push.example': pushEndpoint }) });
  assert.equal(pushed.length, 0);
  assert.ok(r1.data.sports.football.games.length > 0);
  assert.ok(await store.get('sent'));

  // Run 2: the bowl game is 30 minutes away -> kickoff alert.
  const t2 = new Date('2026-12-30T16:00:00Z');
  const r2 = await refresh({
    store, vapid, now: t2,
    fetchImpl: fakeFetch({ 'push.example': pushEndpoint, 'seasontype=3': bowlSoon(t2) }),
  });
  assert.deepEqual(r2.alerts.map((a) => a.kind), ['start']);
  assert.deepEqual(pushed.sort(), ['https://push.example/dad', 'https://push.example/removed']);
  const subs = await store.get('subs');
  assert.equal(subs.length, 2, 'expired subscription (410) is removed');
  assert.ok(!subs.some((s) => s.subscription.endpoint.endsWith('removed')));

  // Run 3: same state -> nothing sent again.
  pushed.length = 0;
  await refresh({ store, vapid, now: t2, fetchImpl: fakeFetch({ 'push.example': pushEndpoint, 'seasontype=3': bowlSoon(t2) }) });
  assert.equal(pushed.length, 0);
});

test('refreshes more often around game time', () => {
  const now = new Date('2026-12-30T16:00:00Z');
  const quiet = { sports: { football: { games: [{ state: 'pre', date: '2027-01-05T00:00:00Z' }] } } };
  const soon = { sports: { football: { games: [{ state: 'pre', date: '2026-12-30T16:30:00Z' }] } } };
  const live = { sports: { football: { games: [{ state: 'in', date: '2026-12-30T15:00:00Z' }] } } };
  assert.equal(nextRefreshMinutes(quiet, now), 10);
  assert.equal(nextRefreshMinutes(soon, now), 2);
  assert.equal(nextRefreshMinutes(live, now), 2);
});
