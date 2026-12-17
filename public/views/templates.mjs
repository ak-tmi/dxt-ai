// Report templates: PowerPoint files and Google Slides links whose look reports can take, next to the brand's own look.
// The design of a file is used (background, artwork, colours, fonts, logo), never its old words.
import { html, useApp, useData, api, qs, useState, useEffect, useRef } from '../lib.mjs';
import { Loading, ErrorBox } from '../components.mjs';
import { Page, ReportBrand, useFonts } from './deck.mjs';

const FIELD = 'height: 40px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; box-sizing: border-box; width: 100%';
const MAX_FILE = 60 * 1024 * 1024;
const LINK = 'border: 0; background: transparent; padding: 0; color: var(--accent-text); font: inherit; font-size: 12px; font-weight: 700';

// The cover and one page in a template, with stand-in words. picture: the post picture the cover would carry.
export function LookPreview({ id, title, period, picture, onData, stamp = 0, pages = 2 }) {
  const { data, error, reload } = useData(`/api/report-templates/${encodeURIComponent(id)}/preview?${qs({ title, period, v: stamp })}`), ref = useRef(null), [width, setWidth] = useState(0);
  useFonts(data?.theme);
  useEffect(() => { if (data) onData?.(data); }, [data]);
  useEffect(() => { if (!ref.current) return undefined; const o = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width))); o.observe(ref.current); return () => o.disconnect(); }, []);
  const ctx = data && { ...data, base: `/api/report-templates/${encodeURIComponent(data.id)}/asset`, stamp };
  const slide = (s) => (picture && s.layout === 'cover' ? { ...s, els: s.els.map((e) => (e.name === 'Cover picture' ? { t: 'image', x: e.x, y: e.y, w: e.w, h: e.h, src: picture, alt: 'Cover picture' } : e)) } : s);
  return html`<div ref=${ref} style="display: flex; flex-direction: column; gap: 10px; width: 100%">${error ? html`<${ErrorBox} error=${error} onRetry=${reload} />` : !data || data.id !== id ? html`<div style="aspect-ratio: 16 / 9; border-radius: 6px; background: var(--chip)"></div>` : width ? data.slides.slice(0, pages).map((s) => html`<${Page} key=${s.id} s=${slide(s)} ctx=${ctx} width=${width} />`) : null}</div>`;
}

// The template of a new report, in its settings.
export function LookPicker({ looks, value, onPick }) {
  const list = looks.data?.templates || [];
  return html`<div><label for="rep-look" style="display: block; font-size: 12px; color: var(--muted); margin-bottom: 6px">Report template</label>
    <select id="rep-look" value=${value || ''} disabled=${!list.length} onChange=${(e) => onPick(e.currentTarget.value)} style=${FIELD}>${list.map((x) => html`<option value=${x.id}>${x.name}${x.id === looks.data.default ? ' (default)' : ''}</option>`)}</select>
    <a href="/setup#report-template" style="display: inline-block; margin-top: 6px; font-size: 12px; font-weight: 600; color: var(--accent-text)">Upload or manage templates</a></div>`;
}

