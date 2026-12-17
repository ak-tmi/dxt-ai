// Draws report pages in an uploaded template. The pages are laid out once, in kit.mjs; here they move into the room the
// template leaves free, take its colours and fonts, and get its artwork behind them. The result is the same plain
// description of elements, so the app, the PDF and both slide files still show one and the same page.
import { textHeight, fitSize } from './text.mjs';
import { NEUTRALS, TINTS, contrast, luminance, mix, makeTheme } from './theme.mjs';

const W = 13.333, H = 7.5, M = 0.6;
const r3 = (n) => Math.round(n * 1000) / 1000, clamp = (n, a, b) => Math.min(b, Math.max(a, n));
// How wide a font sets the same words next to Arial, measured in a browser (regular, bold). Text is set that much smaller,
// so every line breaks where it was measured. Fonts marked in GOOGLE can be shown in the app wherever it is opened.
const WIDE = { Montserrat: 1.11, Poppins: 1.1, Inter: 1.06, 'Open Sans': 1.04, 'Work Sans': 1.09, 'Plus Jakarta Sans': 1.04, Raleway: 1.03, 'DM Sans': 1.02, Manrope: 1.01, Sora: 1.11, Rubik: 1.03, Mulish: 1.03, 'Noto Sans': 1.05, 'Noto Sans Thai': 1.05, Prompt: 1.1, Merriweather: 1.07, Lora: 1.03, Quicksand: 1.02, 'Space Grotesk': 1.07, 'Public Sans': 1.03, 'Be Vietnam Pro': 1.08, Lexend: 1.08, 'Albert Sans': 1.03, 'Arial Black': 1.22, 'Avenir Next': 1.02, 'Courier New': 1.26, Futura: 1.14, Georgia: 1.07, 'Gill Sans': 1.06, Tahoma: 1.05, Verdana: 1.18 };
const GOOGLE = new Set(['Montserrat', 'Poppins', 'Inter', 'Open Sans', 'Work Sans', 'Plus Jakarta Sans', 'Raleway', 'DM Sans', 'Manrope', 'Sora', 'Rubik', 'Mulish', 'Noto Sans', 'Noto Sans Thai', 'Prompt', 'Merriweather', 'Lora', 'Quicksand', 'Space Grotesk', 'Public Sans', 'Be Vietnam Pro', 'Lexend', 'Albert Sans', 'Roboto', 'Lato', 'Nunito', 'Nunito Sans', 'Source Sans 3', 'Figtree', 'Outfit', 'Urbanist', 'Barlow', 'Karla', 'Sarabun', 'Kanit', 'PT Sans', 'Oswald', 'Playfair Display', 'Ubuntu', 'Archivo', 'IBM Plex Sans', 'Roboto Condensed', 'Fira Sans', 'Cabin', 'Titillium Web', 'Red Hat Display', 'Hind', 'Heebo', 'Exo 2', 'Josefin Sans']);
const NARROW = new Set([...GOOGLE, 'Arial', 'Helvetica', 'Helvetica Neue', 'Calibri', 'Calibri Light', 'Cambria', 'Arial Narrow', 'Times New Roman', 'Trebuchet MS', 'Garamond', 'Palatino', 'Palatino Linotype', 'Segoe UI', 'Aptos', 'Aptos Display', 'Avenir', 'Impact', 'Candara', 'Corbel']);
const fontScale = (f) => 1 / (WIDE[f] || (NARROW.has(f) ? 1 : 1.12));

// ---- colours that can be read on the template's page
function readableOn(hex, grounds, min, towards) { let c = hex; for (let i = 0; i < 40 && grounds.some((g) => contrast(c, g) < min); i++) c = mix(c, towards, 0.07); return c; }
export function palette(ground, { primary, ink } = {}) {
  const dark = contrast('FFFFFF', ground) > contrast('16181D', ground), far = dark ? 'FFFFFF' : '000000', plain = !dark && luminance(ground) > 0.955;
  const text = ink && contrast(ink, ground) >= 7 ? ink : dark ? 'FFFFFF' : NEUTRALS.ink;
  const n = plain ? { ...NEUTRALS, ink: text } : { ink: text, muted: readableOn(mix(text, ground, 0.32), [ground], 5, text), soft: mix(ground, text, dark ? 0.09 : 0.05), line: mix(ground, text, 0.2), grey: mix(ground, text, 0.36), neutral: mix(ground, text, 0.22) };
  const main = readableOn(primary, [ground, n.soft], 4.5, far), pos = readableOn(NEUTRALS.pos, [ground], 4.5, far), neg = readableOn(NEUTRALS.neg, [ground], 4.5, far);
  return { dark, ...n, bg: ground, primary: main, pos, neg, white: dark ? '14171D' : 'FFFFFF' };
}
const DEFAULT = '1F4E79';
// color: one the client picked for this template or this report; it wins over the one read from the file.
// A main colour that cannot be seen on the template's page gives way to the next one of the file that can.
const vivid = (c) => { const v = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) > 60; };
export const mainColor = (look) => { const g = look.page.ground, p = look.primary || DEFAULT; return contrast(p, g) >= 3 ? p : (look.colors || []).find((c) => vivid(c) && contrast(c, g) >= 3) || p; };
export function lookTheme({ name, look, color = null }) {
  const primary = color || mainColor(look), p = palette(look.page.ground, { primary, ink: look.page.ink }), { dark, ...colors } = p;
  const base = makeTheme({ name, color: colors.primary }).colors;
  for (const [k, mod] of Object.entries(TINTS)) colors[k] = dark ? mix(p.bg, p.primary, { p1: 0.16, p2: 0.3, p3: 0.46 }[k] ?? mod / 100) : base[k];
  return { name, font: look.font, head: look.head, colors, dark, look: true, web: [...new Set([look.font, look.head])].filter((f) => GOOGLE.has(f)) };
}

