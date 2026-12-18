// Setup: AI Noise, Sentiment analysis and own tags. Each is a set of prompts in plain words that AI reads new posts with.
// Changes are kept as a draft until Save, and can be tried on recent posts first without changing anything.
import { LoadingCard } from '../components.mjs';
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
  sentiment: { title: 'Sentiment analysis', sub: 'By default posts carry the sentiment DXT360 gives them. Brand perspective, or a prompt of your own, has AI label posts instead, and that label is used everywhere. Before it starts you choose new posts only or every stored post, and see what it will cost in AI credits. Going back to Default brings the original sentiment back.', add: 'Add your own prompt', what: 'prompt',
    name: 'For example: BYD’s point of view', prompt: 'Say when a post is positive, neutral or negative. For example: Judge from the point of view of BYD. Praise, sales and awards of BYD are positive. Complaints, accidents and recalls of BYD are negative. Praise of a competitor over BYD is negative. Plain news is neutral.' },
  tags: { title: 'Your own tags', sub: 'Name a tag and say which posts it fits. AI puts it on new posts; you see it on each post and can filter by it in My Data.', on: 'Put my tags on posts', add: 'Add a tag', what: 'tag',
    name: 'For example: Purchase intent', prompt: 'Say which posts get this tag. For example: The writer says they want to buy, ask for the price, or are choosing between models.' },
};

