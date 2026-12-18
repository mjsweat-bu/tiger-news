// YouTube videos with Auburn hashtags (#auburnfootball, #wde, ...) for the
// Social Media tab. YouTube has no RSS feed for a search or a hashtag, so this
// uses the YouTube Data API v3. It needs a free key (YOUTUBE_API_KEY), and
// without one this feed is simply left out.
//
// Free quota: 10,000 units a day. One search costs 100 units and one details
// lookup costs 1, so a check of both sports costs 202 units. build.js checks
// at most every HASHTAG_REFRESH_MINUTES (60: about 4,850 units a day).
//
// The key goes in a header, never in the URL, so it can't leak into error
// messages (those are saved with the news and shown in the GitHub logs).
import { fetchJson } from './util.js';

const API = 'https://www.googleapis.com/youtube/v3';

// "PT1H2M5S" -> 3725
export function isoSeconds(d) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d ?? '');
  if (!m) return null;
  const [, day = 0, h = 0, min = 0, s = 0] = m.map((x) => Number(x ?? 0));
  return day * 86400 + h * 3600 + min * 60 + s;
}

// Newest videos matching `query` from the last `days` days, with their full
// descriptions and tags (the search itself only returns a cut-off description).
export async function searchVideos({ apiKey, query, now = new Date(), days = 14, max = 25, fetchImpl = fetch }) {
  const headers = { 'X-Goog-Api-Key': apiKey };
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    order: 'date',
    q: query,
    maxResults: String(max),
    publishedAfter: new Date(now - days * 86400e3).toISOString(),
    regionCode: 'US',
    relevanceLanguage: 'en',
    safeSearch: 'moderate',
  });
  const found = await fetchJson(`${API}/search?${params}`, { fetchImpl, headers });
  const ids = (found.items ?? []).map((it) => it.id?.videoId).filter(Boolean);
  if (!ids.length) return [];
  const details = await fetchJson(`${API}/videos?part=snippet,contentDetails&id=${ids.join(',')}`, { fetchImpl, headers });
  return (details.items ?? []).map((v) => ({
    videoId: v.id,
    url: `https://www.youtube.com/watch?v=${v.id}`,
    title: v.snippet?.title ?? '',
    description: v.snippet?.description ?? '',
    tags: v.snippet?.tags ?? [],
    channelId: v.snippet?.channelId ?? null,
    channelTitle: v.snippet?.channelTitle ?? 'YouTube',
    published: v.snippet?.publishedAt ?? null,
    live: v.snippet?.liveBroadcastContent ?? 'none', // 'live' | 'upcoming' | 'none'
    seconds: isoSeconds(v.contentDetails?.duration),
  }));
}
