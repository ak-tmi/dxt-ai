// Setup → AI models: which model does each task, what it costs, and a search of the AI service's model list to pick
// another. Any signed-in user can change them; the AI credits allowance limits what they spend.
import { Loading, LoadingCard } from '../components.mjs';
import { html, useApp, useData, api, fmtN, fmtCredits, useState, useEffect } from '../lib.mjs';

const SECTION = 'border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 16px; min-width: 0';
const H2 = 'margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em', SUB = 'margin: 4px 0 0; font-size: 13px; color: var(--muted); max-width: 760px; line-height: 1.5';
const INPUT = 'padding: 0 12px; height: 38px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: 13px; box-sizing: border-box';
const PILL = 'padding: 2px 8px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 700; white-space: nowrap';
// Prices in the list are USD per token; shown as credits per million tokens.
const perM = (usd) => fmtCredits(usd * 1e6);
const price = (m) => (m ? `${perM(m.promptUsd)} in · ${perM(m.completionUsd)} out per 1M tokens` : 'Price not in the list');

export function AiModels() {
  const { notify } = useApp();
  const s = useData('/api/ai/models'), [pick, setPick] = useState(null), [busy, setBusy] = useState(false);
  if (!s.data) return s.error ? html`<section class="glass" style=${SECTION}><p style="margin: 0; color: var(--neg-text)">${s.error.message}</p></section>` : html`<${LoadingCard} label="Reading the model list" />`;
  const save = async (task, model, label) => {
    setBusy(true);
    try { await api('/api/ai/models', { method: 'POST', body: { task: task.key, model } }); notify({ msg: model ? `${task.label} now runs on ${model}.` : `${task.label} is back on its default, ${task.default}.` }); setPick(null); s.reload(); }
    catch (e) { notify({ msg: e.message }); } finally { setBusy(false); }
  };
  return html`<section id="models" class="glass" aria-labelledby="models-h" style=${SECTION}>
    <div><h2 id="models-h" style=${H2}>AI models</h2><p style=${SUB}>Each AI task runs on its own model. Pick another from the model list to trade quality, speed and cost. A change applies to the next request; nothing already written changes.${s.data.canChange ? '' : ' Only an admin can change them.'}</p></div>
    <div style="display: flex; flex-direction: column; gap: 10px">
      ${s.data.tasks.map((t) => html`<div style="padding: 14px; border-radius: 16px; background: var(--surface2); border: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; min-width: 0">
        <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px">
          <div style="flex: 1 1 260px; min-width: 0"><div style="font-size: 14px; font-weight: 700">${t.label}</div><div style="font-size: 12px; color: var(--muted); line-height: 1.45">${t.about}</div></div>
          <div style="flex: 1 1 260px; min-width: 0; display: flex; flex-direction: column; gap: 2px">
            <span style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px"><code style="font-size: 13px; font-weight: 700; overflow-wrap: anywhere">${t.model}</code><span style=${PILL}>${t.changed ? 'Changed' : 'Default'}</span></span>
            <span style="font-size: 12px; color: var(--label); font-variant-numeric: tabular-nums">${price(t.info)}</span>
          </div>
          ${s.data.canChange ? html`<span style="display: flex; gap: 6px">
            <button type="button" class="btn btn-sm" aria-expanded=${pick === t.key} onClick=${() => setPick(pick === t.key ? null : t.key)}>${pick === t.key ? 'Close' : 'Change'}</button>
            ${t.changed ? html`<button type="button" class="btn btn-sm" disabled=${busy} onClick=${() => save(t, null)}>Use default</button>` : null}</span>` : null}
        </div>
        ${pick === t.key ? html`<${Picker} task=${t} busy=${busy} onPick=${(id) => save(t, id)} />` : null}
      </div>`)}
    </div>
  </section>`;
}

// Search the model list. Models that can do the task come first, cheaper ones before dearer ones.
function Picker({ task, busy, onPick }) {
  const [q, setQ] = useState(''), [list, setList] = useState(null), [err, setErr] = useState(null);
  useEffect(() => {
    let on = true;
    const id = setTimeout(() => api(`/api/ai/models/search?task=${encodeURIComponent(task.key)}&q=${encodeURIComponent(q)}`).then((r) => on && (setList(r.models), setErr(null)), (e) => on && setErr(e.message)), q ? 250 : 0);
    return () => { on = false; clearTimeout(id); };
  }, [q]);
  return html`<div style="display: flex; flex-direction: column; gap: 8px">
    <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Search the model list
      <input type="search" value=${q} placeholder="For example: haiku, gemma, flash" onInput=${(e) => setQ(e.currentTarget.value)} style=${INPUT} autofocus /></label>
    ${err ? html`<p role="alert" style="margin: 0; font-size: 13px; color: var(--neg-text)">${err}</p>` : !list ? html`<${Loading} label="Searching the model list" />`
      : !list.length ? html`<p style="margin: 0; font-size: 13px; color: var(--muted)">No model matches “${q}”.</p>`
      : html`<div role="list" style="max-height: 360px; overflow-y: auto; border-radius: 12px; border: 1px solid var(--border)">${list.map((m) => html`<div role="listitem" style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 10px 12px; border-top: 1px solid var(--border)">
          <div style="flex: 1 1 240px; min-width: 0"><code style="font-size: 13px; font-weight: 700; overflow-wrap: anywhere">${m.id}</code><div style="font-size: 12px; color: var(--muted)">${m.name}${m.context ? ` · ${fmtN(m.context)} tokens of context` : ''}${m.input.length > 1 ? ` · takes ${m.input.join(', ')}` : ''}</div></div>
          <span style="font-size: 12px; color: var(--label); font-variant-numeric: tabular-nums">${price(m)}</span>
          ${m.id === task.model ? html`<span style=${PILL}>In use</span>` : html`<button type="button" class="btn btn-sm" disabled=${busy || !m.fits} title=${m.fits ? '' : `${task.label} needs a model that takes ${task.needs}`} onClick=${() => onPick(m.id)}>Use</button>`}
        </div>`)}</div>`}
  </div>`;
}
