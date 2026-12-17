// The page kit of client reports: widescreen pages (13.33 × 7.5 in) described as plain elements (text, rect, image,
// table, chart). The same description becomes the page in the app, the PDF and both slide files, so they cannot
// drift apart. Colours are names from the brand theme (see theme.mjs). Every report type lays out its pages with this.
import { textWidth, textHeight, wrapLines, fitSize, clampLines, int, pc, signed } from './text.mjs';
import { shortDate } from './facts.mjs';

export const W = 13.333, H = 7.5, M = 0.6, CW = W - 2 * M;
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const weekday = (d) => WD[new Date(`${d}T12:00:00Z`).getUTCDay()];
export const num = (t, o = {}) => ({ text: t, align: 'right', ...o });
export const dayNamer = (days) => (d) => (days.length <= 10 ? `${weekday(d)} ${Number(d.slice(8))}` : String(Number(d.slice(8))));
export const up = (n, goodUp = true, calm = false) => ({ text: `${n > 0.49 ? '▲' : n < -0.49 ? '▼' : '='} ${pc(Math.abs(n))}`, bold: true, color: calm || Math.abs(n) < 0.5 ? 'ink' : (n > 0) === goodUp ? 'pos' : 'neg' });
export function pts(n, calm) { const r = Math.round(n); return { text: `${r > 0 ? '▲' : r < 0 ? '▼' : '='} ${Math.abs(r)} pts`, bold: true, color: calm || !r ? 'ink' : r > 0 ? 'pos' : 'neg' }; }
export const shortName = (s) => (/^the /i.test(s) ? s : `“${s}”`);

