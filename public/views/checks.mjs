// Setup: AI Noise, AI sentiment and own tags. Each is a set of prompts in plain words that AI reads new posts with.
// Changes are kept as a draft until Save, and can be tried on recent posts first without changing anything.
import { html, useApp, useData, api, fmtN, fmtCredits, creditsNumber, toCredits, fromCredits, useState, useEffect, SENT_TONE } from '../lib.mjs';

const SECTION = 'border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 16px; min-width: 0';
const H2 = 'margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em', SUB = 'margin: 4px 0 0; font-size: 13px; color: var(--muted); max-width: 760px; line-height: 1.5';
const INPUT = 'padding: 0 10px; height: 36px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; box-sizing: border-box';
const CARD = 'padding: 14px; border-radius: 16px; background: var(--surface2); border: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; min-width: 0';
const PILL = 'padding: 2px 8px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 700; white-space: nowrap';
const WINDOWS = { today: 'today', '7d': 'the last 7 days', '30d': 'the last 30 days' };
const posts = (n) => `${fmtN(n)} ${n === 1 ? 'post' : 'posts'}`;

const COPY = {
  noise: { title: 'AI Noise', sub: 'AI reads new posts and moves the ones that match a rule to Noise, where you can restore them for 30 days. They return to your quota. A post you restore is not marked again.', on: 'Mark noise with AI', add: 'Add your own rule', what: 'rule',
    name: 'For example: Property ads', prompt: 'Describe the posts that are noise, and say what should stay. For example: The post advertises houses, land or apartments. News about the property market is fine.' },
  sentiment: { title: 'AI sentiment analysis', sub: 'By default posts carry the sentiment DXT360 gives them. With a prompt of your own, AI labels posts by your instructions and that label is used everywhere instead. Posts it has not read yet keep the default, and going back to Default brings the original sentiment back.', add: 'Add your own prompt', what: 'prompt',
    name: 'For example: BYD’s point of view', prompt: 'Say when a post is positive, neutral or negative. For example: Judge from the point of view of BYD. Praise, sales and awards of BYD are positive. Complaints, accidents and recalls of BYD are negative. Praise of a competitor over BYD is negative. Plain news is neutral.' },
  tags: { title: 'Your own tags', sub: 'Name a tag and say which posts it fits. AI puts it on new posts; you see it on each post and can filter by it in My Data.', on: 'Put my tags on posts', add: 'Add a tag', what: 'tag',
    name: 'For example: Purchase intent', prompt: 'Say which posts get this tag. For example: The writer says they want to buy, ask for the price, or are choosing between models.' },
};

