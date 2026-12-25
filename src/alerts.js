// Decides which push notifications to send by comparing the newest data with
// what has already been announced. Every alert carries a deep link (`url`)
// so tapping the notification opens the matching screen in the app.
import { COMMIT_ALERT_RE } from './config.js';
import { isListed } from './recruit-photos.js';
import { titleSimilarity, mentionsName, DAY_MS } from './util.js';

export const DEFAULT_PREFS = {
  final: true, // final scores
  start: true, // game starting within the hour
  recruiting: true, // commitments
  football: true,
  basketball: true,
};

const START_WINDOW_MIN = 65; // alert when kickoff/tip-off is this close
const FINAL_MAX_AGE_HOURS = 18; // don't announce old finals (e.g. after downtime)
const MAX_RECRUIT_ALERTS_PER_RUN = 3;

const matchup = (g) =>
  g.location === 'away' ? `Auburn at ${g.opponent.name}` : `Auburn vs. ${g.opponent.name}`;

const ranked = (name, rank) => (rank ? `No. ${rank} ${name}` : name);

export function finalAlert(g) {
  const us = Number(g.us.score);
  const them = Number(g.opponent.score);
  const opp = ranked(g.opponent.name, g.opponent.rank);
  const extra = g.detail && g.detail !== 'Final' ? ` (${g.detail.replace(/^Final\/?/, '').trim() || 'Final'})` : '';
  let title;
  if (g.result === 'W') title = `Auburn wins! ${us}–${them}`;
  else if (g.result === 'L') title = `Auburn loses ${us}–${them}`;
  else title = `Final: Auburn ${us}, ${g.opponent.name} ${them}`;
  return {
    id: `final:${g.id}`,
    kind: 'final',
    sport: g.sport,
    title,
    body: `Final${extra}: Auburn ${us}, ${opp} ${them}`,
    url: `/#/game/${g.sport}/${g.id}`,
  };
}

export function startAlert(g) {
  const verb = g.sport === 'basketball' ? 'Tip-off' : 'Kickoff';
  return {
    id: `start:${g.id}`,
    kind: 'start',
    sport: g.sport,
    title: `${verb} soon: ${matchup(g)}`,
    body: g.tv ? `Starts within the hour. Watch on ${g.tv}.` : 'Starts within the hour.',
    url: `/#/game/${g.sport}/${g.id}`,
  };
}

export function commitAlert(story, sport) {
  return {
    id: `story:${story.id}`,
    kind: 'recruiting',
    sport,
    title: 'Recruiting news',
    body: story.title,
    url: `/#/story/${story.id}`,
    _title: story.title,
  };
}

export function newCommitAlert(p, year, sport) {
  const stars = p.stars ? `${'★'.repeat(p.stars)} ` : '';
  const where = [p.school, p.hometown].filter(Boolean).join(', ');
  return {
    id: `commit:${year}:${p.id}`,
    kind: 'recruiting',
    sport,
    title: 'New Auburn commitment!',
    body: `${stars}${p.position ? `${p.position} ` : ''}${p.name}${where ? ` (${where})` : ''}`,
    // his details page
    url: `/#/recruit/${sport === 'basketball' ? 'basketball/' : ''}${encodeURIComponent(p.id)}`,
  };
}

