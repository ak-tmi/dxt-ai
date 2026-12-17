// Reads the look of an uploaded PowerPoint file: its colours, fonts, backgrounds and artwork, for a cover and for a
// content page. The words of the file are never taken over, only what its master and layouts say on every page. Real
// files often keep Office's standard theme and put their design on the slides, so what is used counts, not what the
// theme says. The result is plain data (see look.mjs for how pages are drawn with it) plus its pictures.
import crypto from 'node:crypto';
import { HttpError } from '../http.mjs';
import { openZip, parseXml, kid, kids, path } from './ooxml.mjs';
import { imageInfo, contrast, luminance, mix } from './theme.mjs';
import { covers } from './look.mjs';

const W = 13.333, H = 7.5, EMU = 914400;
const MAX_PICTURE = 8 * 1024 * 1024, MAX_PICTURES = 24 * 1024 * 1024, MAX_SHAPES = 90, MAX_SLIDES = 60;
// Colours and fonts Office and Google Slides put in every new file: no sign of a brand.
const STOCK = new Set(['4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '4F81BD', 'C0504D', '9BBB59', '8064A2', '4BACC6', 'F79646', '4285F4', '78909C', 'FFAB40', '0097A7', 'EEFF41', '156082', 'E97132', '196B24', '0F9ED5', 'A02B93', '4EA72E', '0563C1', '0000FF']);
const STOCK_FONTS = new Set(['Calibri', 'Calibri Light', 'Arial', 'Aptos', 'Aptos Display', 'Times New Roman']);
const PRESET = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', navy: '000080', silver: 'C0C0C0' };
const TITLE = new Set(['title', 'ctrTitle']);
// Simple outlines, as points on a 0 to 1 square.
const POLY = { triangle: [[0.5, 0], [1, 1], [0, 1]], rtTriangle: [[0, 0], [1, 1], [0, 1]], diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], parallelogram: [[0.25, 0], [1, 0], [0.75, 1], [0, 1]], trapezoid: [[0.25, 0], [0.75, 0], [1, 1], [0, 1]], chevron: [[0, 0], [0.5, 0], [1, 0.5], [0.5, 1], [0, 1], [0.5, 0.5]], homePlate: [[0, 0], [0.5, 0], [1, 0.5], [0.5, 1], [0, 1]], hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]], pentagon: [[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]], snip1Rect: [[0, 0], [0.83, 0], [1, 0.17], [1, 1], [0, 1]] };
const ROUND = { roundRect: 1, round1Rect: 1, round2SameRect: 1, round2DiagRect: 1, flowChartAlternateProcess: 1, flowChartTerminator: 3 };
const LINES = new Set(['line', 'straightConnector1']);
// Words repeated on the slides themselves name an old report; only a legal line is the template's own.
const LEGAL = /confidential|disclaimer|copyright|©|all rights reserved|rahasia|hak cipta|do not (use|copy|distribute)|sulit|ลิขสิทธิ์|ความลับ/i;
const DATED = /\b\d{1,2}\s*(?:[-–]\s*\d{1,2}\s*)?(?:jan|feb|mar|apr|may|mei|jun|jul|aug|agu|sep|oct|okt|nov|dec|des)[a-z]*\b|\b20\d\d[-/]\d{1,2}\b/i;
const SIGNS = /^(wingdings|webdings|symbol|zapf ?dingbats|marlett)/i;
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
const r3 = (n) => Math.round(n * 1000) / 1000;
const fontName = (s) => { const f = String(s || '').trim(); return /^[\p{L}\p{N} .&'-]{1,60}$/u.test(f) ? f : null; };

// ---- colours
const toHsl = (hex) => { const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; return [!d ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l]; };
const fromHsl = ([h, s, l]) => { const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h % 2) - 1)), m = l - c / 2; return [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6].map((v) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase(); };
const COLORS = ['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr', 'hslClr'];
function readColor(holder, ctx) {
  const x = holder?.c.find((c) => COLORS.includes(c.n)); if (!x) return null;
  let hex = null, a = 1;
  if (x.n === 'srgbClr') hex = x.a.val; else if (x.n === 'sysClr') hex = x.a.lastClr || (x.a.val === 'window' ? 'FFFFFF' : '000000'); else if (x.n === 'prstClr') hex = PRESET[x.a.val] || '808080';
  else if (x.n === 'scrgbClr') hex = ['r', 'g', 'b'].map((k) => Math.round(num(x.a[k]) / 100000 * 255).toString(16).padStart(2, '0')).join('');
  else if (x.n === 'hslClr') hex = fromHsl([num(x.a.hue) / 60000 / 60, num(x.a.sat) / 100000, num(x.a.lum) / 100000]);
  else if (x.a.val === 'phClr') ({ hex, a } = ctx.ph || { hex: ctx.scheme.accent1 || '808080', a: 1 });
  else hex = ctx.scheme[ctx.map[x.a.val] || x.a.val];
  if (!/^[0-9a-f]{6}$/i.test(hex || '')) return null;
  hex = hex.toUpperCase();
  for (const m of x.c) {
    const v = num(m.a.val) / 100000;
    if (m.n === 'alpha') a = v; else if (m.n === 'shade') hex = mix('000000', hex, v); else if (m.n === 'tint') hex = mix('FFFFFF', hex, v);
    else if (['lumMod', 'lumOff', 'satMod', 'satOff', 'lum'].includes(m.n)) { const c = toHsl(hex); if (m.n === 'lumMod') c[2] *= v; if (m.n === 'lumOff') c[2] += v; if (m.n === 'lum') c[2] = v; if (m.n === 'satMod') c[1] *= v; if (m.n === 'satOff') c[1] += v; hex = fromHsl([c[0], Math.min(1, Math.max(0, c[1])), Math.min(1, Math.max(0, c[2]))]); }
  }
  return { hex, a: Math.min(1, Math.max(0, r3(a))) };
}

