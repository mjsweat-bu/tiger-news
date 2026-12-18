// One "tick": rebuild the data, work out new alerts, push them.
// Storage is any object with async get(key) / put(key, value), so the same
// code runs against local JSON files (server/dev.js) or Cloudflare KV (worker/).
import { buildData } from './build.js';
import { computeAlerts, recordSent, wantsAlert } from './alerts.js';
import { sendPush } from './webpush.js';

export async function pushToAll(store, alerts, vapid, { fetchImpl = fetch, log = () => {} } = {}) {
  const subs = (await store.get('subs')) ?? [];
  if (!subs.length || !alerts.length) return { sent: 0, removed: 0 };
  let sent = 0;
  const goneEndpoints = new Set();
  for (const alert of alerts) {
    const { _title, ...payload } = alert;
    for (const sub of subs) {
      if (goneEndpoints.has(sub.subscription.endpoint) || !wantsAlert(sub.prefs, alert)) continue;
      try {
        const r = await sendPush(sub.subscription, payload, vapid, { fetchImpl });
        if (r.ok) sent++;
        else if (r.gone) goneEndpoints.add(sub.subscription.endpoint);
        else log(`[push] ${r.status} ${r.detail.slice(0, 200)}`);
      } catch (err) {
        log(`[push] error: ${err.message}`);
      }
    }
  }
  if (goneEndpoints.size) {
    await store.put('subs', subs.filter((s) => !goneEndpoints.has(s.subscription.endpoint)));
  }
  return { sent, removed: goneEndpoints.size };
}

export async function refresh({ store, vapid, cfbdKey = null, youtubeKey = null, now = new Date(), fetchImpl = fetch, log = () => {} }) {
  const prev = await store.get('data');
  const data = await buildData({ now, fetchImpl, cfbdKey, youtubeKey, prev, log });
  const sent = await store.get('sent');
  const alerts = computeAlerts(data, sent, now);

  let pushResult = { sent: 0, removed: 0 };
  if (!sent) {
    // First ever run: remember what already happened instead of announcing it.
    log(`[alerts] first run: marking ${alerts.length} existing events as already announced`);
  } else if (alerts.length && vapid) {
    pushResult = await pushToAll(store, alerts, vapid, { fetchImpl, log });
    log(`[alerts] ${alerts.map((a) => a.id).join(', ')} -> ${pushResult.sent} delivered`);
  }

  await store.put('sent', recordSent(sent, alerts, now, data));
  await store.put('data', data);
  return { data, alerts, pushResult };
}

// How soon to refresh again: often around game time, relaxed otherwise.
export function nextRefreshMinutes(data, now = new Date()) {
  const t = now.getTime();
  for (const s of Object.values(data?.sports ?? {})) {
    for (const g of s.games ?? []) {
      if (g.state === 'in') return 2;
      const start = new Date(g.date).getTime();
      if (g.state === 'pre' && start - t < 90 * 60e3 && start - t > -60 * 60e3) return 2;
    }
  }
  return 10;
}

// Is a refresh due? `meta` is what the last run saved: { checkedAt, nextMinutes }.
// `earlyMs` lets a timer that ticks a little early or late still count as due.
export function refreshDue(meta, now = new Date(), earlyMs = 30e3) {
  if (!meta?.checkedAt) return true;
  const since = now - new Date(meta.checkedAt);
  return since >= (meta.nextMinutes ?? 10) * 60e3 - earlyMs;
}

// refresh() plus bookkeeping of when it ran and when to run next.
export async function runRefresh(opts) {
  const { store, now = new Date() } = opts;
  const result = await refresh({ ...opts, now });
  const nextMinutes = nextRefreshMinutes(result.data, now);
  await store.put('meta', { checkedAt: now.toISOString(), nextMinutes, errors: result.data.errors ?? [] });
  return { ...result, nextMinutes };
}