// ---- the room a template leaves on a content page
const full = (e) => e.w > W * 0.85 && e.h > H * 0.85;
const right = (e) => e.x + e.w, below = (e) => e.y + e.h;
const opaque = (e) => e.t === 'deco' && e.fill && (e.fill.a ?? 1) > 0.5;
const holds = (e, x, y) => e.x <= x && right(e) >= x && e.y <= y && below(e) >= y;
const tone = (f) => (f?.color ? f.color : f?.grad ? f.grad.stops.reduce((a, s, i) => (i ? mix(a, s.color, 1 / (i + 1)) : s.color), null) : null);
// Is this place really on the shape? Frames, brackets and arrows leave much of their box empty.
function inPath(d, x, y) {
  let inside = false, first = null, cur = null; const edge = (a, b) => { if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside; };
  for (const [c, ...n] of d) {
    if (c === 'M') { if (cur) edge(cur, first); cur = first = n; } else if (c === 'L') { edge(cur, n); cur = n; } else if (c === 'Z') { if (cur) edge(cur, first); cur = first; }
    else if (c === 'C') { const p = cur, at = (t, i) => (1 - t) ** 3 * p[i] + 3 * (1 - t) ** 2 * t * n[i] + 3 * (1 - t) * t * t * n[i + 2] + t ** 3 * n[i + 4]; for (let k = 1; k <= 6; k++) { const q = [at(k / 6, 0), at(k / 6, 1)]; edge(cur, q); cur = q; } }
  }
  if (cur && cur !== first) edge(cur, first); return inside;
}
export function covers(e, x, y) {
  if (!holds(e, x, y)) return false; const u = (x - e.x) / (e.w || 1), v = (y - e.y) / (e.h || 1);
  if (e.geom === 'ellipse') return (u - 0.5) ** 2 + (v - 0.5) ** 2 <= 0.25;
  return e.geom === 'path' && e.d ? inPath(e.d, e.flipH ? 1 - u : u, e.flipV ? 1 - v : v) : true;
}
// ---- the colours a page really has behind its words, on a grid of 32 × 18. Pictures are read in the browser after an
// upload, see-through parts included (see pictures); each cell is written as RRGGBBAA.
const GX = 32, GY = 18;
export const TONES = /^[0-9A-F]{4608}$/;
const big = (e) => full(e) || e.w * e.h > 6;
/** The pictures of a look whose colours matter: backgrounds and large artwork. */
export const fullPictures = (look) => [...new Set([look.page, look.cover].flatMap((p) => [p.bg?.asset, ...p.els.filter((e) => e.fill?.asset && big(e)).map((e) => e.fill.asset)]).filter(Boolean))];
function paintAt(f, u, v, tones) { // colour and opacity of a fill at a place of its shape, 0 to 1 each way
  if (f.color) return [f.color, f.a ?? 1];
  if (f.grad) {
    const { angle, radial, stops } = f.grad, r = (angle * Math.PI) / 180, p = radial ? Math.min(1, Math.hypot(u - 0.5, v - 0.5) / 0.7071) : clamp(0.5 + ((u - 0.5) * Math.cos(r) + (v - 0.5) * Math.sin(r)) / (Math.abs(Math.cos(r)) + Math.abs(Math.sin(r))), 0, 1);
    const i = stops.findIndex((q) => q.at >= p), n = i < 0 ? stops.at(-1) : stops[i], o = i > 0 ? stops[i - 1] : n, t = n.at > o.at ? (p - o.at) / (n.at - o.at) : 1; return [mix(o.color, n.color, t), (o.a ?? 1) * (1 - t) + (n.a ?? 1) * t];
  }
  const px = tones[f.asset]; if (px?.length !== 4608) return null; const q = f.crop || {}, at = (k, a = 0, b = 0, n) => clamp(Math.floor((a + k * (1 - a - b)) * n), 0, n - 1), k = (at(v, q.t, q.b, GY) * GX + at(u, q.l, q.r, GX)) * 8;
  return [px.slice(k, k + 6), (f.a ?? 1) * (parseInt(px.slice(k + 6, k + 8), 16) / 255)];
}
// The colour of every cell of a page with its artwork on it, or null when a large picture on it was never read.
export function gridOf(page, tones = {}) {
  let cells = Array(GX * GY).fill('FFFFFF'), ok = true;
  const paintOn = (f, e) => { cells = cells.map((c, i) => { const x = (i % GX + 0.5) * (W / GX), y = (Math.floor(i / GX) + 0.5) * (H / GY); if (e && !covers(e, x, y)) return c; const q = paintAt(f, e ? (x - e.x) / e.w : x / W, e ? (y - e.y) / e.h : y / H, tones); if (!q) { ok = false; return c; } return mix(c, q[0], q[1]); }); };
  if (page.bg) paintOn(page.bg, null);
  for (const e of page.els) if (e.t === 'deco' && e.fill && e.geom !== 'line' && (!e.fill.asset || big(e))) paintOn(e.fill, e);
  return ok ? cells : null;
}
export const under = (cells, r, m = 0.2) => cells.filter((_, i) => { const x = (i % GX + 0.5) * (W / GX), y = (Math.floor(i / GX) + 0.5) * (H / GY); return x > r.x - m && x < r.x + r.w + m && y > r.y - m && y < r.y + r.h + m; });
const median = (cells) => [...cells].sort((a, b) => luminance(a) - luminance(b))[Math.floor(cells.length / 2)];
const gap = (a, b) => Math.max(...[0, 2, 4].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))));
// How well a colour reads on nearly all of a patch: the worst tenth is left out.
export const reads = (color, cells) => (cells.length ? cells.map((c) => contrast(color, c)).sort((a, b) => a - b)[Math.floor(cells.length / 10)] : 21);
// Artwork too faint to keep clear of: a glow, a tint, a picture that is almost all see-through.
function faint(e, ground, tones = {}) {
  const f = e.fill; if (!f || e.line) return false; let n = 0, sum = 0;
  for (let v = 0.06; v < 1; v += 0.11) for (let u = 0.06; u < 1; u += 0.11) { const q = paintAt(f, u, v, tones); if (!q) return false; n++; sum += gap(ground, mix(ground, q[0], q[1])); }
  return sum / n < (f.color ? 9 : 24);
}
const inkOn = (ground, ink) => (ink && contrast(ink, ground) >= 7 ? ink : contrast('FFFFFF', ground) > contrast('16181D', ground) ? 'FFFFFF' : NEUTRALS.ink);
/** Corrects what the file reader had to guess: what the words of a page stand on, and which colour can be read there. */
export function withTones(look, tones) {
  const l = { ...look, tones }, cells = gridOf(l.page, tones); if (!cells) return l;
  const spot = under(cells, { x: 1.2, y: 2.1, w: W - 2.4, h: 4.2 }), marks = [];
  let ground = l.page.pictured ? median(under(cells, { x: 1.5, y: 2, w: W - 3, h: 3.5 })) : l.page.ground, ink = l.page.ink;
  if (reads(inkOn(ground, ink), spot) < 4) ground = median(spot);
  if (l.page.pictured) {
    const row = (y) => cells.slice(y * GX, (y + 1) * GX), apart = (c) => gap(c, ground) > 40, cw = W / GX, ch = H / GY, mark = (x, y, w, h) => marks.push({ t: 'mark', x: r3(x), y: r3(y), w: r3(w), h: r3(h) });
    // Only what has an edge is a bar or a corner piece; a background that slowly grows darker is neither.
    const step = (a, b) => row(a).reduce((n, c, x) => n + gap(c, row(b)[x]), 0) / GX > 24, bar = (y) => row(y).filter(apart).length > GX / 2;
    let top = 0, low = GY; while (top < 4 && bar(top)) top++; while (low > GY - 4 && bar(low - 1)) low--;
    if (top && !step(top - 1, top)) top = 0; if (low < GY && !step(low, low - 1)) low = GY;
    if (top) mark(0, 0, W, top * ch); if (low < GY) mark(0, low * ch, W, H - low * ch);
    for (const [a, b] of [[0, GX / 2], [GX / 2, GX]]) for (const [y0, y1] of [[top, 4], [GY - 2, low]]) {
      let x0 = GX, x1 = -1, u = GY, v = -1, n = 0, sum = 0;
      for (let y = y0; y < y1; y++) for (let x = a; x < b; x++) { const c = cells[y * GX + x]; if (!apart(c)) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); u = Math.min(u, y); v = Math.max(v, y); for (const [p, q] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { const d = p >= 0 && p < GX && q >= 0 && q < GY && cells[q * GX + p]; if (d && !apart(d)) { n++; sum += gap(c, d); } } }
      if (x1 >= 0 && x1 - x0 < 9 && n && sum / n > 24) mark(x0 * cw, u * ch, (x1 - x0 + 1) * cw, (v - u + 1) * ch);
    }
  }
  let page = { ...l.page, ground, ink: ink && contrast(ink, ground) >= 7 ? ink : null, marks, headInk: null, footInk: null, veil: null };
  const o = room(page, tones), at = inkOn(ground, page.ink), head = { x: o.left, y: o.top, w: Math.min(9, o.right - o.left), h: 1.1 }, hs = under(cells, head), t = l.page.title?.color;
  const headInk = o.bar ? null : [at, t, 'FFFFFF', '16181D'].find((c) => c && reads(c, hs) >= 4.5) || [at, 'FFFFFF', '16181D'].find((c) => reads(c, hs) >= 3.8);
  if (reads(at, spot) < 4 || (!o.bar && !headInk)) {
    // No colour can be read all over this page: a plain, slightly see-through sheet goes under the words.
    const back = t && luminance(t) > 0.5 ? '14171D' : luminance(median(spot)) < 0.1 ? '14171D' : 'FFFFFF'; page = { ...page, ground: back, ink: null, veil: { color: back, a: 0.88 } };
  } else {
    if (headInk && headInk !== at) page.headInk = headInk;
    const fs = under(cells, { x: o.foot.x, y: o.foot.y, w: Math.min(4, o.foot.w), h: 0.2 }, 0.1), best = ['FFFFFF', '16181D'].sort((a, b) => reads(b, fs) - reads(a, fs))[0]; if (reads(mix(at, ground, 0.32), fs) < 3.5 && reads(best, fs) > reads(mix(at, ground, 0.32), fs)) page.footInk = best;
  }
  return { ...l, page };
}

