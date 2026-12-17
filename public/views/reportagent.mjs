// The agent beside a report: the user says what to change, the server changes this one report, and the preview loads
// again. The template can be picked here too, at once and without the AI. Every request and its answer is kept with the report, and the last change can be undone.
import { html, fmtCredits, useApp, useData, api, streamEvents, aiUsed, useState, useEffect, useRef, useFitHeight } from '../lib.mjs';

const SPARK = (n = 16) => html`<svg aria-hidden="true" width=${n} height=${n} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/></svg>`;
// Progress of a request: what is happening, how far the bar is when the step starts and ends, and how long it usually takes.
const STEPS = { reading: ['Reading the report', 4, 14, 1], writing: ['Writing the change', 16, 62, 9], checking: ['Checking figures and layout', 66, 70, 0.6], correcting: ['Correcting what did not pass', 72, 82, 5], facts: ['Checking new lines against the data', 84, 94, 4], saving: ['Saving and refreshing the preview', 96, 99, 1] };
const IDEAS = { deck: ['Make the headlines shorter', 'Remove the page about competitors', 'Add a page with a content plan for next week', 'Rewrite the summary for senior management'], text: ['Make it shorter', 'Add a short summary at the top', 'Rewrite it for senior management'] };
const LINK = 'border: 0; background: transparent; padding: 0; color: var(--accent-text); font: inherit; font-size: 12px; font-weight: 700';

function Progress({ step }) {
  const [label, from, to, secs] = STEPS[step] || STEPS.reading, bar = useRef(null);
  // Runs to the end of the step in about the time it takes, slowing down, so the bar never claims more than was done.
  useEffect(() => {
    const el = bar.current; if (!el) return undefined;
    el.style.transition = 'width .25s linear'; el.style.width = `${from}%`;
    const id = setTimeout(() => { el.style.transition = `width ${secs}s cubic-bezier(.1,.7,.3,1)`; el.style.width = `${to}%`; }, 260);
    return () => clearTimeout(id);
  }, [step]);
  return html`<div style="display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border-radius: 14px; background: var(--chip)">
    <span role="status" style="font-size: 13px; font-weight: 600">${label}…</span>
    <div role="progressbar" aria-label="Changing the report" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${from} aria-valuetext=${label} style="height: 8px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--text) 14%, transparent)"><div ref=${bar} style="height: 100%; width: 0; border-radius: 999px; background: var(--cta)"></div></div></div>`;
}

// Makes a change permanent: the agent makes it again in every new report. The wording can be checked first.
function Permanent({ r, report, reload }) {
  const { notify } = useApp(), [text, setText] = useState(null), [fits, setFits] = useState(true), [busy, setBusy] = useState(false);
  const start = async () => { setBusy(true); try { const w = await api(`/api/reports/${report.id}/wording`, { method: 'POST', body: { revision: r.id } }); setText(w.text); setFits(w.fits); } catch { setText(r.prompt.slice(0, 400)); setFits(false); } finally { setBusy(false); aiUsed(); } };
  const act = async (fn, msg) => { setBusy(true); try { await fn(); setText(null); reload(); notify({ msg }); } catch (e) { notify({ msg: e.message }); } finally { setBusy(false); } };
  const line = 'padding-top: 8px; border-top: 1px solid var(--border); font-size: 12px';
  if (r.rule) return html`<span style=${`${line}; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px`}><b>In every new report</b><button type="button" style=${LINK} disabled=${busy} onClick=${() => act(() => api(`/api/reports/standing/${r.rule}`, { method: 'DELETE' }), 'New reports no longer get this change. Reports already made stay as they are.')}>Stop</button></span>`;
  if (text === null) return html`<span style=${line}><button type="button" style=${LINK} disabled=${busy} onClick=${start}>${busy ? 'Wording it for other weeks…' : 'Make this change in every new report'}</button></span>`;
  return html`<form style=${`${line}; display: flex; flex-direction: column; gap: 8px`} onSubmit=${(e) => { e.preventDefault(); act(() => api('/api/reports/standing', { method: 'POST', body: { text, revision: r.id } }), 'Saved. Every new report gets this change.'); }}>
    <label style="color: var(--muted)">In every new report, the agent will:<textarea rows="4" maxlength="400" required value=${text} onInput=${(e) => setText(e.currentTarget.value)} ref=${(el) => { if (el && !el.dataset.seen) { el.dataset.seen = '1'; el.focus(); } }} style="display: block; width: 100%; box-sizing: border-box; margin-top: 6px; padding: 8px 10px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; line-height: 1.45; resize: vertical"></textarea></label>
    <span style="color: var(--muted); line-height: 1.45">${fits ? '' : html`<b style="color: var(--neg-text)">Check this wording: it may only fit this report, not other weeks.</b> `}Applies to all report types and uses AI credits for each new report. Reports already made stay as they are.</span>
    <span style="display: flex; gap: 12px; align-items: center"><button disabled=${busy || !text.trim()} style="height: 32px; padding: 0 14px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 12px; font-weight: 700">Save for every report</button><button type="button" style=${LINK} onClick=${() => setText(null)}>Cancel</button></span>
  </form>`;
}

