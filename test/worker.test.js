// Runs the Cloudflare Worker entry point in Node with a stand-in for KV.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { generateVapidKeys } from '../src/webpush.js';

function fakeKV(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    map: m,
    async get(k, type) {
      if (!m.has(k)) return null;
      return type === 'json' ? JSON.parse(m.get(k)) : m.get(k);
    },
    async put(k, v) {
      m.set(k, v);
    },
  };
}

function fakeCtx() {
  const pending = [];
  return { pending, waitUntil: (p) => pending.push(p), settle: () => Promise.all(pending) };
}

const DATA = JSON.stringify({ updatedAt: '2026-12-14T03:00:00.000Z', sports: { football: { games: [] }, basketball: { games: [] } }, errors: [] });

test('serves stored data with the last-checked time added', async () => {
  const env = { STORE: fakeKV({ data: DATA, meta: JSON.stringify({ checkedAt: '2026-12-14T03:10:00.000Z' }) }) };
  const ctx = fakeCtx();
  const res = await worker.fetch(new Request('https://tiger-news.example.workers.dev/api/data'), env, ctx);
  await ctx.settle();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  const body = await res.json();
  assert.equal(body.checkedAt, '2026-12-14T03:10:00.000Z');
  assert.ok(body.sports.football);
});

test('before the first news check it answers 503 (the app shows "gathering the news")', async () => {
  const res = await worker.fetch(new Request('https://x.workers.dev/api/data'), { STORE: fakeKV() }, fakeCtx());
  assert.equal(res.status, 503);
});

test('remembers its public address once, without rewriting it every visit', async () => {
  const env = { STORE: fakeKV({ data: DATA }) };
  let writes = 0;
  const put = env.STORE.put.bind(env.STORE);
  env.STORE.put = async (k, v) => {
    writes++;
    return put(k, v);
  };
  for (let i = 0; i < 3; i++) {
    const ctx = fakeCtx();
    await worker.fetch(new Request('https://tiger-news.example.workers.dev/api/data'), env, ctx);
    await ctx.settle();
  }
  assert.equal(env.STORE.map.get('origin'), 'https://tiger-news.example.workers.dev');
  assert.equal(writes, 1);
});

test('hands out the public alert key from its secrets', async () => {
  const keys = await generateVapidKeys();
  const env = { STORE: fakeKV(), VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey };
  const res = await worker.fetch(new Request('https://x.workers.dev/api/config'), env, fakeCtx());
  assert.deepEqual(await res.json(), { vapidPublicKey: keys.publicKey });
});

test('non-API paths that are not app files return 404', async () => {
  const res = await worker.fetch(new Request('https://x.workers.dev/secret.txt'), { STORE: fakeKV() }, fakeCtx());
  assert.equal(res.status, 404);
});

test('no scheduled handler: the heavy work runs on GitHub, not on the free Worker', () => {
  assert.equal(worker.scheduled, undefined);
});
