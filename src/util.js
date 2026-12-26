// Small helpers shared by the feed, ESPN and alert code.
// Only standard web APIs are used (fetch, AbortController) so this runs in
// Node 20+ and in edge/serverless runtimes alike.

export const USER_AGENT = 'Mozilla/5.0 (compatible; TigerNews/0.1; personal large-print news reader)';

export async function fetchText(url, { fetchImpl = fetch, timeoutMs = 15000, headers = {} } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, ...headers },
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson(url, opts) {
  return JSON.parse(await fetchText(url, opts));
}

// Short stable id for a URL, used in links like #/story/<id>. FNV-1a, 2 rounds.
export function hashId(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x0100019d) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', eacute: 'é', rsaquo: '›', lsaquo: '‹',
};

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export function stripHtml(html) {
  return decodeEntities(
    String(html ?? '')
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n[\s]*/g, '\n')
    .trim();
}

export function cleanText(s) {
  return stripHtml(s).replace(/\s+/g, ' ').trim();
}

const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'and', 'with', 'at', 'is', 'as', 'by', 'from', 'vs']);

export function titleTokens(title) {
  return new Set(
    String(title)
      .toLowerCase()
      .replace(/[’']/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((w) => w && !STOP.has(w)),
  );
}

// Jaccard similarity of two headlines' word sets (0..1).
export function titleSimilarity(a, b) {
  const A = a instanceof Set ? a : titleTokens(a);
  const B = b instanceof Set ? b : titleTokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

const NAME_SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

// Words of a name or headline without accents or punctuation: "Rubštavičius" -> "rubstavicius".
const plainWords = (s) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f.'’]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// "Jason Gardner Jr." -> { first: 'jason', last: 'gardner' }
export function nameKey(name) {
  const words = plainWords(name).filter((w, i) => i === 0 || !NAME_SUFFIX.has(w));
  return { first: words[0] ?? '', last: words.length > 1 ? words[words.length - 1] : '' };
}

// Does a headline name this player? First name, then last name within a couple of
// words, so 'Jason "Dink" Gardner Jr.' counts as Jason Gardner.
export function mentionsName(text, name) {
  const { first, last } = nameKey(name);
  if (!first || !last) return false;
  const words = plainWords(text);
  return words.some((w, i) => w === first && words.slice(i + 1, i + 4).includes(last));
}

export function toIso(dateLike) {
  if (!dateLike) return null;
  const d = new Date(dateLike);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const DAY_MS = 24 * 60 * 60 * 1000;
