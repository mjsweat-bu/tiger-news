# Tiger News

A large-print, easy-to-tap Auburn football and men's basketball app for one
family member's iPhone. It is a home-screen web app (PWA): no App Store,
nothing expires, and updates reach the phone on their own. It runs entirely on
free services: Cloudflare (the app) and GitHub Actions (the news checks).

## What it shows

There are two big tabs at the top: **Football** and **Basketball**. Each sport
has four buttons:

| Button | What's there |
|---|---|
| **Scores** | Last result (WIN/LOSS), a **▶ Watch highlights** button, the next game (day, time, TV, bowl), record, full schedule. A LIVE card replaces the last result during games. |
| **News** | Top stories from AuburnTigers.com and Google News (AL.com, On3, 247Sports, ESPN, Yahoo, SI, local papers). Duplicate stories are merged. |
| **Recruiting** | A **class-year drop-down** (last year's class through two years ahead), then that class's national and SEC rank, its signees with photos, a page for each player, and the undecided players who have Auburn on their list. Below that, commitment, transfer portal and re-signing news. Football's current and last class come from CollegeFootballData; later classes and all of basketball come from ESPN, whose class ranks are marked "About" because they are estimates. Football signees missing from CollegeFootballData are added from their pages on AuburnTigers.com. |
| **Videos** | Highlight clips from the last three games, plus Auburn's official YouTube channel. |
| **Social Media** | Locked On Auburn and Josh Pate's College Football Show (only his Auburn shows, starting at the Auburn part); **#Auburn on YouTube**, the newest videos anyone has tagged #auburnfootball, #WDE, #WarEagle and similar (needs the free YouTube key below); and large buttons that open r/WDE (Auburn's subreddit) in Safari or the Reddit app. |

Highlight clips come from ESPN. They play in the iPhone's own full-screen
player, with big controls and captions, and need no ESPN login. They usually
appear within a few hours after a game ends. **Full game replays are not
included**: those need an ESPN+ or TV-provider login in the ESPN app.

**Settings** has text size (A−/A+), light/dark colors and alert choices. Text
also follows the iPhone's own *Settings → Display & Brightness → Text Size*.

### Alerts

- Final scores ("Auburn wins! 31–17"). Tapping opens the game and its highlights.
- Game starting within the hour, with the TV channel.
- New commitments to the football class ("New Auburn commitment! ★★★★ EDGE …").
  Basketball works the same way from ESPN's list, for the current class and later
  ones. Transfers aren't on that list, so they are spotted in news headlines.

Each kind and each sport can be turned off in Settings.

---

## Free hosting setup (one time, about 20 minutes)

Two free services split the work:

- **Cloudflare (free plan)** shows the app and stores the alert sign-ups.
  That's light work, about 1.4 ms per visit, well under the free plan's 10 ms.
- **GitHub Actions (free for public repos)** checks the news, scores and
  highlights every few minutes, sends the alerts, and saves everything to
  Cloudflare. GitHub's timer often runs a few minutes late, so a final-score
  alert can arrive 10–25 minutes after the game ends.

### 1. Make a Cloudflare account (free plan; don't buy anything)

1. Sign up at **https://dash.cloudflare.com/sign-up** and confirm your email.
2. Nothing else to do here. The app's address will be
   `https://tiger-news.<subdomain>.workers.dev`, and setup prints it. Newer
   accounts get a workers.dev subdomain automatically. If yours doesn't have
   one, `npm run setup` asks you to type a name while it publishes (step 4).
   To see or change it later: **Compute (Workers) → Workers & Pages**, in
   **Account details** on the right (or under **Settings**).

### 2. Make a Cloudflare API token (lets GitHub save the news to Cloudflare)

1. In the Cloudflare dashboard, click the **person icon (top right) → My Profile → API Tokens → Create Token**.
2. At the bottom, next to **Create Custom Token**, click **Get started**.
3. **Token name:** `tiger-news-github`
4. **Permissions:** `Account` · `Workers KV Storage` · `Edit`
5. **Account Resources:** `Include` · *your account*
6. Click **Continue to summary → Create Token**, then **copy the token**. It's
   only shown once.
7. Open `tiger-news/api.env` and add this line (it stays on your Mac; git
   ignores this file):
   ```
   CLOUDFLARE_API_TOKEN=paste-the-token-here
   ```

### 3. Log in to Cloudflare and GitHub from the Mac

In the VS Code terminal:

```bash
cd ~/Projects/tiger-news
export PATH="$HOME/.local/bin:$PATH"
npx wrangler login                 # browser opens → Allow
gh auth login --scopes workflow    # GitHub.com → HTTPS → Login with a web browser
```

A wrangler warning about "Unsupported macOS version" is expected and harmless.

### 4. Run the setup

```bash
npm run setup
```

Each step is printed as it runs:

1. Checks the Cloudflare login and finds your account.
2. Creates the storage.
3. Tests the API token.
4. Makes the alert keys (backup in `.data/cloudflare-vapid.json`; keep it).
5. Publishes the app and prints its address.
6. Asks before creating a **public** GitHub repo named `tiger-news`. Answer
   `y`. Public keeps Actions free. Only code goes up: `api.env` and `.data/`
   are git-ignored, and the script refuses to commit them.