// A change of template carries over in another way: new reports start with that template.
function KeepTemplate({ report, look, looks, reloadLooks }) {
  const { notify } = useApp(), [busy, setBusy] = useState(false); if (!looks || !look) return null;
  const line = 'padding-top: 8px; border-top: 1px solid var(--border); font-size: 12px';
  if (looks.default === look) return html`<span style=${line}><b>New reports start with this template</b></span>`;
  const keep = async () => { setBusy(true); try { await api('/api/report-template-default', { method: 'POST', body: { report: report.id } }); reloadLooks(); notify({ msg: 'New reports start with this template.' }); } catch (e) { notify({ msg: e.message }); } setBusy(false); };
  return html`<span style=${line}><button type="button" style=${LINK} disabled=${busy} onClick=${keep}>Use this template for new reports too</button></span>`;
}
const onlyTemplate = (r) => r.changes.length > 0 && r.changes.every((c) => c.startsWith('Changed the template to '));

const me = (text) => html`<div style="align-self: flex-end; max-width: 88%; padding: 10px 14px; border-radius: 16px 16px 4px 16px; background: var(--cta); color: var(--on-cta); font-size: 13px; font-weight: 600; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere">${text}</div>`;
function Turn({ r, report, tz, canUndo, undo, busy, reload, ...looks }) {
  const [all, setAll] = useState(false);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(r.at));
  return html`${me(r.prompt)}
    <div style=${`display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border-radius: 4px 16px 16px 16px; background: var(--chip); font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; ${r.undone ? 'opacity: .6' : ''}`}>
      <span>${r.reply}</span>
      ${r.changes.length ? html`<ul style="margin: 0; padding: 0 0 0 16px; display: flex; flex-direction: column; gap: 2px; color: var(--muted); font-size: 12px">${(all ? r.changes : r.changes.slice(0, 5)).map((c) => html`<li>${c}</li>`)}</ul>` : null}
      ${r.changes.length > 5 && !all ? html`<button type="button" style=${`${LINK}; align-self: flex-start`} onClick=${() => setAll(true)}>${r.changes.length - 5} more changes</button>` : null}
      ${r.refused.length ? html`<div style="font-size: 12px; color: var(--neg-text)"><b>Not done</b><ul style="margin: 2px 0 0; padding: 0 0 0 16px">${r.refused.map((c) => html`<li>${c}</li>`)}</ul></div>` : null}
      <span style="display: flex; flex-wrap: wrap; gap: 2px 10px; font-size: 11px; color: var(--label)"><span>${r.user ? `${r.user} · ` : ''}${time}</span>${r.costUsd ? html`<span style="font-variant-numeric: tabular-nums">${fmtCredits(r.costUsd)} used</span>` : null}${r.undone ? html`<b>Undone</b>` : canUndo ? html`<button type="button" style=${LINK} disabled=${busy} onClick=${undo}>Undo</button>` : null}</span>
      ${r.changed && onlyTemplate(r) ? (canUndo ? html`<${KeepTemplate} report=${report} ...${looks} />` : null) : r.changed && (!r.undone || r.rule) ? html`<${Permanent} r=${r} report=${report} reload=${reload} />` : null}
    </div>`;
}

