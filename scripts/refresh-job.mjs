// The news check that GitHub Actions runs every few minutes
// (.github/workflows/refresh.yml). It reads and writes the app's data in
// Cloudflare KV, where the Worker serves it to the phone.
//
// Environment (GitHub repository secrets):
//   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, KV_NAMESPACE_ID   required
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY                            for alerts
//   CFBD_API_KEY                                                   optional
//   YOUTUBE_API_KEY                                                optional (hashtag videos)
//   FORCE=true                                                     run even if not due
import { fileURLToPath } from 'node:url';
import { cloudflareKvStore, writeOnlyChanges } from '../src/kv-rest.js';
import { runRefresh, refreshDue } from '../src/refresh.js';

// GitHub's timer often runs late, so count a check as due 2.5 minutes early
// rather than waiting another whole round.
const EARLY_MS = 150e3;

export async function runJob({ env, now = new Date(), fetchImpl = fetch, log = console.log }) {
  for (const k of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'KV_NAMESPACE_ID']) {
    if (!env[k]) throw new Error(`Missing ${k} (add it in the GitHub repo: Settings → Secrets and variables → Actions)`);
  }
  const kv = cloudflareKvStore({
    accountId: env.CLOUDFLARE_ACCOUNT_ID,
    namespaceId: env.KV_NAMESPACE_ID,
    token: env.CLOUDFLARE_API_TOKEN,
    fetchImpl,
  });

  const meta = await kv.get('meta');
  if (env.FORCE !== 'true' && !refreshDue(meta, now, EARLY_MS)) {
    log(`Not due yet: last check ${meta.checkedAt}, next one ${meta.nextMinutes} minutes after that.`);
    return { skipped: true };
  }

  const origin = await kv.getText('origin'); // saved by the Worker on the first visit
  const vapid =
    env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
      ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.SITE_URL || origin || 'https://localhost' }
      : null;
  if (!vapid) log('No VAPID keys set: news is updated but alerts are not sent.');

  const store = writeOnlyChanges(kv);
  const { alerts, nextMinutes, data } = await runRefresh({ store, vapid, cfbdKey: env.CFBD_API_KEY || null, youtubeKey: env.YOUTUBE_API_KEY || null, now, fetchImpl, log });
  log(
    `Done: ${alerts.length} new alert(s), ${data.errors.length} source error(s), next check in ${nextMinutes} min. ` +
      `KV writes: ${store.writes.join(', ') || 'none'}${store.skipped.length ? ` (unchanged: ${store.skipped.join(', ')})` : ''}`,
  );
  for (const e of data.errors) log(`  source error: ${e}`);
  return { skipped: false, alerts, writes: store.writes };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runJob({ env: process.env }).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
