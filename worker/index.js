// Cloudflare Worker (free plan): serves the app and its small API.
// - The app's files in public/ are served by Cloudflare directly (Static Assets);
//   only requests that don't match a file (the /api/* routes) reach this code.
// - The heavy work (checking the news, sending alerts) is NOT done here: the free
//   plan allows 10 ms of processing per request. GitHub Actions does it every
//   few minutes (scripts/refresh-job.mjs) and saves the results into the same
//   KV storage this Worker reads.
//
// Bindings (wrangler.toml): STORE = KV namespace.
// Secrets (wrangler secret put): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (for the
// "Turn on alerts" and "Send me a test alert" buttons).
import { handleApi } from '../src/api.js';

export function kvStore(kv) {
  return {
    getText: (key) => kv.get(key),
    get: (key) => kv.get(key, 'json'),
    put: (key, value) => kv.put(key, JSON.stringify(value)),
  };
}

function vapidFrom(env, origin) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  // Apple requires a contact "subject"; the site's own https address works.
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.SITE_URL || origin };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      // Static Assets handles real files; anything else is not part of the app.
      return new Response('Not found', { status: 404 });
    }
    // Remember our public address for the refresh job's alert signature.
    // Only when it changes, to stay inside the free plan's daily write limit.
    if (url.protocol === 'https:') {
      ctx.waitUntil(
        env.STORE.get('origin').then((o) => (o === url.origin ? null : env.STORE.put('origin', url.origin))),
      );
    }
    return handleApi(request, {
      store: kvStore(env.STORE),
      getVapid: async () => vapidFrom(env, url.origin),
      // Building the news is too heavy for the free plan; the GitHub job does it.
      refreshNow: async () => {},
      log: (...a) => console.log(...a),
    });
  },
};
