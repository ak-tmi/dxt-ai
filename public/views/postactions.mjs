// Actions on posts in My Data, for one post or a selection: Mark Noise, exclude accounts, update engagements,
// retrieve comments and follow. The rows, the gallery, the detail panel and the selection bar all use these.
import { html, fmtCredits, creditsNumber, toCredits, fromCredits, useApp, useData, api, fmtN, fmtCompact, safeUrl, useState, useEffect, useRef, useOutside, SENT_TONE } from '../lib.mjs';
import { Avatar, Loading, LoadingCard } from '../components.mjs';

export const SOCIAL = [1, 2, 6, 7, 11, 12];
const n_ = (n, one, many = `${one}s`) => `${fmtN(n)} ${n === 1 ? one : many}`;
const shortTime = (v, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(v));
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const post = (path, body) => api(path, { method: 'POST', body });

const svg = (d, size = 15) => html`<svg aria-hidden="true" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex: none">${d}</svg>`;
export const ICONS = {
  detail: svg(html`<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M14 4v16M17 9h1M17 12h1"/>`),
  noise: svg(html`<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>`),
  exclude: svg(html`<circle cx="9" cy="8" r="4"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M17 9l5 5M22 9l-5 5"/>`),
  stats: svg(html`<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>`),
  comments: svg(html`<path d="M21 12a8 8 0 0 1-8 8H4l2.2-2.9A8 8 0 1 1 21 12z"/>`),
  follow: svg(html`<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/>`),
  open: svg(html`<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>`),
  ask: svg(html`<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>`),
  sentiment: svg(html`<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8M9 9.5h.01M15 9.5h.01"/>`),
};
export const isSocial = (m) => SOCIAL.includes(m.channelId);
// News, blogs, forums, print, radio and TV have publishers; social channels have accounts.
export const sourceWord = (m, many = false) => (isSocial(m) ? 'account' : 'publisher') + (many ? 's' : '');
export const isFollowed = (m) => m.follow?.status === 'active';
export const askText = (m) => `What is this post about and why does it matter? Author: ${m.author}. Text: ${(m.title ? `${m.title} — ` : '') + m.text.slice(0, 600)}`;

// A small mark on a followed post.
export function FollowBadge({ m }) {
  if (!isFollowed(m)) return null;
  return html`<span title=${`Followed: engagement and comments are updated daily for ${m.follow.days} days`} style="display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 11px; font-weight: 700; white-space: nowrap">${svg(html`<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/>`, 11)}Following ${m.follow.day}/${m.follow.days}</span>`;
}

// The three-dot menu. It is drawn once for the page, over everything, and placed next to the button that opened it:
// inside a row it was cut off at the row's edge (rows off screen are skipped by the browser, which clips them).
export function RowMenu({ at, items, label, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useEffect(() => {
    const b = at.getBoundingClientRect(), el = ref.current, w = el.offsetWidth, h = el.offsetHeight, gap = 6, edge = 8;
    const below = b.bottom + gap + h <= innerHeight - edge;
    setPos({ left: Math.max(edge, Math.min(b.right - w, innerWidth - w - edge)), top: below ? b.bottom + gap : Math.max(edge, b.top - gap - h) });
    const close = () => onClose();
    const out = (e) => { if (!el.contains(e.target) && !at.contains(e.target)) onClose(); }; // the button itself toggles
    const scrolled = (e) => { if (!el.contains(e.target)) onClose(); };
    addEventListener('scroll', scrolled, true); addEventListener('resize', close); document.addEventListener('mousedown', out);
    return () => { removeEventListener('scroll', scrolled, true); removeEventListener('resize', close); document.removeEventListener('mousedown', out); };
  }, [at]);
  // Focus moves in once the menu is placed and visible (a hidden element cannot take it).
  const placed = pos !== null;
  useEffect(() => { if (placed) ref.current.querySelector('[role=menuitem]')?.focus({ preventScroll: true }); }, [placed, at]);
  const onKey = (e) => {
    const all = [...ref.current.querySelectorAll('[role=menuitem]')], i = all.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[to].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); at.focus(); }
    else if (e.key === 'Tab') onClose();
  };
  const style = (tone) => `width: 100%; min-height: 38px; padding: 0 12px 0 10px; border-radius: 10px; border: 0; background: transparent; color: ${tone || 'var(--text)'}; font-size: 13px; font-weight: 600; text-align: left; display: flex; align-items: center; gap: 10px; box-sizing: border-box`;
  return html`<div ref=${ref} role="menu" aria-label=${label} class="row-menu" onKeyDown=${onKey} style=${`left: ${pos ? pos.left : 0}px; top: ${pos ? pos.top : 0}px; visibility: ${pos ? 'visible' : 'hidden'}`}>
    ${items.filter(Boolean).map((it) => (it === '-' ? html`<div role="separator" style="height: 1px; margin: 6px 4px; background: var(--border)"></div>`
      : it.href ? html`<a role="menuitem" href=${it.href} target="_blank" rel="noopener noreferrer" onClick=${onClose} style=${style()}>${it.icon}<span>${it.label}</span></a>`
      : html`<button type="button" role="menuitem" onClick=${() => { onClose(); it.run(); }} style=${style(it.tone)}>${it.icon}<span>${it.label}</span></button>`))}
  </div>`;
}