export function Check({ job }) {
  const { notify, campaigns = [], tz } = useApp(), c = COPY[job];
  const [choose, setChoose] = useState(null);
  const s = useData(`/api/checks/${job}`), d = s.data;
  const [draft, setDraft] = useState(null), [edit, setEdit] = useState(null), [add, setAdd] = useState(null), [cap, setCap] = useState(null), [busy, setBusy] = useState(false), [tried, setTried] = useState(null);
  useEffect(() => { if (!d || !(d.running || (d.enabled && d.posts.pending && !d.capReached && !d.error))) return undefined; const id = setTimeout(s.reload, 4000); return () => clearTimeout(id); }, [d]);
  if (!d) return s.error ? html`<section class="glass" style=${SECTION}><p style="margin: 0; color: var(--neg-text)">${s.error.message}</p></section>` : html`<${LoadingCard} />`;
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
  const ownNames = campaigns.filter((x) => x.role === 'own').map((x) => x.name).join(' / '), rivalNames = campaigns.filter((x) => x.role === 'competitor').map((x) => x.name).join(', ');

  const card = (x) => {
    const open = edit?.id === x.id;
    return html`<div style=${`${CARD}${sentiment && d.active === x.id ? '; border-color: var(--accent-text)' : ''}`}>
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px">
        <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; min-width: 0">${sentiment
          ? html`<input type="radio" name="sentiment-prompt" checked=${d.active === x.id} disabled=${dirty || busy} onChange=${() => setChoose({ id: x.id, name: x.name, scope: 'new' })} style="width: 16px; height: 16px; accent-color: var(--cta)" />`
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
        : html`<p style="margin: 0; font-size: 13px; line-height: 1.5; color: var(--muted); overflow-wrap: anywhere; white-space: pre-line">${x.prompt}</p>`}
      ${sentiment && /\{brand\}/.test(x.prompt) ? (ownNames ? html`<p style="margin: 0; font-size: 12px; color: var(--label)">{brand} is <b style="color: var(--text)">${ownNames}</b>; {competitors} ${rivalNames ? html`are <b style="color: var(--text)">${rivalNames}</b>` : 'are not set, so “other brands” is used'}. Set them under Campaigns.</p>`
        : html`<p role="alert" style="margin: 0; font-size: 12px; color: var(--neg-text)">No campaign is set as your own brand. Set one under <a href="/setup#campaigns">Campaigns</a> first.</p>`) : null}
      ${sentiment && d.active === x.id ? html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: var(--muted)">${d.scope === 'all' ? 'Labelling every stored post and new ones as they arrive.' : `Labelling posts that arrived after ${d.since ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d.since)) : 'it was chosen'}; earlier posts keep their sentiment.`}
        ${d.scope === 'all' ? null : html`<button type="button" class="btn btn-sm" disabled=${busy || dirty} onClick=${() => setChoose({ id: x.id, name: x.name, scope: 'all' })}>Relabel earlier posts too</button>`}</div>` : null}
      ${choose?.id === x.id ? html`<${Choose} choice=${choose} setChoice=${setChoose} busy=${busy} blocked=${/\{brand\}/.test(x.prompt) && !ownNames ? 'Set a campaign as your own brand under Campaigns first.' : null} onStart=${async (scope) => { if (await send({ active: x.id, scope }, scope === 'all' ? `Relabelling every post with “${x.name}”.` : `New posts are labelled with “${x.name}”.`)) setChoose(null); }} />` : null}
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
        ${sentiment ? html`<span>Model: <code style="font-size: 12px">${d.model}</code> · <a href="/setup#models">Change</a></span>` : html`<label style="display: inline-flex; align-items: center; gap: 8px">Read posts from <select value=${d.window} disabled=${busy || dirty} onChange=${(e) => send({ window: e.currentTarget.value }, 'Period updated.')} style=${INPUT}>${Object.entries(WINDOWS).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></label>`}
        ${d.enabled ? html`<span style="font-variant-numeric: tabular-nums">${fmtN(d.posts.read)} of ${posts(d.posts.total)} read${d.posts.pending ? `, ${fmtN(d.posts.pending)} waiting` : ''}</span>` : null}
        ${d.per1000Usd !== null ? html`<span>About ${fmtCredits(d.per1000Usd)} per 1,000 posts</span>` : null}
      </div>
      ${html`<div style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 18px; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums"><span>Uses your AI credits: <b style="color: var(--text)">${fmtCredits(d.creditsLeftUsd)}</b> left</span><span>${fmtCredits(d.spentUsd)} used on ${{ noise: 'AI Noise', sentiment: 'sentiment', tags: 'your tags' }[job]} so far</span></div>`}
      ${d.error ? html`<p role="alert" style="margin: 0; font-size: 13px; color: var(--neg-text)">Reading stopped: ${d.error}. It tries again by itself.</p>`
        : d.capReached ? html`<p role="status" style="margin: 0; font-size: 13px; color: var(--muted)">Your AI credits are used up, so no more posts are read. Raise the allowance from the credits gauge in the header.</p>`
        : d.running ? html`<p role="status" style="margin: 0; font-size: 13px; color: var(--muted)"><span class="spinner" style="display: inline-block; vertical-align: -2px; width: 12px; height: 12px"></span> Reading posts…</p>` : null}
    </div>
  </section>`;
}

// Before a sentiment prompt starts: new posts only, or every stored post too, with what each will cost.
function Choose({ choice, setChoice, busy, onStart, blocked }) {
  const [e, setE] = useState(null), [err, setErr] = useState(null);
  useEffect(() => { let on = true; setE(null); setErr(null); api('/api/checks/sentiment/estimate', { method: 'POST', body: { active: choice.id, scope: choice.scope } }).then((r) => on && setE(r), (x) => on && setErr(x.message)); return () => { on = false; }; }, [choice.id, choice.scope]);
  const over = e && choice.scope === 'all' && e.totalUsd !== null && e.totalUsd > e.creditsLeftUsd;
  const opt = (scope, title, body) => html`<label style=${`display: flex; gap: 10px; padding: 12px; border-radius: 14px; cursor: pointer; border: 1px solid ${choice.scope === scope ? 'var(--accent-text)' : 'var(--border)'}; background: var(--surface)`}>
    <input type="radio" name="sentiment-scope" checked=${choice.scope === scope} onChange=${() => setChoice({ ...choice, scope })} style="margin-top: 2px; width: 16px; height: 16px; accent-color: var(--cta)" />
    <span style="display: flex; flex-direction: column; gap: 3px; font-size: 13px"><b>${title}</b><span style="color: var(--muted); line-height: 1.45">${body}</span></span></label>`;
  const money = (usd) => (usd === null || usd === undefined ? 'no estimate yet (this model has no price in the list)' : `about ${fmtCredits(usd)}`);
  return html`<div role="group" aria-label=${`Start ${choice.name}`} style="display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 14px; background: var(--cta-soft)">
    <b style="font-size: 14px">Label posts with “${choice.name}”</b>
    ${opt('new', 'New posts only', e ? `Posts that arrive from now on; posts stored now keep their sentiment. About ${fmtN(e.perDay)} posts a day, ${money(e.perDayUsd)} a day.` : 'Posts that arrive from now on.')}
    ${opt('all', 'All posts in the account', e && choice.scope === 'all' ? `${posts(e.posts)} stored now are relabelled, then new ones as they arrive: ${money(e.totalUsd)}. Large accounts take a few hours.` : 'Every stored post is relabelled, then new ones as they arrive.')}
    <div style="font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums">${err ? html`<span style="color: var(--neg-text)">${err}</span>` : e ? html`Model <code>${e.model}</code> · ${creditsNumber(e.creditsLeftUsd)} AI credits left. Estimates are from the model's prices and the length of your posts; the real cost can differ.` : html`<span class="spinner" style="display: inline-block; vertical-align: -2px; width: 12px; height: 12px"></span> Working out the cost…`}</div>
    ${blocked ? html`<p role="alert" style="margin: 0; font-size: 13px; color: var(--neg-text)">${blocked}</p>` : null}
    ${over ? html`<p role="alert" style="margin: 0; font-size: 13px; color: var(--neg-text)">That is more than the credits left. Raise the allowance from the credits gauge in the header, or choose new posts only.</p>` : null}
    <div style="display: flex; gap: 8px"><button type="button" class="btn btn-cta" disabled=${busy || !e || over || blocked} onClick=${() => onStart(choice.scope)}>${choice.scope === 'all' ? 'Relabel all posts' : 'Start with new posts'}</button><button type="button" class="btn" onClick=${() => setChoice(null)}>Cancel</button></div>
  </div>`;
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