function Card({ t, isDefault, reload }) {
  const { notify } = useApp(), [edit, setEdit] = useState(null), [busy, setBusy] = useState(false), [stamp, setStamp] = useState(0), [sure, setSure] = useState(false);
  const act = async (fn, msg) => { setBusy(true); try { await fn(); setEdit(null); setStamp((n) => n + 1); reload(); notify({ msg }); } catch (e) { notify({ msg: e.message }); } setBusy(false); };
  const put = (body) => api(`/api/report-templates/${t.id}`, { method: 'POST', body });
  return html`<li class="glass" style="border-radius: 20px; padding: 14px; display: flex; flex-direction: column; gap: 12px; min-width: 0">
    <${LookPreview} id=${t.id} stamp=${`${stamp}${t.unread?.length ? 'u' : ''}`} />
    ${edit ? html`<form style="display: flex; flex-direction: column; gap: 10px" onSubmit=${(e) => { e.preventDefault(); act(() => put(edit), 'Template saved. New reports use it like this.'); }}>
        <label style="font-size: 12px; color: var(--muted)">Name<input type="text" maxlength="60" required value=${edit.name} onInput=${(e) => setEdit({ ...edit, name: e.currentTarget.value })} style=${`${FIELD}; margin-top: 6px`} /></label>
        <label style="font-size: 12px; color: var(--muted)">Main colour of charts and headings<span style="display: flex; gap: 8px; margin-top: 6px"><input type="color" aria-label="Pick the main colour" value=${`#${edit.color || t.shown || '1F4E79'}`} onInput=${(e) => setEdit({ ...edit, color: e.currentTarget.value.slice(1).toUpperCase() })} style="flex: none; width: 48px; height: 40px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface2); padding: 4px; box-sizing: border-box" />
          <span style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center">${t.colors.map((c) => html`<button type="button" aria-label=${`Use #${c}`} aria-pressed=${(edit.color || t.shown) === c} onClick=${() => setEdit({ ...edit, color: c })} style=${`width: 28px; height: 28px; border-radius: 999px; background: #${c}; border: 2px solid ${(edit.color || t.shown) === c ? 'var(--text)' : 'var(--border)'}`}></button>`)}</span></span></label>
        <span style="display: flex; gap: 14px; align-items: center"><button disabled=${busy} style="height: 36px; padding: 0 16px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 13px; font-weight: 700">Save</button><button type="button" style=${LINK} onClick=${() => setEdit(null)}>Cancel</button></span></form>`
      : html`<div style="min-width: 0"><div style="display: flex; align-items: center; gap: 8px"><b style="min-width: 0; font-size: 14px; overflow-wrap: anywhere">${t.name}</b>${isDefault ? html`<span style="flex: none; padding: 1px 8px; border-radius: 999px; background: var(--pos-soft); color: var(--pos-text); font-size: 11px; font-weight: 700">Default</span>` : null}</div>
        <div style="margin-top: 2px; font-size: 12px; color: var(--muted)">${t.standard ? 'Your brand name, colour and logo' : html`${t.source === 'google' ? (t.url ? html`<a href=${t.url} target="_blank" rel="noopener noreferrer" style="color: var(--accent-text); font-weight: 600">Google Slides</a>` : 'Google Slides') : 'PowerPoint'} · ${t.head === t.font ? t.font : `${t.head} and ${t.font}`}${t.by ? ` · added by ${t.by}` : ''}`}</div>
        ${t.notes?.length ? html`<div style="margin-top: 6px; font-size: 12px; line-height: 1.45; color: var(--muted)">Left out: ${t.notes.join('; ')}.</div>` : null}</div>
      <div style="display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: auto">
        ${sure ? html`<span style="font-size: 12px; color: var(--muted)">Remove this template? Reports made with it stay as they are.</span><button type="button" disabled=${busy} style=${`${LINK}; color: var(--neg-text)`} onClick=${() => act(() => api(`/api/report-templates/${t.id}`, { method: 'DELETE' }), 'Template removed.')}>Remove</button><button type="button" style=${LINK} onClick=${() => setSure(false)}>Keep</button>`
          : html`${!isDefault ? html`<button type="button" disabled=${busy} style=${LINK} onClick=${() => act(() => api('/api/report-template-default', { method: 'POST', body: { id: t.id } }), `New reports start with “${t.name}”.`)}>Make default</button>` : null}
            ${t.standard ? html`<a href="#brand-look" onClick=${(e) => { e.preventDefault(); document.getElementById('brand-look')?.scrollIntoView({ block: 'start' }); }} style=${LINK}>Change</a>` : html`<button type="button" style=${LINK} onClick=${() => setEdit({ name: t.name, color: t.color })}>Name and colour</button><button type="button" style=${LINK} onClick=${() => setSure(true)}>Remove</button>`}`}
      </div>`}
  </li>`;
}

// The colours of a picture on a grid of 32 × 18, and how see-through it is, so words on it can be given a colour that reads.
async function readTones(id, keys) {
  const tones = {}, cv = document.createElement('canvas'); cv.width = 32; cv.height = 18; const g = cv.getContext('2d', { willReadFrequently: true });
  for (const k of keys) {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `/api/report-templates/${id}/asset/${k}`; });
    g.clearRect(0, 0, 32, 18); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, 32, 18); const d = g.getImageData(0, 0, 32, 18).data; let s = '';
    for (let i = 0; i < d.length; i += 4) s += [d[i], d[i + 1], d[i + 2], d[i + 3]].map((v) => v.toString(16).padStart(2, '0')).join(''); tones[k] = s.toUpperCase();
  }
  await api(`/api/report-templates/${id}`, { method: 'POST', body: { tones } });
}