export function room(page, tones = {}) {
  const unseen = (e) => e.t === 'deco' && !e.line && ((tone(e.fill) && !page.pictured && contrast(tone(e.fill), page.ground) < 1.04) || (!full(e) && faint(e, page.ground, tones))); // white on white, or a glow
  const t = page.title, els = page.els.filter((e) => !(e.t === 'deco' && e.h < 0.07 && e.w > W * 0.35 && e.y > 0.6 && e.y < 2.3)); // a rule under the old title would cut through ours
  const o = { els, top: 0.45, left: M, right: W - M, bottom: 6.73, titleTo: 11.1, foot: { x: M, y: 7 }, bar: null, smallPicture: false };
  const bar = t && els.find((e) => opaque(e) && !full(e) && e.w > W * 0.6 && e.y < 0.9 && below(e) < 2.4 && e.h > 0.55 && !unseen(e) && covers(e, t.x + Math.min(t.w, 3) / 2, t.y + t.h / 2));
  const things = [...els, ...(page.marks || [])];
  for (const e of things) {
    if (full(e) || unseen(e)) continue;
    const a = { x: Math.max(0, e.x), y: Math.max(0, e.y), w: Math.min(W, right(e)) - Math.max(0, e.x), h: Math.min(H, below(e)) - Math.max(0, e.y) }, cx = a.x + a.w / 2, cy = a.y + a.h / 2;
    if (e.fill?.asset && a.w * a.h < 5) o.smallPicture = true;
    if (e === bar) { o.top = Math.max(o.top, below(a) + 0.2); continue; }
    if (bar && below(a) <= below(bar) + 0.05) continue; // inside the title bar
    if (a.w >= W * 0.5 && cy < H * 0.35) o.top = Math.max(o.top, Math.min(2.2, below(a) + 0.18));
    else if (a.w >= W * 0.5 && cy > H * 0.65) o.bottom = Math.min(o.bottom, Math.max(5.6, a.y - 0.12));
    else if (a.h >= H * 0.5 && cx < W * 0.3) o.left = Math.max(o.left, Math.min(e.fill ? 4.3 : 3.4, right(a) + 0.3));
    else if (a.h >= H * 0.5 && cx > W * 0.7) o.right = Math.min(o.right, Math.max(W - 3.2, a.x - 0.3));
    else if (below(a) <= 1.85) { if (a.x >= W * 0.6) o.titleTo = Math.min(o.titleTo, a.x - 0.2); else o.top = Math.max(o.top, below(a) + 0.14); }
    else if (a.y >= 6.2) o.bottom = Math.min(o.bottom, Math.max(5.9, a.y - 0.1));
    else if (right(a) <= 1.3) o.left = Math.max(o.left, right(a) + 0.2); else if (a.x >= W - 1.3) o.right = Math.min(o.right, a.x - 0.2);
  }
  // A background picture cannot be read; where the template put its title and text tells what is free.
  if (page.pictured && t && !bar) { o.top = Math.max(o.top, Math.min(1.4, t.y)); if (t.x > o.left && t.x < 3.4) o.left = t.x; }
  if (page.pictured && page.body) { const b = page.body; if (below(b) > 5.4) o.bottom = Math.min(o.bottom, below(b)); if (right(b) > W - 3.2) o.right = Math.min(o.right, Math.max(right(b), W - 3.2)); }
  // The footer line: in its usual place when that is free, else just above what stands there.
  // Artwork that runs up the side of the page is not something to stand above: the margins keep clear of it.
  const low = things.filter((e) => !full(e) && e.h < H * 0.5 && below(e) > 6.75 && e.y < 7.3), hit = (x, y, w) => low.filter((e) => e.x < x + w && right(e) > x && e.y < y + 0.24 && below(e) > y - 0.02);
  o.foot = { x: o.left, y: 7, w: 8, numRight: o.right };
  const l = hit(o.left, 7, 6.2), n = hit(o.right - 0.6, 7, 0.6);
  if (l.length || n.length) { const beside = l.length === 1 && l[0].w < 3 && right(l[0]) < 5 ? r3(right(l[0]) + 0.25) : null; if (beside && !n.length) Object.assign(o.foot, { x: beside, w: 6.5 }); else if (!l.length && Math.min(...n.map((e) => e.x)) > o.left + 6) { o.foot.numRight = r3(Math.min(...n.map((e) => e.x)) - 0.2); o.foot.w = Math.min(8, o.foot.numRight - 0.8 - o.left); } else { o.foot.y = r3(Math.max(6.2, Math.min(...[...l, ...n].map((e) => e.y)) - 0.28)); } }
  o.bottom = Math.min(o.bottom, o.foot.y - 0.1);
  if (bar) {
    const inBar = els.filter((e) => e !== bar && e.y < below(bar) && e.w < W * 0.4 && e.fill?.asset), x = Math.max(0.3, inBar.filter((e) => right(e) < W / 2 && right(e) < t.x + 2).reduce((m, e) => Math.max(m, right(e) + 0.2), t.x)), to = inBar.filter((e) => e.x > W / 2).reduce((m, e) => Math.min(m, e.x - 0.2), W - 0.4);
    const g = tone(bar.fill), color = t.color && (!g || contrast(t.color, g) >= 3) ? t.color : g && contrast('FFFFFF', g) < 3.5 ? '16181D' : 'FFFFFF';
    // Down to where the bar is whole: a tab or a wave under it holds no words.
    let end = below(bar); const solid = (y) => [0.02, 0.25, 0.5, 0.75, 0.98].every((u) => covers(bar, x + u * Math.min(to - x, right(bar) - x), y)); while (end > bar.y + 0.6 && !solid(end - 0.02)) end -= 0.05;
    o.bar = { x: r3(x), w: r3(to - x), y: r3(Math.max(0.06, bar.y + 0.06)), h: r3(end - Math.max(0.06, bar.y + 0.06) - 0.06), color };
  }
  return o;
}

