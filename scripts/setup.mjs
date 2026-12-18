// One-time setup of the free hosting: Cloudflare (app + storage) and GitHub
// (the news check every few minutes). Safe to run again: finished steps are
// skipped or simply repeated.
//
// Before running: `npx wrangler login`, `gh auth login --scopes workflow`, and
// CLOUDFLARE_API_TOKEN=... in api.env (see README, "Free hosting setup").
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { generateVapidKeys } from '../src/webpush.js';
import { cloudflareKvStore } from '../src/kv-rest.js';
import { loadEnvFiles, cfbdKeyFrom } from '../server/env.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOML = path.join(ROOT, 'wrangler.toml');
const VAPID_BACKUP = path.join(ROOT, '.data', 'cloudflare-vapid.json');
const KV_TITLE = 'tiger-news-store';
const PLACEHOLDER = 'REPLACE_WITH_KV_ID';
const REPO_NAME = 'tiger-news';
const NEVER_COMMIT = ['api.env', '.api.env', '.env', '.dev.vars', '.data/'];

const files = loadEnvFiles(ROOT);
const procEnv = { ...process.env, WRANGLER_HIDE_BANNER: 'true' };
// Keep the API token away from wrangler: wrangler should use your browser login.
delete procEnv.CLOUDFLARE_API_TOKEN;

let n = 0;
const step = (text) => console.log(`\n\x1b[1mStep ${++n}: ${text}\x1b[0m`);
const fail = (text) => {
  console.error(`\n\x1b[31m${text}\x1b[0m`);
  process.exit(1);
};

