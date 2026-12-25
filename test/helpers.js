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
    if (u.includes('/recruiting/') && u.includes('/athletes')) {
      const rows = u.includes('/football/') ? footballRows : hoopsRows;
      return response(JSON.stringify({ pageCount: 1, items: rows[/recruiting\/(\d+)\//.exec(u)[1]] ?? [] }));
    }
    if (u.includes('college-football/teams?')) return response(JSON.stringify(hoopsTeams));
    if (u.includes('college-football/teams/2/roster')) return response(JSON.stringify(footballRoster));
    if (u.endsWith('/football-class')) return response(footballStory);
    if (u.includes('/sports/football/roster/season/')) return response(signeePage(u.split('/').pop()));
    if (u.includes('mens-college-basketball/teams?')) return response(JSON.stringify(hoopsTeams));
    if (u.includes('mens-college-basketball/teams/2/roster')) return response(JSON.stringify(hoopsRoster));
    if (u.includes('auburntigers.com/sitemap.xml')) return response(officialSitemap);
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

// ---- basketball recruiting (ESPN), cut down to a few players ----
const school = (id, status = 0) => ({ status: { id: status }, team: { $ref: `http://sports.core.api.espn.com/v2/x/seasons/2027/teams/${id}?lang=en` } });
export const hoopsRow = (id, fullName, grade, schools, extra = {}) => ({
  athlete: {
    id, fullName, height: 73, weight: 180, position: { abbreviation: 'PG' }, highSchool: { name: 'Central High' },
    hometown: { city: 'Fishers', stateAbbreviation: 'IN' }, links: [{ href: `https://www.espn.com/recruit/${id}` }], ...extra,
  },
  status: { id: Math.max(0, ...schools.map((s) => s.status.id)) },
  grade,
  attributes: grade ? [{ name: 'rank', value: 81 }, { name: 'positionRank', value: 20 }, { name: 'stateRank', value: 4 }] : [],
  schools,
});
export const hoopsRows = {
  2026: [
    hoopsRow('71', 'Narcisee Ngoy', 0, [school(2, 1)], { weight: 0, highSchool: undefined, hometown: { city: 'France', stateAbbreviation: 'EUR' } }),
    hoopsRow('72', 'Never Signed', 75, [school(2)]),
  ],
  2027: [
    hoopsRow('81', 'Jason Gardner', 83, [school(150), school(2, 3)]),
    hoopsRow('82', 'Davis Cochran', 80, [school(2, 3)]),
    hoopsRow('83', 'Duke One', 95, [school(2), school(150, 3)]),
    hoopsRow('84', 'Duke Two', 94, [school(150, 1)]),
    hoopsRow('85', 'Bama One', 90, [school(333, 1)]),
    hoopsRow('86', 'Ashton Graves', 80, [school(2), school(150), school(333)]),
    { athlete: { id: '87', fullName: 'No Schools' }, status: { id: 0 }, grade: 70 }, // ESPN leaves the list out sometimes
    { athlete: { id: '88', fullName: 'Odd School' }, status: { id: 1 }, grade: 70, schools: [{ status: { id: 1 } }] },
  ],
  2028: [hoopsRow('91', 'Evan Willis', 93, [school(2), school(150)])],
};
// Football: CFBD has the current class (cfbdRows below), ESPN the later ones and the undecided players.
export const footballRows = {
  2027: [
    hoopsRow('61', 'Chance Gilbert', 86, [school(2)]), // ESPN hasn't noticed he committed
    hoopsRow('62', 'Caden Waye', 80, [school(2), school(333)]),
    hoopsRow('63', 'Not Scouted', 44, [school(2)]),
  ],
  2028: [hoopsRow('65', 'Sam Sollie', 79, [school(2, 1)]), ...Array.from({ length: 30 }, (_, i) => hoopsRow(`7${i}`, `Prospect N${i}`, 70 + (i % 9), [school(2)]))],
};
const footballRoster = { athletes: [{ position: 'offense', items: [{ displayName: 'Bama Second' }] }, { position: 'defense', items: [] }] };
export const signeeUrl = (slug) => `https://auburntigers.com/sports/football/roster/season/2026-27/player/${slug}`;
export const footballStory = `<a href="${signeeUrl('chance-gilbert')}" target="_blank">Chance Gilbert</a><a class="x" href="${signeeUrl('james-pace')}">James Pace</a><a href="${signeeUrl('tj-hall')}">TJ Hall</a>`;
const signeePage = (slug) =>
  `<title>${slug} - Signing Class ${slug === 'james-pace' ? 2026 : 2027} - Auburn Tigers</title><meta property="og:image" content="https://auburntigers.com/imgproxy/${slug}.jpg">${[['Position', 'LB'], ['Weight', '215 lbs'], ['Height', '6-0'], ['Hometown', 'Prattville, AL']].map(([k, v]) => `<small class="profile-fields-item__label">${k}</small><span class="profile-fields-item__value">${v}</span>`).join('')}<p>Prepped at Prattville High School for coach Bobby Carr</p>`;
const hoopsTeams = { sports: [{ leagues: [{ teams: [['2', 'Auburn'], ['150', 'Duke'], ['333', 'Alabama']].map(([id, location]) => ({ team: { id, location } })) }] }] };
const hoopsRoster = { athletes: [
  { displayName: 'Narcisse Ngoy', headshot: { href: 'https://a.espncdn.com/i/headshots/mens-college-basketball/players/full/5345015.png' } },
  { displayName: 'Tahaad Pettiford' },
] };
const sitemapStory = (slug, title, image) =>
  `<url><loc>https://auburntigers.com/news/2026/11/12/${slug}</loc><news:news><news:title>${title}</news:title></news:news><image:image><image:loc>https://auburntigers.com/imgproxy/${image}.jpg</image:loc></image:image></url>`;
export const officialSitemap = `<urlset>${[
  sitemapStory('gardner', 'Jason “Dink” Gardner Jr. signs with Auburn men’s basketball', 'gardner'),
  sitemapStory('cochran', 'Men’s basketball signs 6-foot-9 forward Davis Cochran', 'cochran'),
  sitemapStory('dennis', 'Auburn women’s basketball signs four-star guard Cece Dennis', 'dennis'),
  sitemapStory('football-class', 'Auburn Football secures elite second class', 'group'),
  sitemapStory('recap', 'Men’s basketball beats Lehigh', 'recap'),
].join('')}</urlset>`;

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
