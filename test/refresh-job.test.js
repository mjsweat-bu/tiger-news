// The GitHub Actions job against a fake Cloudflare KV REST API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runJob } from '../scripts/refresh-job.mjs';
import { cloudflareKvStore, writeOnlyChanges } from '../src/kv-rest.js';
import { fakeFetch } from './helpers.js';

const ACCOUNT = 'a'.repeat(32);
const NS = 'b'.repeat(32);
const TOKEN = 'test-token';

// In-memory imitation of api.cloudflare.com/.../storage/kv/namespaces/<ns>/values/<key>
function fakeCloudflare() {
  const kv = new Map();
  const calls = [];
  const handler = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname });
    if (init.headers?.Authorization !== `Bearer ${TOKEN}`) return new Response('{"success":false}', { status: 403 });
    const m = u.pathname.match(/\/accounts\/([^/]+)\/storage\/kv\/namespaces\/([^/]+)\/values\/(.+)$/);
    if (!m || m[1] !== ACCOUNT || m[2] !== NS) return new Response('{"success":false}', { status: 404 });
    const key = decodeURIComponent(m[3]);
    if ((init.method ?? 'GET') === 'GET') {
      return kv.has(key) ? new Response(kv.get(key)) : new Response('{"success":false,"errors":[{"code":10009}]}', { status: 404 });
    }
    kv.set(key, init.body.get('value'));
    return new Response('{"success":true}');
  };
  return { kv, calls, handler };
}

const env = { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, KV_NAMESPACE_ID: NS };

test('KV store over the REST API: missing key is null, values round-trip', async () => {
  const cf = fakeCloudflare();
  const store = cloudflareKvStore({ accountId: ACCOUNT, namespaceId: NS, token: TOKEN, fetchImpl: cf.handler });
  assert.equal(await store.get('nothing'), null);
  await store.put('x', { a: 1 });
  assert.deepEqual(await store.get('x'), { a: 1 });
  assert.equal(await store.getText('x'), '{"a":1}');
  const bad = cloudflareKvStore({ accountId: ACCOUNT, namespaceId: NS, token: 'wrong', fetchImpl: cf.handler });
  await assert.rejects(bad.get('x'), /HTTP 403/);
});

test('unchanged values are not rewritten (free plan: 1,000 writes a day)', async () => {
  const cf = fakeCloudflare();
  const store = writeOnlyChanges(cloudflareKvStore({ accountId: ACCOUNT, namespaceId: NS, token: TOKEN, fetchImpl: cf.handler }));
  await store.put('data', { updatedAt: 1, x: 1 });
  await store.get('data');
  await store.put('data', { updatedAt: 2, x: 1 }); // only the timestamp moved
  await store.put('data', { updatedAt: 3, x: 2 }); // real change
  assert.deepEqual(store.writes, ['data', 'data']);
  assert.deepEqual(store.skipped, ['data']);
});

test('the job checks the news, saves it to KV, then skips runs that are not due', async () => {
  const cf = fakeCloudflare();
  const fetchImpl = fakeFetch({ 'api.cloudflare.com': cf.handler });
  const t0 = new Date('2026-12-14T03:00:00Z');
  const logs = [];

  const first = await runJob({ env, now: t0, fetchImpl, log: (m) => logs.push(m) });
  assert.equal(first.skipped, false);
  const data = JSON.parse(cf.kv.get('data'));
  assert.ok(data.sports.football.games.length > 0);
  assert.equal(JSON.parse(cf.kv.get('meta')).checkedAt, t0.toISOString());
  assert.ok(cf.kv.has('sent'));

  // GitHub's 5-minute tick: not due yet on a quiet day (every 10 minutes).
  const second = await runJob({ env, now: new Date(t0.getTime() + 5 * 60e3), fetchImpl, log: () => {} });
  assert.equal(second.skipped, true);

  // A late tick at 8 minutes counts as due (2.5-minute allowance).
  const third = await runJob({ env, now: new Date(t0.getTime() + 8 * 60e3), fetchImpl, log: () => {} });
  assert.equal(third.skipped, false);
  assert.ok(!third.writes.includes('data'), 'same news -> data not rewritten');
  assert.ok(third.writes.includes('meta'));

  // "Run workflow" button forces a check.
  const forced = await runJob({ env: { ...env, FORCE: 'true' }, now: new Date(t0.getTime() + 9 * 60e3), fetchImpl, log: () => {} });
  assert.equal(forced.skipped, false);
});

test('the job says clearly which secret is missing', async () => {
  await assert.rejects(runJob({ env: { CLOUDFLARE_API_TOKEN: 'x' }, log: () => {} }), /Missing CLOUDFLARE_ACCOUNT_ID/);
});

test('field order does not count as a change', async () => {
  const cf = fakeCloudflare();
  const store = writeOnlyChanges(cloudflareKvStore({ accountId: ACCOUNT, namespaceId: NS, token: TOKEN, fetchImpl: cf.handler }));
  await store.put('sent', { a: 1, b: { c: 2, d: 3 } });
  await store.get('sent');
  await store.put('sent', { b: { d: 3, c: 2 }, a: 1 });
  assert.deepEqual(store.writes, ['sent']);
});