// ---- moving elements: sx and sy stretch places, f sizes type
function move(e, m) {
  const { sx, sy, f, dx, dy } = m, n = { ...e, x: r3(dx + e.x * sx), y: r3(dy + e.y * sy), w: r3(e.w * sx) }; if (e.h !== undefined) n.h = r3(e.h * sy);
  const size = (s) => Math.round(s * f * 10) / 10, cell = (c) => (typeof c === 'string' || !c.pad ? c : { ...c, pad: r3(c.pad * sx) });
  if (e.paras) n.paras = e.paras.map((p) => ({ ...p, size: size(p.size), ...(p.after ? { after: p.after * sy } : {}), ...(p.runs ? { runs: p.runs.map((r) => (r.size ? { ...r, size: size(r.size) } : r)) } : {}) }));
  if (e.t === 'table') Object.assign(n, { cols: e.cols.map((c) => r3(c * sx)), rowH: r3(e.rowH * sy), size: size(e.size), head: e.head.map(cell), rows: e.rows.map((r) => r.map(cell)) });
  if (e.t === 'chart') n.scale = { sx, sy, f };
  return n;
}
// Colour names turned into the colours of another page (the cover may stand on a ground of its own).
function recolor(e, p) {
  const c = (x) => (x && p[x] ? `#${p[x]}` : x), n = { ...e };
  if (typeof e.fill === 'string') n.fill = c(e.fill);
  if (e.paras) n.paras = e.paras.map((q) => ({ ...q, color: c(q.color), ...(q.runs ? { runs: q.runs.map((r) => (r.color ? { ...r, color: c(r.color) } : r)) } : {}) }));
  return n;
}

