// Local server: serves the app and the same API the Cloudflare Worker serves,
// and refreshes the news on a timer. Run with `npm start`, then open
// http://localhost:8080
//
// Settings come from environment variables or these files in the project folder:
//   .env      PORT=8080, SITE_URL=https://...
//   api.env   the CollegeFootballData key: CFBD_API_KEY=... (or API_KEY=... with
//             API_BASE_URL=https://api.collegefootballdata.com)
//             and the YouTube Data API key: YOUTUBE_API_KEY=... (hashtag videos)
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runRefresh } from '../src/refresh.js';
import { handleApi } from '../src/api.js';
import { generateVapidKeys } from '../src/webpush.js';
import { loadEnvFiles, cfbdKeyFrom } from './env.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, '.data');

const env = { ...loadEnvFiles(ROOT), ...process.env };
const PORT = Number(env.PORT || 8080);
const CFBD_API_KEY = cfbdKeyFrom(env);
const YOUTUBE_API_KEY = env.YOUTUBE_API_KEY || null;
const SITE_URL = env.SITE_URL || `http://localhost:${PORT}`;

const log = (...args) => console.log(new Date().toLocaleTimeString(), ...args);

// ---- tiny JSON-file key/value store -------------------------------------------------
const store = {
  async getText(key) {
    try {
      return await fs.readFile(path.join(DATA_DIR, `${key}.json`), 'utf8');
    } catch {
      return null;
    }
  },
  async get(key) {
    try {
      return JSON.parse(await fs.readFile(path.join(DATA_DIR, `${key}.json`), 'utf8'));
    } catch {
      return null;
    }
  },
  async put(key, value) {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const file = path.join(DATA_DIR, `${key}.json`);
    await fs.writeFile(`${file}.tmp`, JSON.stringify(value));
    await fs.rename(`${file}.tmp`, file);
  },
};

let vapid = null;
async function getVapid() {
  if (vapid) return vapid;
  let keys = await store.get('vapid');
  if (!keys) {
    keys = await generateVapidKeys();
    await store.put('vapid', keys);
    log('Created new alert signing keys in .data/vapid.json');
  }
  // Apple requires a contact "subject"; the site's own https address works.
  vapid = { ...keys, subject: SITE_URL.startsWith('https://') ? SITE_URL : 'https://localhost' };
  return vapid;
}

// ---- refresh loop -------------------------------------------------------------------
let refreshing = null;
let timer = null;

function refreshNow() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const started = Date.now();
    try {
      const { alerts, nextMinutes } = await runRefresh({ store, vapid: await getVapid(), cfbdKey: CFBD_API_KEY, youtubeKey: YOUTUBE_API_KEY, log });
      log(`Refreshed in ${((Date.now() - started) / 1000).toFixed(1)}s, ${alerts.length} new alert(s); next in ${nextMinutes} min`);
      schedule(nextMinutes);
    } catch (err) {
      log('Refresh failed:', err);
      schedule(5);
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

function schedule(minutes) {
  clearTimeout(timer);
  timer = setTimeout(refreshNow, minutes * 60e3);
}

// ---- HTTP ---------------------------------------------------------------------------
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

async function serveStatic(res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}

// Node request -> standard Request, so the shared API code can handle it.
async function toRequest(req, url) {
  let body;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 50_000) throw new Error('Body too large');
      chunks.push(c);
    }
    body = Buffer.concat(chunks);
  }
  return new Request(url, { method: req.method, headers: req.headers, body });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (!url.pathname.startsWith('/api/')) return await serveStatic(res, url);
    const response = await handleApi(await toRequest(req, url), { store, getVapid, refreshNow, log });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (err) {
    log('Request error:', err.message);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end('{"error":"Server error"}');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i?.family === 'IPv4' && !i.internal);
  log(`Tiger News running at http://localhost:${PORT}`);
  if (lan) log(`On a phone on the same Wi-Fi: http://${lan.address}:${PORT} (alerts need the hosted https version)`);
  log(CFBD_API_KEY ? 'CFBD key found: football recruiting class list is on.' : 'No CFBD key: football recruiting class list is off (news still works).');
  log(YOUTUBE_API_KEY ? 'YouTube key found: #Auburn hashtag videos are on.' : 'No YOUTUBE_API_KEY: #Auburn hashtag videos are off (news still works).');
  refreshNow();
});