const DIALOG_ROW = 'display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-top: 1px solid var(--border); font-size: 13px';

// Exclude every account behind the selected posts.
export function ExcludeManyDialog({ posts, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useOutside(ref, onClose, !busy);
  const accounts = new Map();
  for (const m of posts) { const k = `${m.channelId}:${m.author.trim().toLowerCase()}`, a = accounts.get(k) || { author: m.author, channel: m.channel, channelId: m.channelId, n: 0 }; a.n++; accounts.set(k, a); }
  const list = [...accounts.values()].sort((a, b) => b.n - a.n || a.author.localeCompare(b.author));
  const word = list.every(isSocial) ? 'account' : list.some(isSocial) ? 'source' : 'publisher';
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const keys = [];
      for (const ids of chunks(posts.map((m) => m.id), 500)) keys.push(...(await post('/api/excluded/bulk', { ids, reason })).keys);
      onDone({ keys });
    } catch (err) { onDone({ error: err }); }
  };
  return html`<div class="modal-wrap"><form class="modal glass" ref=${ref} role="dialog" aria-modal="true" onSubmit=${submit} aria-labelledby="exm-h">
    <h3 id="exm-h">Exclude ${n_(list.length, word)}?</h3>
    <p style="margin: 0; font-size: 14px; line-height: 1.5; color: var(--muted)">Are you sure you want to exclude ${list.length === 1 ? `this ${word === 'source' ? 'account or publisher' : word}` : word === 'source' ? 'these accounts or publishers' : `these ${word}s`}? You can restore ${list.length === 1 ? 'it' : 'them'} later from the Excluded accounts menu.</p>
    <p class="muted small" style="margin: 0">All ${list.length === 1 ? 'its' : 'their'} posts on the channel shown stop showing in My Data, dashboards, reports and the agent.</p>
    <div style="max-height: 220px; overflow-y: auto; border-bottom: 1px solid var(--border)">${list.map((a) => html`<div style=${DIALOG_ROW}><span style="font-weight: 600; min-width: 0; overflow-wrap: anywhere">${a.author}</span><span style="flex: none; color: var(--muted)">${a.channel} · ${n_(a.n, 'post')} selected</span></div>`)}</div>
    <label class="field">Reason (optional)<input value=${reason} maxlength="300" onInput=${(e) => setReason(e.currentTarget.value)} placeholder="For example: spam, property ads, off-topic" /></label>
    <div class="row-end"><button type="button" class="btn" disabled=${busy} onClick=${onClose}>Cancel</button><button class="btn btn-cta" disabled=${busy}>Exclude ${list.length === 1 ? word : `${word}s`}</button></div>
  </form></div>`;
}