export function createKit({ theme, assets = {}, foot }) {
  const slides = [], overflow = [];

  // ---- small builders; every text box is measured, and one that does not fit is reported in `overflow`
  let els, slideNo;
  const text = (x, y, w, h, paras, o = {}) => {
    const list = (Array.isArray(paras) ? paras : [paras]).map((p) => (typeof p === 'string' ? { text: p } : p)).map((p) => ({ size: o.size || 14, bold: o.bold || false, color: o.color || 'ink', ...p }));
    const need = textHeight(list.map((p) => ({ text: p.runs ? p.runs.map((r) => r.text).join('') : p.text, size: p.size, bold: p.bold || p.runs?.some((r) => r.bold), after: p.after })), w);
    const oneLine = list.length === 1 && list[0].runs?.some((r) => r.size) && list[0].runs.reduce((n, r) => n + textWidth(r.text, r.size || list[0].size, r.bold), 0) <= w; // a large figure with its unit in small type
    if (need > h + 0.03 && !oneLine) overflow.push({ slide: slideNo, page: slides[slideNo - 1].id, text: (list[0].text || list[0].runs?.[0].text || '').slice(0, 60), need: Number(need.toFixed(2)), have: h });
    els.push({ t: 'text', x, y, w, h, paras: list, align: o.align || 'left', valign: o.valign || 'top', name: o.name, ph: o.ph });
    return need;
  };
  const rect = (x, y, w, h, fill, o = {}) => els.push({ t: 'rect', x, y, w, h, fill, ...o });
  const image = (x, y, w, h, key, alt, o = {}) => els.push({ t: 'image', x, y, w, h, asset: key, alt, ...o });
  const chart = (x, y, w, h, o) => els.push({ t: 'chart', x, y, w, h, ...o });
  // Table cells are measured too: one marked `clamp` is cut to its row, any other that does not fit is reported.
  const table = (x, y, w, o) => {
    const fit = (c, i, head) => {
      const k = typeof c === 'string' ? { text: c } : c, size = head ? o.size - 1 : o.size, cw = o.cols[i] - 0.06 - (k.pad || 0), lines = Math.max(1, Math.floor((o.rowH - 0.04) / ((size / 72) * 1.2)));
      const { clamp, ...plain } = k;
      if (clamp) return { ...plain, text: clampLines(k.text, size, cw, lines, k.bold) };
      if (wrapLines(k.text, size, cw, head || k.bold) > lines) overflow.push({ slide: slideNo, page: slides[slideNo - 1].id, text: `table: ${String(k.text).slice(0, 50)}`, need: wrapLines(k.text, size, cw, head || k.bold), have: lines });
      return c;
    };
    // Words right after a column of figures get some air, or the two read as one.
    const air = (r) => r.map((c, i) => (i && r[i - 1].align === 'right' && typeof (c.align ?? 'left') === 'string' && (c.align || 'left') === 'left' ? { ...(typeof c === 'string' ? { text: c } : c), pad: 0.18 } : c));
    els.push({ t: 'table', x, y, w, ...o, head: air(o.head).map((c, i) => fit(c, i, true)), rows: o.rows.map((r) => air(r).map((c, i) => fit(c, i, false))) });
  };
  const legend = (x, y, items) => { let at = x; for (const [color, label] of items) { rect(at, y + 0.05, 0.14, 0.14, color); text(at + 0.22, y, 3.4, 0.25, label, { size: 11, color: 'muted' }); at += 0.22 + label.length * 0.083 + 0.35; } };

  // id names the page for the outline and the report agent; it stays the same whatever the page is called.
  function page(kicker, headline, id) {
    els = []; slideNo = slides.length + 1;
    slides.push({ no: slideNo, id, label: kicker, layout: 'content', title: headline, els });
    text(M, 0.45, 8, 0.26, kicker, { size: 11, bold: true, color: 'primary', name: 'Section' });
    text(M, 0.74, 10.5, 0.98, headline, { size: fitSize(headline, [28, 26, 24, 22], 10.5, 0.98, true), bold: true, name: 'Title', ph: 'title' });
  }
  // The right-hand column: one large figure, what it is, and the reading of the page.
  function aside(x, y, w, { big, label, note, color = 'primary' }) {
    let at = y;
    if (big) {
      text(x, at, w, 0.78, big, { size: 44, bold: true, color, name: 'Key figure' }); at += 0.84;
      const lh = textHeight([{ text: label, size: 13 }], w); text(x, at, w, lh + 0.05, label, { size: 13, color: 'ink', bold: false }); at += lh + 0.32;
    }
    if (note) { const size = fitSize(note, [14, 13, 12], w, 6.65 - at); text(x, at, w, 6.7 - at, note, { size, color: 'muted', name: 'Reading' }); }
  }

  // ---- whole pages and blocks shared by the report types
  // One line of mixed text in a tile: smaller when a long brand name needs the room, cut as a last resort.
  function oneLine(x, y, w, runs) {
    const list = runs.map((r) => ({ color: 'muted', ...r })), wide = (size) => list.reduce((n, r) => n + textWidth(r.text, size, r.bold), 0), size = [12, 11, 10].find((z) => wide(z) <= w) || 10;
    if (wide(size) > w) { const last = list[list.length - 1]; last.text = clampLines(last.text, size, Math.max(0.3, w - wide(size) + textWidth(last.text, size, last.bold)), 1, last.bold); }
    text(x, y, w, 0.24, { runs: list }, { size });
  }
  function cover({ title, verdict, period }) {
    els = []; slideNo = 1;
    slides.push({ no: 1, id: 'cover', label: 'Cover', layout: 'cover', title, els });
    const cover = assets.cover;
    if (cover) image(6.9, 0, W - 6.9, H, 'cover', `Picture from a ${theme.name} post`, { focus: cover.h > cover.w ? 1 : 0.5 });
    else rect(6.9, 0, W - 6.9, H, 'primary', { name: 'Cover picture' });
    if (assets.logo) { const lw = 1.75, lh = lw * (assets.logo.h / assets.logo.w); image(M, 0.62, lw, Math.min(lh, 1.1), 'logo', `${theme.name} logo`, { fit: 'contain' }); } else text(M, 0.62, 5, 0.6, theme.name, { size: 28, bold: true, color: 'primary' });
    text(M, 2.5, 5.75, 1.5, title, { size: 42, bold: true, name: 'Title', ph: 'title' });
    text(M, 4.18, 5.6, 1.3, verdict, { size: fitSize(verdict, [20, 18, 16], 5.6, 1.3), color: 'ink', name: 'Verdict' });
    text(M, 6.28, 5.6, 0.3, period.label, { size: 14, bold: true });
    text(M, 6.6, 5.6, 0.28, `Compared with ${period.prevLabel}`, { size: 12, color: 'muted' });
  }
  // Four figure tiles on the left half: { label, value, runs, sub }.
  function tiles4(tiles) {
    tiles.forEach((k, i) => {
      const x = M + (i % 2) * 2.85, y = 1.98 + Math.floor(i / 2) * 2.4, w = 2.7;
      rect(x, y, w, 2.25, 'soft', { name: `${k.label} tile` });
      text(x + 0.2, y + 0.18, w - 0.4, 0.25, k.label, { size: 12, color: 'muted', bold: true });
      text(x + 0.2, y + 0.44, w - 0.4, 0.66, k.value, { size: 36, bold: true });
      oneLine(x + 0.2, y + 1.14, w - 0.4, k.runs);
      text(x + 0.2, y + 1.43, w - 0.4, 0.72, k.sub, { size: fitSize(k.sub, [11, 10.5, 10], w - 0.4, 0.72), color: 'muted' });
    });
  }
  // Headed paragraphs on the right half: [[heading, text]].
  function points(list, rx = 6.85) {
    const rw = W - M - rx;
    const tall = (size) => list.map(([, t]) => textHeight([{ text: t, size }], rw)), room = 4.65 - 3 * 0.32;
    const ps = [16, 15, 14, 13].find((size) => tall(size).reduce((a, b) => a + b, 0) <= room - 0.5) || 13, hs = tall(ps);
    const gap = Math.min(0.45, (room - hs.reduce((a, b) => a + b, 0)) / 2);
    let ry = 1.98;
    list.forEach(([h, t], i) => { text(rx, ry, rw, 0.28, h, { size: 14, bold: true, color: 'primary' }); text(rx, ry + 0.32, rw, hs[i] + 0.06, t, { size: ps }); ry += 0.32 + hs[i] + gap; });
  }
  // Up to four posts side by side: picture, source, engagement, what it was and why it counts.
  function postCards(cards, posts, prefix = 'post') {
    const cw = (CW - 3 * 0.24) / 4;
    cards.slice(0, 4).forEach((k, i) => {
      const p = posts.find((x) => x.id === k.id); if (!p) return;
      const x = M + i * (cw + 0.24), y = 1.98, key = `${prefix}${i}`;
      if (assets[key]) image(x, y, cw, 2.35, key, `Picture from the post by ${p.author}`, { focus: 0.35, href: p.url });
      else { rect(x, y, cw, 2.35, 'soft'); const q = clampLines(p.text, 13, cw - 0.4, 8); text(x + 0.2, y + 0.2, cw - 0.4, 1.95, q, { size: 13, color: 'ink' }); }
      text(x, y + 2.47, cw, 0.22, clampLines(`${p.channel} · ${shortDate(p.date)} · ${p.author}`, 10.5, cw, 1), { size: 10.5, color: 'muted' });
      text(x, y + 2.71, cw, 0.36, { runs: [{ text: int(p.engagement), bold: true, size: 20 }, { text: '  engagements', color: 'muted', size: 11 }] }, { size: 20 });
      const ts = fitSize(k.title, [14, 13, 12], cw, 0.49, true), th = textHeight([{ text: k.title, size: ts, bold: true }], cw);
      text(x, y + 3.14, cw, th + 0.04, k.title, { size: ts, bold: true });
      text(x, y + 3.2 + th, cw, 4.75 - 3.2 - th - 0.28, k.why, { size: fitSize(k.why, [12, 11.5, 11], cw, 4.75 - 3.2 - th - 0.28) });
      if (p.url) text(x, y + 4.5, cw, 0.24, { runs: [{ text: 'View post', href: p.url, color: 'primary', bold: true }] }, { size: 11 });
    });
  }
  // Positive, neutral and negative shares per row: { name, mentions, positive, neutral, negative }.
  function toneBars(tr) {
    legend(M, 1.95, [['pos', 'Positive'], ['neutral', 'Neutral'], ['neg', 'Negative']]);
    chart(M, 2.3, 7.3, 4.45, { kind: 'bars', stacked: true, name: 'Tone by theme', cats: tr.map((t) => t.name), labels: true, format: 'pct', labelWidth: 2.5,
      series: [['Positive', 'pos', 'white', 'positive'], ['Neutral', 'neutral', 'ink', 'neutral'], ['Negative', 'neg', 'white', 'negative']].map(([name, color, label, k]) => ({ name, color, label, values: tr.map((t) => (t.mentions ? (t[k] / t.mentions) * 100 : 0)) })), alt: tr.map((t) => `${t.name}: ${int(t.positive)} positive, ${int(t.neutral)} neutral, ${int(t.negative)} negative`).join('; ') });
  }
  // Two stacked panels on the right: [[heading, text, colour, small line]].
  function panels(list) {
    list.forEach(([h, t, color, n], i) => {
      const x = 8.35, w = W - M - x, y = 1.98 + i * 2.4;
      rect(x, y, w, 2.25, 'soft');
      text(x + 0.22, y + 0.18, w - 0.44, 0.28, h, { size: 14, bold: true, color });
      text(x + 0.22, y + 0.46, w - 0.44, 0.22, n, { size: 11, color: 'muted' });
      text(x + 0.22, y + 0.76, w - 0.44, 1.4, t, { size: fitSize(t, [13, 12.5, 12, 11.5], w - 0.44, 1.4) });
    });
  }
  // Issue rows: name and size, mentions per day, what is said, what to do.
  function issueRows(issues, items, days) {
    const iss = issues.slice(0, 4), ih = iss.length ? Math.min(1.5, 4.36 / iss.length) : 0;
    if (!iss.length) text(M, 2.1, 9, 0.6, 'No concrete issue stood out in this period.', { size: 16, color: 'muted' });
    if (iss.length) for (const [x, w, t] of [[M, 3, 'Issue'], [3.75, 1.9, 'Mentions per day'], [5.95, 3.1, 'What is being said'], [9.3, 3.43, 'Recommended response']]) text(x, 1.9, w, 0.24, t, { size: 11, bold: true, color: 'muted' });
    iss.forEach((s, i) => {
      const k = items[i] || {}, y = 2.2 + i * (ih + 0.06);
      rect(M, y, CW, ih, 'soft');
      const ns = fitSize(s.name, [14, 13, 12], 2.75, 0.45, true), nh = textHeight([{ text: s.name, size: ns, bold: true }], 2.75);
      text(M + 0.2, y + 0.16, 2.75, nh + 0.04, s.name, { size: ns, bold: true });
      text(M + 0.2, y + 0.24 + nh, 2.75, 0.24, { runs: [{ text: `${int(s.mentions)} mentions`, bold: true }, { text: `, ${int(s.negative)} negative`, color: 'muted' }] }, { size: 11 });
      const mx = Math.max(...s.daily, 1), bw = Math.min(0.2, 1.75 / s.daily.length - 0.04), bh = ih - 0.66;
      s.daily.forEach((n, d) => { const hh = Math.max(n ? 0.03 : 0.012, (n / mx) * bh); rect(3.75 + d * (bw + 0.05), y + 0.46 + bh - hh, bw, hh, n ? (n === mx ? 'primary' : 'grey') : 'line', { name: `${days[d]}: ${n}` }); });
      const at = s.daily.indexOf(mx); text(3.75, y + 0.16, 1.9, 0.2, `Peak ${int(mx)} on ${shortDate(days[at])}`, { size: 10, color: 'muted' });
      text(5.95, y + 0.16, 3.1, ih - 0.28, k.what, { size: fitSize(k.what || '', [12, 11.5, 11, 10.5], 3.1, ih - 0.28) });
      text(9.3, y + 0.16, 3.25, 0.24, k.level || 'Monitor', { size: 12, bold: true, color: k.level === 'Respond' ? 'primary' : 'ink' });
      text(9.3, y + 0.4, 3.25, ih - 0.5, k.stance, { size: fitSize(k.stance || '', [12, 11.5, 11, 10.5, 10], 3.25, ih - 0.5) });
    });
  }
  // Four numbered steps for the client's team.
  function actions(items) {
    const acts = items.slice(0, 4), aw = acts.length ? (CW - (acts.length - 1) * 0.24) / acts.length : 0;
    const ds = Math.min(18, ...acts.map((a) => fitSize(a.do, [18, 17, 16, 15], aw - 0.44, 1.22, true)));
    acts.forEach((a, i) => {
      const x = M + i * (aw + 0.24), y = 1.98, w = aw - 0.44;
      rect(x, y, aw, 4.7, 'soft');
      text(x + 0.22, y + 0.2, w, 0.62, String(i + 1), { size: 34, bold: true, color: 'primary' });
      text(x + 0.22, y + 0.92, w, 1.24, a.do, { size: ds, bold: true });
      text(x + 0.22, y + 2.25, w, 1.45, a.why, { size: fitSize(a.why, [13, 12.5, 12, 11.5], w, 1.45) });
      text(x + 0.22, y + 3.72, w, 0.86, [{ text: 'Watch next time', bold: true, color: 'muted', after: 2 }, { text: a.measure }], { size: 11 });
    });
  }
  // A strip of figures across the page: { label, value, runs, sub }.
  function strip(list) {
    const w = (CW - (list.length - 1) * 0.2) / list.length;
    list.forEach((k, i) => {
      const x = M + i * (w + 0.2); rect(x, 1.98, w, 1.85, 'soft', { name: `${k.label} tile` });
      text(x + 0.2, 2.12, w - 0.4, 0.25, clampLines(k.label, 12, w - 0.4, 1, true), { size: 12, color: 'muted', bold: true });
      text(x + 0.2, 2.38, w - 0.4, 0.62, k.value, { size: 34, bold: true });
      if (k.runs) oneLine(x + 0.2, 3.04, w - 0.4, k.runs);
      if (k.sub) text(x + 0.2, k.runs ? 3.3 : 3.06, w - 0.4, k.runs ? 0.42 : 0.62, k.sub, { size: fitSize(k.sub, [11, 10.5, 10], w - 0.4, 0.4), color: 'muted' });
    });
  }
  // Headed paragraphs side by side: [[heading, text]].
  function columns(list, y = 4.2, h = 2.5) {
    const w = (CW - (list.length - 1) * 0.4) / list.length, size = Math.min(...list.map(([, t]) => fitSize(t, [16, 15, 14, 13, 12], w, h - 0.36)));
    list.forEach(([head, t], i) => { const x = M + i * (w + 0.4); text(x, y, w, 0.28, head, { size: 14, bold: true, color: 'primary' }); text(x, y + 0.34, w, h - 0.34, t, { size }); });
  }
  // Six posts in two rows, picture beside the words.
  function postGrid(cards, posts, prefix = 'post') {
    const w = (CW - 2 * 0.3) / 3, h = 2.25;
    cards.slice(0, 6).forEach((k, i) => {
      const p = posts.find((x) => x.id === k.id); if (!p) return;
      const x = M + (i % 3) * (w + 0.3), y = 1.98 + Math.floor(i / 3) * (h + 0.22), key = `${prefix}${i}`, tx = x + 1.5, tw = w - 1.5;
      if (assets[key]) image(x, y, 1.35, h, key, `Picture from the post by ${p.author}`, { focus: 0.35, href: p.url });
      else { rect(x, y, 1.35, h, 'soft'); text(x + 0.12, y + 0.12, 1.11, h - 0.24, clampLines(p.text, 10, 1.11, 11), { size: 10, color: 'muted' }); }
      text(tx, y, tw, 0.2, clampLines(`${p.channel.replace(' (Twitter)', '')} · ${p.author}`, 10, tw, 1), { size: 10, color: 'muted' });
      text(tx, y + 0.2, tw, 0.32, { runs: [{ text: int(p.engagement), bold: true, size: 18 }, { text: ' engagements', color: 'muted', size: 10 }] }, { size: 18 });
      const ts = fitSize(k.title, [13, 12, 11], tw, 0.46, true), th = textHeight([{ text: k.title, size: ts, bold: true }], tw);
      text(tx, y + 0.57, tw, th + 0.03, k.title, { size: ts, bold: true });
      text(tx, y + 0.62 + th, tw, h - 0.86 - th, k.why, { size: fitSize(k.why, [11.5, 11, 10.5, 10], tw, h - 0.86 - th) });
      if (p.url) text(tx, y + h - 0.2, tw, 0.2, { runs: [{ text: `View post, ${shortDate(p.date)}`, href: p.url, color: 'primary', bold: true }] }, { size: 10 });
    });
  }
  // A table shaded by size: rows × columns of shares; the darker the cell, the larger the figure in it.
  function heat(x, y, { name, rows, cols, values, fmt = pc, labelWidth = 2.4, w, rowH = 0.46, boldRow = -1, boldCol = -1, corner = '', size = 12, byRow = false }) {
    const most = Math.max(...values.flat().filter((v) => v !== null), 1e-9), cw = (w - labelWidth) / cols.length;
    const top = values.map((r) => Math.max(...r.filter((v) => v !== null), 1e-9)), shade = (v, max) => (v === null || v <= 0 ? {} : v >= max * 0.75 ? { fill: 'primary', color: 'white', bold: true } : v >= max * 0.5 ? { fill: 'p3' } : v >= max * 0.25 ? { fill: 'p2' } : { fill: 'p1' });
    table(x, y, w, { name, rowH, cols: [labelWidth, ...cols.map(() => cw)], size, head: [corner, ...cols.map((c) => ({ text: c, align: 'center', clamp: true }))],
      rows: rows.map((r, i) => [{ text: r, bold: i === boldRow, color: i === boldRow ? 'primary' : 'ink', clamp: true }, ...values[i].map((v, j) => ({ text: v === null ? '–' : fmt(v), align: 'center', ...shade(v, byRow ? top[i] : most), ...(j === boldCol && v !== null ? { bold: true } : {}) }))]) });
  }
  // Share of voice and share of engagement by brand, with net sentiment beside it.
  function versusBlock(f, note, { engagement = true, unit = 'Mentions' } = {}) {
    const vs = f.versus.slice(0, 7), series = engagement ? [{ name: 'Share of voice', color: 'grey', label: 'ink', values: vs.map((v) => v.sov) }, { name: 'Share of engagement', color: 'primary', label: 'ink', values: vs.map((v) => v.soe) }]
      : [{ name: 'Before', color: 'grey', label: 'ink', values: vs.map((v) => v.sovPrev) }, { name: 'This period', color: 'primary', label: 'ink', values: vs.map((v) => v.sov) }];
    legend(M, 1.95, engagement ? [['grey', `Share of voice (${unit.toLowerCase()})`], ['primary', 'Share of engagement']] : [['grey', 'Share of voice before'], ['primary', 'Share of voice this period']]);
    chart(M, 2.3, 6.9, f.noise.length ? 4.0 : 4.4, { kind: 'columns', name: 'Share of voice by brand', cats: vs.map((v) => v.name), boldCat: vs.findIndex((v) => v.own), labels: true, format: 'pct', series, alt: vs.map((v) => `${v.name}: ${series.map((s) => `${s.name} ${pc(s.values[vs.indexOf(v)])}`).join(', ')}`).join('; ') });
    table(7.95, 1.98, 4.78, { name: 'Brands', rowH: 0.4, cols: [1.3, 1.1, 1.18, 1.2], size: 12, head: ['Brand', num(unit), num('Net sentiment'), num('Before')],
      rows: vs.map((v) => [{ text: v.name, bold: v.own, color: v.own ? 'primary' : 'ink', clamp: true }, num(int(v.cur.mentions)), num(signed(v.cur.net), { bold: v.own }), num(signed(v.prev.net), { color: 'muted' })]) });
    const ny = 1.98 + 0.4 * (vs.length + 1) + 0.3; text(7.95, ny, 4.78, 6.7 - ny, note, { size: fitSize(note, [14, 13, 12], 4.78, 6.7 - ny), color: 'muted', name: 'Reading' });
    if (f.noise.length) { const n = `${f.noise.map((x) => `${x.brand} includes at least ${int(x.mentions)} ${unit.toLowerCase()} that only share its name`).join('. ')}.`; text(M, 6.38, 6.9, 0.36, clampLines(n, 10, 6.9, 2), { size: 10, color: 'muted', name: 'Data note' }); }
  }
  // The last page: what the figures mean, and how posts were sorted. defs [[term, text]], list [{ name, about }].
  function about(defs, { title, how, list = [] }) {
    page('About the numbers', 'How to read this report', 'about');
    text(M, 1.98, 5.6, 4.75, defs.flatMap(([h, t]) => [{ text: h, bold: true, size: 12, after: 1 }, { text: t, size: 11, color: 'muted', after: 8 }]), { name: 'Definitions' });
    const top = textHeight([{ text: 'H', size: 12, bold: true, after: 1 }, { text: how, size: 11 }], 5.88) + 0.06;
    text(6.85, 1.98, 5.88, top, [{ text: title, bold: true, size: 12, after: 1 }, { text: how, size: 11, color: 'muted' }]);
    if (list.length) text(6.85, 2.12 + top, 5.88, 4.58 - top, list.map((t) => ({ runs: [{ text: `${t.name}: `, bold: true }, { text: t.about, color: 'muted' }], size: 10.5, after: 5 })), { size: 10.5, name: 'Subjects' });
  }
  function finish() {
    // Footer and logo on every page but the cover.
    for (const s of slides) if (s.layout !== 'cover') s.foot = foot;
    return { slides, overflow };
  }
  return { text, rect, image, chart, table, legend, page, aside, cover, tiles4, points, postCards, toneBars, panels, issueRows, actions, strip, columns, postGrid, heat, versusBlock, about, finish };
}
