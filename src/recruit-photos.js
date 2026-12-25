// Pictures of the players in Auburn's recruiting classes. Nobody publishes a
// free photo feed for recruits, so a player gets, in order,
//   1. his headshot from Auburn's ESPN roster, once he's on the team
//   2. the picture on AuburnTigers.com: basketball runs a story per signee;
//      football's signing-day story links to a page for each one
//   3. nothing: the app shows his initials.
// The AuburnTigers.com sitemap only goes back about 3 months, so a photo is
// kept (from the previous data) once it has been found.
import { TEAM_ID, SPORTS, OFFICIAL_SITEMAP } from './config.js';
import { fetchJson, fetchText, decodeEntities, nameKey, mentionsName } from './util.js';

const OFFICIAL = 'https://auburntigers.com/';
const PAGES_AT_ONCE = 6;

// The entry in `list` (anything with a name) that is this player. Sources don't
// always spell a name the same ("Narcisee" / "Narcisse"), so a last name plus
// the start of the first name is enough when only one fits. `letters`: how much
// of the first name; one is fine for a single signing class ("Marquis" / "MJ").
export function matchPlayer(player, list, letters = 3) {
  const { first, last } = nameKey(player.name);
  const same = list.filter((r) => nameKey(r.name).last === last);
  const exact = same.find((r) => nameKey(r.name).first === first);
  if (exact) return exact;
  const close = same.filter((r) => nameKey(r.name).first.slice(0, letters) === first.slice(0, letters));
  return close.length === 1 ? close[0] : null;
}

// The full-size headshots are about 230 KB; ESPN's image resizer makes them small.
const smallHeadshot = (href) => {
  const path = /^https:\/\/a\.espncdn\.com(\/i\/headshots\/[\w./-]+)$/.exec(href ?? '')?.[1];
  return path ? `https://a.espncdn.com/combiner/i?img=${path}&w=480&h=350` : null;
};

export function parseRoster(json) {
  // Football's roster is split into offense, defense and special teams.
  const all = (json?.athletes ?? []).flatMap((a) => a.items ?? [a]);
  return all.map((a) => ({ name: a.displayName, photo: smallHeadshot(a.headshot?.href), heightIn: a.height || null, weightLb: a.weight || null }));
}

// AuburnTigers.com sitemap -> [{ title, url, image }] for one sport's signing stories.
export function parseSigningStories(xml, sport) {
  return [...String(xml).matchAll(/<url>([\s\S]*?)<\/url>/g)]
    .map(([, x]) => ({
      title: decodeEntities(/<news:title>([\s\S]*?)<\/news:title>/.exec(x)?.[1] ?? ''),
      url: decodeEntities(/<loc>([\s\S]*?)<\/loc>/.exec(x)?.[1] ?? ''),
      image: decodeEntities(/<image:loc>([\s\S]*?)<\/image:loc>/.exec(x)?.[1] ?? ''),
    }))
    .filter((s) => new RegExp(`\\b${sport}\\b`, 'i').test(s.title) && !/\bwomen/i.test(s.title)
      && /\b(signs?|signed|signing|class|adds?|lands?|inks?|commits?|joins?)\b/i.test(s.title)
      && [s.url, s.image].every((u) => u.startsWith(OFFICIAL)));
}

// Football's signing-day story -> [{ name, url }], one per signee's own page.
export function parseSigneeLinks(html) {
  const links = String(html).matchAll(/<a [^>]*href="(https:\/\/auburntigers\.com\/sports\/football\/roster\/season\/[\w-]+\/player\/[\w-]+)"[^>]*>([^<]+)<\/a>/g);
  const seen = new Set();
  return [...links].map(([, url, name]) => ({ url, name: decodeEntities(name).trim() })).filter((l) => !seen.has(l.url) && seen.add(l.url));
}