export function readTemplate(buf, { name = '' } = {}) {
  const zip = openZip(buf), xml = new Map(), relCache = new Map(), left = new Set(), assets = {}; let pictureBytes = 0;
  const part = (p) => { if (!xml.has(p)) { const b = p && zip.read(p); xml.set(p, b ? parseXml(b) : null); } return xml.get(p); };
  const rels = (p) => {
    if (relCache.has(p)) return relCache.get(p);
    const dir = p.split('/').slice(0, -1), x = part(`${dir.join('/')}/_rels/${p.split('/').at(-1)}.rels`), out = {};
    for (const r of x?.c || []) { if (r.a.TargetMode === 'External') continue; const t = r.a.Target || '', bits = t.startsWith('/') ? [] : [...dir]; for (const s of t.split('/')) { if (s === '..') bits.pop(); else if (s && s !== '.') bits.push(s); } out[r.a.Id] = { type: (r.a.Type || '').split('/').at(-1), to: bits.join('/') }; }
    relCache.set(p, out); return out;
  };
  const relOf = (p, type) => Object.values(rels(p)).find((r) => r.type === type)?.to || null;

  const pres = part('ppt/presentation.xml');
  if (!pres || pres.n !== 'presentation') throw new HttpError(400, zip.has('word/document.xml') || zip.has('xl/workbook.xml') ? 'That is a Word or Excel file. Upload a PowerPoint file (.pptx).' : 'This is not a PowerPoint file. Save it as .pptx and upload that.');
  const size = kid(pres, 'sldSz'), w0 = num(size?.a.cx) / EMU || W, h0 = num(size?.a.cy) / EMU || H, same = Math.abs((w0 / h0) / (W / H) - 1) < 0.03;
  if (w0 < 2 || h0 < 2 || w0 > 80 || h0 > 80) throw new HttpError(400, 'The slide size of this file could not be read');
  const pr = rels('ppt/presentation.xml'), slides = kids(kid(pres, 'sldIdLst'), 'sldId').map((x) => pr[x.a['r:id']]?.to).filter((p) => p && part(p)).filter((p) => part(p).a.show !== '0').slice(0, MAX_SLIDES);
  const masters = kids(kid(pres, 'sldMasterIdLst'), 'sldMasterId').map((x) => pr[x.a['r:id']]?.to).filter((p) => p && part(p));
  if (!masters.length) throw new HttpError(400, 'This file has no slide master, so there is no look to read');

  // ---- themes: a master's colours, fonts and background fills
  const themes = new Map();
  function themeOf(master) {
    if (themes.has(master)) return themes.get(master);
    const file = relOf(master, 'theme'), el = kid(part(file), 'themeElements'), scheme = {};
    for (const c of kid(el, 'clrScheme')?.c || []) scheme[c.n] = readColor(c, { scheme: {}, map: {} })?.hex;
    const face = (k) => fontName(path(el, 'fontScheme', k, 'latin')?.a.typeface);
    const t = { file, scheme, major: face('majorFont') || 'Arial', minor: face('minorFont') || 'Arial', fills: path(el, 'fmtScheme', 'fillStyleLst')?.c || [], bgs: path(el, 'fmtScheme', 'bgFillStyleLst')?.c || [] };
    themes.set(master, t); return t;
  }
  // What a slide or a layout sits on, and the colour names that hold there.
  function chain(p) {
    const type = part(p).n, layout = type === 'sld' ? relOf(p, 'slideLayout') : type === 'sldLayout' ? p : null, master = layout ? relOf(layout, 'slideMaster') : p;
    if (!master || !part(master)) return null;
    const theme = themeOf(master), map = { ...kid(part(master), 'clrMap')?.a };
    for (const q of [layout, type === 'sld' ? p : null]) Object.assign(map, q && path(part(q), 'clrMapOvr', 'overrideClrMapping')?.a);
    return { slide: type === 'sld' ? p : null, layout, master, theme, ctx: { scheme: theme.scheme, map } };
  }

  // ---- pictures and fills
  const pics = new Map(), why = new Map();
  function picture(p, id) {
    const to = rels(p)[id]?.to; if (!to) return null;
    if (pics.has(to)) return pics.get(to);
    const b = zip.read(to, MAX_PICTURE), info = b && imageInfo(b); let key = null;
    if (!info) why.set(`${p}|${id}`, b ? 'a picture that is not PNG or JPG' : 'a picture that is too large'); else if (pictureBytes + b.length > MAX_PICTURES) why.set(`${p}|${id}`, 'a picture that is too large');
    else { key = `a${Object.keys(assets).length}`; pictureBytes += b.length; assets[key] = { type: info.type, w: info.w, h: info.h, body: Buffer.from(b) }; }
    pics.set(to, key); return key;
  }
  const isFill = (n) => ['solidFill', 'gradFill', 'blipFill', 'noFill', 'pattFill', 'grpFill'].includes(n);
  function readFill(x, p, ctx) {
    if (!x || x.n === 'noFill' || x.n === 'grpFill') return null;
    if (x.n === 'solidFill') { const c = readColor(x, ctx); return c && c.a > 0.02 ? { color: c.hex, a: c.a } : null; }
    if (x.n === 'pattFill') { const c = readColor(kid(x, 'bgClr'), ctx); return c ? { color: c.hex, a: c.a } : null; }
    if (x.n === 'gradFill') {
      const stops = kids(kid(x, 'gsLst'), 'gs').map((g) => ({ at: r3(num(g.a.pos) / 100000), ...readColor(g, ctx) })).filter((g) => g.hex).sort((a, b) => a.at - b.at).slice(0, 8);
      if (stops.length < 2) return stops[0] ? { color: stops[0].hex, a: stops[0].a } : null;
      return { grad: { angle: Math.round(num(kid(x, 'lin')?.a.ang) / 60000), radial: Boolean(kid(x, 'path')), stops: stops.map((s) => ({ at: s.at, color: s.hex, a: s.a })) } };
    }
    const blip = kid(x, 'blip'), asset = blip?.a['r:embed'] && picture(p, blip.a['r:embed']); if (!asset) return null;
    const s = kid(x, 'srcRect')?.a || {}, crop = Object.fromEntries(['l', 't', 'r', 'b'].map((k) => [k, r3(Math.min(0.95, Math.max(0, num(s[k]) / 100000)))])), a = kid(blip, 'alphaModFix') ? num(kid(blip, 'alphaModFix').a.amt ?? 100000) / 100000 : 1;
    return { asset, ...(Object.values(crop).some(Boolean) ? { crop } : {}), ...(a < 1 ? { a: r3(a) } : {}) };
  }
  function background(c) {
    for (const p of [c.slide, c.layout, c.master]) {
      const bg = p && path(part(p), 'cSld', 'bg'); if (!bg) continue;
      const own = kid(bg, 'bgPr'); if (own) { const f = readFill(own.c.find((x) => isFill(x.n)), p, c.ctx); if (f) return f; continue; }
      const ref = kid(bg, 'bgRef'), color = ref && readColor(ref, c.ctx), style = c.theme.bgs[num(ref?.a.idx) - 1001];
      const f = style && readFill(style, c.theme.file, { ...c.ctx, ph: color }); if (f || color) return f || { color: color.hex, a: 1 };
    }
    return { color: 'FFFFFF', a: 1 };
  }

  // ---- shapes: where they are on our page, and what they look like
  // A file of another shape (4:3) keeps its artwork in proportion: what fills the page still does, the rest keeps its side.
  function place({ x, y, w, h }) {
    if (same) return { x: (x / w0) * W, y: (y / h0) * H, w: (w / w0) * W, h: (h / h0) * H };
    const k = H / h0, wide = w > w0 * 0.9, ww = wide ? (w / w0) * W : w * k, cx = ((x + w / 2) / w0) * W;
    let nx = wide ? (x / w0) * W : cx - ww / 2; if (!wide && x < 0.02) nx = 0; if (!wide && x + w > w0 - 0.02) nx = W - ww;
    return { x: nx, y: y * k, w: ww, h: h * k };
  }
  const K = same ? W / w0 : H / h0; // type and line sizes
  const xfrmOf = (x) => path(x, 'spPr', 'xfrm') || kid(x, 'xfrm') || path(x, 'grpSpPr', 'xfrm');
  const boxOf = (xf, t) => { const o = kid(xf, 'off'), e = kid(xf, 'ext'); if (!o || !e) return null; return { x: t.x + num(o.a.x) / EMU * t.k, y: t.y + num(o.a.y) / EMU * t.ky, w: num(e.a.cx) / EMU * t.k, h: num(e.a.cy) / EMU * t.ky }; };
  function customPath(geom) {
    const list = kids(kid(geom, 'pathLst'), 'path'), out = [];
    for (const p of list) {
      const pw = num(p.a.w), ph = num(p.a.h); if (!pw || !ph) return null;
      const pt = (q) => { const x = Number(q.a.x), y = Number(q.a.y); if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('guide'); return [r3(x / pw), r3(y / ph)]; };
      let cur = [0, 0];
      try { for (const s of p.c) {
        const pts = kids(s, 'pt').map(pt);
        if (s.n === 'moveTo' && pts[0]) out.push(['M', ...(cur = pts[0])]); else if (s.n === 'lnTo' && pts[0]) out.push(['L', ...(cur = pts[0])]); else if (s.n === 'cubicBezTo' && pts.length === 3) { out.push(['C', ...pts.flat()]); cur = pts[2]; }
        else if (s.n === 'quadBezTo' && pts.length === 2) { const [c, e] = pts; out.push(['C', ...[0, 1].map((i) => r3(cur[i] + (2 / 3) * (c[i] - cur[i]))), ...[0, 1].map((i) => r3(e[i] + (2 / 3) * (c[i] - e[i]))), ...e]); cur = e; }
        else if (s.n === 'arcTo') {
          const [rx, ry, st, sw] = ['wR', 'hR', 'stAng', 'swAng'].map((k) => Number(s.a[k])); if (![rx, ry, st, sw].every(Number.isFinite)) return null;
          const a0 = (st / 60000) * Math.PI / 180, da = (sw / 60000) * Math.PI / 180, X = rx / pw, Y = ry / ph, cx = cur[0] - X * Math.cos(a0), cy = cur[1] - Y * Math.sin(a0), n = Math.max(2, Math.ceil(Math.abs(da) / 0.26));
          for (let i = 1; i <= n; i++) out.push(['L', ...(cur = [r3(cx + X * Math.cos(a0 + (da * i) / n)), r3(cy + Y * Math.sin(a0 + (da * i) / n))])]);
        } else if (s.n === 'close') out.push(['Z']);
        if (out.length > 1500) return null;
      } } catch { return null; }
    }
    return out.length ? out : null;
  }
  function geometry(spPr, box) {
    const cust = kid(spPr, 'custGeom'); if (cust) { const d = customPath(cust); return d ? { geom: 'path', d } : null; }
    const g = kid(spPr, 'prstGeom')?.a.prst || 'rect';
    if (LINES.has(g)) return { geom: 'line' };
    if (['rect', 'flowChartProcess', 'snip2DiagRect', 'snip2SameRect'].includes(g)) return { geom: 'rect' };
    if (g === 'ellipse' || g === 'flowChartConnector') return { geom: 'ellipse' };
    if (ROUND[g]) { const adj = kid(path(spPr, 'prstGeom', 'avLst'), 'gd')?.a.fmla?.match(/val (-?\d+)/), v = Math.min(0.5, (adj ? Number(adj[1]) : 16667 * ROUND[g]) / 100000); return { geom: 'round', r: r3(v * Math.min(box.w, box.h)) }; }
    if (POLY[g]) return { geom: 'path', d: [...POLY[g].map((q, i) => [i ? 'L' : 'M', ...q]), ['Z']] };
    return null;
  }
  const lineOf = (spPr, style, p, ctx) => { const ln = kid(spPr, 'ln'), f = ln && ln.c.find((x) => isFill(x.n)); if (f?.n === 'noFill') return null; const ref = kid(style, 'lnRef'), c = f ? readColor(f, ctx) : num(ref?.a.idx) ? readColor(ref, ctx) : null; return c && c.a > 0.02 ? { color: c.hex, a: c.a, w: r3(Math.max(0.25, (num(ln?.a.w) || 9525) / 12700 * K)) } : null; };

  // Text as it is written in a shape. style: the run settings the shape starts from.
  function paragraphs(sp, c, { face, color }) {
    const body = kid(sp, 'txBody'); if (!body) return null;
    const ctx = c.ctx, def = path(body, 'lstStyle', 'lvl1pPr', 'defRPr'), ref = path(sp, 'style', 'fontRef'), base = { size: num(def?.a.sz) / 100 || 18, bold: def?.a.b === '1', color: readColor(kid(def, 'solidFill'), ctx)?.hex || readColor(ref, ctx)?.hex || color, font: kid(def, 'latin')?.a.typeface || face };
    return kids(body, 'p').map((para) => {
      const pPr = kid(para, 'pPr'), d = kid(pPr, 'defRPr');
      const runs = para.c.filter((r) => r.n === 'r').map((r) => { const q = kid(r, 'rPr'), f = kid(q, 'latin')?.a.typeface || kid(d, 'latin')?.a.typeface || base.font; return { text: kid(r, 't')?.t || '', size: num(q?.a.sz ?? d?.a.sz) / 100 || base.size, bold: (q?.a.b ?? d?.a.b) !== undefined ? (q?.a.b ?? d?.a.b) === '1' : base.bold, color: readColor(kid(q, 'solidFill'), ctx)?.hex || base.color, font: f === '+mj-lt' ? c.theme.major : f === '+mn-lt' || !f ? c.theme.minor : f }; });
      return { align: { ctr: 'center', r: 'right' }[pPr?.a.algn] || 'left', runs, field: para.c.some((r) => r.n === 'fld') };
    });
  }
  // Every shape of a part, flat, groups worked out. Each is { kind, box, el, ph, text, big }.
  function shapes(p, c) {
    const out = [];
    const walk = (list, t, inherit) => {
      for (const x of list) {
        if (out.length > 900) return;
        if (x.n === 'grpSp') {
          const xf = path(x, 'grpSpPr', 'xfrm'), o = kid(xf, 'off'), e = kid(xf, 'ext'), co = kid(xf, 'chOff'), ce = kid(xf, 'chExt'); let n = t;
          if (o && e && num(ce?.a.cx) && num(ce?.a.cy)) { const kx = t.k * num(e.a.cx) / num(ce.a.cx), ky = t.ky * num(e.a.cy) / num(ce.a.cy); n = { k: kx, ky, x: t.x + num(o.a.x) / EMU * t.k - num(co?.a.x) / EMU * kx, y: t.y + num(o.a.y) / EMU * t.ky - num(co?.a.y) / EMU * ky }; }
          const gf = kid(x, 'grpSpPr')?.c.find((f) => isFill(f.n) && f.n !== 'grpFill'); walk(x.c, n, gf ? readFill(gf, p, c.ctx) : inherit); continue;
        }
        if (x.n === 'AlternateContent') { const alt = kid(x, 'Fallback') || kid(x, 'Choice'); if (alt) walk(alt.c, t, inherit); continue; }
        if (!['sp', 'pic', 'cxnSp'].includes(x.n)) { if (x.n === 'graphicFrame') out.push({ kind: 'frame' }); continue; }
        const nv = x.c.find((y) => /^nv/.test(y.n)); if (kid(nv, 'cNvPr')?.a.hidden === '1') continue;
        const ph = path(nv, 'nvPr', 'ph')?.a || null, spPr = kid(x, 'spPr'), xf = xfrmOf(x), raw = boxOf(xf, t), box = raw && place(raw);
        const turn = { ...(num(xf?.a.rot) ? { rot: Math.round(num(xf.a.rot) / 60000) } : {}), ...(xf?.a.flipH === '1' ? { flipH: 1 } : {}), ...(xf?.a.flipV === '1' ? { flipV: 1 } : {}) }, label = fontName(kid(nv, 'cNvPr')?.a.name) || undefined;
        if (x.n === 'pic') { const f = readFill(kid(x, 'blipFill'), p, c.ctx), g = box && geometry(spPr, box); out.push({ kind: 'pic', ph, box, miss: f ? null : why.get(`${p}|${path(x, 'blipFill', 'blip')?.a['r:embed']}`), el: f && box && { t: 'deco', geom: g?.geom === 'line' ? 'rect' : g?.geom || 'rect', ...(g?.r ? { r: g.r } : {}), ...(g?.d ? { d: g.d } : {}), fill: f, ...turn, name: label } }); continue; }
        const style = kid(x, 'style'), own = spPr?.c.find((f) => isFill(f.n)), ref = kid(style, 'fillRef');
        let fill = own ? (own.n === 'grpFill' ? inherit : readFill(own, p, c.ctx)) : num(ref?.a.idx) ? (() => { const k = readColor(ref, c.ctx); return k && { color: k.hex, a: k.a }; })() : null;
        const g = box && geometry(spPr, box), line = lineOf(spPr, style, p, c.ctx); if (g?.geom === 'line') fill = null;
        const words = paragraphs(x, c, { face: null, color: c.ctx.scheme[c.ctx.map.tx1] || '000000' }), text = (words || []).map((q) => q.runs.map((r) => r.text).join('')).join('\n').trim();
        const bp = path(x, 'txBody', 'bodyPr')?.a || {};
        out.push({ kind: 'sp', ph, box, miss: box && !g && (fill || line) ? 'a shape with an unusual outline' : null, text, words, fld: words?.some((q) => q.field), anchor: { ctr: 'middle', b: 'bottom' }[bp.anchor] || 'top', ins: ['lIns', 'tIns', 'rIns', 'bIns'].map((k, i) => (bp[k] !== undefined ? num(bp[k]) / EMU : i % 2 ? 0.05 : 0.1) * K), el: g && (fill || line) ? { t: 'deco', ...g, ...(fill ? { fill } : {}), ...(line ? { line } : {}), ...turn, name: label } : null });
      }
    };
    walk(path(part(p), 'cSld', 'spTree')?.c || [], { x: 0, y: 0, k: 1, ky: 1 }, null);
    return out;
  }
  const cache = new Map(), shapesOf = (p, c) => { const k = `${p}|${c.master}`; if (!cache.has(k)) cache.set(k, shapes(p, c)); return cache.get(k); };

  // ---- what becomes part of a page: artwork, and words that stand on every page
  const visible = (b) => b && b.x < W - 0.02 && b.y < H - 0.02 && b.x + b.w > 0.02 && b.y + b.h > 0.02 && (b.w > 0.01 || b.h > 0.01);
  const put = (s) => ({ ...s.el, x: r3(s.box.x), y: r3(s.box.y), w: r3(s.box.w), h: r3(s.box.h) });
  function words(s, c) {
    if (!s.text || s.fld || s.text.length > 200) return null;
    if (s.words.every((p) => p.runs.every((r) => !r.text.trim() || SIGNS.test(r.font || '')))) return null; // an ornament from a symbol font would show as a letter
    if (DATED.test(s.text)) { left.add('a line of text with the dates of an old report'); return null; }
    const [l, t, r, b] = s.ins, paras = s.words.filter((p) => p.runs.some((x) => x.text.trim())).map((p) => ({ size: Math.max(5, r3(Math.max(...p.runs.map((x) => x.size)) * K)), bold: p.runs[0].bold, color: `#${p.runs[0].color}`, runs: p.runs.map((x) => ({ text: x.text.replace(/^ +| {2,}/g, (m) => '\u00a0'.repeat(m.length)), size: Math.max(5, r3(x.size * K)), bold: x.bold, color: `#${x.color}` })) }));
    return paras.length ? { t: 'text', x: r3(s.box.x + l), y: r3(s.box.y + t), w: r3(Math.max(0.2, s.box.w - l - r)), h: r3(Math.max(0.1, s.box.h - t - b)), align: s.words[0].align, valign: s.anchor, paras, name: 'Template text' } : null;
  }
  // The artwork behind a slide or layout: first the master's, then the layout's. Placeholders are only places.
  const watermark = (e) => { const is = e.t === 'text' && e.h > 0.3 && e.w > 3 && e.y < 6 && e.y + e.h > 1.9; if (is) left.add('a watermark across the page'); return is; };
  function behind(c) {
    const out = [], on = (p) => part(p)?.a.showMasterSp !== '0';
    for (const p of [on(c.slide || c.layout) && on(c.layout) ? c.master : null, on(c.slide || c.layout) ? c.layout : null]) if (p) for (const s of shapesOf(p, c)) {
      if (s.ph || !visible(s.box)) continue;
      if (s.miss) left.add(s.miss);
      if (s.el) out.push(put(s)); const t = s.kind === 'sp' && words(s, c); if (t && !watermark(t)) out.push(t);
    }
    return out;
  }
  const same2 = (a, b) => (a.type || 'body') === (b.type || 'body') || (TITLE.has(a.type) && TITLE.has(b.type)) || (a.idx !== undefined && a.idx === b.idx && (!a.type || !b.type));
  // A placeholder with the place, colour, font and size it takes from its layout and master.
  function holder(c, want) {
    let box = null, color = null, font = null, sz = null, bold = null, algn = null, anchor = null, ph = null;
    for (const p of [c.slide, c.layout, c.master]) if (p) {
      const tree = path(part(p), 'cSld', 'spTree'), flat = []; (function walk(l) { for (const x of l || []) { if (x.n === 'sp') flat.push(x); else if (x.n === 'grpSp') walk(x.c); } })(tree?.c);
      const x = flat.find((y) => { const q = path(y, 'nvSpPr', 'nvPr', 'ph')?.a; return q && (ph ? same2(q, ph) : want(q)); }); if (!x) continue;
      ph ||= path(x, 'nvSpPr', 'nvPr', 'ph').a;
      const raw = boxOf(path(x, 'spPr', 'xfrm'), { x: 0, y: 0, k: 1, ky: 1 }); if (raw && !box) box = place(raw);
      const body = kid(x, 'txBody'), para = kid(body, 'p'), r = para && (kid(para, 'r') && path(para, 'r', 'rPr')), d = path(body, 'lstStyle', 'lvl1pPr'), q = kid(d, 'defRPr');
      for (const s of [p === c.slide ? r : null, q]) if (s) { color ??= readColor(kid(s, 'solidFill'), c.ctx)?.hex ?? null; font ??= kid(s, 'latin')?.a.typeface ?? null; sz ??= num(s.a.sz) / 100 || null; bold ??= s.a.b === undefined ? null : s.a.b === '1'; }
      algn ??= (p === c.slide ? kid(para, 'pPr')?.a.algn : null) ?? d?.a.algn ?? null; anchor ??= path(body, 'bodyPr')?.a.anchor ?? null;
    }
    if (!ph) return null;
    const st = path(part(c.master), 'txStyles', TITLE.has(ph.type) ? 'titleStyle' : 'bodyStyle', 'lvl1pPr'), q = kid(st, 'defRPr');
    color ??= readColor(kid(q, 'solidFill'), c.ctx)?.hex ?? c.ctx.scheme[c.ctx.map.tx1] ?? '000000'; font ??= kid(q, 'latin')?.a.typeface ?? null; sz ??= num(q?.a.sz) / 100 || 18; algn ??= st?.a.algn ?? 'l';
    return { box, color, font: font === '+mj-lt' ? c.theme.major : font === '+mn-lt' || !font ? (TITLE.has(ph.type) ? c.theme.major : c.theme.minor) : font, size: sz * K, align: { ctr: 'center', r: 'right' }[algn] || 'left', anchor: { ctr: 'middle', b: 'bottom' }[anchor] || 'top' };
  }

  // ---- which slide stands for the cover, and which for the content pages
  const chains = slides.map(chain).filter(Boolean), layouts = masters.flatMap((m) => kids(kid(part(m), 'sldLayoutIdLst'), 'sldLayoutId').map((x) => rels(m)[x.a['r:id']]?.to)).filter((p) => p && part(p)).map(chain).filter(Boolean);
  const type = (c) => part(c.layout).a.type, byType = (...l) => l.map((t) => layouts.find((c) => type(c) === t)).find(Boolean);
  const coverAt = chains[0] || byType('title') || layouts[0] || chain(masters[0]);
  const rest = chains.slice(1, chains.length > 4 ? -1 : undefined).filter((c) => !['secHead', 'title'].includes(type(c)) || chains.length < 5), groups = new Map();
  for (const c of rest) groups.set(c.layout, [...(groups.get(c.layout) || []), c]);
  const group = [...groups.values()].sort((a, b) => b.length - a.length)[0] || [], pageAt = group[0] ? chain(group[0].layout) : byType('titleOnly', 'obj', 'tx', 'twoObj', 'blank') || layouts[1] || layouts[0] || chain(masters[0]);

  // Files whose pages are pictures (an export of a design tool) hold no look that could be taken apart.
  const whole = (s) => s.kind === 'pic' && s.box && s.box.w > W * 0.93 && s.box.h > H * 0.93, flatPages = chains.filter((c) => { const l = shapesOf(c.slide, c); return l.some(whole) && !l.some((s) => s.text); });
  if (chains.length > 1 && flatPages.length >= chains.length * 0.6) throw new HttpError(422, 'The pages of this file are pictures, so their design cannot be taken over. Upload the version where text and shapes can be edited.');

  // Artwork repeated on most content slides at the same place belongs to the design, also when it is not on the master.
  const near = (n) => Math.round(n * 12), key = (s) => JSON.stringify([s.kind, near(s.box.x), near(s.box.y), near(s.box.w), near(s.box.h), s.el?.geom, s.el?.fill?.color || s.el?.fill?.asset || (s.el?.fill?.grad ? 'g' : ''), s.el?.line?.color || '']);
  const spread = new Set(rest.map((c) => c.layout)).size > 1 && group.length < 3 ? rest : group, seen = new Map();
  // Small shapes made for words, such as labels, would stand empty without them.
  const inside = (b, q) => q.x + q.w / 2 > b.x && q.x + q.w / 2 < b.x + b.w && q.y + q.h / 2 > b.y && q.y + q.h / 2 < b.y + b.h;
  const holdsWords = (s, l) => s.kind === 'sp' && s.box.w > 0.15 && s.box.h > 0.12 && (Boolean(s.text) || l.some((q) => q !== s && q.text && q.box && inside(s.box, q.box)));
  for (const c of spread) { const here = new Set(), all = shapesOf(c.slide, c); for (const s of all) { if (s.ph || !visible(s.box) || s.kind === 'frame') continue; const e = s.el && !(s.box.w < 5 && s.box.h < 0.9 && s.box.x > 0.02 && s.box.x + s.box.w < W - 0.02 && holdsWords(s, all)) && key(s), t = s.text && !s.fld && LEGAL.test(s.text) && `t:${s.text}|${near(s.box.x)}|${near(s.box.y)}`; for (const [k, make] of [[e, () => put(s)], [t, () => words(s, c)]]) if (k && !here.has(k)) { here.add(k); const x = seen.get(k) || { n: 0, make }; x.n++; seen.set(k, x); } } }
  const often = Math.max(2, Math.ceil(spread.length * 0.6)), repeated = [...seen.values()].filter((x) => x.n >= often).map((x) => x.make()).filter((e) => e && !watermark(e));
  // Content goes in the middle of the page: of what stands there only panels that fill the page are kept.
  const middle = (e) => e.x > 0.35 && e.x + e.w < W - 0.35 && e.y > 1.75 && e.y + e.h < 6.55, full = (e) => e.w > W * 0.85 && e.h > H * 0.85;
  const inMargin = (e) => full(e) || e.y + e.h <= 2 || e.y >= 6.2 || e.x + e.w <= 1.2 || e.x >= W - 1.2 || (e.w > W * 0.85 && e.h < 0.1);
  const bgs = new Map(); for (const c of spread) { const b = background(c), k = JSON.stringify(b), x = bgs.get(k) || { n: 0, b }; x.n++; bgs.set(k, x); }
  const pageBg = [...bgs.values()].sort((a, b) => b.n - a.n)[0]?.b || background(pageAt);
  const pageEls = [...behind(pageAt).filter((e) => !middle(e)), ...repeated.filter(inMargin)].slice(0, MAX_SHAPES);

  // ---- titles: from the placeholder, or else the largest words near the top of the slides
  const biggest = (c, top) => shapesOf(c.slide, c).filter((s) => s.text && s.box && visible(s.box) && (!top || s.box.y < 1.7)).map((s) => { const r = s.words.flatMap((p) => p.runs).filter((x) => x.text.trim()).sort((a, b) => b.size - a.size)[0]; return { box: s.box, color: r.color, font: r.font, size: r.size * K, align: s.words.find((p) => p.runs.length)?.align || 'left', anchor: s.anchor, n: s.text.length, letters: (s.text.match(/\p{L}/gu) || []).length }; }).filter((s) => s.n > 2 && s.letters > 3).sort((a, b) => b.size - a.size)[0] || null;
  const common = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); if (k !== null && k !== undefined) m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; };
  const hasTitle = (c) => shapesOf(c.slide, c).some((s) => TITLE.has(s.ph?.type) && s.text);
  const titles = spread.filter(hasTitle).map((c) => holder(c, (q) => TITLE.has(q.type))).filter((t) => t?.box), drawn = spread.map((c) => biggest(c, true)).filter(Boolean);
  let title = null;
  if (titles.length >= spread.length / 2 && titles.length) { const at = common(titles, (t) => `${near(t.box.x)},${near(t.box.y)}`); title = { ...titles.find((t) => `${near(t.box.x)},${near(t.box.y)}` === at), color: common(titles, (t) => t.color), font: common(titles, (t) => t.font) }; }
  else if (drawn.length) { const at = common(drawn, (t) => `${near(t.box.x)},${near(t.box.y)}`), l = drawn.filter((t) => `${near(t.box.x)},${near(t.box.y)}` === at); title = { ...l[0], color: common(l, (t) => t.color), font: common(drawn, (t) => t.font) }; }
  else title = holder(pageAt, (q) => TITLE.has(q.type));
  const body = holder(pageAt, (q) => !q.type || q.type === 'body' || q.type === 'obj'), footer = holder(pageAt, (q) => q.type === 'ftr'), number = holder(pageAt, (q) => q.type === 'sldNum');

  // ---- the cover: its artwork may sit on the slide itself
  const front = coverAt.slide ? shapesOf(coverAt.slide, coverAt) : [], coverBg = background(coverAt), big = coverAt.slide && biggest(coverAt, false);
  let ct = !coverAt.slide || hasTitle(coverAt) ? holder(coverAt, (q) => TITLE.has(q.type)) : null; if (!ct?.box || (big && big.size > ct.size * 1.3)) ct = big || ct;
  // A cover that is one picture has its old title in it, so it is not used.
  const baked = front.some(whole) && !front.some((s) => s.text); if (baked) { ct = null; left.add('the cover, because it is one picture with its old title in it'); }
  // A file may open with a page of content; that page is no cover.
  const inner = !baked && coverAt.slide && ct?.box && ct.box.y < 1.3 && ct.size < 44; if (inner) left.add('the first page, because it is not a cover; reports get a plain cover in these colours');
  const plain = baked || inner;
  // Cards that held the old cover's words would stand empty; a panel under the title and artwork at an edge stay.
  const card = (s) => s.box.w * s.box.h < 20 && s.box.x > 0.02 && s.box.x + s.box.w < W - 0.02 && holdsWords(s, front) && !(ct?.box && inside(s.box, ct.box));
  const coverOwn = plain ? [] : front.filter((s) => visible(s.box) && (s.kind === 'pic' || !s.ph) && !card(s)).map((s) => { if (s.miss) left.add(s.miss); return s.el && put(s); }).filter(Boolean);
  const coverEls = [...(inner ? [] : behind(coverAt)), ...coverOwn].slice(0, MAX_SHAPES);
  const sub = holder(coverAt, (q) => q.type === 'subTitle' || q.type === 'body');

  // ---- the colours and fonts in use
  const uses = new Map(), faces = new Map(), inks = new Map(), add = (m, k, n) => k && m.set(k, (m.get(k) || 0) + n);
  const vivid = (hex) => { const [, , l] = toHsl(hex), v = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) > 50 && l > 0.08 && l < 0.92; };
  for (const c of chains) for (const s of shapesOf(c.slide, c)) {
    const f = s.el?.fill; if (f?.color && vivid(f.color)) add(uses, f.color, Math.min(12, s.box.w * s.box.h) * (f.a ?? 1));
    for (const p of s.words || []) for (const r of p.runs) { const n = r.text.trim().length; if (!n) continue; add(faces, fontName(r.font), n); if (vivid(r.color)) add(uses, r.color, Math.min(1.5, n * 0.02)); else add(inks, r.color, n); }
  }
  for (const e of [...pageEls, ...coverEls]) if (e.t === 'deco' && e.fill?.color && vivid(e.fill.color)) add(uses, e.fill.color, Math.min(30, e.w * e.h) * 3);
  const scheme = pageAt.ctx.scheme, branded = ['accent1', 'accent2', 'accent3', 'accent4'].map((k) => scheme[k]).filter((x) => x && vivid(x) && !STOCK.has(x)), total = [...uses.values()].reduce((a, b) => a + b, 0);
  branded.forEach((x, i) => add(uses, x, (total || 1) * [0.35, 0.12, 0.06, 0.04][i]));
  const colors = [...uses].filter(([x]) => !STOCK.has(x) || !branded.length).sort((a, b) => b[1] - a[1]).map(([x]) => x), top = [...faces].sort((a, b) => b[1] - a[1])[0]?.[0];
  const themeFont = pageAt.theme.minor, font = top && (STOCK_FONTS.has(themeFont) || faces.get(top) > (faces.get(themeFont) || 0)) ? top : themeFont;
  let head = fontName(title?.font) || pageAt.theme.major; if (STOCK_FONTS.has(head) && !STOCK_FONTS.has(font)) head = font;

  // What the content pages stand on: a panel over the whole page counts, not the background under it.
  const avg = (f) => (f?.color ? mix('FFFFFF', f.color, f.a ?? 1) : f?.grad ? f.grad.stops.reduce((a, s, i) => (i ? mix(a, s.color, 1 / (i + 1)) : s.color), null) : null);
  const ground = (bg, els) => { const cover = els.filter((e) => e.t === 'deco' && full(e) && e.fill && (e.fill.a ?? 1) > 0.6 && [[0.25, 0.4], [0.5, 0.5], [0.5, 0.75], [0.75, 0.6]].filter(([x, y]) => covers(e, x * W, y * H)).length > 2).at(-1); /* a frame round the page is no ground */ return cover ? avg(cover.fill) : avg(bg); };
  const textInk = [...inks].sort((a, b) => b[1] - a[1])[0]?.[0] || scheme[pageAt.ctx.map.tx1] || '000000';
  const said = (hex) => (luminance(hex) > 0.5 ? '1B1F27' : 'FFFFFF'); // behind a picture: what the words on it tell
  const pageGround = ground(pageBg, pageEls), coverGround = ground(coverBg, coverEls);
  const art = coverEls.filter((e) => e.t === 'deco').reduce((n, e) => n + (Math.min(W, e.x + e.w) - Math.max(0, e.x)) * (Math.min(H, e.y + e.h) - Math.max(0, e.y)) * (e.fill ? e.fill.a ?? 1 : 0), 0);
  const clean = String(name).replace(/\.(pptx|potx|ppsx)$/i, '').replace(/[\x00-\x1f_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const spot = (t) => t && t.box && { x: r3(t.box.x), y: r3(t.box.y), w: r3(t.box.w), h: r3(t.box.h), color: t.color, align: t.align, anchor: t.anchor, size: r3(t.size) };
  const look = {
    v: 1, primary: colors[0] || (scheme.accent1 && vivid(scheme.accent1) ? scheme.accent1 : null), colors: colors.slice(0, 6), font, head,
    page: { bg: pageBg, els: pageEls, ground: pageGround || said(textInk), pictured: !pageGround, ink: textInk, title: spot(title), body: spot(body), footer: spot(footer), number: spot(number) },
    cover: { bg: coverBg, els: coverEls, ground: coverGround || said(ct?.color || 'FFFFFF'), pictured: !coverGround, title: spot(ct), sub: spot(sub), art: !plain && (art > W * H * 0.2 || !coverBg.color || contrast(avg(coverBg), pageGround || 'FFFFFF') > 1.6) },
  };
  const used = new Set(JSON.stringify(look).match(/"asset":"a\d+"/g)?.map((x) => x.slice(9, -1)) || []);
  for (const k of Object.keys(assets)) if (!used.has(k)) delete assets[k];
  if (!same) left.add(`its own slide shape (${r3(w0)} × ${r3(h0)} inches): reports are always widescreen`);
  return { name: clean || 'Template', look, assets, slides: slides.length, left: [...left], hash: crypto.createHash('sha256').update(buf).digest('hex') };
}