// Asks before something is done to a selection. Anything that can cost also shows what is read and the most it can cost.
export function ConfirmDialog({ title, text, yes = 'Continue', danger = false, onYes, onClose, children }) {
  const ref = useRef(null);
  useOutside(ref, onClose, true);
  // The dialog itself takes the focus, so a key still held down cannot answer it; afterwards it goes back.
  useEffect(() => { const was = document.activeElement; ref.current?.focus(); return () => { if (was?.isConnected) was.focus(); }; }, []);
  return html`<div class="modal-wrap"><div class="modal glass" ref=${ref} tabindex="-1" role="alertdialog" aria-modal="true" aria-labelledby="cst-h" aria-describedby="cst-d" style="outline: none">
    <h3 id="cst-h">${title}</h3>
    <p id="cst-d" style="margin: 0; font-size: 14px; line-height: 1.5; color: var(--muted)">${text}</p>
    ${children}
    <div class="row-end"><button type="button" class="btn" onClick=${onClose}>Cancel</button><button type="button" class="btn btn-cta" style=${danger ? 'background: var(--neg); border-color: var(--neg); color: #FFFFFF' : ''} onClick=${() => { onClose(); onYes(); }}>${yes}</button></div>
  </div></div>`;
}
function CostDialog({ ask, onClose }) {
  const left = Math.max(0, ask.plan.capUsd - ask.plan.spentUsd), over = ask.cost > left;
  return html`<${ConfirmDialog} title=${ask.title} text=${ask.text} yes=${ask.yes} onYes=${ask.go} onClose=${onClose}>
    ${ask.cost > 0 ? html`<div><div style=${DIALOG_ROW}><span>Posts read live from their platform</span><b>${fmtN(ask.plan.live)} of ${fmtN(ask.plan.posts)}</b></div>
      <div style=${DIALOG_ROW}><span>Cost at most</span><b>${fmtCredits(ask.cost)}</b></div>
      <div style=${DIALOG_ROW}><span>Left of your live lookup limit (<a href="/setup#lookup" style="color: var(--accent-text); font-weight: 600">settings</a>)</span><b style=${over ? 'color: var(--neg-text)' : ''}>${creditsNumber(left)} of ${fmtCredits(ask.plan.capUsd)}</b></div></div>
    ${over ? html`<p class="small" style="margin: 0; color: var(--neg-text)">This could pass the limit. Posts after that use only what DXT360 holds. <a href="/setup#lookup" style="text-decoration: underline">Change the limit</a></p>` : null}` : null}
  <//>`;
}