export function computeAlerts(data, sent, now = new Date()) {
  const t = now.getTime();
  const sentIds = sent?.ids ?? {};
  const sentTitles = sent?.titles ?? [];
  const out = [];

  for (const [sport, s] of Object.entries(data.sports ?? {})) {
    for (const g of s.games ?? []) {
      const start = new Date(g.date).getTime();
      if (g.completed && g.result && t - start < (FINAL_MAX_AGE_HOURS + 5) * 3600e3 && t >= start) {
        out.push(finalAlert(g));
      } else if (g.state === 'pre' && !g.timeTBD && start - t <= START_WINDOW_MIN * 60e3 && start - t > -10 * 60e3) {
        out.push(startAlert(g));
      }
    }

    // New names in the signing class (needs the CFBD key). When the class list
    // is available it replaces headline-based commitment alerts for that sport.
    const rc = s.recruitClass;
    const known = sent?.recruits;
    if (rc?.players?.length && known && known.year === rc.year) {
      const ids = new Set(known.ids);
      // Signees first listed from Auburn's own site ("a-tj-hall") are old news
      // when the recruiting site adds them.
      const official = (sent.classIds?.[`${sport}:${rc.year}`] ?? []).filter((id) => id.startsWith('a-')).map((id) => ({ name: id.slice(2).replace(/-/g, ' ') }));
      for (const p of rc.players) if (!ids.has(p.id) && !isListed(p, official)) out.push(newCommitAlert(p, rc.year, sport));
    }

    // The same for basketball's current class and both sports' later ones.
    // Basketball's list has no transfers, so its headlines still count for
    // players who aren't on it.
    const all = s.recruitClasses;
    const listed = (all?.classes ?? []).flatMap((c) => c.players);
    for (const c of all?.classes ?? []) {
      if (sport === 'football' && c.year === all.year) continue; // done above
      const seen = sent?.classIds?.[`${sport}:${c.year}`];
      if (!seen || c.year < all.year) continue;
      for (const p of c.players) {
        // Already announced from a headline, before ESPN's list had him?
        if (seen.includes(p.id) || sentTitles.some((title) => mentionsName(title, p.name))) continue;
        out.push(newCommitAlert(p, c.year, sport));
      }
    }

    let recruitCount = 0;
    for (const story of rc?.players?.length ? [] : s.recruiting ?? []) {
      if (recruitCount >= MAX_RECRUIT_ALERTS_PER_RUN) break;
      if (!COMMIT_ALERT_RE.test(story.title)) continue;
      if (listed.some((p) => mentionsName(story.title, p.name))) continue;
      if (story.published && t - new Date(story.published) > DAY_MS) continue;
      // Same commitment reported by several outlets: only announce it once.
      const already = [...sentTitles, ...out.filter((a) => a._title).map((a) => a._title)].some(
        (title) => titleSimilarity(title, story.title) >= 0.45,
      );
      if (already) continue;
      out.push(commitAlert(story, sport));
      recruitCount++;
    }
  }

  return out.filter((a) => !sentIds[a.id]);
}

export function wantsAlert(prefs, alert) {
  const p = { ...DEFAULT_PREFS, ...(prefs ?? {}) };
  if (alert.kind === 'test') return true;
  return p[alert.kind] !== false && p[alert.sport] !== false;
}

export function recordSent(sent, alerts, now = new Date(), data = null) {
  const t = now.getTime();
  const ids = { ...(sent?.ids ?? {}) };
  for (const a of alerts) ids[a.id] = now.toISOString();
  for (const [id, when] of Object.entries(ids)) if (t - new Date(when) > 45 * DAY_MS) delete ids[id];
  const titles = [...(sent?.titles ?? []), ...alerts.filter((a) => a._title).map((a) => a._title)].slice(-200);
  // Remember every player already in the class so only new ones are announced.
  // A new class year starts fresh (silently) instead of announcing everyone.
  let recruits = sent?.recruits ?? null;
  for (const s of Object.values(data?.sports ?? {})) {
    const rc = s.recruitClass;
    if (!rc?.players) continue;
    const prior = recruits && recruits.year === rc.year ? recruits.ids : [];
    recruits = { year: rc.year, ids: [...new Set([...prior, ...rc.players.map((p) => p.id)])] };
  }
  // The class years behind the drop-down each have their own list.
  const classIds = { ...(sent?.classIds ?? {}) };
  for (const [sport, s] of Object.entries(data?.sports ?? {})) {
    for (const c of s.recruitClasses?.classes ?? []) {
      const key = `${sport}:${c.year}`;
      classIds[key] = [...new Set([...(classIds[key] ?? []), ...c.players.map((p) => p.id)])];
    }
  }
  return { ids, titles, ...(recruits && { recruits }), ...(Object.keys(classIds).length && { classIds }) };
}
