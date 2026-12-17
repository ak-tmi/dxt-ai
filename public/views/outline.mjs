// The outline of a new report: which pages of the template it has, in what order, and pages of the client's own.
import { html, api, useApp, useState, useEffect, useRef } from '../lib.mjs';

const MAX_OWN = 4;
const SMALL = 'height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 12px; font-weight: 600';
const FIELD = 'width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px';
const arrow = (d) => html`<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d=${d} /></svg>`;

// Every page of the template, those switched off included, in the order of a saved outline (or the template's own).
export function startOutline(tpl) {
  const all = tpl.pages.map((p) => ({ ...p, on: !tpl.outline }));
  if (!tpl.outline) return all;
  const list = tpl.outline.map((x, i) => (x.own ? { id: `own-${i}`, own: true, label: x.label, ask: x.ask, on: true } : { ...tpl.pages.find((p) => p.id === x.id), on: true })).filter((x) => x.label);
  all.forEach((p, i) => { if (!list.some((x) => x.id === p.id)) list.splice(list.findIndex((x) => x.id === all[i - 1]?.id) + 1, 0, p); });
  return list;
}
export const toSend = (list) => list.filter((x) => x.on).map((x) => (x.own ? { own: true, label: x.label, ask: x.ask } : { id: x.id }));