// Runs an action over the posts in small batches, so progress shows and it can be stopped between batches.
export function usePostActions({ patch, onChanged }) {
  const { notify } = useApp();
  const [job, setJob] = useState(null), [ask, setAsk] = useState(null);
  const ctl = useRef({});
  useEffect(() => () => { ctl.current.stop = true; }, []);

  const batches = async (label, ids, size, send) => {
    const mine = { stop: false }; ctl.current = mine;
    const results = []; let error = null;
    setJob({ label, done: 0, total: ids.length });
    for (const part of chunks(ids, size)) {
      if (mine.stop) break;
      try { results.push(...await send(part)); } catch (e) { error = e; break; }
      setJob({ label, done: results.length, total: ids.length });
    }
    setJob(null);
    const fresh = results.filter((r) => r.mention);
    if (fresh.length) patch(new Map(fresh.map((r) => [r.id, r.mention])));
    if (results.length) onChanged?.();
    return { results, error, stopped: mine.stop };
  };
  const tail = ({ error, stopped }, done, total) => (error ? ` Stopped after ${fmtN(done)} of ${fmtN(total)}: ${error.message}` : stopped && done < total ? ` Stopped after ${fmtN(done)} of ${fmtN(total)}.` : '');
  const busy = () => { if (job) notify({ msg: 'Another update is still running.' }); return Boolean(job); };
  // From a selection it always asks first (`sure` is the question). For one post, free work starts at once and only
  // what could cost is confirmed.
  const costed = async (ids, { title, text, cost, go, sure, yes }) => {
    let plan;
    try { plan = await post('/api/posts/plan', { ids }); } catch (e) { return notify({ msg: e.message }); }
    const max = cost(plan);
    if (sure || max > 0) setAsk({ title, text: sure || text, yes: sure ? yes : undefined, plan, cost: max, go: () => go(plan) }); else await go(plan);
    return undefined;
  };

  const these = (ids) => (ids.length === 1 ? 'this post' : 'these posts');
  const engagement = async (ids, { confirm } = {}) => {
    if (busy()) return;
    await costed(ids, { title: `Update engagements of ${n_(ids.length, 'post')}?`, text: 'Reads the latest figures from DXT360 and, where live lookup is set up, from the platform itself.', sure: confirm && `Are you sure you want to update the engagements of ${these(ids)}?`, yes: 'Update engagements', cost: (p) => p.statsCostUsd, go: async () => {
      const out = await batches('Updating engagements', ids, 10, async (part) => (await post('/api/posts/engagement', { ids: part })).results);
      const c = (s) => out.results.filter((r) => r.status === s).length, failed = out.results.find((r) => r.status === 'error');
      const parts = [c('updated') ? `${n_(c('updated'), 'post has', 'posts have')} new figures` : '', c('same') ? (c('updated') ? `${fmtN(c('same'))} unchanged` : `No change: ${c('same') === 1 ? 'these are the latest figures' : `${fmtN(c('same'))} posts have the latest figures`}`) : '', c('gone') ? `${fmtN(c('gone'))} no longer listed by DXT360` : '', failed ? `${fmtN(c('error'))} could not be read (${failed.error})` : ''].filter(Boolean);
      notify({ msg: `${parts.join(', ')}.`.replace(/^\.$/, 'Nothing was updated.') + tail(out, out.results.length, ids.length) });
    } });
  };
  const comments = async (ids, { onOne, confirm } = {}) => {
    if (busy()) return;
    await costed(ids, { title: `Retrieve comments of ${n_(ids.length, 'post')}?`, text: 'Gathers the replies and comments DXT360 collected and, where live lookup is set up, reads comments from the platform itself.', sure: confirm && `Are you sure you want to retrieve the comments of ${these(ids)}? This action will affect your account data quota.`, yes: 'Retrieve comments', cost: (p) => p.maxCostUsd, go: async (plan) => {
      const out = await batches('Retrieving comments', ids, plan.live ? 1 : 10, async (part) => (await post('/api/posts/comments', { ids: part })).results);
      dispatchEvent(new Event('quota-changed'));
      const total = out.results.reduce((n, r) => n + r.total, 0), added = out.results.reduce((n, r) => n + r.added, 0), withAny = out.results.filter((r) => r.total).length, failed = out.results.find((r) => r.status === 'error');
      const note = failed ? ` ${failed.error}` : plan.missing.length ? ` Live lookup isn't set up for ${plan.missing.join(' and ')}, so only replies DXT360 collected are included.` : ids.length === 1 && out.results[0]?.note ? ` ${out.results[0].note}` : '';
      notify({ msg: (total ? `${n_(total, 'comment')}${ids.length > 1 ? ` on ${n_(withAny, 'post')}` : ''}, ${fmtN(added)} new.` : 'No comments found.') + note + tail(out, out.results.length, ids.length) });
      if (ids.length === 1) onOne?.(ids[0]);
    } });
  };
  const follow = async (ids, { confirm } = {}) => {
    if (busy()) return;
    await costed(ids, { title: `Follow ${n_(ids.length, 'post')} for 3 days?`, text: 'Engagement and comments are updated now and then once a day for 3 days (4 updates). The cost below is for all of them.', sure: confirm && `This action will update the engagements and comments of the selected ${ids.length === 1 ? 'post' : 'posts'} for 3 days. After that, please follow ${ids.length === 1 ? 'it' : 'them'} again to continue.`, yes: ids.length === 1 ? 'Follow post' : 'Follow posts', cost: (p) => 4 * (p.maxCostUsd + p.statsCostUsd), go: async () => {
      let notSocial = 0, full = 0, already = 0, started = 0;
      const out = await batches('Following', ids, 10, async (part) => {
        const r = await post('/api/posts/follow', { ids: part });
        notSocial += r.notSocial; full += r.full; already += r.already; started += r.followed.length;
        return part.map((id) => r.results.find((x) => x.id === id) || { id });
      });
      onChanged?.(true);
      notify({ msg: [started ? `Following ${n_(started, 'post')} for 3 days.` : '', already ? `${n_(already, 'post is', 'posts are')} followed already.` : '', notSocial ? `${n_(notSocial, 'post')} skipped: only social posts can be followed.` : '', full ? `${fmtN(full)} not followed: the limit of followed posts is reached.` : ''].filter(Boolean).join(' ') + tail(out, out.results.length, ids.length) || 'Nothing to follow.' });
    } });
  };
  const unfollow = async (ids) => {
    try { let n = 0; for (const part of chunks(ids, 1000)) n += (await post('/api/posts/unfollow', { ids: part })).stopped; onChanged?.(true); notify({ msg: `Stopped following ${n_(n, 'post')}.`, undo: () => follow(ids), undoLabel: 'Follow again' }); }
    catch (e) { notify({ msg: e.message }); }
  };
  return { engagement, comments, follow, unfollow, job, stop: () => { ctl.current.stop = true; setJob((j) => j && { ...j, stopping: true }); }, dialog: ask ? html`<${CostDialog} ask=${ask} onClose=${() => setAsk(null)} />` : null };
}

