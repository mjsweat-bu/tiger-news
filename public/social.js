// Social Media Posts: links out to r/WDE, Auburn's subreddit.
//
// These are plain links, not a feed. Reddit stopped serving its RSS feeds in
// November 2026, closed its API to new apps, and ends the rest of its public
// API in March 2027, so Tiger News can't show the posts itself. A link opens
// the post list in Safari, or in the Reddit app if it's installed.

export const SUBREDDIT = 'wde';
const BASE = `https://www.reddit.com/r/${SUBREDDIT}`;

const search = (q) => `${BASE}/search/?q=${encodeURIComponent(q)}&restrict_sr=1&sort=new`;

// The links for one sport's Social Media section, in the order shown.
export function socialLinks(sport) {
  const word = sport === 'basketball' ? 'basketball' : 'football';
  return [
    { title: 'Newest posts from Auburn fans', meta: 'r/WDE on Reddit', url: `${BASE}/new/` },
    { title: 'Most popular posts today', meta: 'r/WDE on Reddit', url: `${BASE}/top/?t=day` },
    { title: `Posts about Auburn ${word}`, meta: 'r/WDE on Reddit', url: search(word) },
    {
      title: 'Game day threads',
      meta: 'Fans talking during the game, on r/WDE',
      url: search(sport === 'basketball' ? '"game thread" basketball' : '"game thread"'),
    },
  ];
}
