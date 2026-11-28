// Readable paragraphs for long post text. The post's own blank lines start new paragraphs; single line breaks
// are kept (lists, hashtag lines). A long run of text with no breaks is split every two or three sentences.
// Sentence ends: . ! ? … (and 。！？ for Chinese/Japanese), not after common abbreviations or initials, and never
// inside numbers like 1.5 or Rp1.699 (no space follows the dot there).

const ABBR = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'no', 'rp', 'st', 'jl', 'jln', 'bpk', 'bp', 'ibu', 'vs', 'etc', 'eg', 'ie', 'inc', 'ltd', 'co', 'sdn', 'bhd', 'pt', 'tbk', 'kab', 'kec', 'dll', 'dsb', 'hlm', 'tel', 'tgl', 'ir', 'drs', 'h', 'hj']);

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
