import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleApi, validSubscription } from '../src/api.js';
import { generateVapidKeys, b64urlEncode } from '../src/webpush.js';
import { parseEnv, cfbdKeyFrom } from '../server/env.js';
import { memoryStore } from './helpers.js';

const req = (method, path, body) =>
  new Request(`https://tiger.example${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function browserSub(endpoint = 'https://web.push.apple.com/QAbc') {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { endpoint, keys: { p256dh: b64urlEncode(pub), auth: b64urlEncode(crypto.getRandomValues(new Uint8Array(16))) } };
}

function ctx(store, vapid = null, refreshNow = async () => {}) {
  return { store, getVapid: async () => vapid, refreshNow };
}

test('only real push services are accepted as alert destinations', async () => {
  assert.ok(validSubscription(await browserSub('https://web.push.apple.com/abc')));
  assert.ok(validSubscription(await browserSub('https://fcm.googleapis.com/fcm/send/abc')));
  assert.ok(!validSubscription(await browserSub('https://evil.example/collect')));
  assert.ok(!validSubscription(await browserSub('http://web.push.apple.com/abc')));
  assert.ok(!validSubscription({ endpoint: 'https://web.push.apple.com/x' }));
});

test('GET /api/data builds data on first visit and includes when it was checked', async () => {
  const store = memoryStore();
  let built = 0;
  const refreshNow = async () => {
    built++;
    await store.put('data', { updatedAt: '2026-12-14T00:00:00Z', sports: {} });
    await store.put('meta', { checkedAt: '2026-12-14T00:05:00Z' });
  };
  const r1 = await handleApi(req('GET', '/api/data'), ctx(store, null, refreshNow));
  assert.equal(r1.status, 200);
  assert.equal((await r1.json()).checkedAt, '2026-12-14T00:05:00Z');
  await handleApi(req('GET', '/api/data'), ctx(store, null, refreshNow));
  assert.equal(built, 1, 'second visit uses stored data');
  assert.equal(r1.headers.get('Cache-Control'), 'no-store');
});

test('subscribe stores clean prefs once per device; unsubscribe removes it', async () => {
  const store = memoryStore();
  const sub = await browserSub();
  let r = await handleApi(req('POST', '/api/subscribe', { subscription: sub, prefs: { basketball: false, junk: 1 } }), ctx(store));
  assert.equal(r.status, 200);
  r = await handleApi(req('POST', '/api/subscribe', { subscription: sub, prefs: { final: false } }), ctx(store));
  const subs = await store.get('subs');
  assert.equal(subs.length, 1, 'same phone signs up once');
  assert.deepEqual(subs[0].prefs, { final: false, start: true, recruiting: true, football: true, basketball: true });
  await handleApi(req('POST', '/api/unsubscribe', { endpoint: sub.endpoint }), ctx(store));
  assert.deepEqual(await store.get('subs'), []);
});

test('bad requests get clear errors, not crashes', async () => {
  const store = memoryStore();
  assert.equal((await handleApi(req('POST', '/api/subscribe', { subscription: { endpoint: 'https://evil.example' } }), ctx(store))).status, 400);
  assert.equal((await handleApi(new Request('https://t/api/subscribe', { method: 'POST', body: '{nope' }), ctx(store))).status, 500);
  assert.equal((await handleApi(req('GET', '/api/nothing'), ctx(store))).status, 404);
  assert.equal((await handleApi(req('POST', '/api/test-push', { endpoint: 'x' }), ctx(store))).status, 503, 'no keys configured');
});

test('config exposes only the public signing key', async () => {
  const keys = await generateVapidKeys();
  const r = await handleApi(req('GET', '/api/config'), ctx(memoryStore(), { ...keys, subject: 'https://x' }));
  assert.deepEqual(await r.json(), { vapidPublicKey: keys.publicKey });
});

test('reads the CFBD key from api.env in either naming style', () => {
  const env = parseEnv('API_BASE_URL=https://api.collegefootballdata.com\nAPI_KEY="abc123"\n# comment\n');
  assert.equal(cfbdKeyFrom(env), 'abc123');
  assert.equal(cfbdKeyFrom({ CFBD_API_KEY: 'k' }), 'k');
  assert.equal(cfbdKeyFrom({ API_KEY: 'k', API_BASE_URL: 'https://other.api' }), null);
});
