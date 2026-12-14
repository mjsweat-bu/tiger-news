// Reads KEY=value files (.env and api.env) without any extra dependency.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export function loadEnvFiles(root, names = ['.env', 'api.env']) {
  const env = {};
  for (const name of names) {
    const file = path.join(root, name);
    if (existsSync(file)) Object.assign(env, parseEnv(readFileSync(file, 'utf8')));
  }
  return env;
}

// The CFBD key may be named CFBD_API_KEY, or API_KEY next to a CFBD API_BASE_URL.
export function cfbdKeyFrom(env) {
  if (env.CFBD_API_KEY) return env.CFBD_API_KEY;
  if (env.API_KEY && /collegefootballdata\.com/i.test(env.API_BASE_URL ?? '')) return env.API_KEY;
  return null;
}