export function ReportTemplates() {
  const { notify } = useApp(), d = useData('/api/report-templates'), [busy, setBusy] = useState(''), [error, setError] = useState(null), [url, setUrl] = useState(''), [over, setOver] = useState(false), [brandV, setBrandV] = useState(0);
  // Pictures behind whole pages are read once, right after the upload; until then the preview waits.
  const tried = useRef(new Set());
  useEffect(() => { const todo = (d.data?.templates || []).filter((t) => t.unread?.length && !tried.current.has(t.id)); if (!todo.length) return; for (const t of todo) tried.current.add(t.id); Promise.all(todo.map((t) => readTones(t.id, t.unread).catch(() => {}))).then(d.reload); }, [d.data]);
  const added = (n) => { d.reload(); notify({ msg: n === 1 ? 'Template added. Check its preview below.' : `${n} templates added. Check their previews below.` }); };
  const upload = async (files) => {
    const list = [...files]; if (!list.length || busy) return; setError(null); let n = 0; const bad = [];
    for (const f of list) {
      setBusy(`Reading ${f.name}…`);
      try {
        if (f.size > MAX_FILE) throw new Error('This file is over 60 MB. Remove some pictures from it first.');
        const res = await fetch('/api/report-templates', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(f.name) }, body: f }), out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || 'The file could not be read'); n++;
      } catch (e) { bad.push(list.length > 1 ? `${f.name}: ${e.message}` : e.message); }
    }
    setBusy(''); if (bad.length) setError(bad.join(' ')); if (n) added(n);
  };
  const link = async (e) => { e.preventDefault(); if (!url.trim() || busy) return; setError(null); setBusy('Getting the file from Google Slides…'); try { await api('/api/report-templates', { method: 'POST', body: { url: url.trim() } }); setUrl(''); added(1); } catch (x) { setError(x.message); } setBusy(''); };
  const pick = (e) => { const files = [...e.currentTarget.files]; e.currentTarget.value = ''; upload(files); };
  return html`<section id="report-template" class="glass" aria-labelledby="rt-h" style="border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 16px">
    <div><h2 id="rt-h" style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em">Report Template</h2>
      <p style="margin: 4px 0 0; font-size: 13px; line-height: 1.5; color: var(--muted)">Upload your own slide design and reports are made in it: its background, artwork, colours, fonts and logo. The words and figures of the file are not used. Pick a template when you create a report, or change it later beside the report.</p></div>
    <div style="display: flex; flex-wrap: wrap; gap: 14px">
      <label onDragOver=${(e) => { e.preventDefault(); setOver(true); }} onDragLeave=${() => setOver(false)} onDrop=${(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }} class="drop-file" style=${`flex: 1 1 280px; min-width: 0; box-sizing: border-box; padding: 18px; border-radius: 16px; border: 2px dashed ${over ? 'var(--cta)' : 'var(--border)'}; cursor: pointer; display: flex; flex-direction: column; justify-content: center; gap: 4px`}><b style="font-size: 14px">Upload PowerPoint files</b><span style="font-size: 12px; color: var(--muted)">Choose or drop .pptx or .potx files, up to 60 MB each</span><input type="file" multiple accept=".pptx,.potx,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.presentationml.template" class="sr" disabled=${Boolean(busy)} onChange=${pick} /></label>
      <form onSubmit=${link} style="flex: 1 1 320px; min-width: 0; box-sizing: border-box; padding: 18px; border-radius: 16px; background: var(--chip); display: flex; flex-direction: column; gap: 8px">
        <label style="font-size: 14px; font-weight: 700">Paste a Google Slides link<input type="url" maxlength="500" value=${url} onInput=${(e) => setUrl(e.currentTarget.value)} placeholder="https://docs.google.com/presentation/d/…" style=${`${FIELD}; margin-top: 8px; font-weight: 400`} /></label>
        <span style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px"><span style="flex: 1 1 180px; font-size: 12px; line-height: 1.4; color: var(--muted)">The file must be shared with “Anyone with the link”.</span><button disabled=${!url.trim() || Boolean(busy)} style=${`height: 36px; padding: 0 16px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 13px; font-weight: 700; opacity: ${!url.trim() || busy ? 0.5 : 1}`}>Add</button></span></form>
    </div>
    ${busy ? html`<p role="status" style="margin: 0; font-size: 13px; color: var(--muted)">${busy}</p>` : null}
    ${error ? html`<p role="alert" style="margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--neg-soft); color: var(--neg-text); font-size: 13px; line-height: 1.5">${error}</p>` : null}
  </section>
  ${d.error ? html`<${ErrorBox} error=${d.error} onRetry=${d.reload} />` : !d.data ? html`<${Loading} />` : html`<ul aria-label="Templates" style="list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 14px">
    ${d.data.templates.map((t) => html`<${Card} key=${t.standard ? `standard-${brandV}` : t.id} t=${t} isDefault=${d.data.default === t.id} reload=${d.reload} />`)}</ul>`}
  <${ReportBrand} onSaved=${() => setBrandV((n) => n + 1)} />`;
}