// What is happening to the selection, and what can be done with it. Stays in view while the list scrolls.
export function SelectionBar({ posts, actions, onNoise, onExclude, onClear }) {
  const { job } = actions, ids = posts.map((m) => m.id), social = posts.filter(isSocial), sids = social.map((m) => m.id), allFollowed = social.length > 0 && social.every(isFollowed);
  const [ask, setAsk] = useState(null), sure = { confirm: true }, many = (n, one, more) => (n === 1 ? one : more);
  const word = social.length === posts.length ? 'account' : social.length ? 'source' : 'publisher', only = social.length && social.length < posts.length ? ` (${fmtN(social.length)} social)` : '';
  if (!posts.length && !job) return null;
  // How many comments the selected posts have, by the same figures their cards and panels show.
  const commented = social.reduce((n, m) => n + (m.metrics.comments || 0), 0), count = html`<span title=${`${n_(commented, 'comment')} on ${n_(social.length, 'selected post')}`} style="padding: 1px 8px; border-radius: 999px; background: var(--chip); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums">${fmtCompact(commented)}<span class="sr"> ${commented === 1 ? 'comment' : 'comments'}</span></span>`;
  const btn = (icon, label, run, tone, badge = null) => html`<button type="button" disabled=${Boolean(job)} onClick=${run} class="btn" style=${`height: 34px; padding: 0 12px; ${tone ? `color: ${tone}; border-color: ${tone}` : ''}`}>${icon}${label}${badge}</button>`;
  return html`<div class="select-bar" role="region" aria-label="Selected posts">
    ${posts.length ? html`<div class="select-acts">
      <span style="font-size: 13px; font-weight: 700; margin-right: 4px; font-variant-numeric: tabular-nums">${fmtN(posts.length)} selected</span>
      ${btn(ICONS.noise, 'Mark Noise', () => setAsk({ title: `Mark ${n_(ids.length, 'post')} as noise?`, text: `Are you sure you want to mark ${many(ids.length, 'this', 'these')} as noise? You can restore ${many(ids.length, 'it', 'them')} later from the Noise menu.`, yes: 'Mark Noise', danger: true, onYes: () => onNoise(ids) }), 'var(--neg-text)')}
      ${btn(ICONS.exclude, `Exclude ${word}${posts.length === 1 ? '' : 's'}`, onExclude)}
      ${social.length ? html`${btn(ICONS.stats, `Update engagements${only}`, () => actions.engagement(sids, sure))}
      ${btn(ICONS.comments, `Retrieve comments${only}`, () => actions.comments(sids, sure), null, count)}
      ${allFollowed ? btn(ICONS.follow, 'Stop following', () => setAsk({ title: `Stop following ${n_(sids.length, 'post')}?`, text: `Are you sure you want to stop following ${many(sids.length, 'this post', 'these posts')}? ${many(sids.length, 'Its', 'Their')} engagements and comments will no longer be updated.`, yes: 'Stop following', onYes: () => actions.unfollow(sids) })) : btn(ICONS.follow, `${social.length === 1 ? 'Follow post' : 'Follow posts'}${only}`, () => actions.follow(sids, sure))}` : null}
      <button type="button" class="btn" onClick=${onClear} style="height: 34px; padding: 0 12px; border-color: transparent; color: var(--muted)">Clear</button>
    </div>` : null}
    ${job ? html`<div role="status" style="display: flex; align-items: center; gap: 10px; font-size: 13px">
      <span class="spinner" aria-hidden="true" style="width: 14px; height: 14px; flex: none"></span><span style="font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums">${job.label}: ${fmtN(job.done)} of ${fmtN(job.total)}</span>
      <span aria-hidden="true" style="flex: 1; height: 6px; border-radius: 999px; background: var(--track); overflow: hidden"><span style=${`display: block; height: 100%; width: ${(100 * job.done / job.total).toFixed(1)}%; background: var(--cta)`}></span></span>
      ${job.total > 1 ? html`<button type="button" class="btn btn-sm" disabled=${job.stopping} onClick=${actions.stop}>${job.stopping ? 'Stopping…' : 'Stop'}</button>` : null}</div>` : null}
  </div>${ask ? html`<${ConfirmDialog} ...${ask} onClose=${() => setAsk(null)} />` : null}`;
}