// page: { id, no, label } of the page on screen. onChange(pageId) is called after a change, when the report must load again.
export function ReportAgent({ report, page = null, look, onChange, onHide }) {
  const { tz, status, notify } = useApp();
  const log = useData(`/api/reports/${report.id}/revisions`);
  const [text, setText] = useState(''), [run, setRun] = useState(null), [error, setError] = useState(null);
  const deck = report.params.format === 'deck', looks = useData(deck ? '/api/report-templates' : null), [dressing, setDressing] = useState(false);
  const side = useRef(null), fit = useFitHeight(side), ctl = useRef(null), end = useRef(null), box = useRef(null), list = log.data?.revisions || [];
  const last = [...list].reverse().find((r) => r.changed && !r.undone);
  useEffect(() => { const t = end.current?.parentElement; if (t) t.scrollTop = t.scrollHeight; }, [list.length, run?.step, error, log.data]);
  useEffect(() => () => ctl.current?.abort(), []);
  const send = async (q) => {
    const prompt = String(q ?? text).trim(); if (!prompt || run) return;
    setText(''); setError(null); setRun({ prompt, step: 'reading' }); ctl.current = new AbortController();
    try {
      let out = null;
      await streamEvents(`/api/reports/${report.id}/edit`, { prompt, ...(deck && page ? { page: page.id } : {}) }, { signal: ctl.current.signal, on: (ev, d) => { if (ev === 'step') setRun((r) => r && { ...r, step: d.name }); else if (ev === 'done') out = d; } });
      if (!out) throw new Error('The connection ended before the change was made. Try again.');
      log.reload(); if (out.changed) onChange(out.page);
    } catch (e) { setText(prompt); if (e.name === 'AbortError') notify({ msg: 'Stopped. The report is as it was.' }); else setError(e.message); } finally { aiUsed(); setRun(null); }
  };
  const undo = async () => { try { await api(`/api/reports/${report.id}/undo`, { method: 'POST', body: {} }); log.reload(); onChange(null); notify({ msg: last?.rule ? 'The last change is undone here. New reports still get it, until you choose Stop.' : 'The last change is undone.' }); } catch (e) { notify({ msg: e.message }); } };
  const dress = async (id) => { setDressing(true); setError(null); try { await api(`/api/reports/${report.id}/template`, { method: 'POST', body: { id } }); log.reload(); onChange(null); } catch (e) { setError(e.message); } setDressing(false); };
  const options = looks.data?.templates || [], gone = look && options.length && !options.some((x) => x.id === look);
  const key = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
  const aiOn = status?.openrouter?.configured;
  return html`<aside ref=${side} class="glass report-agent" aria-label="Report agent" style=${fit ? `--fit: ${fit}px` : ''}>
    <div style="display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--border)">
      <span aria-hidden="true" style="flex: none; width: 34px; height: 34px; border-radius: 999px; background: var(--cta); color: var(--on-cta); display: inline-flex; align-items: center; justify-content: center">${SPARK(17)}</span>
      <div style="flex: 1; min-width: 0"><h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 15px; letter-spacing: -0.02em">Edit with the agent</h2><div style="font-size: 12px; color: var(--muted)">Changes this report only</div></div>
      <button type="button" class="outline-btn" aria-label="Hide the agent" title="Hide the agent" onClick=${onHide}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg></button>
    </div>
    ${deck && look && options.length ? html`<div style="display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--border); font-size: 12px"><label for="agent-look" style="flex: none; color: var(--muted)">Template</label>
      <select id="agent-look" value=${look} disabled=${dressing || Boolean(run)} onChange=${(e) => dress(e.currentTarget.value)} style="flex: 1; min-width: 0; height: 34px; padding: 0 8px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; font-weight: 600">${gone ? html`<option value=${look}>Removed template</option>` : null}${options.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select>
      <a href="/setup#report-template" style="flex: none; color: var(--accent-text); font-weight: 700">Add</a></div>` : null}
    <div class="report-thread" aria-live="polite">
      <p style="margin: 0; font-size: 13px; line-height: 1.55; color: var(--muted)">${deck ? 'Ask me to rewrite, shorten or translate text, to add, move or remove pages, or to use another template. Charts and figures always come from your data.' : 'Ask me to rewrite, shorten, translate or add to this report. Figures stay those of the report.'}</p>
      ${report.params.standing?.length ? html`<div style="display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border-radius: 14px; background: var(--chip); font-size: 12px; line-height: 1.45"><b>Your permanent changes, made when this report was written</b>
        <ul style="margin: 0; padding: 0 0 0 16px; display: flex; flex-direction: column; gap: 4px; color: var(--muted)">${report.params.standing.map((x) => html`<li>${x.text} <b style=${`color: ${x.failed || x.refused?.length ? 'var(--neg-text)' : 'var(--text)'}`}>${x.failed ? 'Could not be made' : x.changes.length ? (x.refused?.length ? 'Partly made' : 'Made') : x.refused?.length ? 'Could not be made' : 'Nothing to change here'}</b>${x.costUsd ? ` · ${fmtCredits(x.costUsd)}` : ''}</li>`)}</ul></div>` : null}
      ${report.params.missing?.length ? html`<p style="margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--neg-soft); color: var(--neg-text); font-size: 13px">Could not be written when the report was made: ${report.params.missing.join(', ')}. Ask me to add it.</p>` : null}
      ${list.map((r) => html`<${Turn} key=${r.id} r=${r} report=${report} tz=${tz} canUndo=${last?.id === r.id} undo=${undo} busy=${Boolean(run)} reload=${log.reload} look=${look} looks=${looks.data} reloadLooks=${looks.reload} />`)}
      ${run ? html`${me(run.prompt)}<${Progress} step=${run.step} />` : null}
      ${error ? html`<p role="alert" style="margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--neg-soft); color: var(--neg-text); font-size: 13px">${error}</p>` : null}
      ${!list.length && !run && aiOn ? html`<div style="display: flex; flex-direction: column; align-items: flex-start; gap: 6px">${IDEAS[deck ? 'deck' : 'text'].map((q) => html`<button type="button" onClick=${() => { setText(q); box.current?.focus(); }} style="min-height: 34px; padding: 6px 12px; border-radius: 17px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 12px; font-weight: 600; text-align: left">${q}</button>`)}</div>` : null}
      <div ref=${end}></div>
    </div>
    ${aiOn ? html`<form onSubmit=${(e) => { e.preventDefault(); send(); }} style="margin-top: auto; padding: 12px 14px 14px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px">
      ${page ? html`<span style="font-size: 12px; color: var(--label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap">On screen: page ${page.no}, ${page.label}</span>` : null}
      <label><span class="sr">What should change?</span><textarea ref=${box} rows="3" maxlength="1500" value=${text} disabled=${Boolean(run)} onInput=${(e) => setText(e.currentTarget.value)} onKeyDown=${key} placeholder="What should change?" style="display: block; width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 14px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 14px; line-height: 1.45; resize: none"></textarea></label>
      ${run ? html`<button type="button" class="btn" onClick=${() => ctl.current?.abort()} style="justify-content: center; height: 42px">Stop</button>`
        : html`<button disabled=${!text.trim()} style=${`height: 42px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 700; opacity: ${text.trim() ? 1 : 0.5}`}>Make the change</button>`}
    </form>` : html`<p style="margin: auto 0 0; padding: 14px 16px; border-top: 1px solid var(--border); font-size: 13px; color: var(--muted)">Add an AI key with <code>npm run setup</code> to use the agent.</p>`}
  </aside>`;
}
// The two columns of a report page: the agent on the left, the report beside it. The agent can be hidden.
export function WithAgent({ open, children, ...agent }) {
  // The app-wide agent button would sit on top of the report's own agent.
  useEffect(() => { document.documentElement.classList.add('report-open'); return () => document.documentElement.classList.remove('report-open'); }, []);
  return html`<div class="report-cols">${open ? html`<${ReportAgent} ...${agent} />` : null}<div class="report-main">${children}</div></div>`;
}
