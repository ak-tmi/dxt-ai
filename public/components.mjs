// Small shared UI pieces.
import { queryMatcher } from './search.mjs';
import { html, initials, CHANNEL_COLOR, fmtN, useApp, useEffect, useState, api } from './lib.mjs';
import { timeAgo, langInfo } from './text.mjs';

const P = {
  home: 'M3 11 12 3l9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  x: 'M18 6 6 18M6 6l12 12',
  check: 'm5 12 5 5 9-10',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3',
  restore: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  key: 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4',
};
export const Icon = ({ name, size = 16, sw = 2, style = '' }) => html`
  <svg aria-hidden="true" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=${sw} stroke-linecap="round" stroke-linejoin="round" style=${style}><path d=${P[name]} /></svg>`;

export function Avatar({ name, channelId, src, size = 32 }) {
  return html`<span class="avatar" aria-hidden="true" style=${`width:${size}px;height:${size}px;background:${CHANNEL_COLOR[channelId] || 'var(--chip)'};font-size:${Math.round(size * 0.38)}px`}>
    ${src ? html`<img src=${src} alt="" referrerpolicy="no-referrer" loading="lazy" decoding="async" class=${String(src).startsWith('/api/avatar?site=') ? 'logo' : null} onError=${(e) => { e.currentTarget.remove(); }} />` : null}
    <span>${initials(name)}</span></span>`;
}

// Campaign roles: the user's own brand, a competitor, or a topic campaign (no role).
// One shared timer re-draws every relative time on the page, so "5 minutes ago" does not go stale while a page
// stays open.
const tickers = new Set();
let tickTimer = null;
function useTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((n) => n + 1);
    tickers.add(f);
    tickTimer ||= setInterval(() => { for (const x of tickers) x(); }, 30000);
    return () => { tickers.delete(f); if (!tickers.size) { clearInterval(tickTimer); tickTimer = null; } };
  }, []);
}

// When a post was published, as "5 minutes ago" / "3 hours ago" / "2 days ago". The exact date and time is the
// tooltip, and with `exact` it is also written out after the relative time (the post detail panel).
export function PostTime({ at, tz, none = '–', exact = false }) {
  useTick();
  const ms = typeof at === 'number' ? at : Date.parse(at);
  if (!at || !Number.isFinite(ms)) return none;
  const abs = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  const rel = timeAgo(ms);
  return html`<time datetime=${new Date(ms).toISOString()} title=${`${abs}${tz ? ` (${tz})` : ''}`} style="white-space: nowrap">${!rel ? abs : exact ? `${rel} · ${abs}` : rel}</time>`;
}

// The language of a post as a small tag (ID, EN, TH…), with the language's name as the tooltip. Nothing is shown
// when the source gives no usable language. `full` writes the name instead of the code.
export function LangTag({ m, full = false, pill = false }) {
  const l = langInfo(m?.lang, m?.channelId);
  if (!l) return null;
  const title = `Language: ${l.name || l.code}${l.guess ? ' (taken from the Lemon8 edition the post was read from)' : ''}`;
  return html`<span class=${pill ? 'lang-tag lang-tag-pill' : 'lang-tag'} title=${title} aria-label=${title}>${full && l.name ? l.name : l.code}</span>`;
}

export const ROLE_LABEL = { own: 'Your brand', competitor: 'Competitor' };
const STAR = html`<svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="m12 2 3 6.9 7.5.7-5.7 5 1.7 7.4L12 18.3 5.5 22l1.7-7.4-5.7-5 7.5-.7z"/></svg>`;
export function roleStyle(role) {
  if (role === 'own') return 'background: var(--cta); color: var(--on-cta); border: 0';
  if (role === 'competitor') return 'background: color-mix(in srgb, var(--peri) 20%, transparent); color: var(--text); border: 1px solid color-mix(in srgb, var(--peri) 55%, transparent)';
  return 'background: var(--cta-soft); color: var(--accent-text); border: 0';
}
// A campaign name tag; own brand gets a star, competitors a "vs" mark. `c` is a campaign {name, role}.
export function CampTag({ c, size = 'sm' }) {
  if (!c) return null;
  const h = size === 'sm' ? 22 : 26;
  return html`<span title=${ROLE_LABEL[c.role] ? `${c.name} · ${ROLE_LABEL[c.role]}` : c.name} style=${`display: inline-flex; align-items: center; gap: 4px; height: ${h}px; box-sizing: border-box; padding: 0 9px; border-radius: 999px; font-size: ${size === 'sm' ? 11 : 12}px; font-weight: 700; white-space: nowrap; max-width: 100%; ${roleStyle(c.role)}`}>
    ${c.role === 'own' ? STAR : c.role === 'competitor' ? html`<span style="font-size: 9px; font-weight: 800; letter-spacing: .04em; opacity: .75">VS</span>` : null}
    <span style="overflow: hidden; text-overflow: ellipsis">${c.name}</span></span>`;
}