export function Outline({ tpl, list, setList, onSaved }) {
  const { notify } = useApp();
  const [form, setForm] = useState(null), [drag, setDrag] = useState(null), focus = useRef(null);
  useEffect(() => { if (focus.current) { document.getElementById(focus.current)?.focus(); focus.current = null; } });
  useEffect(() => { setForm(null); }, [tpl.id]);
  const on = list.filter((x) => x.on).length, plain = list.length === tpl.pages.length && list.every((x, i) => x.on && x.id === tpl.pages[i].id);
  const same = JSON.stringify(toSend(list)) === JSON.stringify(tpl.outline || tpl.pages.map((p) => ({ id: p.id })));
  const move = (from, to, key) => { if (to < 1 || to >= list.length || from === to) return; const next = list.slice(), [x] = next.splice(from, 1); next.splice(to, 0, x); if (key) focus.current = `ol-${x.id}-${to === 1 && key === 'up' ? 'down' : to === list.length - 1 && key === 'down' ? 'up' : key}`; setList(next); };
  const flip = (id) => { const next = list.map((x) => (x.id === id ? { ...x, on: !x.on } : x)); if (next.filter((x) => x.on).length < 2) return notify({ msg: 'A report needs at least one page besides the cover.' }); setList(next); };
  const keep = async (outline) => { try { await api('/api/reports/outline', { method: 'POST', body: { template: tpl.id, outline } }); onSaved(); notify({ msg: outline ? `New ${tpl.name} reports start with this outline.` : 'Back to the template’s own outline.' }); } catch (e) { notify({ msg: e.message }); } };
  const submit = (e) => {
    e.preventDefault(); const label = form.label.trim(), ask = form.ask.trim(); if (!label || !ask) return;
    if (form.id) setList(list.map((x) => (x.id === form.id ? { ...x, label, ask } : x)));
    else { const at = list.findIndex((x) => x.id === 'actions'), next = list.slice(); next.splice(at > 0 ? at : list.length, 0, { id: `own-${Date.now()}`, own: true, label, ask, on: true }); setList(next); }
    setForm(null);
  };
  let no = 0;
  return html`<section class="glass" aria-labelledby="ol-h" style="border-radius: 22px; padding: 18px; box-sizing: border-box; display: flex; flex-direction: column; gap: 12px">
    <div style="display: flex; align-items: baseline; justify-content: space-between; gap: 10px"><h2 id="ol-h" style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 15px; letter-spacing: -0.02em">Outline</h2>
      <span role="status" style="font-size: 12px; color: var(--label)">${on} ${on === 1 ? 'page' : 'pages'}</span></div>
    <ol class="outline">${list.map((x, i) => {
      if (x.on) no++;
      const fixed = x.id === 'cover';
      return html`<li key=${x.id} class=${`outline-row${x.on ? '' : ' off'}${drag === x.id ? ' drag' : ''}`} draggable=${!fixed && !form} onDragStart=${(e) => { setDrag(x.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.id); }} onDragEnd=${() => setDrag(null)}
        onDragOver=${(e) => { if (!drag) return; e.preventDefault(); const from = list.findIndex((y) => y.id === drag); if (from >= 0 && from !== i && i > 0) move(from, i); }} onDrop=${(e) => e.preventDefault()}>
        <span class="outline-no">${x.on ? no : '–'}</span>
        <span class="outline-name"><b>${x.label}</b><small>${x.own ? x.ask : x.about}</small></span>
        ${fixed ? html`<span style="font-size: 11px; color: var(--label); padding-right: 4px">Always first</span>` : html`
          ${x.own ? html`<button type="button" class="outline-btn" aria-label=${`Edit ${x.label}`} onClick=${() => setForm({ id: x.id, label: x.label, ask: x.ask })}>${arrow('M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z')}</button>` : null}
          <button type="button" id=${`ol-${x.id}-up`} class="outline-btn" aria-label=${`Move ${x.label} up`} disabled=${i === 1} onClick=${() => move(i, i - 1, 'up')}>${arrow('m6 15 6-6 6 6')}</button>
          <button type="button" id=${`ol-${x.id}-down`} class="outline-btn" aria-label=${`Move ${x.label} down`} disabled=${i === list.length - 1} onClick=${() => move(i, i + 1, 'down')}>${arrow('m6 9 6 6 6-6')}</button>
          ${x.own ? html`<button type="button" class="outline-btn" aria-label=${`Remove ${x.label}`} onClick=${() => setList(list.filter((y) => y.id !== x.id))}>${arrow('M18 6 6 18M6 6l12 12')}</button>`
            : html`<button type="button" role="switch" aria-checked=${x.on} aria-label=${`Include ${x.label}`} class="outline-switch" onClick=${() => flip(x.id)}><i></i></button>`}`}
      </li>`;
    })}</ol>
    ${form ? html`<form onSubmit=${submit} style="display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 14px; background: var(--chip)">
        <label style="font-size: 12px; color: var(--muted)">Page name<input type="text" maxlength="40" required value=${form.label} onInput=${(e) => { const label = e.currentTarget.value; setForm((f) => ({ ...f, label })); }} placeholder="Content plan" style=${`${FIELD}; margin-top: 6px`} ref=${(el) => { if (el && !form.label && !form.seen) { el.focus(); form.seen = true; } }} /></label>
        <label style="font-size: 12px; color: var(--muted)">What should it show?<textarea maxlength="400" required rows="3" value=${form.ask} onInput=${(e) => { const ask = e.currentTarget.value; setForm((f) => ({ ...f, ask })); }} placeholder="A table with one post idea per weekday, built on the themes that earned the most engagement" style=${`${FIELD}; margin-top: 6px; resize: vertical; line-height: 1.45`}></textarea></label>
        <div style="display: flex; gap: 8px"><button style=${`${SMALL}; border: 0; background: var(--cta); color: var(--on-cta); font-weight: 700`}>${form.id ? 'Save page' : 'Add page'}</button><button type="button" style=${SMALL} onClick=${() => setForm(null)}>Cancel</button></div>
      </form>`
      : html`<div style="display: flex; flex-wrap: wrap; gap: 8px">
        ${list.filter((x) => x.own).length < MAX_OWN ? html`<button type="button" style=${SMALL} onClick=${() => setForm({ label: '', ask: '' })}>+ Add your own page</button>` : null}
        ${!plain ? html`<button type="button" style=${SMALL} onClick=${() => setList(tpl.pages.map((p) => ({ ...p, on: true })))}>Reset</button>` : null}
        ${!same ? html`<button type="button" style=${SMALL} onClick=${() => keep(plain ? null : toSend(list))}>Save as my default</button>` : null}
      </div>`}
  </section>`;
}