// In the detail panel: how fresh the figures are, their history, the follow, and the comments gathered so far.
const FIELDS = [['engagement', 'Engagement'], ['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares'], ['views', 'Views']];
export function PostActivity({ m, rev, actions }) {
  const { tz } = useApp();
  const a = useData(`/api/posts/${encodeURIComponent(m.id)}/activity?v=${rev}`);
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [m.id]);
  const d = a.data;
  if (!d) return a.error ? html`<p class="small" style="margin: 0; color: var(--neg-text)">${a.error.message}</p>` : html`<${Loading} label="Loading activity" />`;
  const c = d.comments, f = d.follow, time = (v) => shortTime(v, tz);
  const first = d.stats[0]?.metrics, rows = d.stats.slice(-6), shown = all ? c.items : c.items.slice(0, 8);
  const delta = (k) => { const x = (d.stats.at(-1)?.metrics[k] || 0) - (first?.[k] || 0); return x ? `${x > 0 ? '+' : '−'}${fmtN(Math.abs(x))}` : '0'; };
  const H3 = 'margin: 0; font-size: 14px; font-weight: 700', cell = 'padding: 6px 4px; text-align: right; font-variant-numeric: tabular-nums';
  const why = c.lookup.ready ? '' : c.lookup.supported ? `Live lookup isn't set up for ${c.lookup.platform}, so this shows only what DXT360 collected.` : '';
  const social = isSocial(m), none = !c.total;
  return html`<div style="display: flex; flex-direction: column; gap: 16px">
    <section aria-label="Engagement updates" style="display: flex; flex-direction: column; gap: 8px">
      <div style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; font-size: 12px; color: var(--muted)">
        ${d.asOf ? html`<span>Figures as of ${time(d.asOf)}, from ${d.live ? 'the platform' : 'DXT360'}.</span>` : null}${d.checkedAt ? html`<span>Last checked ${time(d.checkedAt)}.</span>` : null}</div>
      ${f ? html`<div style="padding: 10px 12px; border-radius: 14px; background: var(--cta-soft); font-size: 13px; line-height: 1.5"><b>${f.status === 'active' ? 'Following this post' : f.status === 'done' ? 'Follow finished' : 'Follow stopped'}</b> · ${n_(f.updates, 'update')} made${f.nextAt ? html`, next ${time(f.nextAt)}` : ''}${f.status === 'active' ? html`, until ${time(f.until)}` : ''}.${f.error ? html` <span style="color: var(--neg-text)">${f.error}</span>` : null}</div>` : null}
      ${d.stats.length > 1 ? html`<div style="overflow-x: auto"><table style="width: 100%; border-collapse: collapse; font-size: 12px">
        <thead><tr style="color: var(--label)"><th scope="col" style="padding: 6px 4px; text-align: left; font-weight: 600">Checked</th>${FIELDS.map(([, l]) => html`<th scope="col" style=${`${cell}; font-weight: 600`}>${l}</th>`)}</tr></thead>
        <tbody>${rows.map((s, i) => html`<tr style="border-top: 1px solid var(--border)"><td style="padding: 6px 4px; white-space: nowrap">${s === d.stats[0] ? 'When collected' : time(s.at)}</td>${FIELDS.map(([k]) => html`<td style=${cell}>${fmtN(s.metrics[k] || 0)}</td>`)}</tr>`)}
          <tr style="border-top: 1px solid var(--border); font-weight: 700"><td style="padding: 6px 4px">Change</td>${FIELDS.map(([k]) => html`<td style=${cell}>${delta(k)}</td>`)}</tr></tbody></table></div>` : null}
    </section>
    ${!social && none ? null : html`<section aria-labelledby="cm-h" style="display: flex; flex-direction: column; gap: 10px; border-top: 1px solid var(--border); padding-top: 14px">
      <div style="display: flex; align-items: center; gap: 8px"><h3 id="cm-h" style=${H3}>Comments${c.total ? ` (${fmtN(c.total)})` : ''}</h3>
        ${social ? html`<button type="button" class="btn btn-sm" disabled=${Boolean(actions.job)} onClick=${() => actions.comments([m.id])} style="margin-left: auto">${c.run ? 'Retrieve again' : 'Retrieve comments'}</button>` : null}</div>
      ${none ? html`<p style="margin: 0; font-size: 13px; line-height: 1.5">No Comments Available, use Retrieve comments to update.</p>` : null}
      <p style="margin: 0; font-size: 12px; color: var(--muted); line-height: 1.5">${c.reported ? `The post reports ${n_(c.reported, 'comment')}; ${fmtN(c.total)} held here. ` : ''}${none && !c.run ? '' : why}${c.run ? html` Last retrieved ${time(c.run.at)}.` : ''}${c.run?.error ? html` <span style="color: var(--neg-text)">${c.run.error}</span>` : null}</p>
      ${shown.map((x) => { const tone = x.sentiment && SENT_TONE[x.sentiment]; return html`<div style="display: flex; gap: 10px; border-top: 1px solid var(--border); padding-top: 10px">
        <${Avatar} name=${x.author || x.handle || '?'} channelId=${m.channelId} size=${26} />
        <div style="min-width: 0; flex: 1"><div style="display: flex; flex-wrap: wrap; gap: 2px 8px; align-items: baseline; font-size: 12px; color: var(--label)"><b style="color: var(--text); overflow-wrap: anywhere">${x.author || x.handle || 'Unknown'}</b>${x.publishedAt ? time(x.publishedAt) : null}${x.kind !== 'comment' ? html`<span>${x.kind}</span>` : null}${tone ? html`<span style=${`padding: 1px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; background: ${tone[0]}; color: ${tone[1]}`}>${x.sentiment}</span>` : null}</div>
          <p style="margin: 3px 0 0; font-size: 13px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere">${x.text}</p>
          <div style="margin-top: 3px; display: flex; gap: 12px; font-size: 11px; color: var(--label)">${x.likes ? html`<span>${n_(x.likes, 'like')}</span>` : null}${x.replies ? html`<span>${n_(x.replies, 'reply', 'replies')}</span>` : null}${safeUrl(x.url) ? html`<a href=${safeUrl(x.url)} target="_blank" rel="noopener noreferrer" style="color: var(--info-text)">Open</a>` : null}</div></div></div>`; })}
      ${c.items.length > 8 ? html`<button type="button" class="btn btn-sm" style="align-self: flex-start" onClick=${() => setAll(!all)}>${all ? 'Show fewer' : `Show all ${fmtN(c.items.length)}`}</button>` : null}
    </section>`}
  </div>`;
}