export function Loading({ label }) {
  const { t } = useApp();
  return html`<div class="state" role="status"><span class="spinner" aria-hidden="true"></span>${label || t.loading}</div>`;
}

// The same, in a card: for a Setup panel or another block whose data has not arrived yet.
export function LoadingCard({ label }) {
  return html`<section class="glass" style="border-radius: 22px"><${Loading} label=${label} /></section>`;
}

export function ErrorBox({ error, onRetry, title }) {
  const { t } = useApp();
  const setup = error?.status === 503;
  return html`<div class="state state-error" role="alert">
    <${Icon} name="alert" size=${20} />
    <div><strong>${title || t.errorTitle}</strong><div class="muted small">${error?.message}</div>
      ${setup ? html`<div class="small">Run <code>npm run setup</code> in the project folder, then restart the app.</div>` : null}</div>
    ${onRetry ? html`<button class="btn" onClick=${onRetry}>${t.retry}</button>` : null}
  </div>`;
}

export const Empty = ({ icon = 'search', title, body, children }) => html`
  <div class="empty"><span class="empty-ic"><${Icon} name=${icon} size=${24} /></span>
    <div class="empty-title">${title}</div>${body ? html`<p class="muted small">${body}</p>` : null}${children}</div>`;

// Toasts: one at a time, optional Undo.
export function Toast({ toast, onClose }) {
  if (!toast) return null;
  return html`<div class="toast" role="status"><${Icon} name="check" size=${16} sw=${2.4} style="color:var(--accent-text)" />
    <span>${toast.msg}</span>
    ${toast.undo ? html`<button class="btn btn-soft btn-sm" onClick=${() => { toast.undo(); onClose(); }}>${toast.undoLabel || 'Undo'}</button>` : null}
    <button class="icon-btn" aria-label="Dismiss" onClick=${onClose}><${Icon} name="x" size=${14} /></button></div>`;
}

// Sync note: when the data was last synced from DXT360, and a progress line while older mentions are still loading.
// While the period is not fully loaded it re-fetches the view every few seconds.
export function DataNote({ meta, onPoll }) {
  const { tz, notify } = useApp();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!meta || meta.complete || meta.stopped || !onPoll) return undefined;
    const id = setTimeout(onPoll, meta.error ? 8000 : 2500);
    return () => clearTimeout(id);
  }, [meta?.version, meta?.complete, meta?.error, meta?.syncedAt, meta?.stopped]);
  // After "Sync now" in the header, the view on screen is fetched again so the new posts show.
  useEffect(() => { if (!onPoll) return undefined; addEventListener('data-synced', onPoll); return () => removeEventListener('data-synced', onPoll); }, [onPoll]);
  if (!meta) return null;
  // Cancel stops the loading of older mentions on the server (for every page); Resume starts it again.
  const act = async (what) => { setBusy(true); try { await api(`/api/sync/${what}`, { method: 'POST', body: {} }); onPoll?.(); } catch (e) { notify?.({ msg: e.message }); } finally { setBusy(false); } };
  const tzName = tz === 'Asia/Jakarta' ? 'WIB' : tz;
  const hm = (iso) => (iso ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '–');
  const dm = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  if (!meta.complete && meta.stopped) {
    return html`<div class="syncing" role="status">
      <div style="flex: 1; min-width: 0"><strong>Loading of older mentions is stopped</strong>
        <div class="small muted">Stored back to ${dm(meta.coveredFrom)} ${tzName} (${fmtN(meta.stored)} mentions on this computer). This period starts earlier, so the figures below cover only part of it. New mentions still arrive.</div></div>
      <button type="button" class="btn" disabled=${busy} onClick=${() => act('resume')} style="flex: none">Resume loading</button></div>`;
  }
  if (!meta.complete) {
    return html`<div class="syncing" role="status"><span class="spinner" aria-hidden="true"></span>
      <div style="flex: 1; min-width: 0"><strong>Loading mentions from DXT360…</strong>
        <div class="small muted">${meta.coveredFrom ? `Stored back to ${dm(meta.coveredFrom)} ${tzName} so far (${fmtN(meta.stored)} mentions on this computer). Figures below fill in as it goes.` : 'Fetching the newest page.'}
        ${meta.error ? html` <span class="neg">Last attempt failed: ${meta.error}. Retrying.</span>` : ''}</div></div>
      ${meta.coveredFrom ? html`<button type="button" class="btn" disabled=${busy} onClick=${() => act('cancel')} style="flex: none">Cancel</button>` : null}</div>`;
  }
  // Fully loaded: say nothing here (pages show the sync time in their footer) unless the last refresh failed.
  return meta.error ? html`<p class="muted small datanote"><span class="neg">Last DXT360 refresh failed: ${meta.error}. Showing data from ${hm(meta.syncedAt)} ${tzName}.</span></p>` : null;
}

