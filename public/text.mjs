// Readable paragraphs for long post text. The post's own blank lines start new paragraphs; single line breaks
// are kept (lists, hashtag lines). A long run of text with no breaks is split every two or three sentences.
// Sentence ends: . ! ? … (and 。！？ for Chinese/Japanese), not after common abbreviations or initials, and never
// inside numbers like 1.5 or Rp1.699 (no space follows the dot there).

const ABBR = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'no', 'rp', 'st', 'jl', 'jln', 'bpk', 'bp', 'ibu', 'vs', 'etc', 'eg', 'ie', 'inc', 'ltd', 'co', 'sdn', 'bhd', 'pt', 'tbk', 'kab', 'kec', 'dll', 'dsb', 'hlm', 'tel', 'tgl', 'ir', 'drs', 'h', 'hj']);

// Dates are shown day first: 2026-12-11 becomes 11-12-2026. Data, addresses and the API keep the year-first form, so
// a date inside a link or a file name, or one with a time glued to it (…T09:00Z), is left alone.
export const dmy = (s) => String(s ?? '').replace(/(?<![\w/.=&?%-])(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\w/-]|\.\w)/g, '$3-$2-$1');

// The words of an AI summary: dates day first, and numbers as 2.345 and 44,8% however the AI wrote them. Years, links,
// quoted posts, and the number in a product or version name (FSD 14.2) are left alone.
const dots = (n) => n.replace(/\B(?=(\d{3})+$)/g, '.');
// 2026 is a year, unless it counts something ("of 2026 mentions"; but "December 2026 posts" is the month's).
const MONTHS = /\b(in|since|jan\w*|feb\w*|mar\w*|apr\w*|may|mei|june?|juni|july?|juli|aug\w*|agu\w*|sep\w*|o[ck]t\w*|nov\w*|de[cs]\w*) $/i;
const yearLike = (n, i, all) => /^(19|20)\d\d$/.test(n) && !(/^ (mentions|posts|articles|authors|comments)\b/.test(all.slice(i + 4, i + 16)) && !MONTHS.test(all.slice(Math.max(0, i - 14), i)));
const numbers = (s) => s
  .replace(/(?<![\d.,/#])(\d{1,3}(?:,\d{3})+)(?:\.(\d+))?(?![\d,]*\d)/g, (m, n, d) => n.replace(/,/g, '.') + (d ? `,${d}` : ''))
  .replace(/(?<![\p{L}\p{N}.,:/#@_-])\d{4,9}(?!\p{L}|[\p{L}\p{N}.,:/_-]*\d)/gu, (n, i, all) => (yearLike(n, i, all) || (all[i - 1] === '+' && n.length > 6) ? n : dots(n)))
  .replace(/(?<![\p{N}.,:/#])(\d+)\.(\d+)(?=\s?%|[kKMB]\b|\s(?:thousand|million|billion|trillion|juta|miliar|triliun|ribu|per ?cent|persen|percentage)\b)/gu, '$1,$2')
  .replace(/(?<![\p{L}\p{N}.,:/#])(?<!\p{Lu}[\p{L}\p{N}-]* )(\d+)\.(\d{1,2})(?!\d|\.\d|\s?[ap]m\b)/gu, '$1,$2');
export const summaryText = (s) => dmy(s).split(/(https?:\/\/\S+|“[^”]*”|"[^"\n]*"|\*\*"[^"]*"\*\*)/).map((x, i) => (i % 2 ? x : numbers(x))).join('');

export function splitSentences(s) {
  const out = [];
  let start = 0;
  const re = /([.!?…]+)(["'”’)\]]*)(\s+)(?=["'“‘(\[#@]?[\p{Lu}\p{N}\p{Lo}])|([。！？]+)/gu;
  let m;
  while ((m = re.exec(s))) {
    if (m[1]) {
      const before = s.slice(start, m.index).split(/\s+/).pop() || '';
      const word = before.replace(/[^\p{L}]/gu, '').toLowerCase();
      if (m[1] === '.' && (ABBR.has(word) || /^\p{L}$/u.test(before))) continue; // "Dr." or an initial
      const end = m.index + m[1].length + m[2].length;
      out.push(s.slice(start, end).trim());
      start = end + m[3].length;
    } else {
      const end = m.index + m[4].length;
      out.push(s.slice(start, end).trim());
      start = end;
    }
  }
  if (start < s.length) out.push(s.slice(start).trim());
  return out.filter(Boolean);
}

// Last resort for text with no recognisable sentence ends (Thai separates phrases with spaces, some posts have
// no punctuation at all): wrap at a space near every `size` characters, or hard-cut when there are no spaces.
function wrap(x, size = 400) {
  if (x.length <= size * 2) return [x];
  const out = [];
  let rest = x;
  while (rest.length > size * 1.5) {
    let cut = rest.lastIndexOf(' ', size + 80);
    if (cut < size * 0.5) cut = rest.indexOf(' ', size);
    if (cut < 0 || cut > size * 2) cut = size;
    out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// Group sentences into paragraphs of about `target` characters (never splitting a sentence unless it is huge).
function group(sentences, target) {
  const out = [];
  let cur = '';
  for (const x of sentences.flatMap((y) => wrap(y))) {
    if (cur && cur.length + x.length + 1 > target) { out.push(cur); cur = x; } else cur = cur ? `${cur} ${x}` : x;
  }
  if (cur) out.push(cur);
  return out;
}

// Display clean-up for scraped article text: drop lines of leaked page styling (".class{prop:value;}"), and
// rejoin sentence fragments split where a link was removed (a line that starts with a space, a lowercase
// letter or closing punctuation continues the line before it).
export function cleanText(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  // Linear-time checks only (no nested repetition): a selector-ish start, a "{", then "prop: value;" inside.
  const css = (l) => (l.length < 600 && /^\s*[@.#\w][^{]{0,200}\{/.test(l) && /\{[^{}]*:[^{}]*;/.test(l)) || /^\s*\}\s*$/.test(l);
  const out = [];
  for (const raw of lines) {
    if (css(raw)) continue;
    const prev = out.length ? out[out.length - 1] : null;
    const cont = prev !== null && prev.trim() !== '' && raw.trim() !== '' && (/^[ \t]/.test(raw) || /^[\p{Ll}),.;:!?%”’]/u.test(raw)) && !/[.!?…:。！？]["'”’)]*\s*$/.test(prev);
    if (cont) out[out.length - 1] = `${prev.replace(/\s+$/, '')} ${raw.trim()}`.replace(/\(\s+\)/g, '').replace(/ {2,}/g, ' ').replace(/\s+([),.;:!?])/g, '$1');
    else out.push(raw);
  }
  return out.join('\n');
}

export function toParagraphs(text, { max = 320, target = 260 } = {}) {
  const clean = cleanText(text).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];
  const out = [];
  for (const block of clean.split(/\n\s*\n+/)) {
    // Within a block, short lines stay together (line breaks kept); a long line becomes its own paragraphs.
    let keep = [];
    const flush = () => { if (keep.length) out.push(keep.join('\n')); keep = []; };
    for (const line of block.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      // A long run of short lines is broken up too, at a line break, about every 600 characters.
      if (t.length <= max) { if (keep.length && keep.join('\n').length + t.length > 600) flush(); keep.push(t); continue; }
      flush();
      out.push(...group(splitSentences(t), target));
    }
    flush();
  }
  return out;
}

// ---- post time and language, as shown on posts

// How long ago a post was published: "5 minutes ago", "3 hours ago", "2 days ago", then weeks, months and years.
// Whole units, rounded down. A time slightly in the future (a clock that is a little off) reads "just now"; one
// further ahead, or no valid time, gives '' so the caller shows the date instead.
export function timeAgo(at, now = Date.now()) {
  const t = typeof at === 'number' ? at : Date.parse(at);
  if (!Number.isFinite(t)) return '';
  const s = Math.floor((now - t) / 1000);
  if (s < -60) return '';
  if (s < 60) return 'just now';
  const min = Math.floor(s / 60), h = Math.floor(min / 60), d = Math.floor(h / 24);
  const say = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (min < 60) return say(min, 'minute');
  if (h < 24) return say(h, 'hour');
  if (d < 14) return say(d, 'day');
  if (d < 30) return say(Math.floor(d / 7), 'week');
  if (d < 365) return say(Math.floor(d / 30), 'month');
  return say(Math.floor(d / 365), 'year');
}

// Codes that mean "no language": undetermined, no words, and the private codes X uses for posts that hold only
// media, mentions, hashtags or a few characters (qme, qam, qht, qst…).
const NO_LANG = new Set(['und', 'zxx', 'mul', 'mis', 'none', 'null', 'unknown']);
// Lemon8 posts carry the edition they were read from, not a detected language; only editions with one main
// language are turned into a tag.
const LEMON8_EDITION = { th: 'th', id: 'id', vn: 'vi', jp: 'ja' };
let langNames = null;
// The language tag for a post: { code: 'ID', name: 'Indonesian', guess } or null when there is nothing to show.
export function langInfo(code, channelId) {
  let c = String(code ?? '').trim().toLowerCase().replace(/_/g, '-');
  const guess = Number(channelId) === 12;
  if (guess) c = LEMON8_EDITION[c] || '';
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/.test(c) || NO_LANG.has(c) || /^q[a-t][a-z]$/.test(c)) return null;
  try { c = Intl.getCanonicalLocales(c)[0].toLowerCase(); } catch { return null; }
  let name = '';
  try { langNames ||= new Intl.DisplayNames(['en'], { type: 'language' }); name = langNames.of(c) || ''; } catch { /* code only */ }
  if (name.toLowerCase() === c) name = '';
  return { code: c.split('-')[0].toUpperCase(), name, guess };
}
