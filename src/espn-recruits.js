// Recruiting classes for both sports, one per class year, for the drop-down on
// the Recruiting page.
//
// Basketball comes entirely from ESPN's public recruiting API (no key needed):
// every player in a class, the schools on his list, and whether he has
// committed ("Verbal") or signed with one. Transfers aren't in it; those still
// show up as recruiting headlines.
//
// Football's current and last class come from CollegeFootballData.com (cfbd.js).
// It has nothing on later classes, so those come from ESPN, and so do the
// undecided players. ESPN also stands in when there is no CFBD key.
import { TEAM_ID, TEAM_NAME, SPORTS } from './config.js';
import { classRank, fetchRecruits, currentClassYear } from './cfbd.js';
import { findPhotos, isListed, isOfficialOnly } from './recruit-photos.js';
import { fetchJson, nameKey, DAY_MS } from './util.js';

const CORE = {
  basketball: 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/mens-college-basketball',
  football: 'https://sports.core.api.espn.com/v2/sports/football/leagues/college-football',
};
const MAX_PROSPECTS = 25; // ESPN lists 200 football players with an Auburn offer in one class
const PAST_CLASS_DAYS = 7; // last year's class hardly changes, and each look costs 2 CFBD calls

// The class being signed right now. Basketball signs in November and again in
// April-May, so its year rolls over in July (football's rolls in March).
export function basketballClassYear(now = new Date()) {
  return now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
}

export const classYearFor = (sport, now) => (sport === 'football' ? currentClassYear(now) : basketballClassYear(now));

// Last year's class (now freshmen), the current one, and the next two.
export function classYears(sport, now = new Date()) {
  const y = classYearFor(sport, now);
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
// Football players nobody has scouted yet carry a placeholder grade in the 40s.
const gradeOf = (row) => (row.grade >= 60 ? row.grade : null);

export function espnRecruit(row, teamNames = new Map()) {
  const a = row.athlete;
  const attr = (name) => positive(row.attributes?.find((x) => x.name === name)?.value);
  const grade = gradeOf(row);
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
    story: null, // his story or page on AuburnTigers.com: { title, url }
  };
}

const byRank = (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name);

// One class: Auburn's commitments, undecided players with Auburn on their
// list, and an estimated class rank.
export function espnClass(rows, year, teamNames = new Map(), { ratedOnly = false } = {}) {
  const players = [];
  const prospects = [];
  const commits = []; // every school's, for the rank
  for (const row of rows) {
    if (!row.athlete?.id) continue;
    const pick = teamIdOf(committedSchool(row));
    if (pick) {
      const rating = gradeOf(row);
      commits.push({ committedTo: pick === TEAM_ID ? TEAM_NAME : teamNames.get(pick) ?? `#${pick}`, rating: rating ? rating / 100 : null });
      if (pick === TEAM_ID) players.push(espnRecruit(row, teamNames));
    } else if (!row.status?.id && (row.schools ?? []).some((s) => teamIdOf(s) === TEAM_ID)) {
      prospects.push(espnRecruit(row, teamNames));
    }
  }
  // ESPN doesn't grade every signee (overseas players, for one). Counting them
  // as zero would sink the class, so there's no rank unless all are graded.
  let rank = players.length && players.every((p) => p.rating) ? classRank(commits, null, TEAM_NAME) : null;
  if (rank && !teamNames.size) rank = { ...rank, sec: null }; // can't tell who's in the SEC
  const top = prospects.filter((p) => p.rating || !ratedOnly).sort(byRank);
  return { year, source: 'ESPN', players: players.sort(byRank), prospects: top.slice(0, MAX_PROSPECTS), prospectCount: top.length, rank };
}

// Every player in a class: up to 1,000 a page, and football can have several pages.
async function fetchClassRows(sport, year, opts) {
  const page = (n) => fetchJson(`${CORE[sport]}/recruiting/${year}/athletes?limit=1000&page=${n}`, { ...opts, timeoutMs: 30000 });
  const first = await page(1);
  const rest = await Promise.all(Array.from({ length: Math.min((first.pageCount ?? 1) - 1, 9) }, (_, i) => page(i + 2)));
  return [first, ...rest].flatMap((d) => d.items ?? []);
}

const samePlayer = (a, b) => {
  const [x, y] = [nameKey(a.name), nameKey(b.name)];
  return x.last === y.last && x.first === y.first;
};

// -> { year (the current class), fetchedAt, classes: [{ year, source, players, prospects, prospectCount, rank }] }
// `current`: football's current class from CFBD, when there is one.
export async function fetchClasses(sport, { now = new Date(), prev = null, current = null, cfbdKey = null, settle = (_, p) => p.catch(() => null), ...opts } = {}) {
  const football = sport === 'football';
  const years = classYears(sport, now);
  const thisYear = classYearFor(sport, now);
  const previous = prev?.classes ?? [];
  const old = (year) => previous.find((c) => c.year === year) ?? null;

  // Football's last class, from CFBD.
  const past = football ? old(thisYear - 1) : null;
  const pastFresh = past?.fetchedAt && past.source !== 'ESPN' && now - new Date(past.fetchedAt) < PAST_CLASS_DAYS * DAY_MS;
  const askPast = football && cfbdKey && !pastFresh;

  const [teams, pastClass, ...lists] = await Promise.all([
    settle(`ESPN ${sport} team names`, fetchJson(`https://site.api.espn.com/apis/site/v2/sports/${SPORTS[sport].espnPath}/teams?limit=1000`, opts)),
    askPast ? settle('CFBD last class', fetchRecruits({ apiKey: cfbdKey, now, year: thisYear - 1, ...opts })) : past,
    // Football's last class is thousands of players, and only needed without CFBD.
    ...years.map((y) => (football && y < thisYear && (cfbdKey || past) ? null : settle(`ESPN ${sport} recruits ${y}`, fetchClassRows(sport, y, opts)))),
  ]);

  // Nothing new at all: build.js keeps what it had and tries again next time.
  if (!lists.some((l) => l?.length) && current?.fetchedAt !== now.toISOString()) return null;

  const teamNames = new Map((teams?.sports?.[0]?.leagues?.[0]?.teams ?? []).map(({ team }) => [String(team.id), team.location]));
  const classes = years.map((year, i) => {
    let c = lists[i]?.length ? espnClass(lists[i], year, teamNames, { ratedOnly: football }) : null;
    if (c && football) for (const p of [...c.players, ...c.prospects]) p.id = `e${p.id}`; // never the same as a CFBD id
    const cfbd = !football ? null : year === thisYear ? current : year < thisYear ? pastClass : null;
    if (cfbd?.players?.length) {
      const listed = c ?? old(year) ?? {};
      const undecided = (listed.prospects ?? []).filter((p) => !cfbd.players.some((q) => samePlayer(p, q)));
      c = { source: 'CollegeFootballData.com', ...structuredClone(cfbd), prospects: undecided, prospectCount: undecided.length ? listed.prospectCount : 0 };
    }
    // Signees only Auburn's own site listed stay until the recruiting site has them too.
    if (c && football) c.players.push(...structuredClone((old(year)?.players ?? []).filter((p) => isOfficialOnly(p) && !isListed(p, c.players))));
    c ??= structuredClone(old(year)); // that year didn't load, or ESPN hasn't started it
    if (c && year < thisYear) Object.assign(c, { prospects: [], prospectCount: 0 }); // already in college somewhere
    return c;
  }).filter(Boolean);
  if (!classes.length) return null;

  await findPhotos(classes, { sport, currentYear: thisYear, previous, settle, ...opts });
  return { year: thisYear, fetchedAt: now.toISOString(), classes };
}