function coverPage(s, { look, theme, logo, color }) {
  const cells = gridOf(look.cover, look.tones), c = look.cover, kf = fontScale(theme.font), kh = fontScale(theme.head), t = c.title, named = (n) => s.els.find((e) => e.name === n);
  // The words stand on a panel of the cover when its own title did.
  const tx = t ? (t.align === 'center' ? t.x + t.w / 2 : t.align === 'right' ? right(t) - Math.min(t.w, 4) / 2 : t.x + Math.min(t.w, 4) / 2) : 0, ty = t ? t.y + t.h / 2 : 0, panel = t && c.els.filter((e) => opaque(e) && !full(e) && e.w > 3 && e.h > 2.5 && covers(e, tx, ty)).at(-1);
  const ground = (panel && tone(panel.fill)) || (panel ? (luminance(t.color) > 0.5 ? '1B1F27' : 'FFFFFF') : c.ground), seen = c.pictured || (panel && !tone(panel.fill));
  let p = palette(ground, { primary: color || look.primary || DEFAULT, ink: t?.color && (seen || contrast(t.color, ground) >= 4.5) ? t.color : null }), bare = t?.color && (seen || contrast(t.color, ground) >= 3) ? t.color : null; let ink = bare || p.ink; if (seen) Object.assign(p, { muted: p.ink, primary: p.ink });
  const small = c.els.some((e) => e.fill?.asset && e.w * e.h < 7), colours = (e) => recolor(e, p);
  if (!c.art || !t) {
    // A plain cover: our own arrangement, with the cover picture, in the template's colours.
    return { ...s, els: s.els.filter((e) => !(e.asset === 'logo' && small)).map((e) => { const head = e.name === 'Title', n = colours(move(e, { sx: 1, sy: 1, f: head ? kh : kf, dx: 0, dy: 0 })); if (head) n.paras = n.paras.map((q) => ({ ...q, color: `#${ink}` })); return n; }) };
  }
  const title = named('Title'), verdict = named('Verdict'), rest = s.els.filter((e) => e.t === 'text' && e !== title && e !== verdict && e.y > 6), label = rest[0]?.paras[0].text || '', before = rest[1]?.paras[0].text || '';
  const inside = panel ? { x: Math.max(0.4, panel.x + 0.35), to: Math.min(W - 0.4, right(panel) - 0.35) } : { x: 0.5, to: W - 0.5 };
  const readable = (r) => { const spot = under(cells, r); return Math.max(reads('FFFFFF', spot), reads('16181D', spot)) >= 4.5; };
  // A panel over a photo is kept narrow, so it hides as little of the photo as it can.
  const narrow = cells && c.pictured && !panel && !readable({ x: t.x, y: t.y, w: Math.min(t.w, 7.6), h: 2.6 });
  let w = clamp(t.w - 0.2, 4.2, narrow ? 4.9 : 7.6), x = t.align === 'center' ? t.x + t.w / 2 - w / 2 : t.align === 'right' ? right(t) - w : t.x + 0.1; w = Math.min(w, inside.to - inside.x); x = clamp(x, inside.x, inside.to - w);
  // Where the template's title begins, as far as it fits, and clear of pictures and of small artwork such as partner
  // logos. When the words stay in the way of something, they are tried smaller.
  const trim = (e) => e.t === 'deco' && (e.h < 0.13 || e.geom === 'line') && (e.w < 4 || e.h < 0.13); // strokes under the old title go where our words run over them
  const words = title.paras[0].text, says = verdict.paras[0].text, sizes = [44, 42, 38, 34, 30, 26, 22, 20];
  const things = c.els.filter((e) => !full(e) && e !== panel && !faint(e, c.ground, look.tones) && (opaque(e) || e.t === 'text') && !(holds(e, tx, ty) && e.w * e.h > (e.fill?.asset ? 30 : 4)) && !trim(e));
  const lay = (shrink) => {
    const k = clamp(w / 5.75, 0.8, 1.15) * shrink, ts = fitSize(words, sizes.map((z) => z * k).filter((z, n, l) => z <= Math.max(l.at(-1), t.size * 1.2)), w, 1.7 * k, true), th = textHeight([{ text: words, size: ts, bold: true }], w);
    const vs = fitSize(says, (shrink < 1 ? [16, 14, 13, 12] : [20, 18, 16, 14]), w, 1.15), vh = textHeight([{ text: says, size: vs }], w), gap = 0.3 * shrink, tall = th + 0.18 + vh + gap + 0.58;
    const lowest = panel && !full(panel) ? Math.min(6.95, below(panel) - 0.3) - tall : 6.95 - tall, want = clamp(t.anchor === 'bottom' ? below(t) - th : t.anchor === 'middle' ? t.y + (t.h - th) / 2 : t.y, 0.5, Math.max(0.5, lowest));
    const hits = (y) => things.reduce((n, e) => {
      const a = Math.max(x, e.x), b = Math.max(y, e.y), aw = Math.min(x + w, right(e)) - a, bh = Math.min(y + tall, below(e)) - b; if (aw <= 0 || bh <= 0) return n;
      if (e.geom !== 'path' && e.geom !== 'ellipse') return n + aw * bh; let on = 0; for (let i = 0; i < 100; i++) if (covers(e, a + ((i % 10 + 0.5) / 10) * aw, b + ((Math.floor(i / 10) + 0.5) / 10) * bh)) on++; return n + (aw * bh * on) / 100; // only where the shape really is
    }, 0);
    let y = want, best = hits(want); for (let d = 0.1; best > 0.01 && d < 4; d += 0.1) for (const q of [want - d, want + d]) if (q >= 0.4 && q <= 7.05 - tall && hits(q) < best) { best = hits(q); y = q; if (!best) break; }
    return { ts, th, vs, vh, gap, tall, y, hits, best };
  };
  const tries = []; for (const n of [1, 0.8, 0.62]) { tries.push(lay(n)); if (tries.at(-1).best <= 0.01) break; }
  const { ts, th, vs, vh, gap, tall, y, hits } = tries.sort((a, b) => a.best - b.best)[0];
  // On a picture: the colour that reads best where the words stand, or a plain panel behind them when none does.
  let behind = null;
  const beneath = cells ? under(cells, { x, y, w, h: tall }, 0.05) : [], clear = !beneath.length || (reads(p.ink, beneath) >= 4.5 && reads(ink, beneath) >= 3 && reads(p.muted, beneath) >= 3.5);
  if (cells ? !clear || (seen && !panel) : seen && !panel) {
    const spot = beneath, best = ['FFFFFF', '16181D'].map((q) => [spot.length ? reads(q, spot) : 0, q]).sort((a, b) => b[0] - a[0])[0];
    if (best[0] >= 4.5) { p = { ...p, ink: best[1], muted: best[1], primary: best[1] }; ink = bare && reads(bare, spot) >= 3 ? bare : best[1]; }
    else if (cells || !t.color) { const back = spot.length && (luminance(median(spot)) < 0.18 || (t.color && luminance(t.color) > 0.5 && luminance(median(spot)) < 0.5)) ? '14171D' : 'FFFFFF'; p = palette(back, { primary: color || look.primary || DEFAULT }); ink = bare && contrast(bare, back) >= 3 ? bare : p.ink; behind = { t: 'deco', geom: 'rect', r: 0, name: 'Panel', fill: { color: back, a: 0.9 }, x: r3(x - 0.3), y: r3(y - 0.25), w: r3(w + 0.6), h: r3(tall + 0.45) }; }
  }
  const text = (yy, h, txt, size, o = {}) => ({ t: 'text', x: r3(x), y: r3(yy), w: r3(w), h: r3(h), align: t.align, valign: 'top', ...o, paras: [{ text: txt, size: Math.round(size * (o.ph ? kh : kf) * 10) / 10, bold: Boolean(o.bold), color: `#${o.color || p.ink}` }] });
  const els = [...(behind ? [behind] : []), text(y, th + 0.05, words, ts, { name: 'Title', ph: 'title', bold: true, color: ink }), text(y + th + 0.18, vh + 0.05, verdict.paras[0].text, vs, { name: 'Verdict' }), text(y + th + vh + 0.18 + gap, 0.3, label, 14, { bold: true }), text(y + th + vh + 0.48 + gap, 0.28, before, 12, { color: p.muted })];
  const logoEl = s.els.find((e) => e.asset === 'logo');
  // The logo stands wholly on one colour, never across the edge of a panel.
  const spots = logoEl ? [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1]].map(([u, v]) => c.els.filter((e) => e.t === 'deco' && e.fill && covers(e, x + u * logoEl.w, 0.5 + v * logoEl.h)).length) : [];
  if (logo && logoEl && !small && !seen && !p.dark && y > 1.9 && spots.every((n) => n === spots[0]) && !hits(0.4)) els.unshift({ ...logoEl, x: r3(x), y: 0.5 });
  const over = (e) => { const m = e.w < 4 ? 0.1 : -0.02; return e.x < x + w && right(e) > x && e.y < y + tall + m && below(e) > y - m; };
  return { ...s, els, artwork: c.els.filter((e) => !(trim(e) && over(e))) };
}

