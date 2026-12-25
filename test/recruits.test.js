import test from 'node:test';
import assert from 'node:assert/strict';
import { basketballClassYear, classYears, espnClass, starsFromGrade } from '../src/espn-recruits.js';
import { matchPlayer, parseRoster, parseSigningStories, parseSigneeLinks, addPhotos } from '../src/recruit-photos.js';
import { buildData, isHoopsRecruiting } from '../src/build.js';
import { computeAlerts, recordSent } from '../src/alerts.js';
import { mentionsName, nameKey } from '../src/util.js';
import { fakeFetch, hoopsRows, footballRows, cfbdRows, officialSitemap, footballStory, signeeUrl } from './helpers.js';

const NOW = new Date('2026-12-14T12:00:00Z');
const TEAMS = new Map([['2', 'Auburn'], ['150', 'Duke'], ['333', 'Alabama']]);
const byYear = (rc, y) => rc.classes.find((c) => c.year === y);

test('basketball class year rolls over in July, after spring signing', () => {
  assert.equal(basketballClassYear(new Date(2026, 11, 25)), 2027);
  assert.equal(basketballClassYear(new Date(2027, 4, 15)), 2027);
  assert.equal(basketballClassYear(new Date(2027, 6, 1)), 2028);
  assert.deepEqual(classYears('basketball', NOW), [2026, 2027, 2028, 2029]);
});

test("stars follow ESPN's grade; ungraded players have none", () => {
  assert.deepEqual([95, 90, 89, 80, 79, 70, 0, null].map(starsFromGrade), [5, 5, 4, 4, 3, 3, null, null]);
});

test('a class lists commitments and undecided players, not ones who chose another school', () => {
  const c = espnClass(hoopsRows[2027], 2027, TEAMS);
  assert.deepEqual(c.players.map((p) => p.name), ['Jason Gardner', 'Davis Cochran']);
  assert.deepEqual(c.prospects.map((p) => p.name), ['Ashton Graves']); // Duke One had Auburn on his list but signed with Duke
  assert.deepEqual(c.prospects[0].considering, ['Duke', 'Alabama']);
  const g = c.players[0];
  assert.deepEqual([g.stars, g.rank, g.positionRank, g.stateRank, g.status, g.hometown], [4, 81, 20, 4, 'signed', 'Fishers, IN']);
  // Duke (95, 94) first; Auburn (83, 80) and Alabama (one 90) score 22.9 and 20.
  assert.equal(c.rank.national, 2);
  assert.equal(c.rank.sec, 1);
  assert.equal(c.rank.estimated, true);
});

test('no class rank when a signee has no grade, and no SEC rank without team names', () => {
  assert.equal(espnClass(hoopsRows[2026], 2026, TEAMS).rank, null);
  assert.equal(espnClass(hoopsRows[2027], 2027).rank.sec, null);
});

test('ESPN zeros mean unknown, and overseas players just show the country', () => {
  const p = espnClass(hoopsRows[2026], 2026, TEAMS).players[0];
  assert.deepEqual([p.weightLb, p.rating, p.stars, p.rank, p.hometown, p.state, p.school], [null, null, null, null, 'France', null, null]);
});

test('names match across spellings, accents, nicknames and suffixes', () => {
  assert.deepEqual(nameKey('Mantas Rubštavičius'), { first: 'mantas', last: 'rubstavicius' });
  assert.deepEqual(nameKey('Jason Gardner Jr.'), { first: 'jason', last: 'gardner' });
  assert.ok(mentionsName('Jason “Dink” Gardner Jr. signs with Auburn', 'Jason Gardner'));
  assert.ok(!mentionsName('Jason Smith and Bill Jones visit; Gardner next', 'Jason Gardner'));
  const roster = [{ name: 'Narcisse Ngoy' }, { name: 'Caleb Williams' }];
  assert.equal(matchPlayer({ name: 'Narcisee Ngoy' }, roster).name, 'Narcisse Ngoy');
  assert.equal(matchPlayer({ name: 'Marcus Williams' }, roster), null);
  assert.equal(matchPlayer({ name: 'Marquis Evans' }, [{ name: 'MJ Evans' }]), null);
  assert.equal(matchPlayer({ name: 'Marquis Evans' }, [{ name: 'MJ Evans' }], 1).name, 'MJ Evans');
});

test('signing stories: men’s basketball only, and a group picture is not a portrait', () => {
  assert.deepEqual(parseSigningStories(officialSitemap, 'basketball').map((s) => s.image.split('/').pop()), ['gardner.jpg', 'cochran.jpg']);
  const classes = [espnClass(hoopsRows[2027], 2027, TEAMS)];
  addPhotos(classes, { stories: [{ title: 'Men’s basketball signs Jason Gardner and Davis Cochran', url: 'u', image: 'group' }] });
  assert.deepEqual(classes[0].players.map((p) => p.photo), [null, null]);
});