// ---- AI tags: named entity groups (name and colour), and the chips shown on a post.
export const ENTITY_GROUP = {
  EVENT: ['Event', '#F0A63A'], GROUP: ['Group', '#B08CFF'], LOCATION: ['Location', '#3FC1C9'], ORGANIZATION: ['Organization', '#7584FF'], PERSON: ['Person', '#E46DB5'],
  PRODUCT: ['Product', '#00B400'], WORK_OF_ART: ['Work of art', '#D9822B'], MONEY: ['Money', '#7FB069'], MISC: ['Misc', '#8A93A8'],
};
const AI_CHIP = 'display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; background: var(--chip); color: var(--text); font-size: 11px; font-weight: 600; max-width: 220px; min-width: 0';
// A chip that matches the search is drawn in the accent colour.
const HIT = '; background: var(--cta-soft); color: var(--accent-text); box-shadow: inset 0 0 0 1px var(--accent-text)';
const aiChip = ([g, n], hit) => { const [label, color] = ENTITY_GROUP[g] || ENTITY_GROUP.MISC; return html`<span title=${`${label}: ${n}${hit ? ' (matches your search)' : ''}`} style=${AI_CHIP + (hit ? HIT : '')}><span aria-hidden="true" style=${`flex: none; width: 7px; height: 7px; border-radius: 50%; background: ${color}`}></span><span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap">${label}: </span><span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${n}</span></span>`; };
const objChip = (o, hit) => html`<span title=${`In the picture: ${o}${hit ? ' (matches your search)' : ''}`} style=${`${AI_CHIP}; color: var(--muted)${hit ? HIT : ''}`}><svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex: none"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/></svg>${o}</span>`;
// The tag test the search uses on the server: any term (or "quoted phrase") as whole words, case ignored.
export const tagMatcher = (q) => queryMatcher(q, { whole: true });
// `max`: how many chips a compact card shows before a "+N" chip that names the rest; full lists in the post panel.
// `q`: the search text when the search covers tags; matching chips come first and are highlighted.
export function AiTags({ m, max = 0, q = '' }) {
  const a = m.aiTags;
  if (!a) return null;
  const hit = tagMatcher(q) || (() => false);
  const first = (xs, name) => [...xs.filter((x) => hit(name(x))), ...xs.filter((x) => !hit(name(x)))];
  const ents = first(a.entities, (e) => e[1]), objs = first(a.objects, (o) => o);
  const all = first([...ents.map((e) => ({ e })), ...objs.map((o) => ({ o }))], (x) => (x.e ? x.e[1] : x.o));
  const shown = max ? all.slice(0, max) : all, rest = all.slice(shown.length);
  const name = (x) => (x.e ? x.e[1] : x.o);
  if (max) return html`<span role="list" aria-label="AI tags" style="display: contents">${shown.map((x) => html`<span role="listitem" style="display: contents">${x.e ? aiChip(x.e, hit(x.e[1])) : objChip(x.o, hit(x.o))}</span>`)}${rest.length ? html`<span role="listitem" title=${rest.map(name).join(', ')} style=${`${AI_CHIP}; flex: none; color: var(--muted)`}>+${rest.length}</span>` : null}</span>`;
  return html`<div style="display: flex; flex-direction: column; gap: 8px">
    <div style="font-size: 12px; color: var(--muted)">AI tags</div>
    ${ents.length ? html`<div role="list" aria-label="Named entities" style="display: flex; flex-wrap: wrap; gap: 6px">${ents.map((e) => html`<span role="listitem" style="display: contents">${aiChip(e, hit(e[1]))}</span>`)}</div>` : null}
    ${objs.length ? html`<div role="list" aria-label="In the picture" style="display: flex; flex-wrap: wrap; gap: 6px">${objs.map((o) => html`<span role="listitem" style="display: contents">${objChip(o, hit(o))}</span>`)}</div>` : null}
  </div>`;
}