// A signee's page -> { year, photo }. Its title says "Name - Signing Class 2027 - ...".
export function parseSigneePage(html) {
  const photo = decodeEntities(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"/.exec(html)?.[1] ?? '');
  const year = Number(/<title>[^<]*Signing Class (\d{4})/.exec(html)?.[1]) || null;
  return { year, photo: photo.startsWith(OFFICIAL) ? photo : null };
}

// Works out each player's photo and where he stands now, from what's already
// at hand. `currentYear`: older classes than this should be on the team.
export function addPhotos(classes, { roster = [], stories = [], previous = [], currentYear = 0 }) {
  const before = new Map(previous.flatMap((c) => c.players ?? []).map((p) => [p.id, p]));
  const everyone = classes.flatMap((c) => c.players);
  for (const c of classes) {
    for (const p of c.players) {
      const old = before.get(p.id);
      const onTeam = matchPlayer(p, roster);
      if (onTeam) {
        // The team's own spelling and measurements beat the recruiting site's.
        p.name = onTeam.name;
        p.heightIn = onTeam.heightIn ?? p.heightIn;
        p.weightLb = onTeam.weightLb ?? p.weightLb;
        p.status = 'roster';
      } else if (!roster.length && ['roster', 'left'].includes(old?.status)) { // roster didn't load this time
        Object.assign(p, { name: old.name, heightIn: old.heightIn, weightLb: old.weightLb, status: old.status });
      } else if (roster.length && c.year < currentYear) {
        p.status = 'left';
      } else if (old?.status === 'signed') {
        p.status = 'signed';
      }
      // A story naming two signees has a group picture: no use as a portrait.
      const story = stories.find((s) => mentionsName(s.title, p.name) && everyone.filter((q) => mentionsName(s.title, q.name)).length === 1);
      p.story = story ? { title: story.title, url: story.url } : old?.story ?? null;
      p.photo = onTeam?.photo ?? story?.image ?? old?.photo ?? null;
    }
  }
  return classes;
}

// Football signees without a photo yet: look them up on their official pages.
async function addSigneePages(classes, stories, currentYear, opts) {
  const quiet = (p) => p.catch(() => null); // a miss is tried again at the next check
  const wanted = classes.filter((c) => c.year >= currentYear).flatMap((c) => c.players.filter((p) => !p.photo).map((p) => ({ p, year: c.year })));
  if (!wanted.length || !stories.length) return;
  const pages = await Promise.all(stories.slice(0, 3).map((s) => quiet(fetchText(s.url, opts))));
  const links = pages.flatMap(parseSigneeLinks);
  const jobs = wanted.map((w) => ({ ...w, link: matchPlayer(w.p, links, 1) })).filter((w) => w.link);
  for (let i = 0; i < jobs.length; i += PAGES_AT_ONCE) {
    await Promise.all(jobs.slice(i, i + PAGES_AT_ONCE).map(async ({ p, year, link }) => {
      const page = parseSigneePage((await quiet(fetchText(link.url, opts))) ?? '');
      if (page.year !== year) return;
      p.photo = page.photo;
      p.status = 'signed';
      p.story = { title: `${link.name} on AuburnTigers.com`, url: link.url };
    }));
  }
}

export async function findPhotos(classes, { sport, currentYear, previous = [], settle, ...opts }) {
  const site = `https://site.api.espn.com/apis/site/v2/sports/${SPORTS[sport].espnPath}`;
  const [rosterJson, sitemap] = await Promise.all([
    settle(`ESPN ${sport} roster`, fetchJson(`${site}/teams/${TEAM_ID}/roster`, opts)),
    settle(`AuburnTigers.com sitemap (${sport})`, fetchText(OFFICIAL_SITEMAP, opts)),
  ]);
  const stories = parseSigningStories(sitemap ?? '', sport);
  // Football's stories are about the whole class, so their pictures aren't portraits.
  addPhotos(classes, { roster: parseRoster(rosterJson), stories: sport === 'football' ? [] : stories, previous, currentYear });
  if (sport === 'football') await addSigneePages(classes, stories, currentYear, opts);
  return classes;
}