/** The pages of a report in a template. Returns { slides, frame }: frame is what stands behind every page. */
export function applyLook(slides, { look, theme, logo = null, color = null }) {
  const o = room(look.page, look.tones), kf = fontScale(theme.font), kh = fontScale(theme.head), bar = o.bar, g = look.page.ground;
  // Our page: section name at 0.45, headline to 1.72, content to 6.73. In a title bar only the content has to fit.
  const from = bar ? 1.92 : 0.45, to = 6.73, top = bar ? o.top + 0.34 : o.top, sx = Math.min(1, (o.right - o.left) / (W - 2 * M)), sy = Math.min(1, (o.bottom - top) / (to - from)), f = Math.max(0.72, Math.min(sx, sy));
  const m = { sx, sy, f: f * kf, dx: o.left - M * sx, dy: top - from * sy }, showLogo = logo && !o.smallPicture && !bar && !look.page.pictured && !theme.dark && !look.page.headInk && !look.page.veil;
  const lh = 0.46 * f, lw = showLogo ? Math.min(1.5 * f, lh * (logo.w / logo.h)) : 0, headColor = bar || look.page.veil ? null : look.page.headInk || (look.page.title?.color && contrast(look.page.title.color, g) >= 4.5 && !look.page.pictured ? look.page.title.color : null);
  // Where no colour reads on a page as it is, a sheet lies between its background and the words.
  const sheet = look.page.veil && (() => { const x = Math.max(0.15, o.left - 0.35), y = Math.max(0.15, (bar ? o.top : top) - 0.25); return { t: 'deco', geom: 'rect', name: 'Sheet', fill: look.page.veil, x: r3(x), y: r3(y), w: r3(Math.min(W - 0.15, o.right + 0.35) - x), h: r3(Math.min(H - 0.1, o.foot.y + 0.36) - y) }; })();
  let coverEls = look.cover.els;
  const out = slides.map((s) => {
    if (s.layout === 'cover') { const { artwork, ...page } = coverPage(s, { look, theme, logo, color }); if (artwork) coverEls = artwork; return page; }
    const els = s.els.map((e) => {
      if (e.name === 'Title' && e.ph) {
        const words = e.paras[0].text, n = bar ? { ...e, x: bar.x, y: bar.y, w: bar.w, h: bar.h, valign: 'middle' } : { ...move(e, m), w: r3(Math.min(e.w * sx, (showLogo ? o.right - lw - 0.2 : o.titleTo) - o.left)) };
        const size = fitSize(words, bar ? [26, 24, 22, 20, 18, 16, 15, 14, 13, 12] : [28, 26, 24, 22, 20, 18, 16].map((z) => z * Math.max(0.85, f)), n.w, n.h, true);
        return { ...n, paras: [{ ...e.paras[0], size: Math.round(size * kh * 10) / 10, color: bar ? `#${bar.color}` : headColor ? `#${headColor}` : e.paras[0].color }] };
      }
      if (e.name === 'Section') return bar ? { ...e, x: r3(o.left), y: r3(o.top), w: 8, h: 0.26, paras: e.paras.map((p) => ({ ...p, size: Math.round(p.size * kf * 10) / 10 })) } : look.page.headInk ? { ...move(e, m), paras: move(e, m).paras.map((p) => ({ ...p, color: `#${look.page.headInk}` })) } : move(e, m);
      return move(e, m);
    });
    return { ...s, els };
  });
  return { slides: out, frame: {
    cover: { bg: look.cover.bg, els: coverEls },
    page: { bg: look.page.bg, els: [...o.els, ...(sheet ? [sheet] : [])], foot: { x: o.foot.x, y: o.foot.y, w: o.foot.w, size: Math.round(9 * kf * 10) / 10, ...(look.page.footInk ? { color: `#${look.page.footInk}` } : {}) }, num: { x: r3(o.foot.numRight - 0.8), y: o.foot.y, w: 0.8, size: Math.round(9 * kf * 10) / 10, ...(look.page.footInk ? { color: `#${look.page.footInk}` } : {}) }, logo: showLogo ? { x: r3(o.right - lw), y: r3(top), w: r3(lw), h: r3(lw / (logo.w / logo.h)) } : null, title: bar ? { x: bar.x, y: bar.y, w: bar.w, h: bar.h, size: 22, color: `#${bar.color}` } : { x: r3(o.left), y: r3(top + 0.29 * sy), w: r3(10.5 * sx), h: r3(0.98 * sy), size: Math.round(28 * Math.max(0.85, f) * kh), color: headColor ? `#${headColor}` : 'ink' } } } };
}
// The frame of reports without a template, so every page is drawn the same way.
export function plainFrame(logo) {
  const lh = 0.46, lw = logo ? Math.min(1.5, lh * (logo.w / logo.h)) : 0;
  return { cover: { bg: null, els: [] }, page: { bg: null, els: [], foot: { x: 0.6, y: 7, w: 9, size: 9 }, num: { x: 11.733, y: 7, w: 1, size: 9 }, logo: logo ? { x: 12.733 - lw, y: 0.45, w: lw, h: lw / (logo.w / logo.h) } : null, title: { x: 0.6, y: 0.74, w: 10.5, h: 0.98, size: 28, color: 'ink' } } };
}
// Pictures of a template are kept with each report under names of their own, so several templates can be tried.
export function bindLook(id, look, assets) {
  const key = (a) => `tpl-${id}-${a}`, text = JSON.stringify(look).replace(/"asset":"(a\d+)"/g, (_, a) => `"asset":"${key(a)}"`);
  const out = JSON.parse(text); if (look.tones) out.tones = Object.fromEntries(Object.entries(look.tones).map(([k, v]) => [key(k), v]));
  return { look: out, assets: Object.fromEntries(Object.entries(assets).map(([k, a]) => [key(k), a])) };
}