function run(cmd, args, { interactive = false, input, allowFail = true } = {}) {
  const r = spawnSync(cmd, args, {
    cwd: ROOT,
    env: procEnv,
    encoding: 'utf8',
    input,
    stdio: interactive ? 'inherit' : [input != null ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    .split('\n')
    .filter((l) => !/Unsupported macOS version|Cloudflare Workers runtime may not work|DevContainer/.test(l))
    .join('\n');
  if (!allowFail && r.status !== 0) fail(`"${cmd} ${args.join(' ')}" failed:\n${out}`);
  return { ok: r.status === 0, out };
}
const wrangler = (args, opts) => run('npx', ['wrangler', ...args], opts);

async function confirm(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} (y/N) `);
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

// ---------------------------------------------------------------------------
step('Checking your Cloudflare login');
const who = wrangler(['whoami']);
if (!who.ok || /not authenticated/i.test(who.out)) fail('Not logged in to Cloudflare. Run:  npx wrangler login   then run this again.');
const accountIds = [...new Set(who.out.match(/\b[0-9a-f]{32}\b/g) ?? [])];
const accountId = files.CLOUDFLARE_ACCOUNT_ID || (accountIds.length === 1 ? accountIds[0] : null);
if (!accountId) {
  fail(`Found ${accountIds.length} Cloudflare accounts. Add the one to use to api.env as CLOUDFLARE_ACCOUNT_ID=... and run this again.\n${who.out}`);
}
console.log(`Using Cloudflare account ${accountId}.`);

// ---------------------------------------------------------------------------
step('Setting up storage (KV)');
let toml = readFileSync(TOML, 'utf8');
let kvId = toml.match(/^id = "([0-9a-f]{32})"/m)?.[1] ?? null;
if (kvId) {
  console.log(`Already set up (${kvId}).`);
} else {
  const created = wrangler(['kv', 'namespace', 'create', KV_TITLE]);
  kvId = created.ok ? created.out.match(/\b([0-9a-f]{32})\b/)?.[1] : null;
  if (!kvId) {
    const list = wrangler(['kv', 'namespace', 'list']);
    try {
      kvId = JSON.parse(list.out.slice(list.out.indexOf('['))).find((ns) => ns.title === KV_TITLE)?.id ?? null;
    } catch {}
  }
  if (!kvId) fail(`Could not create the storage. Wrangler said:\n${created.out}`);
  toml = toml.replace(PLACEHOLDER, kvId);
  writeFileSync(TOML, toml);
  console.log(`Created storage ${kvId} and saved it in wrangler.toml.`);
}

// ---------------------------------------------------------------------------
step('Checking the Cloudflare API token in api.env (lets GitHub reach the storage)');
const token = files.CLOUDFLARE_API_TOKEN;
if (!token) fail('api.env has no CLOUDFLARE_API_TOKEN=... line yet. See README step 3, then run this again.');
try {
  await cloudflareKvStore({ accountId, namespaceId: kvId, token }).getText('meta');
  console.log('Token works.');
} catch (err) {
  fail(`The token can't use the storage. Make sure it has "Account → Workers KV Storage → Edit".\n${err.message}`);
}

// ---------------------------------------------------------------------------
step('Alert keys');
let vapid;
if (existsSync(VAPID_BACKUP)) {
  vapid = JSON.parse(readFileSync(VAPID_BACKUP, 'utf8'));
  console.log('Reusing the keys in .data/cloudflare-vapid.json.');
} else {
  vapid = await generateVapidKeys();
  mkdirSync(path.dirname(VAPID_BACKUP), { recursive: true });
  writeFileSync(VAPID_BACKUP, JSON.stringify(vapid, null, 2));
  chmodSync(VAPID_BACKUP, 0o600);
  console.log('Made new keys (backup in .data/cloudflare-vapid.json; keep it, new keys sign phones out of alerts).');
}

// ---------------------------------------------------------------------------
step('Publishing the app on Cloudflare');
let deployed = wrangler(['deploy']);
if (!deployed.ok) {
  console.log('Cloudflare needs an answer from you; running it interactively:');
  deployed = wrangler(['deploy'], { interactive: true });
  if (!deployed.ok) fail('Publishing failed (see above).');
}
const siteUrl = deployed.out.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i)?.[0] ?? null;
console.log(siteUrl ? `Live at ${siteUrl}` : 'Published (the address is shown in the Cloudflare dashboard under Workers).');
const put = wrangler(['secret', 'bulk'], { input: JSON.stringify({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey }) });
if (!put.ok) fail(`Uploading the alert keys to Cloudflare failed:\n${put.out}`);
console.log('Alert keys uploaded to Cloudflare.');

// ---------------------------------------------------------------------------
step('Putting the code on GitHub (the news check runs there)');
const gh = run('gh', ['auth', 'status']);
if (!gh.ok) fail('Not logged in to GitHub. Run:  gh auth login --scopes workflow   then run this again.');

const remote = run('git', ['remote', 'get-url', 'origin']);
const status = run('git', ['status', '--porcelain']).out.trim();
if (!remote.ok || status) {
  const what = remote.ok
    ? 'Commit the latest changes and push them to your GitHub repo?'
    : `Create a PUBLIC GitHub repo named "${REPO_NAME}" and upload this code?\n` +
      '  Public keeps GitHub Actions free. Your keys are NOT uploaded: api.env and .data/ are git-ignored,\n' +
      '  and the keys go into GitHub\'s private "secrets" instead.';
  if (!(await confirm(what))) fail('Stopped. Nothing was uploaded to GitHub.');
  run('git', ['add', '-A'], { allowFail: false });
  const staged = run('git', ['diff', '--cached', '--name-only']).out.split('\n');
  const leaked = staged.filter((f) => NEVER_COMMIT.some((bad) => f === bad || f.startsWith(bad)));
  if (leaked.length) fail(`Refusing to commit secret files: ${leaked.join(', ')}`);
  if (staged.some(Boolean)) {
    run('git', ['commit', '-q', '-m', 'Tiger News: large-print Auburn news app\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'], { allowFail: false });
  }
  if (remote.ok) run('git', ['push'], { interactive: true, allowFail: false });
  else run('gh', ['repo', 'create', REPO_NAME, '--public', '--source', '.', '--remote', 'origin', '--push'], { interactive: true, allowFail: false });
} else {
  console.log('Code is already on GitHub and up to date.');
}

// ---------------------------------------------------------------------------
step('Saving the secrets in GitHub');
const secrets = {
  CLOUDFLARE_API_TOKEN: token,
  CLOUDFLARE_ACCOUNT_ID: accountId,
  KV_NAMESPACE_ID: kvId,
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
};
const cfbd = cfbdKeyFrom({ ...files, ...process.env });
if (cfbd) secrets.CFBD_API_KEY = cfbd;
else console.log('No CFBD key in api.env: the football signing class list stays off.');
const youtube = process.env.YOUTUBE_API_KEY || files.YOUTUBE_API_KEY;
if (youtube) secrets.YOUTUBE_API_KEY = youtube;
else console.log('No YOUTUBE_API_KEY in api.env: the #Auburn videos on the Social Media tab stay off.');
for (const [name, value] of Object.entries(secrets)) {
  run('gh', ['secret', 'set', name], { input: value, allowFail: false });
}
console.log(`Saved: ${Object.keys(secrets).join(', ')}`);

// ---------------------------------------------------------------------------
step('Running the first news check');
const kick = run('gh', ['workflow', 'run', 'refresh.yml', '-f', 'force=true']);
console.log(kick.ok ? 'Started. It takes about a minute; watch it with:  gh run watch' : `Couldn't start it automatically:\n${kick.out}\nStart it from the repo's Actions tab ("Refresh news" → Run workflow).`);

console.log(`
\x1b[32mDone!\x1b[0m ${siteUrl ? `Tiger News: ${siteUrl}` : ''}

In a minute or two, open that address in Safari on the iPhone, then:
  Share → Add to Home Screen → Add → open Tiger News → Settings → Turn on alerts.

Publish later changes:  npm run setup   (or npm run cf:deploy for app-only changes + git push)
`);
