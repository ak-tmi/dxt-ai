// Report decks: the pages on screen and for print (PDF), drawn from the same description as the slide files.
import { html, useApp, useData, api, fmtN, useState, useEffect, useRef, pref } from '../lib.mjs';
import { Loading, ErrorBox } from '../components.mjs';
import { WithAgent } from './reportagent.mjs';

const PX = 96, W = 13.333, H = 7.5; // a page is 13.33 × 7.5 inches
const box = (e) => `position:absolute;left:${e.x * PX}px;top:${e.y * PX}px;width:${e.w * PX}px;height:${e.h * PX}px;`;
const ALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end' };

const alpha = (hex, a = 1) => `rgba(${[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`;
const family = (f) => `"${String(f || 'Arial').replace(/["\\;{}<>]/g, '')}",Arial,Helvetica,sans-serif`;
const src = (ctx, key) => `${ctx.base || `/api/reports/${ctx.id}/asset`}/${key}${ctx.stamp ? `?v=${ctx.stamp}` : ''}`;
// How a template fills a shape or a page: a colour, a gradient or a picture, each of which may be see-through.
const paint = (f) => (f?.color ? `background:${alpha(f.color, f.a)};` : f?.grad ? `background:${f.grad.radial ? 'radial-gradient(circle at center' : `linear-gradient(${f.grad.angle + 90}deg`},${f.grad.stops.map((g) => `${alpha(g.color, g.a)} ${Math.round(g.at * 1000) / 10}%`).join(',')});` : '');
function Filled({ f, ctx }) {
  if (!f?.asset) return null;
  const { l = 0, t = 0, r = 0, b = 0 } = f.crop || {}, w = 100 / (1 - l - r), h = 100 / (1 - t - b);
  return html`<img src=${src(ctx, f.asset)} alt="" style=${`position:absolute;max-width:none;left:${-l * w}%;top:${-t * h}%;width:${w}%;height:${h}%;opacity:${f.a ?? 1}`} />`;
}
// A piece of a template's artwork, in its own outline, turned and mirrored as it is there.
function Deco({ e, ctx }) {
  const w = e.w * PX, h = e.h * PX, d = e.geom === 'path' ? e.d.map(([c, ...n]) => c + n.map((v, i) => Math.round(v * (i % 2 ? h : w) * 100) / 100).join(' ')).join('') : null;
  const cut = d ? `clip-path:path("${d}");` : e.geom === 'ellipse' ? 'border-radius:50%;' : e.geom === 'round' ? `border-radius:${e.r * PX}px;` : '', turn = e.rot || e.flipH || e.flipV ? `transform:rotate(${e.rot || 0}deg) scale(${e.flipH ? -1 : 1},${e.flipV ? -1 : 1});` : '';
  const lw = e.line ? (e.line.w / 72) * PX : 0, pen = e.line && { fill: 'none', stroke: `#${e.line.color}`, 'stroke-opacity': e.line.a ?? 1, 'stroke-width': lw };
  return html`<div aria-hidden="true" style=${`${box(e)}${turn}`}>
    ${e.fill && e.geom !== 'line' ? html`<div style=${`position:absolute;inset:0;overflow:hidden;${cut}${paint(e.fill)}`}><${Filled} f=${e.fill} ctx=${ctx} /></div>` : null}
    ${pen ? html`<svg width=${Math.max(w, 1)} height=${Math.max(h, 1)} style="position:absolute;left:0;top:0;overflow:visible">${d ? html`<path d=${d} ...${pen} />` : e.geom === 'line' ? html`<line x1="0" y1="0" x2=${w} y2=${h} ...${pen} />` : e.geom === 'ellipse' ? html`<ellipse cx=${w / 2} cy=${h / 2} rx=${w / 2} ry=${h / 2} ...${pen} />` : html`<rect width=${w} height=${h} rx=${e.geom === 'round' ? e.r * PX : 0} ...${pen} />`}</svg>` : null}</div>`;
}

function El({ e, ctx }) {
  const col = (c) => (String(c).startsWith('#') ? c : `#${ctx.theme.colors[c] || (c === 'bg' ? 'FFFFFF' : ctx.theme.colors.ink)}`);
  if (e.t === 'deco') return html`<${Deco} e=${e} ctx=${ctx} />`;
  if (e.t === 'rect') return html`<div style=${`${box(e)}background:${col(e.fill)}`}></div>`;
  if (e.t === 'group') return html`<div role="img" aria-label=${e.alt || e.name}>${e.els.map((x) => html`<${El} e=${x} ctx=${ctx} />`)}</div>`;
  if (e.t === 'image') {
    const img = html`<img src=${e.src || src(ctx, e.asset)} alt=${e.alt || ''} style=${`${box(e)}object-fit:${e.fit === 'contain' ? 'contain' : 'cover'};object-position:${e.fit === 'contain' ? '0 0' : `50% ${(e.focus ?? 0.5) * 100}%`}`} />`;
    return e.href ? html`<a href=${e.href} target="_blank" rel="noopener noreferrer">${img}</a>` : img;
  }
  if (e.t === 'text') return html`<div style=${`${box(e)}display:flex;flex-direction:column;justify-content:${ALIGN[e.valign] || 'flex-start'};text-align:${e.align || 'left'}`}>${e.paras.map((p) => {
    const inner = (p.runs || [{ text: p.text }]).map((r) => { const s = `${r.color ? `color:${col(r.color)};` : ''}${r.bold !== undefined ? `font-weight:${r.bold ? 700 : 400};` : ''}${r.size ? `font-size:${(r.size / 72) * PX}px;` : ''}`; return r.href ? html`<a href=${r.href} target="_blank" rel="noopener noreferrer" style=${`${s}text-decoration:underline`}>${r.text}</a>` : html`<span style=${s}>${r.text}</span>`; });
    const style = `margin:0 0 ${((p.after || 0) / 72) * PX}px;font-size:${(p.size / 72) * PX}px;font-weight:${p.bold ? 700 : 400};color:${col(p.color)};line-height:1.17`;
    return e.ph === 'title' ? html`<h2 style=${`${style};letter-spacing:0;font-family:${family(ctx.theme.head)}`}>${inner}</h2>` : html`<p style=${style}>${inner}</p>`;
  })}</div>`;
  if (e.t === 'table') {
    const cell = (c, head) => { const k = typeof c === 'string' ? { text: c } : c; const st = `padding:0 ${0.06 * PX}px 0 ${(k.pad || 0) * PX}px;height:${e.rowH * PX}px;box-sizing:border-box;text-align:${k.align || 'left'};font-size:${((head ? e.size - 1 : e.size) / 72) * PX}px;font-weight:${head || k.bold ? 700 : 400};color:${col(head ? 'muted' : k.color || 'ink')};${k.fill ? `background:${col(k.fill)};` : ''}border-bottom:1px solid ${col(head ? 'muted' : k.fill ? 'bg' : 'line')};line-height:1.15;vertical-align:middle`; return head ? html`<th scope="col" style=${st}>${k.text}</th>` : html`<td style=${st}>${k.href ? html`<a href=${k.href} target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">${k.text}</a>` : k.text}</td>`; };
    return html`<table aria-label=${e.name} style=${`position:absolute;left:${e.x * PX}px;top:${e.y * PX}px;width:${e.cols.reduce((a, b) => a + b, 0) * PX}px;table-layout:fixed;border-collapse:collapse;font-variant-numeric:tabular-nums`}><colgroup>${e.cols.map((w) => html`<col style=${`width:${w * PX}px`} />`)}</colgroup><thead><tr>${e.head.map((c) => cell(c, true))}</tr></thead><tbody>${e.rows.map((r) => html`<tr>${r.map((c) => cell(c))}</tr>`)}</tbody></table>`;
  }
  return null;
}

// One page at its real size, scaled to the width it is given.
export function Page({ s, ctx, width }) {
  const k = width / (W * PX), cover = s.layout === 'cover', f = ctx.frame[cover ? 'cover' : 'page'], small = (at, text, align) => html`<${El} e=${{ t: 'text', ...at, h: 0.22, align, paras: [{ text, size: at.size, color: at.color || 'muted' }] }} ctx=${ctx} />`;
  return html`<section class="deck-page" data-page=${s.id} aria-label=${`Page ${s.no}: ${s.title}`} style=${`width:${width}px;height:${H * PX * k}px`}>
    <div style=${`position:absolute;left:0;top:0;width:${W * PX}px;height:${H * PX}px;overflow:hidden;transform:scale(${k});transform-origin:0 0;background:#${ctx.theme.colors.bg || 'fff'};color:#${ctx.theme.colors.ink};font-family:${family(ctx.theme.font)}`}>
      ${f.bg ? html`<div aria-hidden="true" style=${`position:absolute;inset:0;overflow:hidden;${paint(f.bg)}`}><${Filled} f=${f.bg} ctx=${ctx} /></div>` : null}
      ${f.els.map((e) => html`<${El} e=${e} ctx=${ctx} />`)}
      ${!cover && f.logo ? html`<${El} e=${{ t: 'image', asset: 'logo', ...f.logo, fit: 'contain', alt: `${ctx.theme.name} logo` }} ctx=${ctx} />` : null}
      ${s.els.map((e) => html`<${El} e=${e} ctx=${ctx} />`)}
      ${cover ? null : html`${small(f.foot, s.foot)}${small(f.num, String(s.no), 'right')}`}
    </div></section>`;
}
// Fonts of a template that can be shown anywhere are loaded; others show where they are installed, else as Arial.
export function useFonts(theme) {
  useEffect(() => { for (const f of theme?.web || []) { const id = `deck-font-${f.replace(/\W/g, '')}`; if (document.getElementById(id)) continue; const l = document.createElement('link'); l.id = id; l.rel = 'stylesheet'; l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@400;700&display=swap`; document.head.append(l); } }, [theme]);
}
const fontsReady = (theme) => Promise.race([new Promise((r) => setTimeout(r, 5000)), (async () => { for (const f of theme?.web || []) { const l = document.getElementById(`deck-font-${f.replace(/\W/g, '')}`); if (l && !l.sheet) await new Promise((r) => { l.onload = l.onerror = r; }); await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 16px "${f}"`))).catch(() => {}); } })()]);

const BTN = 'height: 44px; padding: 0 18px; border-radius: 999px; box-sizing: border-box; font-size: 14px; font-weight: 700; display: inline-flex; align-items: center; gap: 8px;';

// The first page as a small picture, for the list of reports.
export function Thumb({ id, at }) {
  const { data } = useData(`/api/reports/${id}/cover?v=${at || 0}`);
  useFonts(data?.theme);
  return data ? html`<${Page} s=${data.slide} ctx=${data} width=${128} />` : null;
}

// The report in the app: the agent on the left, the pages beside it, and the three formats on top.
export function DeckView({ report, back }) {
  const deck = useData(`/api/reports/${report.id}/deck`);
  const ref = useRef(null), go = useRef(null), [width, setWidth] = useState(0), [help, setHelp] = useState(false), [seen, setSeen] = useState(null), [open, setOpen] = useState(pref.get('reportAgent', true));
  useFonts(deck.data?.theme);
  const d = deck.data, show = (v) => { setOpen(v); pref.set('reportAgent', v); };
  useEffect(() => {
    if (!ref.current) return undefined;
    const o = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width))); o.observe(ref.current); return () => o.disconnect();
  }, [Boolean(d)]);
  // The page on screen: the one nearest the middle of the window. "This page" in a request means that one.
  useEffect(() => {
    if (!d || !width) return undefined;
    let due = 0; const look = () => { due = 0; const mid = innerHeight / 2; let best = null, gap = Infinity; for (const el of ref.current?.children || []) { const r = el.getBoundingClientRect(), g = r.top <= mid && r.bottom >= mid ? 0 : Math.min(Math.abs(r.top - mid), Math.abs(r.bottom - mid)); if (g < gap) { gap = g; best = el.dataset.page; } } setSeen(best); };
    const on = () => { due ||= requestAnimationFrame(look); }; on(); addEventListener('scroll', on, { passive: true }); addEventListener('resize', on);
    return () => { cancelAnimationFrame(due); removeEventListener('scroll', on); removeEventListener('resize', on); };
  }, [d, width]);
  // After a change the report loads again and the changed page comes into view, marked for a moment.
  useEffect(() => {
    if (!go.current || !d) return; const el = ref.current?.querySelector(`[data-page="${CSS.escape(go.current)}"]`); go.current = null; if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); el.classList.add('changed'); setTimeout(() => el.classList.remove('changed'), 2600);
  }, [d]);
  const at = d?.slides.find((s) => s.id === seen), title = d?.title || report.title;
  return html`
    <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
      <div style="min-width: 0; flex: 1 1 340px">${back}
        <h1 style="margin: 4px 0 0; font-family: var(--font-d); font-weight: 800; font-size: 28px; letter-spacing: -0.025em; line-height: 1.2">${title}</h1>
        <p style="margin: 6px 0 0; font-size: 13px; color: var(--muted)">${d ? `${d.slides.length} pages · ` : ''}${fmtN(report.params.total)} mentions, all counted</p></div>
      <div style="display: flex; flex-wrap: wrap; gap: 8px">
        ${!open ? html`<button type="button" onClick=${() => show(true)} style=${`${BTN} border: 1px solid var(--border); background: transparent; color: var(--text)`}>Edit with the agent</button>` : null}
        <a href=${`/print/report?id=${report.id}`} target="_blank" rel="noopener" style=${`${BTN} background: var(--cta); color: var(--on-cta)`}>PDF</a>
        <a href=${`/api/reports/${report.id}/deck.pptx`} download style=${`${BTN} border: 1px solid var(--border); color: var(--text)`}>PowerPoint</a>
        <a href=${`/api/reports/${report.id}/deck.pptx?for=slides`} download onClick=${() => setHelp(true)} style=${`${BTN} border: 1px solid var(--border); color: var(--text)`}>Google Slides</a>
      </div>
    </div>
    ${help ? html`<p role="status" style="margin: 0; padding: 12px 16px; border-radius: 14px; background: var(--chip); font-size: 13px; line-height: 1.5; color: var(--text)">The Google Slides file is downloading. Add it to Google Drive, open it, and choose File, Save as Google Slides. Text, tables and charts can all be edited there.</p>` : null}
    <${WithAgent} open=${open} report=${report} look=${d?.template?.id} page=${at ? { id: at.id, no: at.no, label: at.label } : null} onHide=${() => show(false)} onChange=${(p) => { go.current = p; deck.reload(); }}>
      ${deck.error ? html`<${ErrorBox} error=${deck.error} onRetry=${deck.reload} />` : !d ? html`<${Loading} />` : html`<div ref=${ref} style="display: flex; flex-direction: column; gap: 18px; width: 100%; max-width: 1180px; margin: 0 auto">
        ${width ? d.slides.map((s) => html`<${Page} key=${s.id} s=${s} ctx=${d} width=${width} />`) : null}</div>`}
    </${WithAgent}>`;
}

// The PDF: every page at full size on a page of its own; the browser's "Save as PDF" makes the file.
export function PrintReport() {
  const q = new URLSearchParams(location.search), id = q.get('id'), auto = q.get('autoprint') !== '0';
  const { data, error } = useData(id ? `/api/reports/${encodeURIComponent(id)}/deck` : null);
  const done = useRef(false); useFonts(data?.theme);
  useEffect(() => { document.documentElement.classList.add('print-page', 'print-deck'); return () => document.documentElement.classList.remove('print-page', 'print-deck'); }, []);
  useEffect(() => {
    if (!data || done.current) return;
    done.current = true; const was = document.title; document.title = data.title; // the file name the browser suggests
    Promise.all([Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))), fontsReady(data.theme)]).then(() => { document.documentElement.dataset.ready = '1'; if (auto) setTimeout(() => window.print(), 200); });
    addEventListener('beforeunload', () => { document.title = was; }, { once: true });
  }, [data]);
  if (error) return html`<p style="padding: 24px">Couldn't load the report: ${error.message}</p>`;
  if (!data) return html`<p style="padding: 24px">Loading…</p>`;
  return html`<div class="deck-print">${auto ? html`<div class="no-print sheet-bar" style="margin: 16px"><span>Choose "Save as PDF" in the print window. The page size is set for you.</span><button type="button" class="btn" onClick=${() => window.print()}>Print again</button></div>` : null}
    ${data.slides.map((s) => html`<${Page} s=${s} ctx=${data} width=${W * PX} />`)}</div>`;
}

// ---- Setup: the brand look of reports
// Trim a logo's plain margin, turn its white background clear, and read its main colour. Runs in the browser.
export async function readLogo(src) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file could not be read as a picture')); i.src = src; });
  const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
  const im = g.getImageData(0, 0, w, h), p = im.data, at = (x, y) => (y * w + x) * 4;
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)], white = corners.every((i) => p[i + 3] > 200 && Math.min(p[i], p[i + 1], p[i + 2]) > 240);
  const hist = new Map(); let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = at(x, y), lo = Math.min(p[i], p[i + 1], p[i + 2]), hi = Math.max(p[i], p[i + 1], p[i + 2]);
    if (p[i + 3] > 128 && hi - lo > 60) { const key = `${p[i] >> 3},${p[i + 1] >> 3},${p[i + 2] >> 3}`; const e = hist.get(key) || [0, 0, 0, 0]; e[0]++; e[1] += p[i]; e[2] += p[i + 1]; e[3] += p[i + 2]; hist.set(key, e); }
    if (p[i + 3] > 24 && !(white && lo > 236)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    // White fades to clear: the paler a pixel, the more transparent, with its colour restored.
    if (white && p[i + 3]) { const a = 255 - lo; if (a < 255) { const f = a / 255; for (const c of [0, 1, 2]) p[i + c] = f ? Math.max(0, Math.min(255, Math.round((p[i + c] - 255 * (1 - f)) / f))) : 255; p[i + 3] = a < 10 ? 0 : Math.round((p[i + 3] * a) / 255); } }
  }
  if (x1 < 0) throw new Error('The picture looks empty');
  g.putImageData(im, 0, 0);
  const out = document.createElement('canvas'); out.width = x1 - x0 + 1; out.height = y1 - y0 + 1; out.getContext('2d').drawImage(cv, -x0, -y0);
  const top = [...hist.values()].sort((a, b) => b[0] - a[0])[0];
  return { logo: out.toDataURL('image/png'), color: top ? [1, 2, 3].map((c) => Math.round(top[c] / top[0]).toString(16).padStart(2, '0')).join('').toUpperCase() : null };
}

export function ReportBrand({ onSaved = () => {} } = {}) {
  const { notify } = useApp();
  const brand = useData('/api/brand');
  const [draft, setDraft] = useState(null), [busy, setBusy] = useState(false), [v, setV] = useState(0);
  const b = brand.data, cur = { name: b?.name || '', color: b?.color || '', ...draft };
  const set = (o) => setDraft((d) => ({ ...d, ...o }));
  const use = async (src) => { setBusy(true); try { const r = await readLogo(src); set({ logo: r.logo, ...(r.color ? { color: r.color } : {}) }); } catch (e) { notify({ msg: e.message }); } setBusy(false); };
  const pick = (e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; if (f.size > 8e6) return notify({ msg: 'Keep the logo file under 8 MB.' }); const r = new FileReader(); r.onload = () => use(r.result); r.readAsDataURL(f); };
  const suggest = async () => { setBusy(true); try { const res = await fetch('/api/brand/suggestion'); if (!res.ok) throw new Error('No account picture was found for your brand; upload the logo instead.'); const bl = await res.blob(); const url = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(bl); }); await use(url); } catch (e) { notify({ msg: e.message }); setBusy(false); } };
  const save = async () => { setBusy(true); try { await api('/api/brand', { method: 'POST', body: { name: cur.name, ...(cur.color ? { color: cur.color } : {}), ...(draft?.logo !== undefined ? { logo: draft.logo } : {}) } }); setDraft(null); setV((x) => x + 1); brand.reload(); onSaved(); notify({ msg: 'Brand look saved. New reports use it.' }); } catch (e) { notify({ msg: e.message }); } setBusy(false); };
  const hex = /^#?[0-9a-f]{6}$/i.test(cur.color) ? `#${cur.color.replace('#', '')}` : null;
  const logo = draft?.logo !== undefined ? draft.logo : b?.hasLogo ? `/api/brand/logo?v=${v}` : null;
  const field = 'height: 40px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; box-sizing: border-box; width: 100%';
  return html`<section id="brand-look" class="glass" aria-labelledby="rb-h" style="border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 16px">
    <div><h2 id="rb-h" style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">Brand look</h2><p style="margin: 4px 0 0; font-size: 13px; color: var(--muted)">The name, colour and logo of your brand. Reports without a template of your own use this look; in a template, the name stays and the logo is added where the template has none. Reports already made keep the look they were made with.</p></div>
    ${!b ? html`<${Loading} />` : html`<div style="display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start">
      <div style="flex: 1 1 260px; max-width: 360px"><div style="height: 150px; border-radius: 14px; background: #fff; border: 1px solid var(--border); display: flex; align-items: center; justify-content: center; padding: 18px; box-sizing: border-box">${logo ? html`<img src=${logo} alt=${`${cur.name} logo`} style="max-width: 100%; max-height: 100%; object-fit: contain" />` : html`<span style="color: #5B616B; font-size: 13px">No logo yet</span>`}</div>
        <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px"><button type="button" class="btn" disabled=${busy} onClick=${suggest}>Use our account picture</button>
          <label class="btn" style="cursor: pointer">Upload logo<input type="file" accept="image/png,image/jpeg" class="sr" onChange=${pick} /></label></div></div>
      <div style="flex: 1 1 260px; max-width: 360px; display: flex; flex-direction: column; gap: 12px">
        <label style="font-size: 12px; color: var(--muted)">Brand name<input type="text" maxlength="40" value=${cur.name} onInput=${(e) => set({ name: e.currentTarget.value })} style=${`${field}; margin-top: 6px`} /></label>
        <label style="font-size: 12px; color: var(--muted)">Brand colour<span style="display: flex; gap: 8px; margin-top: 6px"><input type="color" aria-label="Pick the brand colour" value=${hex || '#1F4E79'} onInput=${(e) => set({ color: e.currentTarget.value.slice(1).toUpperCase() })} style="width: 48px; height: 40px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface2); padding: 4px; box-sizing: border-box" /><input type="text" maxlength="7" placeholder="#E4002B" value=${cur.color ? `#${cur.color.replace('#', '')}` : ''} onInput=${(e) => set({ color: e.currentTarget.value.replace('#', '') })} style=${field} /></span></label>
        <button type="button" disabled=${busy || !draft} onClick=${save} style=${`${BTN} justify-content: center; border: 0; background: var(--cta); color: var(--on-cta); opacity: ${busy || !draft ? 0.6 : 1}`}>Save the brand look</button>
      </div></div>`}
  </section>`;
}
