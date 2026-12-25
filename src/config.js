// Everything about *where* news comes from lives here, so adding or removing a
// source never means touching the parsing or app code.

export const TEAM_ID = '2'; // Auburn's id in ESPN's data
export const TEAM_NAME = 'Auburn';

const googleNews = (query) =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;

export const SPORTS = {
  football: {
    label: 'Football',
    espnPath: 'football/college-football',
    // 2 = regular season, 3 = bowls / playoff. ESPN only returns one at a time.
    seasonTypes: [2, 3],
    officialSport: 'Football', // the <sports> tag in the AuburnTigers.com feed
    googleQueries: [
      '"Auburn football" OR "Auburn Tigers football" when:14d',
      'Auburn football recruiting OR commit OR portal when:14d',
      // Uncommitted players Auburn is after: offers, visits, top-school lists.
      'Auburn football recruit (offer OR visit OR finalists OR "top schools" OR "commitment date" OR target) when:14d',
    ],
  },
  basketball: {
    label: 'Basketball',
    espnPath: 'basketball/mens-college-basketball',
    seasonTypes: [2, 3], // 3 = SEC / NCAA tournaments
    officialSport: "Men's Basketball",
    googleQueries: [
      '"Auburn basketball" OR "Auburn Tigers basketball" OR "Auburn men\'s basketball" when:14d',
    ],
    // Mostly football news comes back from these, so build.js only keeps the
    // results that are clearly about basketball (HOOPS_RECRUIT_RE).
    recruitingQueries: [
      'Auburn basketball recruiting OR commit OR portal when:14d',
      'Auburn basketball recruit (offer OR visit OR finalists OR "top schools" OR "commitment date" OR target) when:14d',
    ],
  },
};

export const googleNewsUrl = googleNews;

// Official athletics site: one feed for every sport, each item tagged with <sports>.
export const OFFICIAL_FEED = { name: 'AuburnTigers.com', url: 'https://auburntigers.com/rss' };
// Its newest 400 or so stories with their pictures (photos of basketball signees).
export const OFFICIAL_SITEMAP = 'https://auburntigers.com/sitemap.xml';

// YouTube channels. The official channel is on the Videos tab; the shows
// (Locked On Auburn, Josh Pate) are on the Social Media tab.
//   sport:       'auto' = sort each video by its words (videos that fit neither sport are skipped);
//                otherwise the sport to use when the words don't say.
//   auburnOnly:  a national show: keep only videos about Auburn (title, or a chapter in the description).
export const YOUTUBE_CHANNELS = [
  { key: 'official', name: 'Auburn Tigers (official)', id: 'UC5K76B8Ka8vkwFHTjegVayQ', sport: 'auto' },
  { key: 'lockedon', name: 'Locked On Auburn', id: 'UCKTcopY1j-6o5XxlcPyl7Fg', sport: 'football' },
  { key: 'pate', name: "Josh Pate's College Football Show", id: 'UCg-q_MDeWQrjizr1VPLEpYg', sport: 'football', auburnOnly: true },
];

// Channels that post long game videos (a "condensed game" is the whole game
// with the dead time cut out, about 20 minutes). ESPN's own game clips top out
// around a minute, so these are attached to each game when they appear.
// Their feeds only list the newest 15 uploads, a few hours' worth on a game
// Saturday, so they're checked on every refresh and what's found is kept.
//   sport: the sport when the title doesn't say (null = the title must say).
export const LONG_VIDEO_CHANNELS = [
  { name: 'SEC', id: 'UC60q_WUDde_NK-ze3frvtiA', sport: null },
  { name: 'ESPN College Football', id: 'UCzRWWsFjqHk1an4OnVPsl9g', sport: 'football' },
];

// What makes a national-show video "about Auburn".
export const AUBURN_VIDEO_RE = /\b(auburn|golesh|war eagle|jordan[- ]hare|iron bowl)\b/i;
export const MAX_VIDEOS_PER_CHANNEL = 12;

// YouTube videos with Auburn hashtags, on the Social Media tab (src/youtube-search.js).
// Needs YOUTUBE_API_KEY. `|` means OR in a YouTube search.
export const HASHTAG_SEARCH = {
  football: '#auburnfootball|#wde|#wareagle|#auburntigers|#auburn',
  basketball: '#auburnbasketball|#auburnhoops|#wde|#wareagle|#auburntigers|#auburn',
};
// Hashtags that say the sport on their own (others, like #wde, need the words to say it).
export const SPORT_HASHTAGS = {
  football: /#auburnfootball\b/i,
  basketball: /#auburn(?:basketball|hoops|mbb)\b/i,
};
// A hashtag video must show it's about Auburn in its title: a description
// stuffed with every SEC school's hashtag isn't enough.
export const AUBURN_TITLE_RE = /\b(auburn|golesh|war eagle|jordan[- ]hare|iron bowl|neville arena)\b|#(?:auburn\w*|wde|wareagle)\b/i;
// The free API quota is 10,000 units a day; one check of both sports is 202.
export const HASHTAG_REFRESH_MINUTES = 60;
export const HASHTAG_MAX_AGE_DAYS = 14;
export const MAX_HASHTAG_VIDEOS = 30;

