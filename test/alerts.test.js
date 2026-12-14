import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAlerts, recordSent, wantsAlert, finalAlert } from '../src/alerts.js';

const game = (over = {}) => ({
  id: '401',
  sport: 'football',
  date: '2026-12-30T16:30:00Z',
  timeTBD: false,
  state: 'pre',
  completed: false,
  detail: 'Scheduled',
  location: 'neutral',
  us: { name: 'Auburn', score: null, rank: 23 },
  opponent: { name: 'Louisville', score: null, rank: null },
  result: null,
  tv: 'ESPN',
  ...over,
});

const dataWith = (games, recruiting = []) => ({ sports: { football: { games, recruiting } } });

test('announces a game starting within the hour, with a link to the game', () => {
  const alerts = computeAlerts(dataWith([game()]), { ids: {} }, new Date('2026-12-30T15:45:00Z'));
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'start');
  assert.match(alerts[0].title, /Kickoff soon: Auburn vs\. Louisville/);
  assert.match(alerts[0].body, /ESPN/);
  assert.equal(alerts[0].url, '/#/game/football/401');
});

test('no start alert hours ahead of time', () => {
  assert.equal(computeAlerts(dataWith([game()]), { ids: {} }, new Date('2026-12-30T12:00:00Z')).length, 0);
});

test('announces a final score once', () => {
  const g = game({ state: 'post', completed: true, detail: 'Final', result: 'W', us: { name: 'Auburn', score: '31', rank: 23 }, opponent: { name: 'Louisville', score: '17', rank: null } });
  const now = new Date('2026-12-30T20:00:00Z');
  const first = computeAlerts(dataWith([g]), { ids: {} }, now);
  assert.equal(first.length, 1);
  assert.equal(first[0].title, 'Auburn wins! 31–17');
  assert.equal(first[0].body, 'Final: Auburn 31, Louisville 17');
  const sent = recordSent({ ids: {} }, first, now);
  assert.equal(computeAlerts(dataWith([g]), sent, now).length, 0);
});

test('final alert wording for a loss and overtime', () => {
  const a = finalAlert(game({ completed: true, result: 'L', detail: 'Final/2OT', us: { score: '20' }, opponent: { name: 'Georgia', score: '27', rank: 3 } }));
  assert.equal(a.title, 'Auburn loses 20–27');
  assert.equal(a.body, 'Final (2OT): Auburn 20, No. 3 Georgia 27');
});

test('old finals are not announced (e.g. after the server was off)', () => {
  const g = game({ completed: true, result: 'W', date: '2026-11-28T00:30:00Z', us: { score: '30' }, opponent: { name: 'Alabama', score: '23' } });
  assert.equal(computeAlerts(dataWith([g]), { ids: {} }, new Date('2026-12-13T00:00:00Z')).length, 0);
});

test('one alert per commitment even when several outlets report it', () => {
  const now = new Date('2026-12-14T03:00:00Z');
  const recruiting = [
    { id: 'a', title: 'Four-star WR John Smith commits to Auburn', published: '2026-12-14T02:00:00Z' },
    { id: 'b', title: 'Four-star WR John Smith commits to Auburn Tigers over Georgia', published: '2026-12-14T01:00:00Z' },
    { id: 'c', title: 'Auburn kicker enters transfer portal', published: '2026-12-14T01:00:00Z' },
  ];
  const alerts = computeAlerts(dataWith([], recruiting), { ids: {} }, now);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].url, '/#/story/a');
  // And not again on the next run when a third outlet writes it up.
  const sent = recordSent({ ids: {} }, alerts, now);
  const later = [{ id: 'd', title: 'John Smith, four-star WR, commits to Auburn', published: '2026-12-14T02:30:00Z' }];
  assert.equal(computeAlerts(dataWith([], later), sent, now).length, 0);
});

test('respects alert preferences', () => {
  const a = { kind: 'final', sport: 'basketball' };
  assert.equal(wantsAlert(undefined, a), true);
  assert.equal(wantsAlert({ final: false }, a), false);
  assert.equal(wantsAlert({ basketball: false }, a), false);
  assert.equal(wantsAlert({ football: false }, a), true);
  assert.equal(wantsAlert({ final: false, basketball: false }, { kind: 'test', sport: 'football' }), true);
});

test('sent-log forgets entries after 45 days', () => {
  const sent = recordSent({ ids: { 'final:old': '2026-09-01T00:00:00Z' } }, [{ id: 'final:new' }], new Date('2026-12-14T00:00:00Z'));
  assert.deepEqual(Object.keys(sent.ids), ['final:new']);
});

// ---- signing-class commitments (CFBD) ----
const player = (id, name, extra = {}) => ({ id, name, position: 'WR', stars: 4, school: 'Central', hometown: 'Phenix City, AL', ...extra });
const withClass = (year, players, recruiting = []) => ({ sports: { football: { games: [], recruiting, recruitClass: { year, players } } } });

test('a new name in the signing class sends one commitment alert', () => {
  const now = new Date('2026-12-14T03:00:00Z');
  const first = withClass(2027, [player('1', 'A One')]);
  // First time the class is seen: remember it silently.
  assert.equal(computeAlerts(first, { ids: {} }, now).length, 0);
  const sent = recordSent({ ids: {} }, [], now, first);
  assert.deepEqual(sent.recruits, { year: 2027, ids: ['1'] });

  const next = withClass(2027, [player('1', 'A One'), player('2', 'Bo Two', { position: 'QB', stars: 5 })]);
  const alerts = computeAlerts(next, sent, now);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].title, 'New Auburn commitment!');
  assert.equal(alerts[0].body, '★★★★★ QB Bo Two (Central, Phenix City, AL)');
  assert.equal(alerts[0].url, '/#/recruit/2');
  assert.equal(alerts[0].kind, 'recruiting');
  const after = recordSent(sent, alerts, now, next);
  assert.equal(computeAlerts(next, after, now).length, 0);
});

test('a new class year starts quietly instead of announcing everyone', () => {
  const now = new Date('2027-03-02T00:00:00Z');
  const sent = { ids: {}, recruits: { year: 2027, ids: ['1', '2'] } };
  const newYear = withClass(2028, [player('9', 'Next Year'), player('8', 'Also Next')]);
  assert.equal(computeAlerts(newYear, sent, now).length, 0);
  assert.deepEqual(recordSent(sent, [], now, newYear).recruits, { year: 2028, ids: ['9', '8'] });
});

test('with the class list available, headline-based commit alerts are not used', () => {
  const now = new Date('2026-12-14T03:00:00Z');
  const recruiting = [{ id: 's', title: 'Four-star WR commits to Auburn', published: '2026-12-14T02:00:00Z' }];
  const d = withClass(2027, [player('1', 'A One')], recruiting);
  const sent = { ids: {}, recruits: { year: 2027, ids: ['1'] } };
  assert.equal(computeAlerts(d, sent, now).length, 0);
});