test('roster headshots go through ESPN’s resizer; any other address is refused', () => {
  const at = (href) => parseRoster({ athletes: [{ displayName: 'A B', headshot: { href } }] })[0].photo;
  assert.equal(at('https://a.espncdn.com/i/headshots/x/full/1.png'), 'https://a.espncdn.com/combiner/i?img=/i/headshots/x/full/1.png&w=480&h=350');
  assert.equal(at('https://elsewhere.example/1.png'), null);
  assert.equal(at(undefined), null);
});

test('buildData: photos, statuses and class years; asks ESPN only when due', async () => {
  const f1 = fakeFetch();
  const first = await buildData({ now: NOW, fetchImpl: f1 });
  const rc = first.sports.basketball.recruitClasses;
  assert.equal(rc.year, 2027);
  assert.deepEqual(rc.classes.map((c) => c.year), [2026, 2027, 2028]); // nothing for 2029 yet
  const ngoy = byYear(rc, 2026).players[0];
  assert.deepEqual([ngoy.name, ngoy.status], ['Narcisse Ngoy', 'roster']);
  assert.match(ngoy.photo, /combiner.*5345015/);
  assert.deepEqual(byYear(rc, 2026).prospects, []); // that class is in college now
  assert.match(byYear(rc, 2027).players[0].photo, /gardner\.jpg$/);
  assert.match(byYear(rc, 2027).players[0].story.url, /\/gardner$/);
  assert.deepEqual(byYear(rc, 2028).prospects.map((p) => p.name), ['Evan Willis']);

  const f2 = fakeFetch();
  const second = await buildData({ now: new Date(+NOW + 3600e3), fetchImpl: f2, prev: first });
  assert.equal(f2.calls.filter((c) => c.url.includes('basketball') && c.url.includes('/athletes?')).length, 0);
  assert.deepEqual(second.sports.basketball.recruitClasses, rc);
});

test('photos and lists survive a story aging out or a source failing', async () => {
  const first = await buildData({ now: NOW, fetchImpl: fakeFetch() });
  const later = new Date(+NOW + 5 * 3600e3);
  const second = await buildData({ now: later, prev: first, fetchImpl: fakeFetch({ 'sitemap.xml': '<urlset></urlset>', 'basketball/teams/2/roster': 500, 'mens-college-basketball/recruiting/2028/': 500 }) });
  const rc = second.sports.basketball.recruitClasses;
  assert.match(byYear(rc, 2027).players[0].photo, /gardner\.jpg$/);
  assert.deepEqual([byYear(rc, 2026).players[0].name, byYear(rc, 2026).players[0].status], ['Narcisse Ngoy', 'roster']);
  assert.equal(byYear(rc, 2028).prospects.length, 1);
  assert.equal(second.errors.length, 2);
  // The same for a football page photo once its story is off the sitemap.
  const gilbert = (d) => byYear(d.sports.football.recruitClasses, 2027)?.players.find((q) => q.name === 'Chance Gilbert')?.photo;
  const fb = await buildData({ now: NOW, cfbdKey: 'k', fetchImpl: fakeFetch() });
  const fbLater = await buildData({ now: later, prev: fb, cfbdKey: 'k', fetchImpl: fakeFetch({ 'sitemap.xml': '<urlset></urlset>' }) });
  assert.match(gilbert(fb), /chance-gilbert\.jpg$/);
  assert.equal(gilbert(fbLater), gilbert(fb));
  const third = await buildData({ now: later, prev: first, fetchImpl: fakeFetch({ '/athletes?': 500 }) });
  assert.deepEqual(third.sports.basketball.recruitClasses, first.sports.basketball.recruitClasses);
});

