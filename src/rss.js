// Turns RSS 2.0 and Atom (YouTube) feeds into one simple item shape:
// { title, url, published, summary, source, image, sports, videoId, chapters }
import { XMLParser } from 'fast-xml-parser';
import { cleanText, stripHtml, toIso } from './util.js';

const ALWAYS_ARRAY = new Set(['item', 'entry', 'link', 'media:thumbnail', 'media:content', 'category']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ALWAYS_ARRAY.has(name),
});

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function text(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === 'object') return String(v['#text'] ?? '');
  return String(v);
}

function firstMediaUrl(node) {
  for (const key of ['media:thumbnail', 'media:content']) {
    for (const m of arr(node?.[key])) {
      const url = m?.['@_url'];
      if (url && (key === 'media:thumbnail' || /image/.test(m['@_medium'] ?? m['@_type'] ?? 'image'))) return url;
    }
  }
  const enc = arr(node?.enclosure).find((e) => /^image\//.test(e?.['@_type'] ?? ''));
  return enc?.['@_url'] ?? null;
}

export function parseFeed(xml) {
  const doc = parser.parse(xml);

  if (doc?.rss) {
    const channel = doc.rss.channel ?? {};
    return arr(channel.item).map((it) => {
      const links = arr(it.link).map(text).filter(Boolean);
      const guid = text(it.guid);
      return {
        title: cleanText(text(it.title)),
        url: links[0] || (/^https?:/.test(guid) ? guid : ''),
        published: toIso(text(it.pubDate) || text(it['dc:date'])),
        summary: cleanText(text(it.description)),
        source: cleanText(text(it.source)) || null,
        image: firstMediaUrl(it),
        sports: cleanText(text(it.sports)) || null, // AuburnTigers.com tags each story
        videoId: null,
      };
    });
  }

  if (doc?.feed) {
    return arr(doc.feed.entry).map((e) => {
      const links = arr(e.link);
      const alt = links.find((l) => (l?.['@_rel'] ?? 'alternate') === 'alternate') ?? links[0];
      const group = e['media:group'] ?? {};
      return {
        title: cleanText(text(e.title)),
        url: alt?.['@_href'] ?? '',
        published: toIso(text(e.published) || text(e.updated)),
        summary: cleanText(text(group['media:description']) || text(e.summary)),
        source: cleanText(text(e.author?.name)) || null,
        image: firstMediaUrl(group) ?? firstMediaUrl(e),
        sports: null,
        videoId: text(e['yt:videoId']) || null,
        chapters: parseChapters(stripHtml(text(group['media:description']))),
      };
    });
  }

  throw new Error('Not an RSS or Atom feed');
}

// Chapter lines in a YouTube description: "(37:15) Most Disappointing Teams",
// "1:02:30 - Auburn's QB plan" -> [{ seconds, title }].
export function parseChapters(desc) {
  const out = [];
  for (const line of String(desc ?? '').split(/\r?\n/)) {
    const m = /^\s*\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?\s*[-–—:|]?\s*(\S.*?)\s*$/.exec(line);
    if (!m) continue;
    const seconds = m[1].split(':').reduce((t, n) => t * 60 + Number(n), 0);
    out.push({ seconds, title: m[2] });
  }
  return out;
}
