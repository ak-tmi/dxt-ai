// Small shared UI pieces in the Orbital style.
import { html, initials, CHANNEL_COLOR, SENT_TONE, fmtCompact, fmtN, pct, useApp, useEffect, useState, api } from './lib.mjs';
import { timeAgo, langInfo } from './text.mjs';

const P = {
  home: 'M3 11 12 3l9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15v4M17 17h4',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  chevron: 'm6 9 6 6 6-6',
  x: 'M18 6 6 18M6 6l12 12',
  check: 'm5 12 5 5 9-10',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  userx: 'M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 8h5',
  restore: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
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

export function SentimentPill({ s }) {
  const { t } = useApp();
  const [bg, fg] = SENT_TONE[s] || SENT_TONE.null;
  return html`<span class="pill" style=${`background:${bg};color:${fg}`}>${s ? t[s] : '–'}</span>`;
}

export const Chip = ({ children, tone = 'chip' }) => html`<span class=${'chip chip-' + tone}>${children}</span>`;

export function Loading({ label }) {
  const { t } = useApp();
  return html`<div class="state" role="status"><span class="spinner" aria-hidden="true"></span>${label || t.loading}</div>`;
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

export function Pills({ items, value, onChange, label }) {
  return html`<div class="seg" role="group" aria-label=${label}>
    ${items.map(([k, text, n]) => html`<button type="button" aria-pressed=${k === value} class=${k === value ? 'on' : ''} onClick=${() => onChange(k)}>
      <span>${text}</span>${n !== undefined ? html`<span class="seg-n">${fmtN(n)}</span>` : null}</button>`)}
  </div>`;
}

export function Stat({ label, value, sub, tone }) {
  return html`<div class="glass stat"><div class="stat-label">${label}</div><div class="stat-value" style=${tone ? `color:${tone}` : ''}>${value}</div>${sub ? html`<div class="stat-sub">${sub}</div>` : null}</div>`;
}

export function SentimentBar({ s }) {
  const { t } = useApp();
  const total = s.positive + s.neutral + s.negative;
  const seg = [['positive', 'var(--pos)'], ['neutral', 'var(--neu)'], ['negative', 'var(--neg)']];
  return html`<div>
    <div class="sbar" role="img" aria-label=${seg.map(([k]) => `${s[k]} ${t[k]}`).join(', ')}>
      ${seg.map(([k, c]) => (s[k] ? html`<span style=${`flex:${s[k]};background:${c}`}></span>` : null))}
    </div>
    <div class="sbar-legend">${seg.map(([k, c]) => html`<span><i style=${`background:${c}`}></i>${t[k]} <b>${fmtN(s[k])}</b> <span class="muted">${pct(s[k], total)}</span></span>`)}</div>
  </div>`;
}

export function BarList({ rows, max }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return html`<ul class="barlist">${rows.map((r) => html`<li>
    <div class="barlist-row"><span class="barlist-name">${r.icon || null}${r.label}</span><span class="num">${r.display ?? fmtN(r.value)}</span></div>
    <div class="track"><span style=${`width:${(r.value / top) * 100}%;background:${r.color || 'var(--cta)'}`}></span></div></li>`)}</ul>`;
}

// Stacked bars by sentiment, per hour (today) or per day.
export function TrendChart({ trend, tz }) {
  const { t } = useApp();
  const b = trend.buckets;
  if (!b.length) return null;
  const W = 760, H = 220, pad = { l: 36, r: 8, t: 10, b: 26 };
  const max = Math.max(1, ...b.map((x) => x.total));
  const step = (W - pad.l - pad.r) / b.length;
  const bw = Math.max(2, Math.min(28, step * 0.7));
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, Math.ceil(max / 2), max];
  const label = (k) => (trend.unit === 'hour' ? `${String(k).padStart(2, '0')}:00` : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${k}T00:00:00Z`)));
  const every = Math.ceil(b.length / 8);
  return html`<figure class="chart">
    <svg viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`${t.trend}: ${b.map((x) => `${label(x.key)} ${x.total}`).join(', ')}`}>
      ${ticks.map((v) => html`<g><line x1=${pad.l} x2=${W - pad.r} y1=${y(v)} y2=${y(v)} class="grid" /><text x=${pad.l - 6} y=${y(v) + 4} class="axis" text-anchor="end">${fmtCompact(v)}</text></g>`)}
      ${b.map((x, i) => {
        const cx = pad.l + i * step + step / 2;
        let base = 0;
        const parts = [['negative', 'var(--neg)'], ['neutral', 'var(--neu)'], ['positive', 'var(--pos)']].map(([k, c]) => {
          const v = x[k]; const top = base + v; const r = v ? html`<rect x=${cx - bw / 2} width=${bw} y=${y(top)} height=${Math.max(0, y(base) - y(top))} fill=${c} rx="2"><title>${label(x.key)} · ${t[k]} ${v}</title></rect>` : null; base = top; return r;
        });
        const other = x.total - base;
        return html`<g>${parts}${other > 0 ? html`<rect x=${cx - bw / 2} width=${bw} y=${y(base + other)} height=${y(base) - y(base + other)} fill="var(--chip)" rx="2" />` : null}
          ${i % every === 0 ? html`<text x=${cx} y=${H - 8} class="axis" text-anchor="middle">${label(x.key)}</text>` : null}</g>`;
      })}
    </svg>
    <figcaption class="muted small">${trend.unit === 'hour' ? `Mentions per hour (${tz})` : `Mentions per day (${tz})`}${trend.peak ? ` · peak ${label(trend.peak.key)} with ${fmtN(trend.peak.total)}` : ''}</figcaption>
  </figure>`;
}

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