test('football class years: CFBD for last year and now, ESPN for later', async () => {
  const f = fakeFetch();
  const d = await buildData({ now: NOW, cfbdKey: 'k', fetchImpl: f });
  const rc = d.sports.football.recruitClasses;
  assert.deepEqual(rc.classes.map((c) => [c.year, c.source]), [[2026, 'CollegeFootballData.com'], [2027, 'CollegeFootballData.com'], [2028, 'ESPN']]);
  // Undecided players: not one CFBD has as committed, nor one nobody has scouted.
  assert.deepEqual(byYear(rc, 2027).prospects.map((q) => q.name), ['Caden Waye']);
  assert.equal(byYear(rc, 2027).prospects[0].id, 'e62'); // can't clash with a CFBD id
  const c28 = byYear(rc, 2028);
  assert.deepEqual([c28.players.length, c28.prospects.length, c28.prospectCount], [1, 25, 30]);
  assert.equal(f.calls.filter((c) => c.url.includes('collegefootballdata')).length, 4);

  // Four hours later the current class is asked for again, last year's isn't.
  const f2 = fakeFetch();
  const again = await buildData({ now: new Date(+NOW + 5 * 3600e3), cfbdKey: 'k', prev: d, fetchImpl: f2 });
  assert.ok(f2.calls.filter((c) => c.url.includes('collegefootballdata')).every((c) => c.url.includes('year=2027')));
  assert.equal(byYear(again.sports.football.recruitClasses, 2026).players.length, 2);
  const f3 = fakeFetch();
  await buildData({ now: new Date(+NOW + 8 * 86400e3), cfbdKey: 'k', prev: again, fetchImpl: f3 });
  assert.ok(f3.calls.some((c) => c.url.includes('players?year=2026')));
});

test('football photos come from each signee’s official page, for the right class only', async () => {
  const d = await buildData({ now: NOW, cfbdKey: 'k', fetchImpl: fakeFetch() });
  const [pace, gilbert] = byYear(d.sports.football.recruitClasses, 2027).players;
  assert.match(gilbert.photo, /chance-gilbert\.jpg$/);
  assert.equal(gilbert.status, 'signed');
  assert.match(gilbert.story.url, /player\/chance-gilbert$/);
  assert.equal(pace.photo, null); // his page says another class: somebody else
  assert.ok(byYear(d.sports.football.recruitClasses, 2026).players.every((q) => q.status === 'left')); // not on the roster
  assert.deepEqual(parseSigneeLinks('<a href="https://elsewhere.example/sports/football/roster/season/1/player/x">X Y</a>'), []);
});

test('football signees the recruiting site is missing come from Auburn’s own list, once', async () => {
  const story = `${footballStory}<a href="${signeeUrl('caden-waye')}">Caden Waye</a>`;
  const d = await buildData({ now: NOW, cfbdKey: 'k', fetchImpl: fakeFetch({ '/football-class': story }) });
  const c = byYear(d.sports.football.recruitClasses, 2027);
  assert.deepEqual(c.players.map((q) => q.name), ['James Pace III', 'Chance Gilbert', 'TJ Hall', 'Caden Waye']); // Pace's page is another class: not added again
  assert.ok(!c.prospects.some((q) => q.name === 'Caden Waye')); // he signed, so he's no longer undecided
  const { photo, story: page, ...hall } = c.players[2];
  assert.deepEqual(hall, { id: 'a-tj-hall', name: 'TJ Hall', stars: null, rank: null, positionRank: null, stateRank: null, rating: null,
    position: 'LB', heightIn: 72, weightLb: 215, hometown: 'Prattville, AL', state: 'AL', school: 'Prattville High School', status: 'signed' });
  assert.match(photo, /tj-hall\.jpg$/);
  assert.match(page.url, /player\/tj-hall$/);
  const sent = recordSent(null, [], NOW, d);

  // The story drops out of the sitemap: he stays, with his photo.
  const later = new Date(+NOW + 5 * 3600e3);
  const kept = await buildData({ now: later, cfbdKey: 'k', prev: d, fetchImpl: fakeFetch({ 'auburntigers.com/sitemap.xml': '<urlset></urlset>' }) });
  assert.deepEqual(byYear(kept.sports.football.recruitClasses, 2027).players[2], c.players[2]);

  // The recruiting site catches up: its entry replaces ours, without an alert.
  const rows = [...cfbdRows, { ...cfbdRows[1], id: '99', name: 'Tavaris Hall', stars: 3, rating: 0.85 }];
  const caught = await buildData({ now: later, cfbdKey: 'k', prev: d, fetchImpl: fakeFetch({ 'recruiting/players?year=2027': JSON.stringify(rows) }) });
  assert.deepEqual(byYear(caught.sports.football.recruitClasses, 2027).players.filter((q) => q.name.endsWith('Hall')).map((q) => q.id), ['99']);
  assert.equal(computeAlerts(caught, sent, later).filter((a) => a.url.includes('/recruit/')).length, 0);
});

test('without a CFBD key football falls back to ESPN', async () => {
  const d = await buildData({ now: NOW, fetchImpl: fakeFetch() });
  assert.deepEqual(d.sports.football.recruitClasses.classes.map((c) => [c.year, c.source]), [[2027, 'ESPN'], [2028, 'ESPN']]);
  assert.equal(d.sports.football.recruitClass, null);
});

