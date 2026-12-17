// Charts drawn from plain shapes: bars are rectangles, labels are text boxes. Used for the page in the app, the PDF
// and the Google Slides file (Google turns PowerPoint charts into pictures on import; shapes stay editable).
import { int, pc } from './text.mjs';

const fmt = (v, format) => (format === 'pct' ? pc(v) : int(v));
const niceMax = (v) => { const p = 10 ** Math.floor(Math.log10(v || 1)); return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k >= v) || v; };

// On a template's page a chart is drawn at its usual size, then moved and scaled as a whole.
export function chartShapes(e) {
  if (e.scale) {
    const { sx, sy, f } = e.scale, r3 = (n) => Math.round(n * 1000) / 1000, u = chartShapes({ ...e, scale: null, x: 0, y: 0, w: e.w / sx, h: e.h / sy });
    return u.map((s) => ({ ...s, x: r3(e.x + s.x * sx), y: r3(e.y + s.y * sy), w: r3(s.w * sx), h: r3(s.h * sy), ...(s.paras ? { paras: s.paras.map((p) => ({ ...p, size: Math.round(p.size * f * 10) / 10 })) } : {}) }));
  }
  const out = [], rect = (x, y, w, h, fill, name) => out.push({ t: 'rect', x, y, w: Math.max(w, 0.005), h: Math.max(h, 0.005), fill, name });
  const text = (x, y, w, h, t, o = {}) => out.push({ t: 'text', x, y, w, h, align: o.align || 'left', valign: o.valign || 'middle', paras: String(t).split('\n').map((s, i) => ({ text: s, size: o.size || 11, bold: Boolean(o.bold) || (i > 0 && o.boldSecond), color: o.color || 'ink' })) });
  const n = e.cats.length, totals = e.cats.map((_, i) => e.series.reduce((s, x) => s + x.values[i], 0));
  const top = e.stacked ? (e.format === 'pct' ? 100 : niceMax(Math.max(...totals))) : Math.max(...e.series.flatMap((s) => s.values)) || 1;
  if (e.kind === 'columns') {
    const two = e.cats.some((c) => c.includes('\n')), foot = two ? 0.5 : 0.32, head = e.stacked ? 0.05 : 0.28, ph = e.h - foot - head, base = e.y + head + ph, slot = e.w / n;
    const group = slot * (e.stacked ? 0.66 : 0.72);
    rect(e.x, base, e.w, 0.01, 'line', 'Baseline');
    e.cats.forEach((c, i) => {
      const x = e.x + slot * i + (slot - group) / 2; let at = base;
      e.series.forEach((s, k) => {
        const v = s.values[i], hh = (v / top) * ph;
        if (e.stacked) { if (!v) return; at -= hh; rect(x, at, group, hh - (hh > 0.04 ? 0.02 : 0), s.color, `${s.name}, ${c.split('\n')[0]}: ${fmt(v, e.format)}`); if (e.labels && hh > 0.26) text(x, at + hh / 2 - 0.12, group, 0.24, fmt(v, e.format), { align: 'center', color: s.label, size: 11 }); } else {
          const bw = group / e.series.length; rect(x + bw * k, base - hh, bw - 0.03, hh, s.color, `${s.name}, ${c}: ${fmt(v, e.format)}`);
          if (e.labels) text(x + bw * k - 0.15, base - hh - 0.25, bw + 0.27, 0.24, fmt(v, e.format), { align: 'center', size: 11 });
        }
      });
      if (n <= 14 || i % 3 === 0) text(e.x + slot * i, base + 0.06, slot, foot - 0.06, c, { align: 'center', valign: 'top', size: 11, boldSecond: true, bold: e.boldCat === i });
    });
  } else {
    const lw = e.labelWidth || 2, px = e.x + lw + 0.15, pw = e.w - lw - 0.15 - (e.stacked ? 0 : 0.55), slot = e.h / n, group = slot * (e.stacked ? 0.6 : 0.7);
    e.cats.forEach((c, i) => {
      const y = e.y + slot * i + (slot - group) / 2; let at = px;
      text(e.x, e.y + slot * i, lw, slot, c, { align: 'right', size: 12 });
      e.series.forEach((s, k) => {
        const v = s.values[i], ww = (v / top) * pw;
        if (e.stacked) { if (!v) return; rect(at, y, ww - (ww > 0.04 ? 0.02 : 0), group, s.color, `${s.name}, ${c}: ${fmt(v, e.format)}`); if (e.labels && ww > 0.42) text(at, y, ww, group, fmt(v, e.format), { align: 'center', color: s.label, size: 11 }); at += ww; } else {
          const bh = group / e.series.length; rect(px, y + bh * k, ww, bh - 0.03, s.color, `${s.name}, ${c}: ${fmt(v, e.format)}`);
          if (e.labels) text(px + ww + 0.07, y + bh * k - 0.02, 0.7, bh, fmt(v, e.format), { size: 11 });
        }
      });
    });
  }
  return out;
}
// Slides with every chart replaced by its shapes (kept as one group).
export const flatten = (slides) => slides.map((s) => ({ ...s, els: s.els.map((e) => (e.t === 'chart' ? { t: 'group', x: e.x, y: e.y, w: e.w, h: e.h, name: e.name, alt: e.alt, els: chartShapes(e) } : e)) }));
