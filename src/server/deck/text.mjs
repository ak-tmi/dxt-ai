// Text measuring and number formats for report decks.
import { ARIAL, ARIAL_BOLD } from './arial.mjs';

// Width of a string in inches at a point size. Characters outside the table use a safe estimate by script.
export function textWidth(s, size, bold = false) {
  const w = bold ? ARIAL_BOLD : ARIAL;
  let n = 0;
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c >= 32 && c < 384) n += w[c - 32];
    else if (/\p{M}/u.test(ch)) n += 0; // Thai vowel and tone marks sit above or below the letter
    else if (c >= 0x0E00 && c <= 0x0E7F) n += 620;
    else if ('’‘'.includes(ch)) n += bold ? 278 : 222;
    else if ('“”'.includes(ch)) n += bold ? 500 : 333;
    else if (ch === '–' || ch === '−') n += 584;
    else n += 1000;
  }
  return (n / 1000) * (size / 72);
}

// Lines a paragraph takes in a given width. Breaks at spaces and hyphens; a word too long for the line is cut.
export function wrapLines(text, size, width, bold = false) {
  let lines = 0;
  width *= 0.975; // browsers and slide programs set type a touch wider than the font table
  for (const para of String(text).split('\n')) {
    const words = para.split(/(?<=[\s\-–/])/);
    let cur = 0; lines++;
    for (const w of words) {
      const full = textWidth(w, size, bold), bare = textWidth(w.trimEnd(), size, bold);
      if (cur && cur + bare > width) { lines++; cur = 0; }
      if (bare > width) { lines += Math.ceil(bare / width) - 1; cur = bare % width; } else cur += full;
    }
  }
  return lines;
}
// Height in inches of a list of paragraphs [{ text, size, bold, after }]; line spacing as in the slide files.
export const LINE = 1.2;
export function textHeight(paras, width, line = LINE) {
  return paras.reduce((h, p, i) => h + wrapLines(p.text, p.size, width, p.bold) * (p.size / 72) * line + (i < paras.length - 1 ? (p.after || 0) / 72 : 0), 0);
}
// The largest size from a list at which the text fits the box; the last one when none does.
export function fitSize(text, sizes, width, height, bold = false) {
  for (const size of sizes) if (textHeight([{ text, size, bold }], width) <= height) return size;
  return sizes[sizes.length - 1];
}
// Cut at a word to fit a number of lines, with an ellipsis. Used for quoted posts only, never for figures.
export function clampLines(text, size, width, lines, bold = false) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (wrapLines(t, size, width, bold) <= lines) return t;
  const chars = [...t];
  let lo = 0, hi = chars.length;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (wrapLines(`${chars.slice(0, mid).join('')}…`, size, width, bold) <= lines) lo = mid; else hi = mid - 1; }
  const cut = chars.slice(0, lo).join('');
  const sp = cut.lastIndexOf(' ');
  return `${(sp > cut.length * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

// ---- numbers
export const int = (n) => Math.round(n).toLocaleString('en-US');
export const pc = (n, d = 0) => { if (n > 0 && n < 1 && d === 0) return n < 0.1 ? '<0.1%' : `${n.toFixed(1)}%`; return `${n.toFixed(d)}%`; };
export const signed = (n, d = 0) => { const v = Number(n.toFixed(d)); return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`; };
export const signedPc = (n, d = 0) => `${signed(n, d)}%`;
export const perPost = (n) => (n >= 100 ? int(n) : n >= 10 ? n.toFixed(0) : n > 0 && n < 0.05 ? '<0.1' : n.toFixed(1));
export const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e4 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '')}k` : int(n));