test('a class with several pages is read to the end', async () => {
  const page = (n) => JSON.stringify({ pageCount: 2, items: n === 1 ? footballRows[2028].slice(1) : footballRows[2028].slice(0, 1) });
  const f = fakeFetch({ 'college-football/recruiting/2028/athletes?limit=1000&page=1': page(1), 'college-football/recruiting/2028/athletes?limit=1000&page=2': page(2) });
  const d = await buildData({ now: NOW, fetchImpl: f });
  assert.deepEqual(byYear(d.sports.football.recruitClasses, 2028).players.map((q) => q.name), ['Sam Sollie']);
});

test('basketball recruiting headlines: football portal news stays out', () => {
  const story = (title, source = 'AL.com') => ({ title, source });
  assert.ok(isHoopsRecruiting(story('Auburn basketball signs four-star point guard')));
  assert.ok(isHoopsRecruiting(story('Jason Gardner commits to Auburn'), [{ name: 'Jason Gardner' }]));
  assert.ok(!isHoopsRecruiting(story('Jason Gardner commits to Auburn')));
  assert.ok(!isHoopsRecruiting(story('3 transfer portal QBs Auburn can sign')));
  assert.ok(!isHoopsRecruiting(story('Auburn offensive guard to enter transfer portal')));
  assert.ok(!isHoopsRecruiting(story('Auburn eyes QB Caleb Williams in the portal'), [{ name: 'Caleb Williams' }]));
});

// ---- alerts ----
const p = (id, name) => ({ id, name, position: 'PG', stars: 4, school: 'Central', hometown: 'Fishers, IN' });
const hoops = (classes, recruiting = []) => ({ sports: {
  football: { recruitClass: { year: 2027, players: [p('f1', 'Foot Ball')] } },
  basketball: { recruiting, recruitClasses: { year: 2027, classes: Object.entries(classes).map(([year, players]) => ({ year: +year, players, prospects: [] })) } },
} });

test('a new basketball commitment alerts once, in the current class or a later one', () => {
  const start = hoops({ 2026: [], 2027: [p('1', 'Jason Gardner')], 2028: [] });
  // An app that was already running before basketball classes existed stays quiet.
  const old = { ids: {}, titles: [], recruits: { year: 2027, ids: ['f1'] } };
  assert.equal(computeAlerts(start, old, NOW).length, 0);
  const sent = recordSent(old, [], NOW, start);
  assert.deepEqual(sent.recruits, { year: 2027, ids: ['f1'] }); // football's list is untouched
  assert.deepEqual(sent.classIds, { 'basketball:2026': [], 'basketball:2027': ['1'], 'basketball:2028': [] });

  const next = hoops({ 2026: [p('0', 'Late Entry')], 2027: [p('1', 'Jason Gardner'), p('2', 'New Guy')], 2028: [p('3', 'Early Bird')] });
  const alerts = computeAlerts(next, sent, NOW);
  assert.deepEqual(alerts.map((a) => a.url), ['/#/recruit/basketball/2', '/#/recruit/basketball/3']);
  assert.equal(alerts[0].sport, 'basketball');
  assert.equal(computeAlerts(next, recordSent(sent, alerts, NOW, next), NOW).length, 0);
});

test('football: later classes alert too, and the current one only once', () => {
  const at = (now, later) => ({ sports: { football: {
    recruitClass: { year: 2027, players: now },
    recruitClasses: { year: 2027, classes: [{ year: 2027, players: now, prospects: [] }, { year: 2028, players: later, prospects: [] }] },
  } } });
  const sent = recordSent(null, [], NOW, at([p('1', 'A One')], []));
  const alerts = computeAlerts(at([p('1', 'A One'), p('2', 'B Two')], [p('e3', 'C Three')]), sent, NOW);
  assert.deepEqual(alerts.map((a) => a.url), ['/#/recruit/2', '/#/recruit/e3']);
});

test('one alert per basketball commitment, whether the headline or ESPN’s list is first', () => {
  const headline = [{ id: 's', title: 'Four-star guard New Guy commits to Auburn', published: '2026-12-14T10:00:00Z' }];
  const sent = recordSent(null, [], NOW, hoops({ 2027: [] }));
  const early = computeAlerts(hoops({ 2027: [] }, headline), sent, NOW);
  assert.deepEqual(early.map((a) => a.url), ['/#/story/s']);
  const after = recordSent(sent, early, NOW, hoops({ 2027: [] }, headline));
  assert.equal(computeAlerts(hoops({ 2027: [p('2', 'New Guy')] }, headline), after, NOW).length, 0);
  // Both at once: his details page wins.
  assert.deepEqual(computeAlerts(hoops({ 2027: [p('2', 'New Guy')] }, headline), sent, NOW).map((a) => a.url), ['/#/recruit/basketball/2']);
});