7. Saves the keys as GitHub's private repository secrets.
8. Starts the first news check, which takes about a minute (`gh run watch`
   shows it).

It's safe to run again if anything stops halfway.

### 5. Try it on your own iPhone first

1. Open the address in **Safari**. If it says it's gathering the news, wait a
   minute and tap **Try again**.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open **Tiger News** from the new icon → **Settings** → **Turn on alerts** →
   **Allow** → **Send me a test alert**.

### 6. Set up the other iPhone

Repeat step 5 on that phone. Alerts need **iOS 16.4 or newer**: check
*Settings → General → About → iOS Version*.

### 7. Optional: turn on the #Auburn videos (free YouTube key, about 5 minutes)

YouTube has no feed for a hashtag, so this one section uses Google's YouTube
Data API. The free quota is 10,000 units a day. Tiger News searches once an
hour (about 4,850 units a day), and no billing or card is needed.

1. Go to **https://console.cloud.google.com/** and sign in with a Google account.
2. Click the project picker at the top → **New Project** → name it
   `tiger-news` → **Create**, then make sure it's selected.
3. Open **https://console.cloud.google.com/apis/library/youtube.googleapis.com**
   → **Enable**.
4. Go to **APIs & Services → Credentials → Create credentials → API key**.
   Copy the key.
5. Click the new key → **API restrictions → Restrict key** → tick
   **YouTube Data API v3** → **Save**.
6. Add it to `tiger-news/api.env`:
   ```
   YOUTUBE_API_KEY=paste-the-key-here
   ```
7. Save it for GitHub: `npm run setup` (or just
   `gh secret set YOUTUBE_API_KEY` and paste it), then `npm run refresh:now`.

Without the key, everything else still works; that section stays hidden.

### Later

| Task | How |
|---|---|
| Publish code changes | `npm run setup` again (commits, pushes and republishes) |
| Check the news right now | `npm run refresh:now` (or the repo's **Actions** tab → *Refresh news* → *Run workflow*) |
| See whether checks are running | the repo's **Actions** tab, or `gh run list` |
| Change the CFBD or YouTube key | edit `api.env`, then `npm run setup` |
| Change the hashtags | `HASHTAG_SEARCH` in `src/config.js` |

**Staying free:**
- GitHub Actions minutes are unlimited for public repos.
- Cloudflare's free plan allows 100,000 visits and 1,000 storage writes a day.
  The news check skips writes when nothing changed, so it uses about 200–450.
- GitHub turns off schedules in repos that have had no activity for 60 days, so
  the workflow re-enables itself and makes an empty "keep-alive" commit once a
  month. If GitHub ever emails that the schedule was disabled anyway, open the
  **Actions** tab and click **Enable workflow**.

---

## Working on it locally

```bash
npm install
npm start          # http://localhost:8080 (alerts need the https version)
npm test           # 90 tests; no network needed
```

The local server reads `api.env` (the CFBD key: `CFBD_API_KEY=…`, or
`API_KEY=…` with `API_BASE_URL=https://api.collegefootballdata.com`) and an
optional `.env` (`PORT`, `SITE_URL`). Add `YOUTUBE_API_KEY=…` to `api.env`
for the hashtag videos. Both are git-ignored. `.data/` holds the
local copy of the news and the keys, and is also git-ignored.

## How it works

```
src/config.js    sources, keywords, sports
src/rss.js       RSS/Atom parsing
src/espn.js      scores, schedules and highlight clips (ESPN public API)
src/cfbd.js      football signing class (optional, needs the CFBD key)
src/youtube-search.js  #Auburn hashtag videos (optional, needs the YouTube key)
src/build.js     fetch everything -> one JSON document; failed sources keep old data
src/alerts.js    what's new since last time -> notifications with deep links
src/webpush.js   Web Push encryption + VAPID on WebCrypto (no native deps)
src/refresh.js   one check: build, diff, push; decides when the next one is due
                 (every 5 min around game time, every 10 min otherwise)
src/api.js       the /api/* routes, shared by the Mac server and the Worker
src/kv-rest.js   Cloudflare storage over its REST API (used from GitHub);
                 skips writes that wouldn't change anything
worker/index.js  Cloudflare Worker (free plan): serves the app + API only
scripts/refresh-job.mjs        the news check GitHub Actions runs
.github/workflows/refresh.yml  its schedule (every 5 min) + monthly keep-alive
scripts/setup.mjs              one-time setup of Cloudflare + GitHub
server/dev.js    local server with the same API (and its own timer)
public/          the app: index.html, app.js, app.css, sw.js (service worker)
public/update.js reloads an app that was left open once a new version is
                 deployed: on coming back to it, or on going to another page
```

## Not included

- **Reddit posts inside the app.** Reddit ended RSS feeds in November 2026,
  stopped taking new API requests on October 31, 2026, and ends the rest of
  its public API in March 2027. The Social Media section links to r/WDE
  instead (public/social.js).
- **X / Instagram.** Their APIs are paid or closed.
- **Full game replays.** These need an ESPN+ or TV-provider login.
- **Reader mode and read-aloud for full articles.** These need article text
  extraction on the server.