export function Check({ job }) {
  const { notify } = useApp(), c = COPY[job];
  const s = useData(`/api/checks/${job}`), d = s.data;
  const [draft, setDraft] = useState(null), [edit, setEdit] = useState(null), [add, setAdd] = useState(null), [cap, setCap] = useState(null), [busy, setBusy] = useState(false), [tried, setTried] = useState(null);
  useEffect(() => { if (!d || !(d.running || (d.enabled && d.posts.pending && !d.capReached && !d.error))) return undefined; const id = setTimeout(s.reload, 4000); return () => clearTimeout(id); }, [d]);
  if (!d) return s.error ? html`<section class="glass" style=${SECTION}><p style="margin: 0; color: var(--neg-text)">${s.error.message}</p></section>` : null;
  const items = draft || d.items, sentiment = job === 'sentiment', dirty = Boolean(draft);
  const change = (id, patch) => setDraft(items.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const send = async (body, msg) => { setBusy(true); try { await api(`/api/checks/${job}`, { method: 'POST', body }); notify({ msg }); setDraft(null); setEdit(null); setCap(null); s.reload(); return true; } catch (e) { notify({ msg: e.message }); return false; } finally { setBusy(false); } };
  const slim = (list) => list.map(({ id, name, prompt, on }) => ({ id, name, prompt, on: on !== false }));
  const save = () => send({ items: slim(items) }, 'Saved. Posts are read with the new text.');
  const tryIt = async (list) => {
    setBusy(true); setTried(null);
    try { setTried((await api(`/api/ai/checks/${job}/try`, { method: 'POST', body: { items: slim(list) } })).posts); } catch (e) { notify({ msg: e.message }); } finally { setBusy(false); s.reload(); }
  };
  const create = (e) => {
    e.preventDefault(); const name = add.name.trim(), prompt = add.prompt.trim();
    if (!name || !prompt) return;
    setDraft([...items, { id: `new${Math.random().toString(36).slice(2, 10)}`, name, prompt, on: true }]); setAdd(null);
  };
  const used = d.capUsd ? Math.min(1, d.spentUsd / d.capUsd) : 1;

  const card = (x) => {
    const open = edit?.id === x.id;
    return html`<div style=${`${CARD}${sentiment && d.active === x.id ? '; border-color: var(--accent-text)' : ''}`}>
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px">
        <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; min-width: 0">${sentiment
          ? html`<input type="radio" name="sentiment-prompt" checked=${d.active === x.id} disabled=${dirty || busy} onChange=${() => send({ active: x.id }, `Sentiment now follows “${x.name}”.`)} style="width: 16px; height: 16px; accent-color: var(--cta)" />`
          : html`<input type="checkbox" checked=${x.on !== false} onChange=${() => change(x.id, { on: x.on === false })} style="width: 16px; height: 16px; accent-color: var(--cta)" />`}<span style="overflow-wrap: anywhere">${x.name}</span></label>
        <span style=${PILL}>${x.standard ? (x.edited ? 'Standard, edited' : 'Standard') : 'Yours'}</span>
        <span style="margin-left: auto; display: flex; flex-wrap: wrap; gap: 6px">
          ${job === 'noise' && x.marked ? html`<button type="button" class="btn btn-sm" disabled=${busy} onClick=${async () => { try { const r = await api('/api/checks/noise/restore', { method: 'POST', body: { rule: x.id } }); dispatchEvent(new Event('quota-changed')); notify({ msg: `${posts(r.restored)} restored to My Data.` }); s.reload(); } catch (e) { notify({ msg: e.message }); } }}>Restore ${fmtN(x.marked)} marked</button>` : null}
          <button type="button" class="btn btn-sm" aria-expanded=${open} onClick=${() => setEdit(open ? null : { id: x.id, prompt: x.prompt })}>${open ? 'Close' : 'Edit prompt'}</button>
          ${x.standard ? null : html`<button type="button" class="btn btn-sm" aria-label=${`Remove ${x.name}`} onClick=${() => setDraft(items.filter((y) => y.id !== x.id))}>Remove</button>`}</span>
      </div>
      ${open ? html`<form onSubmit=${(e) => { e.preventDefault(); if (edit.prompt.trim()) { change(x.id, { prompt: edit.prompt.trim() }); setEdit(null); } }} style="display: flex; flex-direction: column; gap: 8px">
        <label><span class="sr">Prompt of ${x.name}</span><textarea rows="5" maxlength="1200" required value=${edit.prompt} onInput=${(e) => setEdit({ ...edit, prompt: e.currentTarget.value })} style=${`${INPUT}; width: 100%; height: auto; padding: 10px; line-height: 1.5; resize: vertical; background: var(--surface)`}></textarea></label>
        <div style="display: flex; gap: 8px"><button class="btn btn-sm">Use this text</button></div></form>`
        : html`<p style="margin: 0; font-size: 13px; line-height: 1.5; color: var(--muted); overflow-wrap: anywhere">${x.prompt}</p>`}
    </div>`;
  };
  const anyOn = sentiment ? items.length > 0 : items.some((x) => x.on !== false);

  return html`<section id=${job} class="glass" aria-labelledby=${`${job}-h`} style=${SECTION}>
    <div><h2 id=${`${job}-h`} style=${H2}>${c.title}</h2><p style=${SUB}>${c.sub}</p></div>
    ${sentiment ? null : html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px">
      <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700"><input type="checkbox" checked=${d.enabled} disabled=${busy || dirty || (!d.enabled && !anyOn)} onChange=${() => send({ enabled: !d.enabled }, d.enabled ? `${c.title} switched off.` : `${c.title} switched on.`)} style="width: 16px; height: 16px; accent-color: var(--cta)" />${c.on}</label></div>`}
    <div style="display: flex; flex-direction: column; gap: 10px">
      ${sentiment ? html`<div style=${`${CARD}${d.active === null ? '; border-color: var(--accent-text)' : ''}`}><div style="display: flex; align-items: center; gap: 8px"><label style="display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700"><input type="radio" name="sentiment-prompt" checked=${d.active === null} disabled=${dirty || busy} onChange=${() => send({ active: null }, 'Sentiment follows DXT360 again.')} style="width: 16px; height: 16px; accent-color: var(--cta)" />Default</label><span style=${PILL}>Standard</span></div><p style="margin: 0; font-size: 13px; line-height: 1.5; color: var(--muted)">The sentiment DXT360 gives each post. Uses no AI credits.</p></div>` : null}
      ${items.map(card)}
      ${add ? html`<form onSubmit=${create} style=${CARD}>
        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Name<input required maxlength="40" value=${add.name} placeholder=${c.name} onInput=${(e) => { const name = e.currentTarget.value; setAdd((x) => ({ ...x, name })); }} style=${`${INPUT}; background: var(--surface)`} /></label>
        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Prompt<textarea required rows="5" maxlength="1200" value=${add.prompt} placeholder=${c.prompt} onInput=${(e) => { const prompt = e.currentTarget.value; setAdd((x) => ({ ...x, prompt })); }} style=${`${INPUT}; height: auto; padding: 10px; line-height: 1.5; resize: vertical; background: var(--surface)`}></textarea></label>
        <div style="display: flex; gap: 8px"><button class="btn btn-sm">Add to the list</button><button type="button" class="btn btn-sm" onClick=${() => setAdd(null)}>Cancel</button></div></form>`
        : html`<button type="button" class="btn" style="align-self: flex-start" onClick=${() => setAdd({ name: '', prompt: '' })}>${c.add}</button>`}
    </div>
    ${dirty ? html`<div role="status" style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 14px; border-radius: 14px; background: var(--cta-soft)"><span style="font-size: 13px; font-weight: 600; margin-right: auto">Changes are not saved yet.</span>
      <button type="button" class="btn btn-cta" disabled=${busy} onClick=${save}>Save changes</button><button type="button" class="btn" disabled=${busy} onClick=${() => { setDraft(null); setEdit(null); }}>Discard</button></div>` : null}
    ${items.length ? html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px">
      ${sentiment ? items.map((x) => html`<button type="button" class="btn" disabled=${busy} onClick=${() => tryIt([x])}>${busy ? 'Reading…' : `Try “${x.name}” on 20 posts`}</button>`) : html`<button type="button" class="btn" disabled=${busy || !anyOn} onClick=${() => tryIt(items)}>${busy ? 'Reading…' : 'Try on 20 recent posts'}</button>`}
      <span style="font-size: 12px; color: var(--label)">Shows what AI would do and changes nothing. Usually uses less than 1 credit.</span></div>` : null}
    ${tried ? html`<${Tried} job=${job} list=${tried} onClose=${() => setTried(null)} />` : null}

    <div style="border-top: 1px solid var(--border); padding-top: 14px; display: flex; flex-direction: column; gap: 12px">
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; font-size: 13px; color: var(--muted)">
        <label style="display: inline-flex; align-items: center; gap: 8px">Read posts from <select value=${d.window} disabled=${busy || dirty} onChange=${(e) => send({ window: e.currentTarget.value }, 'Period updated.')} style=${INPUT}>${Object.entries(WINDOWS).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></label>
        ${d.enabled ? html`<span style="font-variant-numeric: tabular-nums">${fmtN(d.posts.read)} of ${posts(d.posts.total)} read${d.posts.pending ? `, ${fmtN(d.posts.pending)} waiting` : ''}</span>` : null}
        ${d.per1000Usd !== null ? html`<span>About ${fmtCredits(d.per1000Usd)} per 1,000 posts</span>` : null}
      </div>
      <div><div style="display: flex; align-items: baseline; gap: 6px; font-variant-numeric: tabular-nums"><span style="font-family: var(--font-d); font-size: 22px; font-weight: 700">${creditsNumber(d.spentUsd)}</span><span style="font-size: 13px; color: var(--muted)">of ${fmtCredits(d.capUsd)} used${job === 'tags' ? ', shared with AI tagging' : ''}</span></div>
        <div role="img" aria-label=${`${Math.round(used * 100)}% of the credit limit used`} style="height: 8px; border-radius: 999px; background: var(--track); overflow: hidden; margin-top: 8px"><span style=${`display: block; height: 100%; width: ${(used * 100).toFixed(1)}%; background: ${d.capReached ? 'var(--neg)' : 'var(--cta)'}`}></span></div></div>
      ${d.error ? html`<p role="alert" style="margin: 0; font-size: 13px; color: var(--neg-text)">Reading stopped: ${d.error}. It tries again by itself.</p>`
        : d.capReached ? html`<p role="status" style="margin: 0; font-size: 13px; color: var(--muted)">The credit limit is reached, so no more posts are read.${job === 'tags' ? ' Raise it under AI tagging above.' : ' Raise it to continue.'}</p>`
        : d.running ? html`<p role="status" style="margin: 0; font-size: 13px; color: var(--muted)"><span class="spinner" style="display: inline-block; vertical-align: -2px; width: 12px; height: 12px"></span> Reading posts…</p>` : null}
      ${job === 'tags' ? null : cap === null ? html`<button type="button" class="btn" style="align-self: flex-start" onClick=${() => setCap(String(Math.round(toCredits(d.capUsd))))}>Change credit limit</button>`
        : html`<form onSubmit=${(e) => { e.preventDefault(); send({ capUsd: fromCredits(cap) }, 'Credit limit updated.'); }} style="display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end"><label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Credit limit (total)<input type="number" min="0" max="1000000" step="1" required value=${cap} onInput=${(e) => setCap(e.currentTarget.value)} style=${INPUT} /></label>
          <button class="btn btn-cta" disabled=${busy}>Save</button><button type="button" class="btn" onClick=${() => setCap(null)}>Cancel</button></form>`}
    </div>
  </section>`;
}

// What AI would do with a few recent posts. Nothing has been changed.
function Tried({ job, list, onClose }) {
  const { t } = useApp();
  const pill = (s) => { const tone = SENT_TONE[s] || SENT_TONE.null; return html`<span style=${`padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: ${tone[0]}; color: ${tone[1]}`}>${s ? t[s] : '–'}</span>`; };
  const hit = (x) => (job === 'sentiment' ? x.result && x.result !== x.sentiment : Array.isArray(x.result) ? x.result.length : x.result);
  const n = list.filter(hit).length, sum = { noise: `${n} of ${posts(list.length)} would be marked as noise`, sentiment: `${n} of ${posts(list.length)} would get another sentiment`, tags: `${n} of ${posts(list.length)} would get a tag` }[job];
  return html`<div style=${CARD}><div style="display: flex; align-items: center; gap: 8px"><b style="font-size: 14px">${sum}</b><button type="button" class="btn btn-sm" style="margin-left: auto" onClick=${onClose}>Close</button></div>
    <div style="max-height: 420px; overflow-y: auto">${[...list].sort((a, b) => Boolean(hit(b)) - Boolean(hit(a))).map((x) => html`<div style="display: flex; flex-wrap: wrap; gap: 6px 14px; padding: 10px 0; border-top: 1px solid var(--border); font-size: 13px; align-items: flex-start">
      <div style="flex: 1 1 320px; min-width: 0"><b>${x.author}</b> <span style="color: var(--label)">${x.channel}</span><div style="color: var(--muted); line-height: 1.45; overflow-wrap: anywhere">${x.title || x.text}</div></div>
      <div style="flex: 0 1 220px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center">${!x.read ? html`<span style="color: var(--label)">Could not be read</span>` : job === 'sentiment' ? html`${pill(x.sentiment)}<span aria-label="becomes" style="color: var(--label)">→</span>${pill(x.result)}` : (Array.isArray(x.result) ? x.result : x.result ? [x.result] : []).length ? [].concat(x.result).map((r) => html`<span style=${`${PILL}; background: var(--cta-soft); color: var(--accent-text)`}>${r}</span>`) : html`<span style="color: var(--label)">${job === 'noise' ? 'Stays' : 'No tag'}</span>`}</div></div>`)}</div></div>`;
}
