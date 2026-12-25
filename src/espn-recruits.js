// Men's basketball recruiting from ESPN's public API (no key needed).
//
// CollegeFootballData.com only covers football, so basketball comes from ESPN's
// recruiting database: every graded high-school player in a class, the schools
// on his list, and whether he has committed ("Verbal") or signed with one.
// Transfers aren't in it; those still show up as recruiting headlines.
//
// Photos: ESPN has none for recruits, so a player gets, in order,
//   1. his headshot from Auburn's ESPN roster, once he's on the team
//   2. the picture from Auburn's own "signs with Auburn" story (found through
//      the AuburnTigers.com sitemap, which lists about 3 months of stories;
//      build.js keeps a photo once it's found)
//   3. nothing: the app shows his initials.
import { TEAM_ID, TEAM_NAME, SPORTS, OFFICIAL_SITEMAP } from './config.js';
import { classRank } from './cfbd.js';
import { fetchJson, fetchText, decodeEntities, nameKey, mentionsName } from './util.js';

const CORE = 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/mens-college-basketball';
const SITE = `https://site.api.espn.com/apis/site/v2/sports/${SPORTS.basketball.espnPath}`;

// The class being signed right now. Basketball signs in November and again in
// April-May, so its year rolls over in July (football's rolls in March).
export function basketballClassYear(now = new Date()) {
  return now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
}

// Last year's class (now freshmen), the current one, and the next two.
export function basketballClassYears(now = new Date()) {
  const y = basketballClassYear(now);
  return [y - 1, y, y + 1, y + 2];
}

// ESPN's stars follow its grade: 90s = five stars, 80s = four, 70s = three.
export function starsFromGrade(grade) {
  if (!grade) return null;
  return grade >= 90 ? 5 : grade >= 80 ? 4 : grade >= 70 ? 3 : 2;
}

const VERBAL = 1;
const SIGNED = 3;
const teamIdOf = (school) => school?.team?.$ref?.match(/\/teams\/(\d+)/)?.[1] ?? null;
const committedSchool = (row) => (row.schools ?? []).find((s) => [VERBAL, SIGNED].includes(s.status?.id)) ?? null;
const positive = (n) => (Number.isFinite(n) && n > 0 ? n : null); // ESPN writes 0 for "unknown"

export function normalizeBasketballRecruit(row, teamNames = new Map()) {
  const a = row.athlete;
  const attr = (name) => positive(row.attributes?.find((x) => x.name === name)?.value);
  const grade = positive(row.grade);
  const home = a.hometown ?? {};
  // Players from overseas are listed as "France, EUR".
  const state = home.stateAbbreviation === 'EUR' ? null : home.stateAbbreviation ?? null;
  const ours = (row.schools ?? []).find((s) => teamIdOf(s) === TEAM_ID);
  return {
    id: String(a.id),
    name: a.fullName ?? a.displayName,
    position: a.position?.abbreviation ?? null,
    stars: starsFromGrade(grade),
    rank: attr('rank'),
    positionRank: attr('positionRank'),
    stateRank: attr('stateRank'),
    rating: grade ? grade / 100 : null, // 0-1, like CFBD's
    heightIn: positive(a.height),
    weightLb: positive(a.weight),
    school: a.highSchool?.name ?? null,
    hometown: [home.city, state].filter(Boolean).join(', ') || null,
    state,
    status: ours?.status?.id === SIGNED ? 'signed' : ours?.status?.id === VERBAL ? 'committed' : 'considering',
    considering: (row.schools ?? []).map((s) => teamNames.get(teamIdOf(s))).filter((n) => n && n !== TEAM_NAME),
    espnUrl: a.links?.find((l) => l.href?.startsWith('https://'))?.href ?? null,
    photo: null,
    story: null, // Auburn's own signing story: { title, url }
  };
}

const byRank = (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name);

// One class: Auburn's commitments, undecided players with Auburn on their
// list, and an estimated class rank.
export function basketballClass(rows, year, teamNames = new Map()) {
  const players = [];
  const prospects = [];
  const commits = []; // every school's, for the rank
  for (const row of rows) {
    if (!row.athlete?.id) continue;
    const pick = teamIdOf(committedSchool(row));
    if (pick) {
      const rating = positive(row.grade);
      commits.push({ committedTo: pick === TEAM_ID ? TEAM_NAME : teamNames.get(pick) ?? `#${pick}`, rating: rating ? rating / 100 : null });
      if (pick === TEAM_ID) players.push(normalizeBasketballRecruit(row, teamNames));
    } else if (!row.status?.id && (row.schools ?? []).some((s) => teamIdOf(s) === TEAM_ID)) {
      prospects.push(normalizeBasketballRecruit(row, teamNames));
    }
  }
  // ESPN doesn't grade every signee (overseas players, for one). Counting them
  // as zero would sink the class, so there's no rank unless all are graded.
  let rank = players.length && players.every((p) => p.rating) ? classRank(commits, null, TEAM_NAME) : null;
  if (rank && !teamNames.size) rank = { ...rank, sec: null }; // can't tell who's in the SEC
  return { year, players: players.sort(byRank), prospects: prospects.sort(byRank), rank };
}

