import test from 'node:test';
import assert from 'node:assert/strict';
import { basketballClassYear, basketballClassYears, basketballClass, starsFromGrade, rosterMatch, parseRoster, parseSigningStories, addPhotos } from '../src/espn-recruits.js';
import { buildData, isHoopsRecruiting } from '../src/build.js';
import { computeAlerts, recordSent } from '../src/alerts.js';
import { mentionsName, nameKey } from '../src/util.js';
import { fakeFetch, hoopsRows, officialSitemap } from './helpers.js';

const NOW = new Date('2026-12-14T12:00:00Z');
const TEAMS = new Map([['2', 'Auburn'], ['150', 'Duke'], ['333', 'Alabama']]);
const byYear = (rc, y) => rc.classes.find((c) => c.year === y);

test('basketball class year rolls over in July, after spring signing', () => {
  assert.equal(basketballClassYear(new Date(2026, 11, 25)), 2027);
  assert.equal(basketballClassYear(new Date(2027, 4, 15)), 2027);
  assert.equal(basketballClassYear(new Date(2027, 6, 1)), 2028);
  assert.deepEqual(basketballClassYears(NOW), [2026, 2027, 2028, 2029]);
});

test("stars follow ESPN's grade; ungraded players have none", () => {
  assert.deepEqual([95, 90, 89, 80, 79, 70, 0, null].map(starsFromGrade), [5, 5, 4, 4, 3, 3, null, null]);
});

test('a class lists commitments and undecided players, not ones who chose another school', () => {
  const c = basketballClass(hoopsRows[2027], 2027, TEAMS);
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
  assert.equal(basketballClass(hoopsRows[2026], 2026, TEAMS).rank, null);
  assert.equal(basketballClass(hoopsRows[2027], 2027).rank.sec, null);
});

test('ESPN zeros mean unknown, and overseas players just show the country', () => {
  const p = basketballClass(hoopsRows[2026], 2026, TEAMS).players[0];
  assert.deepEqual([p.weightLb, p.rating, p.stars, p.rank, p.hometown, p.state, p.school], [null, null, null, null, 'France', null, null]);
});

test('names match across spellings, accents, nicknames and suffixes', () => {
  assert.deepEqual(nameKey('Mantas Rubštavičius'), { first: 'mantas', last: 'rubstavicius' });
  assert.deepEqual(nameKey('Jason Gardner Jr.'), { first: 'jason', last: 'gardner' });
  assert.ok(mentionsName('Jason “Dink” Gardner Jr. signs with Auburn', 'Jason Gardner'));
  assert.ok(!mentionsName('Jason Smith and Bill Jones visit; Gardner next', 'Jason Gardner'));
  const roster = [{ name: 'Narcisse Ngoy' }, { name: 'Caleb Williams' }];
  assert.equal(rosterMatch({ name: 'Narcisee Ngoy' }, roster).name, 'Narcisse Ngoy');
  assert.equal(rosterMatch({ name: 'Marcus Williams' }, roster), null);
});

test('signing stories: men’s basketball only, and a group picture is not a portrait', () => {
  assert.deepEqual(parseSigningStories(officialSitemap).map((s) => s.image.split('/').pop()), ['gardner.jpg', 'cochran.jpg']);
  const classes = [basketballClass(hoopsRows[2027], 2027, TEAMS)];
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
  assert.equal(first.sports.football.recruitClasses, null);

  const f2 = fakeFetch();
  const second = await buildData({ now: new Date(+NOW + 3600e3), fetchImpl: f2, prev: first });
  assert.equal(f2.calls.filter((c) => c.url.includes('/athletes?')).length, 0);
  assert.deepEqual(second.sports.basketball.recruitClasses, rc);
});

test('photos and lists survive a story aging out or a source failing', async () => {
  const first = await buildData({ now: NOW, fetchImpl: fakeFetch() });
  const later = new Date(+NOW + 5 * 3600e3);
  const second = await buildData({ now: later, prev: first, fetchImpl: fakeFetch({ 'sitemap.xml': '<urlset></urlset>', '/teams/2/roster': 500, 'recruiting/2028/': 500 }) });
  const rc = second.sports.basketball.recruitClasses;
  assert.match(byYear(rc, 2027).players[0].photo, /gardner\.jpg$/);
  assert.deepEqual([byYear(rc, 2026).players[0].name, byYear(rc, 2026).players[0].status], ['Narcisse Ngoy', 'roster']);
  assert.equal(byYear(rc, 2028).prospects.length, 1);
  assert.equal(second.errors.length, 2);
  const third = await buildData({ now: later, prev: first, fetchImpl: fakeFetch({ '/athletes?': 500 }) });
  assert.deepEqual(third.sports.basketball.recruitClasses, first.sports.basketball.recruitClasses);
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