// Setup: what can be read live, what it has cost, and the posts being followed.
export function LookupSettings() {
  const { notify, tz } = useApp();
  const s = useData('/api/posts/status');
  const [cap, setCap] = useState(null);
  const d = s.data;
  if (!d) return html`<${LoadingCard} />`;
  const set = async (body, msg) => { try { await post('/api/posts/budget', body); notify({ msg }); setCap(null); s.reload(); } catch (e) { notify({ msg: e.message }); } };
  const stop = async (f) => { try { await post('/api/posts/unfollow', { ids: [f.id] }); notify({ msg: 'Stopped following the post.' }); s.reload(); } catch (e) { notify({ msg: e.message }); } };
  const used = d.capUsd ? Math.min(1, d.spentUsd / d.capUsd) : 1, active = d.follows.filter((f) => f.status === 'active'), ended = d.follows.length - active.length;
  const H2 = 'margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em', SUB = 'margin: 4px 0 0; font-size: 13px; color: var(--muted)';
  return html`<section id="lookup" class="glass" aria-labelledby="lk-h" style="border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 16px; min-width: 0">
    <div><h2 id="lk-h" style=${H2}>Live lookup and followed posts</h2><p style=${SUB}>Update engagements, Retrieve comments and Follow post in My Data always use what DXT360 holds. With live lookup they also read the platform itself, which has newer figures and more comments.</p></div>
    <div style="display: flex; flex-wrap: wrap; gap: 10px">${d.platforms.map((p) => html`<div style="flex: 1 1 200px; padding: 12px 14px; border-radius: 14px; background: var(--surface2); border: 1px solid var(--border)"><div style="display: flex; justify-content: space-between; gap: 8px; font-size: 14px; font-weight: 700"><span>${p.platform}</span><span style=${`font-size: 12px; color: ${p.ready ? 'var(--pos-text)' : 'var(--label)'}`}>${p.ready ? 'Set up' : 'No key'}</span></div><div style="margin-top: 4px; font-size: 12px; color: var(--muted)">Up to ${p.maxPerPost} comments a post${p.maxCostUsd ? `, ${fmtCredits(p.maxCostUsd)} at most` : ', free'}</div></div>`)}</div>
    <p style="margin: 0; font-size: 12px; color: var(--label)">Keys are entered in the terminal: run <code>npm run setup</code> in the project folder, then restart. X has no live lookup: its replies come from what DXT360 collects.</p>
    <div><div style="display: flex; align-items: baseline; gap: 6px; font-variant-numeric: tabular-nums"><span style="font-family: var(--font-d); font-size: 22px; font-weight: 700">${creditsNumber(d.spentUsd)}</span><span style="font-size: 13px; color: var(--muted)">of ${fmtCredits(d.capUsd)} used (estimated, separate from the AI allowance)</span></div>
      <div role="img" aria-label=${`${Math.round(used * 100)}% of the live lookup limit used`} style="height: 8px; border-radius: 999px; background: var(--track); overflow: hidden; margin-top: 8px"><span style=${`display: block; height: 100%; width: ${(used * 100).toFixed(1)}%; background: ${used >= 1 ? 'var(--neg)' : 'var(--cta)'}`}></span></div></div>
    ${cap === null ? html`<div style="display: flex; flex-wrap: wrap; gap: 8px"><button type="button" class="btn" onClick=${() => setCap(String(Math.round(toCredits(d.capUsd))))}>Change limit</button>${d.spentUsd > 0 ? html`<button type="button" class="btn" onClick=${() => set({ restart: true }, 'Credits are counted from zero again.')}>Count from zero</button>` : null}</div>`
      : html`<form onSubmit=${(e) => { e.preventDefault(); set({ capUsd: fromCredits(cap) }, 'Live lookup limit updated.'); }} style="display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end">
        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Credit limit (total)<input type="number" min="0" max="1000000" step="1" required value=${cap} onInput=${(e) => setCap(e.currentTarget.value)} style="height: 36px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px" /></label>
        <button class="btn btn-cta">Save</button><button type="button" class="btn" onClick=${() => setCap(null)}>Cancel</button></form>`}
    <div><h3 style="margin: 0 0 6px; font-size: 14px; font-weight: 700">Followed posts (${fmtN(active.length)} of ${fmtN(d.maxFollows)})</h3>
      ${active.length ? active.map((f) => html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; padding: 10px 0; border-top: 1px solid var(--border); font-size: 13px">
        <div style="flex: 1 1 260px; min-width: 0"><b>${f.author}</b> <span style="color: var(--label)">${f.channel}</span><div style="color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${f.title}</div></div>
        <span style="font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums">${n_(f.updates, 'update')} made · next ${shortTime(f.nextAt, tz)}${f.error ? html` · <span style="color: var(--neg-text)">${f.error}</span>` : null}</span>
        <button type="button" class="btn btn-sm" onClick=${() => stop(f)}>Stop following</button></div>`) : html`<p style=${SUB}>No posts are being followed. Use Follow post in My Data.</p>`}
      ${ended ? html`<p style="margin: 8px 0 0; font-size: 12px; color: var(--label)">${n_(ended, 'earlier follow')} ended; their history stays with the post.</p>` : null}</div>
  </section>`;
}