// ---- photos ----

// Finds a recruit on the roster. ESPN's two databases don't always spell a name
// the same ("Narcisee" / "Narcisse"), so a last name plus the first three
// letters is enough when only one player fits.
export function rosterMatch(player, roster) {
  const { first, last } = nameKey(player.name);
  const same = roster.filter((r) => nameKey(r.name).last === last);
  const exact = same.find((r) => nameKey(r.name).first === first);
  if (exact) return exact;
  const close = same.filter((r) => nameKey(r.name).first.slice(0, 3) === first.slice(0, 3));
  return close.length === 1 ? close[0] : null;
}

// The full-size headshots are about 230 KB; ESPN's image resizer makes them small.
const smallHeadshot = (href) => {
  const path = /^https:\/\/a\.espncdn\.com(\/i\/headshots\/[\w./-]+)$/.exec(href ?? '')?.[1];
  return path ? `https://a.espncdn.com/combiner/i?img=${path}&w=480&h=350` : null;
};

export function parseRoster(json) {
  return (json?.athletes ?? []).map((a) => ({ name: a.displayName, photo: smallHeadshot(a.headshot?.href) }));
}

// AuburnTigers.com sitemap -> [{ title, url, image }] for men's basketball signing stories.
export function parseSigningStories(xml) {
  return [...String(xml).matchAll(/<url>([\s\S]*?)<\/url>/g)]
    .map(([, x]) => ({
      title: decodeEntities(/<news:title>([\s\S]*?)<\/news:title>/.exec(x)?.[1] ?? ''),
      url: decodeEntities(/<loc>([\s\S]*?)<\/loc>/.exec(x)?.[1] ?? ''),
      image: decodeEntities(/<image:loc>([\s\S]*?)<\/image:loc>/.exec(x)?.[1] ?? ''),
    }))
    .filter((s) => /\bbasketball\b/i.test(s.title) && !/\bwomen/i.test(s.title)
      && /\b(signs?|signed|adds?|lands?|inks?|commits?|joins?)\b/i.test(s.title)
      && [s.url, s.image].every((u) => u.startsWith('https://auburntigers.com/')));
}

// Fills in photos, and marks signees who are on the team now.
export function addPhotos(classes, { roster = [], stories = [], previous = [] }) {
  const before = new Map(previous.flatMap((c) => c.players ?? []).map((p) => [p.id, p]));
  const everyone = classes.flatMap((c) => c.players);
  for (const p of everyone) {
    const old = before.get(p.id);
    const onTeam = rosterMatch(p, roster);
    if (onTeam) {
      p.name = onTeam.name; // the roster has the right spelling
      p.status = 'roster';
    } else if (!roster.length && old?.status === 'roster') { // roster didn't load this time
      p.name = old.name;
      p.status = 'roster';
    }
    // A story naming two signees has a group picture: no use as a portrait.
    const story = stories.find((s) => mentionsName(s.title, p.name) && everyone.filter((q) => mentionsName(s.title, q.name)).length === 1);
    p.story = story ? { title: story.title, url: story.url } : old?.story ?? null;
    p.photo = onTeam?.photo ?? story?.image ?? old?.photo ?? null;
  }
  return classes;
}

export async function fetchBasketballClasses({ now = new Date(), prev = null, settle = (_, p) => p.catch(() => null), ...opts } = {}) {
  const years = basketballClassYears(now);
  const [teams, rosterJson, sitemap, ...lists] = await Promise.all([
    settle('ESPN team names', fetchJson(`${SITE}/teams?limit=500`, opts)),
    settle('ESPN basketball roster', fetchJson(`${SITE}/teams/${TEAM_ID}/roster`, opts)),
    settle('AuburnTigers.com sitemap', fetchText(OFFICIAL_SITEMAP, opts)),
    ...years.map((y) => settle(`ESPN basketball recruits ${y}`, fetchJson(`${CORE}/recruiting/${y}/athletes?limit=1000`, { ...opts, timeoutMs: 30000 }))),
  ]);
  if (!lists.some((l) => l?.items?.length)) return null; // build.js keeps what it had

  const teamNames = new Map((teams?.sports?.[0]?.leagues?.[0]?.teams ?? []).map(({ team }) => [String(team.id), team.location]));
  const previous = prev?.classes ?? [];
  const classes = years.map((year, i) => {
    const old = previous.find((c) => c.year === year);
    if (lists[i]?.items?.length) {
      const c = basketballClass(lists[i].items, year, teamNames);
      if (year < basketballClassYear(now)) c.prospects = []; // already in college somewhere
      return c;
    }
    return old ? structuredClone(old) : null; // that year didn't load, or ESPN hasn't started it
  }).filter(Boolean);
  addPhotos(classes, { roster: parseRoster(rosterJson), stories: parseSigningStories(sitemap ?? ''), previous });
  return { year: basketballClassYear(now), fetchedAt: now.toISOString(), classes };
}
