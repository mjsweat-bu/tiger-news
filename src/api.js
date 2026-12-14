// The app's small API, written against the standard Request/Response objects
// so the exact same code serves the local server and the Cloudflare Worker.
//
//   GET  /api/data         latest news, scores and highlights
//   GET  /api/config       public key the phone needs to sign up for alerts
//   POST /api/subscribe    { subscription, prefs }  sign up / change alert choices
//   POST /api/unsubscribe  { endpoint }
//   POST /api/test-push    { endpoint }             send one test alert
import { DEFAULT_PREFS } from './alerts.js';
import { pushToAll } from './refresh.js';

// Only the real push services may receive our POSTs (keeps the server from
// being used to send requests to arbitrary addresses).
const PUSH_HOSTS = [
  /^web\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
];
const MAX_SUBSCRIPTIONS = 25;

export function validSubscription(s) {
  if (!s || typeof s.endpoint !== 'string' || s.endpoint.length > 1000) return false;
  let url;
  try {
    url = new URL(s.endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    PUSH_HOSTS.some((re) => re.test(url.hostname)) &&
    typeof s.keys?.p256dh === 'string' && s.keys.p256dh.length < 200 &&
    typeof s.keys?.auth === 'string' && s.keys.auth.length < 100
  );
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

async function body(request) {
  const text = await request.text();
  if (text.length > 20_000) throw new Error('Body too large');
  return JSON.parse(text || '{}');
}

/**
 * @param {Request} request
 * @param {object} ctx
 * @param {{get(k:string):Promise<any>, put(k:string,v:any):Promise<void>}} ctx.store
 * @param {() => Promise<object|null>} ctx.getVapid   signing keys, or null if not configured
 * @param {() => Promise<void>} ctx.refreshNow         builds data when there is none yet
 */
export async function handleApi(request, { store, getVapid, refreshNow, log = () => {} }) {
  const url = new URL(request.url);
  const route = `${request.method} ${url.pathname}`;
  try {
    switch (route) {
      case 'GET /api/data': {
        // Fast path: hand back the stored JSON as-is (adding one field) instead
        // of parsing and re-serializing it. Keeps the Worker well inside the
        // free plan's 10 ms limit.
        if (store.getText) {
          let text = await store.getText('data');
          if (!text) {
            await refreshNow();
            text = await store.getText('data');
          }
          if (!text) return json({ error: 'No data yet' }, 503);
          const meta = await store.get('meta');
          const body = meta?.checkedAt ? text.replace(/\}\s*$/, `,"checkedAt":${JSON.stringify(meta.checkedAt)}}`) : text;
          return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        let data = await store.get('data');
        if (!data) {
          await refreshNow();
          data = await store.get('data');
        }
        if (!data) return json({ error: 'No data yet' }, 503);
        const meta = await store.get('meta');
        return json({ ...data, checkedAt: meta?.checkedAt ?? data.updatedAt });
      }

      case 'GET /api/config': {
        const vapid = await getVapid();
        return json({ vapidPublicKey: vapid?.publicKey ?? null });
      }

      case 'POST /api/subscribe': {
        const { subscription, prefs } = await body(request);
        if (!validSubscription(subscription)) return json({ error: 'Bad subscription' }, 400);
        const subs = ((await store.get('subs')) ?? []).filter((s) => s.subscription.endpoint !== subscription.endpoint);
        if (subs.length >= MAX_SUBSCRIPTIONS) return json({ error: 'Too many devices signed up' }, 429);
        const clean = Object.fromEntries(Object.keys(DEFAULT_PREFS).map((k) => [k, prefs?.[k] !== false]));
        subs.push({
          subscription: { endpoint: subscription.endpoint, keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth } },
          prefs: clean,
          updatedAt: new Date().toISOString(),
        });
        await store.put('subs', subs);
        log(`Alerts: subscription saved (${subs.length} total)`);
        return json({ ok: true });
      }

      case 'POST /api/unsubscribe': {
        const { endpoint } = await body(request);
        const subs = (await store.get('subs')) ?? [];
        const left = subs.filter((s) => s.subscription.endpoint !== endpoint);
        if (left.length !== subs.length) await store.put('subs', left);
        return json({ ok: true });
      }

      case 'POST /api/test-push': {
        const { endpoint } = await body(request);
        const vapid = await getVapid();
        if (!vapid) return json({ error: 'Alerts are not set up on the server' }, 503);
        const subs = ((await store.get('subs')) ?? []).filter((s) => s.subscription.endpoint === endpoint);
        if (!subs.length) return json({ error: 'Not subscribed' }, 404);
        const one = { get: async (k) => (k === 'subs' ? subs : store.get(k)), put: async () => {} };
        const alert = {
          id: `test:${Date.now()}`, kind: 'test', sport: 'football',
          title: 'War Eagle! Alerts are on.', body: 'Tap here to open Tiger News.', url: '/#/football',
        };
        const r = await pushToAll(one, [alert], vapid, { log });
        return json({ ok: r.sent > 0 }, r.sent ? 200 : 502);
      }

      default:
        return json({ error: 'Not found' }, 404);
    }
  } catch (err) {
    log(`API error on ${route}: ${err.message}`);
    return json({ error: 'Server error' }, 500);
  }
}
