import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { watchForUpdate } from '../public/update.js';

function setup() {
  const site = { version: 'v1', down: false, time: 1e12, reloads: 0 };
  const kept = new Map();
  const start = () => watchForUpdate({
    get: async (path) => {
      if (site.down) throw new Error('offline');
      return `${path} ${path === '/app.js' ? site.version : ''}`;
    },
    storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) },
    reload: () => site.reloads++,
    now: () => site.time,
  });
  return { site, start };
}

test('nothing new: no reload', async () => {
  const { site, start } = setup();
  const u = start();
  assert.equal(await u.check(), false);
  assert.equal(u.apply(), false);
  assert.equal(site.reloads, 0);
});

test('a new version is noticed, and reloads only when asked to', async () => {
  const { site, start } = setup();
  const u = start();
  await u.check();
  site.version = 'v2';
  assert.equal(await u.check(), true);
  assert.equal(site.reloads, 0);
  assert.equal(u.apply(), true);
  assert.equal(site.reloads, 1);
  assert.equal(await start().check(), false); // the reloaded page is up to date
});

test('no signal is not a new version', async () => {
  const { site, start } = setup();
  const u = start();
  await u.check();
  site.down = true;
  assert.equal(await u.check(), false);
});

test('never reloads twice within ten minutes', async () => {
  const { site, start } = setup();
  const first = start();
  await first.check();
  site.version = 'v2';
  await first.check();
  first.apply();
  const second = start();
  await second.check();
  site.version = 'v1'; // servers disagree while a release rolls out
  await second.check();
  assert.equal(second.apply(), false);
  site.time += 11 * 60_000;
  assert.equal(second.apply(), true);
  assert.equal(site.reloads, 2);
});

test('every script the app loads is watched and saved for offline use', () => {
  const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  const imports = [...read('app.js').matchAll(/from '\.?(\/[\w-]+\.js)'/g)].map((m) => m[1]);
  assert.ok(imports.includes('/update.js'));
  for (const f of ['/app.js', '/app.css', ...imports]) {
    assert.ok(read('update.js').includes(`'${f}'`), `${f} in update.js`);
    assert.ok(read('sw.js').includes(`'${f}'`), `${f} in sw.js`);
  }
});
