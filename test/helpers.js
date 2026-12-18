import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const fixture = (name) => readFileSync(path.join(DIR, name), 'utf8');

const response = (body, status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });

// A fake fetch that answers each known source from the saved fixtures.
// `overrides` maps a URL substring to a body string or an HTTP status number.
export function fakeFetch(overrides = {}) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    for (const [part, value] of Object.entries(overrides)) {
      if (String(url).includes(part)) {
        if (typeof value === 'function') return value(url, init);
        return typeof value === 'number' ? response('', value) : response(value);
      }
    }
    const u = String(url);
    if (u.includes('college-football') && u.includes('seasontype=2')) return response(fixture('espn-football-regular.json'));
    if (u.includes('college-football') && u.includes('seasontype=3')) return response(fixture('espn-football-post.json'));
    if (u.includes('/summary?event=')) return response(fixture('espn-summary.json'));
    if (u.includes('mens-college-basketball')) return response(fixture('espn-basketball.json'));
    if (u.includes('news.google.com')) return response(fixture('google-news.xml'));
    if (u.includes('auburntigers.com/rss')) return response(fixture('official.xml'));
    if (u.includes('youtube.com/feeds') && u.includes('UCKTcopY1j-6o5XxlcPyl7Fg')) return response(fixture('youtube-lockedon.xml'));
    if (u.includes('youtube.com/feeds') && u.includes('UCg-q_MDeWQrjizr1VPLEpYg')) return response(fixture('youtube-pate.xml'));
    if (u.includes('youtube.com/feeds')) return response(fixture('youtube.xml'));
    if (u.includes('googleapis.com/youtube/v3/search')) return response(fixture('yt-search.json'));
    if (u.includes('googleapis.com/youtube/v3/videos')) return response(fixture('yt-videos.json'));
    if (u.includes('api.collegefootballdata.com/recruiting/teams')) return response('[]'); // 2027 not ranked yet
    if (u.includes('api.collegefootballdata.com/recruiting/players')) return response(JSON.stringify(cfbdRows));
    return response('not found', 404);
  };
  fn.calls = calls;
  return fn;
}

// The whole 2027 class as CFBD returns it (every school), cut down to a few players.
export const cfbdRows = [
  { id: '273811', athleteId: null, recruitType: 'HighSchool', year: 2027, ranking: 92, name: 'James Pace III', school: 'DeMatha Catholic', committedTo: 'Auburn', position: 'EDGE', height: 74.5, weight: 225, stars: 4, rating: 0.9582, city: 'Hyattsville', stateProvince: 'MD' },
  { id: '273741', athleteId: null, recruitType: 'HighSchool', year: 2027, ranking: 98, name: 'Chance Gilbert', school: 'East Coweta', committedTo: 'Auburn', position: 'S', height: 73, weight: 190, stars: 4, rating: 0.9561, city: 'Sharpsburg', stateProvince: 'GA' },
  { id: '1', recruitType: 'HighSchool', year: 2027, ranking: 1, name: 'Top Edge', school: 'Bama High', committedTo: 'Alabama', position: 'EDGE', stars: 5, rating: 0.9990, city: 'Mobile', stateProvince: 'AL' },
  { id: '5', recruitType: 'HighSchool', year: 2027, ranking: 40, name: 'Bama Second', school: 'Bama High', committedTo: 'Alabama', position: 'QB', stars: 4, rating: 0.9700, city: 'Mobile', stateProvince: 'AL' },
  { id: '2', recruitType: 'HighSchool', year: 2027, ranking: 50, name: 'Georgia Safety', school: 'GA High', committedTo: 'Georgia', position: 'S', stars: 4, rating: 0.9700, city: 'Atlanta', stateProvince: 'GA' },
  { id: '3', recruitType: 'HighSchool', year: 2027, ranking: 300, name: 'Ohio Guy', school: 'OH High', committedTo: 'Ohio State', position: 'WR', stars: 3, rating: 0.8800, city: 'Columbus', stateProvince: 'OH' },
  { id: '4', recruitType: 'HighSchool', year: 2027, ranking: 60, name: 'Still Deciding', school: 'MD Prep', committedTo: null, position: 'EDGE', stars: 4, rating: 0.9500, city: 'Baltimore', stateProvince: 'MD' },
];

export function memoryStore(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    map: m,
    async get(k) {
      return m.has(k) ? structuredClone(m.get(k)) : null;
    },
    async put(k, v) {
      m.set(k, structuredClone(v));
    },
  };
}