// Words that decide which tab a mixed-sport item (YouTube) belongs in.
export const SPORT_KEYWORDS = {
  football:
    /\b(football|bowl|touchdowns?|quarterbacks?|qb|kickoff|jordan[- ]hare|spring game|signing day|gridiron|iron bowl|golesh)\b/i,
  basketball:
    /\b(basketball|hoops|courtside|neville arena|tip[- ]?off|march madness|final four|sweet 16|elite eight|sec tournament|pearl)\b/i,
};

// Headlines that are clearly about recruiting / roster moves (shown in the
// "Recruiting & Roster" section instead of Top Stories).
export const RECRUITING_RE =
  /\b(commits?|committed|commitment|decommits?|recruit\w*|auburn offers|receives? (?:an )?offer|(?:official|unofficial) visits?|visits? (?:to )?auburn|signees?|signing day|signs with|re-?signs?|re-?signed|re-?signing|flips?|flipped|portal|transfers?|prospects?|class of 20\d\d|20\d\d class|(?:three|four|five|[345])-star|finalists?|crystal ball|commitment date|decision date|signing class|signing period|signed with|has signed|remaining targets|recruiting targets?)\b/i;

// Google's basketball recruiting results are full of football portal news, so a
// headline must sound like basketball, and not like football, to be listed
// (build.js also accepts one that names a player in the basketball classes).
export const HOOPS_RECRUIT_RE =
  /\b(basketball|hoops?|hoopers?|(?:point|shooting|combo|lead) guards?|guards?|(?:small|power|stretch) forwards?|forwards?|big man|7-footer|seven-footer|[ps]g|[ps]f|steven pearl|neville arena|march madness)\b/i;
export const FOOTBALL_RECRUIT_RE =
  /\b(football|quarterbacks?|qbs?|running backs?|rbs?|wide receivers?|receivers?|wrs?|tight ends?|(?:offensive|defensive|interior|nose) (?:line(?:man|men)?|tackles?|guards?|ends?|backs?)|o-line|d-line|[od]l|[io]ol|ot|edge|pass rushers?|linebackers?|lbs?|cornerbacks?|cbs?|safety|safeties|kickers?|punters?|long snappers?|golesh|bowl)\b/i;

// Recruiting headlines about a player who hasn't picked a school yet (shown
// under "Prospects Considering Auburn"). A headline that also matches
// DECIDED_RE (he already committed or signed) stays in the regular list.
export const TARGET_RE =
  /\b(offers?|offered|visits?|visiting|visited|top (?:\d+|three|four|five|six|seven|eight|ten)|final (?:\d|three|four|five|six)|finalists?|targets?|crystal ball|predictions?|decision date|commitment date|set to (?:announce|decide|commit)|will (?:announce|decide|commit)|announces? (?:a |his )?commitment date|considering|interest|eyes|eyeing|narrows|cuts? list|includes auburn|trending|uncommitted|undecided)\b/i;
export const DECIDED_RE =
  /\b(commits?|committed|decommits?|signs?|signed|signees?|flips?|flipped|picks|chooses|lands?|landed|enroll\w*|re-?signs?)\b/i;

// Headlines that are *news of a commitment* (used for alerts, stricter on purpose).
export const COMMIT_ALERT_RE =
  /\b(commits? to auburn|commits? to the tigers|committed to auburn|picks auburn|chooses auburn|flips? to auburn|signs with auburn|lands? (?:a )?commitment|lands? (?:four|five|three|[345])-star)\b/i;

// Things that match "Auburn football/basketball" but aren't Auburn University men's teams.
export const EXCLUDE_RE =
  /\b(women'?s basketball|lady tigers|auburn high|auburn riverside|auburn mountainview|auburn hills|auburn (?:wa|washington|maine|me|ny|n\.y\.|ma|mass|indiana|ind|ca|calif)\b)/i;

// A 247Sports player profile page as Google News lists it:
// "James Pace III, DeMatha Catholic , Edge". Not news, but linked from the
// player's details page.
export const PROFILE_SOURCE = '247Sports';
export const PROFILE_RE = /^([^,]+?), ([^,]+?) , ([A-Za-z][A-Za-z /-]+)$/;

// SEC members, spelled the way CollegeFootballData.com spells them (for "No. X in the SEC").
export const SEC_TEAMS = [
  'Alabama', 'Arkansas', 'Auburn', 'Florida', 'Georgia', 'Kentucky', 'LSU', 'Mississippi State',
  'Missouri', 'Oklahoma', 'Ole Miss', 'South Carolina', 'Tennessee', 'Texas', 'Texas A&M', 'Vanderbilt',
];

// How often to check the recruiting classes. Football's costs 2 calls to
// CollegeFootballData.com; basketball's (ESPN) is free but about 5 MB. Every 4 hours is about 370 calls a month; the free plan allows 1,000.
export const RECRUITING_REFRESH_HOURS = 4;

export const NEWS_MAX_AGE_DAYS = 14;
export const VIDEO_MAX_AGE_DAYS = 30;
export const MAX_ITEMS_PER_SECTION = 40;
