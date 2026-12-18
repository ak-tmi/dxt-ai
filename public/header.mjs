// Header, ported from the canvas board markup (Home.dc.html <header>), bound to live state.
import { html, useApp, useData, useState, useRef, useEffect, useOutside, pref, fmtTime, fmtN, creditsNumber, toCredits, fromCredits, api } from './lib.mjs';

const svg = (d, size = 16, extra = '') => html`<svg aria-hidden="true" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style=${extra}>${d}</svg>`;
const I = {
  chev: html`<path d="m6 9 6 6 6-6"/>`,
  dash: html`<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>`,
  star: html`<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="m19 8 1 2 2 .3-1.5 1.4.4 2.1L19 12.8l-1.9 1 .4-2.1L16 10.3l2-.3z"/>`,
  plus: html`<path d="M12 5v14M5 12h14"/>`,
  file: html`<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/>`,
  down: html`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>`,
  sync: html`<path d="M21 12a9 9 0 0 1-15.4 6.4L3 16"/><path d="M3 21v-5h5"/><path d="M3 12a9 9 0 0 1 15.4-6.4L21 8"/><path d="M21 3v5h-5"/>`,
  help: html`<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>`,
  bell: html`<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>`,
  sliders: html`<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>`,
  spark: html`<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/>`,
  gear: html`<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>`,
  sun: html`<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/>`,
  moon: html`<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>`,
  ok: html`<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m22 4-10 10.01-3-3"/>`,
};

const POP = 'position: absolute; top: calc(100% + 10px); border-radius: 16px; border: 1px solid var(--border); background: var(--pop); box-shadow: var(--glass-shadow); z-index: 40;';
const ITEM = 'min-height: 40px; padding: 0 12px; border-radius: 10px; display: flex; align-items: center; gap: 10px; font-size: 14px; font-weight: 600; color: var(--text)';
const ROW = 'min-height: 44px; padding: 0 10px; border-radius: 12px; display: flex; align-items: center; gap: 12px; font-size: 14px; font-weight: 600; color: var(--text); width: 100%; border: 0; background: transparent; text-align: left';
const TILE = 'flex: none; width: 32px; height: 32px; border-radius: 10px; background: var(--chip); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center';

function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  // On narrow screens header menus are pinned to both screen edges just below their button (see .hdr-pop).
  const toggle = () => {
    // On medium widths the header wraps and its buttons move left: shift a menu that would run off the left edge
    // (the widest menu is 400px).
    if (!open && ref.current) {
      const box = ref.current.getBoundingClientRect(), root = document.documentElement.style;
      root.setProperty('--pop-top', `${Math.round(box.bottom + 8)}px`); root.setProperty('--pop-shift', `${Math.max(0, Math.round(412 - box.right))}px`);
    }
    setOpen(!open);
  };
  return { open, ref, toggle, close: () => setOpen(false) };
}

// AI usage gauge: spend on AI generations the user started (summaries, agent answers, reports), counted down
// from an allowance (default $10). Refreshes after every AI action and once a minute.
// Every dashboard (the built-in ones and the saved ones) in the signed-in person's own order, for the Dashboards
// menu and the tabs. The order is set by dragging a tab's name (DashTabs) and kept on the server per person.
const BUILTIN = (t) => [
  { href: '/', label: t.dashHome, icon: I.dash },
  { href: '/dashboards/key-influencers', label: t.keyInf, icon: I.star },
  { href: '/dashboards/comparison', label: 'Comparison', icon: I.sliders },
  { href: '/dashboards/entities', label: 'Entities', icon: I.spark },
  { href: '/dashboards/video-news', label: 'Video news', icon: html`<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/>` },
];
// Ordered tabs first, in their order; any tab not in the order (a dashboard saved since) after them, as it was.
export const sortTabs = (list, order) => {
  const pos = new Map(order.map((h, i) => [h, i]));
  return list.map((x, i) => [x, pos.has(x.href) ? pos.get(x.href) : 1e6 + i]).sort((a, b) => a[1] - b[1]).map(([x]) => x);
};
function useDashList() {
  const { t, notify } = useApp();
  const d = useData('/api/dashboards');
  const [local, setLocal] = useState(null); // the order just dropped, shown until the server's copy arrives
  useEffect(() => { const on = () => d.reload(); addEventListener('dashboards-changed', on); return () => removeEventListener('dashboards-changed', on); }, []);
  useEffect(() => setLocal(null), [d.data]);
  const all = [...BUILTIN(t), ...(d.data?.dashboards || []).map((b) => ({ href: `/dashboards/view?id=${b.id}`, label: b.title, icon: I.dash, custom: true }))];
  const move = async (order) => {
    setLocal(order);
    try { await api('/api/dashboard-order', { method: 'POST', body: { order } }); dispatchEvent(new Event('dashboards-changed')); }
    catch (e) { setLocal(null); notify?.({ msg: `The new order could not be saved: ${e.message}` }); }
  };
  return { list: sortTabs(all, local || d.data?.order || []), move };
}

// Sign out: ends this browser's session and returns to the login page. Hidden when sign-in is switched off.
function SignOut({ style, tile }) {
  const s = useData('/api/session');
  if (!s.data?.loginEnabled) return null;
  const out = async () => { try { await api('/api/logout', { method: 'POST', body: {} }); sessionStorage.setItem('dx-signed-out', '1'); } finally { dispatchEvent(new Event('signed-out')); } };
  return html`<button type="button" style=${style} onClick=${out}><span style=${tile}>${svg(html`<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>`)}</span><span style="flex: 1">Sign out${s.data.user ? ` (${s.data.profile?.name || s.data.user}${s.data.role === 'admin' ? ', admin' : ''})` : ''}</span></button>`;
}

// Total data: how many mentions and retrieved comments the app holds, as a ring against the plan's message quota. Opens Plan and quota.
function DataGauge() {
  const q = useData('/api/quota');
  useEffect(() => {
    const on = () => q.reload();
    addEventListener('quota-changed', on);
    const id = setInterval(on, 60_000);
    return () => { removeEventListener('quota-changed', on); clearInterval(id); };
  }, []);
  const d = q.data?.messages;
  if (!d) return null;
  const used = d.limit ? Math.min(1, d.used / d.limit) : 0;
  const tone = d.full ? 'var(--neg)' : d.percent >= 90 ? '#F0A63A' : 'var(--cta)';
  const R = 8, C = 2 * Math.PI * R;
  const label = `Total data: ${fmtN(d.used)} of ${fmtN(d.limit)} messages in the plan (${d.percent}% used): ${fmtN(d.posts)} ${d.posts === 1 ? 'mention' : 'mentions'} and ${fmtN(d.comments)} retrieved ${d.comments === 1 ? 'comment' : 'comments'}`;
  return html`<a href="/setup#quota" class="glass" aria-label=${label} title=${label}
    style="height: 40px; padding: 0 12px 0 8px; border-radius: 999px; color: var(--text); display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums">
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" style="transform: rotate(-90deg)">
      <circle cx="12" cy="12" r=${R} fill="none" stroke="var(--track)" stroke-width="3.5" />
      <circle cx="12" cy="12" r=${R} fill="none" stroke=${tone} stroke-width="3.5" stroke-linecap="round" stroke-dasharray=${`${Math.max(used ? 1.5 : 0, C * used).toFixed(2)} ${C.toFixed(2)}`} />
    </svg>
    <span style="display: flex; flex-direction: column; align-items: flex-start; line-height: 1.1"><span>${fmtN(d.used)}</span><span style="font-size: 10px; font-weight: 600; color: var(--label)">Total data</span></span>
  </a>`;
}

function UsageGauge() {
  const { tz, notify, status } = useApp();
  const m = useMenu();
  const u = useData('/api/usage');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const on = () => u.reload();
    addEventListener('ai-usage', on);
    const id = setInterval(on, 60_000);
    return () => { removeEventListener('ai-usage', on); clearInterval(id); };
  }, []);
  const d = u.data;
  if (!d || !status?.openrouter?.configured) return null;
  const used = d.budgetUsd ? Math.min(1, d.spentUsd / d.budgetUsd) : 0;
  const left = 1 - used;
  const tone = left <= 0 ? 'var(--neg)' : left < 0.2 ? 'var(--neg)' : left < 0.5 ? '#F0A63A' : 'var(--cta)';
  const R = 8, C = 2 * Math.PI * R;
  const hm = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  const save = async (path, body, msg) => {
    setBusy(true);
    try { await api(path, { method: 'POST', body }); u.reload(); notify({ msg }); } catch (e) { notify({ msg: e.message }); } finally { setBusy(false); }
  };
  const label = `AI credits: ${creditsNumber(d.remainingUsd)} left of ${creditsNumber(d.budgetUsd)}`;
  return html`<div style="position: relative" ref=${m.ref}>
    <button type="button" class="glass" onClick=${() => { setDraft(String(Math.round(toCredits(d.budgetUsd)))); m.toggle(); }} aria-haspopup="dialog" aria-expanded=${m.open} aria-label=${label} title=${label}
      style="height: 40px; padding: 0 12px 0 8px; border-radius: 999px; color: var(--text); display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums">
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" style="transform: rotate(-90deg)">
        <circle cx="12" cy="12" r=${R} fill="none" stroke="var(--track)" stroke-width="3.5" />
        <circle cx="12" cy="12" r=${R} fill="none" stroke=${tone} stroke-width="3.5" stroke-linecap="round" stroke-dasharray=${`${(C * left).toFixed(2)} ${C.toFixed(2)}`} />
      </svg>
      <span style="display: flex; flex-direction: column; align-items: flex-start; line-height: 1.1"><span>${creditsNumber(d.remainingUsd)}</span><span style="font-size: 10px; font-weight: 600; color: var(--label)">AI credits</span></span>
    </button>
    ${m.open ? html`<div role="dialog" aria-label="AI credits" class="hdr-pop" style=${`${POP} right: 0; width: min(380px, calc(100vw - 28px)); box-sizing: border-box; border-radius: 18px; padding: 16px; text-align: left; display: flex; flex-direction: column; gap: 14px`}>
      <div>
        <div style="font-family: var(--font-d); font-weight: 700; font-size: 16px">AI credits</div>
        <p style="margin: 4px 0 0; font-size: 12px; line-height: 1.45; color: var(--muted)">Used by AI features, counted down from your allowance.</p>
      </div>
      <div>
        <div style="display: flex; align-items: baseline; gap: 6px; font-variant-numeric: tabular-nums"><span style="font-family: var(--font-d); font-size: 26px; font-weight: 700">${creditsNumber(d.spentUsd)}</span><span style="font-size: 13px; color: var(--muted)">used of ${creditsNumber(d.budgetUsd)}</span><span style=${`margin-left: auto; font-size: 13px; font-weight: 700; color: ${tone}`}>${creditsNumber(d.remainingUsd)} left</span></div>
        <div role="img" aria-label=${`${Math.round(used * 100)}% of the allowance used`} style="height: 8px; border-radius: 999px; background: var(--track); overflow: hidden; margin-top: 8px"><span style=${`display: block; height: 100%; width: ${(used * 100).toFixed(1)}%; background: ${tone}`}></span></div>
        ${d.since ? html`<div style="margin-top: 8px; font-size: 12px; color: var(--muted)">Since ${hm(d.since)}</div>` : null}
      </div>
      ${d.byAction.length ? html`<div>${d.byAction.map((x) => html`<div style="display: flex; align-items: center; gap: 8px; padding: 6px 0; font-size: 13px; border-top: 1px solid var(--border)"><span style="flex: 1; min-width: 0">${x.label}</span><span style="font-weight: 700; font-variant-numeric: tabular-nums">${creditsNumber(x.costUsd)}</span></div>`)}</div>` : null}
      <form onSubmit=${(e) => { e.preventDefault(); save('/api/usage/budget', { budgetUsd: fromCredits(draft) }, 'AI allowance updated.'); }} style="display: flex; align-items: flex-end; gap: 8px; padding-top: 12px; border-top: 1px solid var(--border)">
        <label style="flex: 1; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Allowance (credits)
          <input type="number" min="50" max="1000000" step="1" value=${draft} onInput=${(e) => setDraft(e.currentTarget.value)} style="height: 36px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 14px" /></label>
        <button class="btn btn-cta" disabled=${busy}>Save</button>
        <button type="button" class="btn" disabled=${busy || !d.spentUsd} title="Count from zero again" onClick=${() => { if (confirm('Start counting AI credits from zero again?')) save('/api/usage/restart', {}, 'AI credits are counted from zero again.'); }}>Restart</button>
      </form>
      ${d.remainingUsd <= 0 ? html`<p role="alert" style="margin: 0; font-size: 12px; color: var(--neg-text)">The allowance is used up, so AI actions are paused. Raise it or restart the count.</p>` : null}
    </div>` : null}
  </div>`;
}

export function Header({ path, lang, setLang, theme, setTheme }) {
  const { t, status, tz, notify, reloadStatus, startTour } = useApp();
  // Sync now: newest posts from DXT360 straight away; every open data view then reloads ('data-synced').
  const [syncing, setSyncing] = useState(false);
  const syncNow = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const r = await api('/api/sync/now', { method: 'POST', body: {} });
      notify?.({ msg: r.paused ? 'The message quota is full, so nothing new is collected. Free up space first.' : r.added ? `Synced: ${fmtN(r.added)} new ${r.added === 1 ? 'post' : 'posts'} from DXT360.` : r.recent ? 'Already synced in the last few seconds. Up to date.' : 'Synced. No new posts since the last check.' });
      reloadStatus?.(); dispatchEvent(new Event('data-synced')); dispatchEvent(new Event('quota-changed'));
    } catch (e) { notify?.({ msg: e.message }); reloadStatus?.(); } finally { setSyncing(false); }
  };
  // The account's name (set in Setup) and its initials for the round badges.
  const accountName = status?.account?.name || 'DXT360 Analytics';
  const badge = accountName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || 'DA';
  // The workspace's icon (ACCOUNT_ICON) where it has one, else its initials.
  const wsIcon = status?.account?.icon || null;
  const ws = (size) => (wsIcon ? html`<img src=${wsIcon} alt="" width=${size} height=${size} style=${`display: block; width: ${size}px; height: ${size}px; border-radius: 999px; object-fit: cover; background: #fff`} />` : badge);
  // The signed-in person: a Google user's name and photo; otherwise the account's initials, as before.
  const me = useData('/api/session').data;
  const person = me?.profile?.name || null;
  const [photoOk, setPhotoOk] = useState(true);
  const photo = photoOk ? me?.profile?.picture : null;
  const myBadge = person ? person.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() : badge;
  const face = (size, border) => (photo
    ? html`<img src=${photo} alt="" width=${size} height=${size} referrerpolicy="no-referrer" onError=${() => setPhotoOk(false)} style=${`display: block; width: ${size}px; height: ${size}px; border-radius: 999px; object-fit: cover`} />`
    : myBadge);
  const dash = useMenu(), rep = useMenu(), help = useMenu(), notif = useMenu(), acct = useMenu();
  const onDash = path === '/' || path.startsWith('/dashboards');
  const dashList = useDashList().list;
  const here = path + location.search;
  const onData = path.startsWith('/my-data');
  const onRep = path.startsWith('/reports') || path === '/exports';
  const navBtn = (on) => `height: 36px; padding: 0 10px 0 14px; border-radius: 999px; border: 0; background: ${on ? 'var(--pill-bg)' : 'transparent'}; color: ${on ? 'var(--pill-text)' : 'var(--muted)'}; font-weight: ${on ? 600 : 500}; font-size: 14px; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap`;

  // Notifications: things this app did for you (exports and AI reports), newest first.
  // Loaded all the time (and every minute) so the bell can show how many are unread.
  const exps = useData('/api/exports'), reps = useData('/api/reports');
  useEffect(() => {
    const on = () => { exps.reload(); reps.reload(); };
    const id = setInterval(on, 60_000);
    addEventListener('notifications-changed', on);
    return () => { clearInterval(id); removeEventListener('notifications-changed', on); };
  }, []);
  // Unread = newer than the last time the panel was opened. While it is open, what was unread stays highlighted.
  const [seen, setSeen] = useState(() => pref.get('notifSeen', 0));
  const [lit, setLit] = useState(seen);
  const all = [
    ...(exps.data?.exports || []).map((x) => ({ at: x.createdAt, title: 'Export ready', body: `${x.name} · ${x.rows.toLocaleString('en-US')} rows`, href: '/exports', cta: 'Open exports', icon: I.down })),
    ...(reps.data?.reports || []).map((x) => ({ at: x.createdAt, title: 'Report written', body: x.title, href: '/reports', cta: 'Read report', icon: I.file })),
  ].sort((a, b) => b.at - a.at);
  const items = all.slice(0, 12), unread = all.filter((x) => x.at > seen).length;
  const openNotif = () => {
    if (!notif.open) { setLit(seen); const at = Date.now(); pref.set('notifSeen', at); setSeen(at); exps.reload(); reps.reload(); }
    notif.toggle();
  };
  const synced = status?.sync?.syncedAt ? `Synced from DXT360 at ${fmtTime(status.sync.syncedAt, tz, { date: false })}` : t.synced;

  return html`<header style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; max-width: 1920px; margin: 0 auto; padding: 18px clamp(14px, 3vw, 56px) 4px; box-sizing: border-box; position: relative; z-index: 30">
  <div style="display: flex; align-items: center; gap: 12px; min-width: 0">
    <a href="/" aria-label="DXT360, go to Home" style="display: inline-flex; align-items: center; flex: none"><img src="/dxt360-logo.svg" alt="DXT360" style="height: 30px; width: auto; display: block" /></a>
    <span class="glass hdr-project" title="Account" style="height: 40px; padding: 0 14px 0 6px; border-radius: 999px; display: inline-flex; align-items: center; gap: 8px; color: var(--text); font-size: 14px; font-weight: 600">
      <span aria-hidden="true" style="width: 28px; height: 28px; border-radius: 999px; background: var(--chip); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; overflow: hidden">${ws(28)}</span>
      <span style="max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${accountName}</span>
    </span>
  </div>
  <nav aria-label=${t.mainNav} class="glass" style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 4px; border-radius: 999px; max-width: 100%">
    <div style="position: relative" ref=${dash.ref}>
      <button type="button" onClick=${dash.toggle} aria-haspopup="menu" aria-expanded=${dash.open} aria-current=${onDash ? 'page' : null} style=${navBtn(onDash)}>${t.dashboard}${svg(I.chev, 14, `transform: rotate(${dash.open ? 180 : 0}deg); transition: transform 200ms`)}</button>
      ${dash.open ? html`<div role="menu" aria-label=${t.dashboard} style=${`${POP} left: 0; min-width: 230px; padding: 6px; display: flex; flex-direction: column; gap: 2px`}>
        ${dashList.map((x) => html`<a role="menuitem" href=${x.href} onClick=${dash.close} aria-current=${(x.custom ? here : path) === x.href ? 'page' : null} style=${`${ITEM}; background: ${(x.custom ? here : path) === x.href ? 'var(--cta-soft)' : 'transparent'}`}><span style="color: var(--accent-text); display: inline-flex">${svg(x.icon)}</span>${x.custom ? html`<span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px">${x.label}</span>` : x.label}</a>`)}
        <div style="height: 1px; background: var(--border); margin: 4px 6px"></div>
        <a role="menuitem" href="/dashboards/new" onClick=${dash.close} style=${`${ITEM}; color: var(--accent-text)`}><span style="display: inline-flex">${svg(I.plus)}</span>New dashboard</a>
      </div>` : null}
    </div>
    <a href="/my-data" aria-current=${onData ? 'page' : null} style=${navBtn(onData).replace('0 10px 0 14px', '0 14px')}>${t.mydata}</a>
    <div style="position: relative" ref=${rep.ref}>
      <button type="button" onClick=${rep.toggle} aria-haspopup="menu" aria-expanded=${rep.open} aria-current=${onRep ? 'page' : null} style=${navBtn(onRep)}>${t.reports}${svg(I.chev, 14, `transform: rotate(${rep.open ? 180 : 0}deg); transition: transform 200ms`)}</button>
      ${rep.open ? html`<div role="menu" aria-label=${t.reports} style=${`${POP} left: 0; min-width: 200px; padding: 6px; display: flex; flex-direction: column; gap: 2px`}>
        <a role="menuitem" href="/reports" onClick=${rep.close} style=${`${ITEM}; background: ${path.startsWith('/reports') ? 'var(--cta-soft)' : 'transparent'}`}><span style="color: var(--accent-text); display: inline-flex">${svg(I.file)}</span>${t.reports}</a>
        <a role="menuitem" href="/exports" onClick=${rep.close} style=${`${ITEM}; background: ${path === '/exports' ? 'var(--cta-soft)' : 'transparent'}`}><span style="color: var(--accent-text); display: inline-flex">${svg(I.down)}</span>${t.exports}</a>
      </div>` : null}
    </div>
  </nav>
  <div class="hdr-right" style="display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 6px">
    <${UsageGauge} />
    <${DataGauge} />
    <button type="button" class="glass ic" onClick=${syncNow} disabled=${syncing} aria-label=${syncing ? 'Syncing with DXT360…' : `${synced}. Sync now`} title=${syncing ? 'Syncing with DXT360…' : `${synced}. Click to sync now`} style="position: relative; color: var(--accent-text)"><span class=${syncing ? 'spin-slow' : ''} style="display: inline-flex">${svg(I.sync)}</span><span aria-hidden="true" style=${`position: absolute; right: 7px; top: 7px; width: 8px; height: 8px; border-radius: 999px; background: ${status?.sync?.error ? 'var(--neg)' : 'var(--cta)'}; box-shadow: 0 0 0 2px var(--surface2)`}></span></button>
    <div style="position: relative" ref=${help.ref}>
      <button type="button" class="glass ic" onClick=${help.toggle} aria-haspopup="menu" aria-expanded=${help.open} aria-label=${t.help} title=${t.help}>${svg(I.help)}</button>
      ${help.open ? html`<div role="menu" aria-label=${t.helpT} class="hdr-pop" style=${`${POP} right: 0; width: min(280px, calc(100vw - 28px)); box-sizing: border-box; border-radius: 18px; padding: 8px; text-align: left`}>
        <div style="padding: 8px 10px 6px; font-family: var(--font-d); font-weight: 700; font-size: 15px">${t.helpT}</div>
        <a role="menuitem" href="/agent" onClick=${help.close} style=${ROW}><span style=${`${TILE}; background: var(--cta-soft)`}>${svg(I.spark)}</span><span style="flex: 1">${t.askAgent}</span></a>
        <a role="menuitem" href="/setup" onClick=${help.close} style=${ROW}><span style=${TILE}>${svg(I.gear)}</span><span style="flex: 1">${t.setup}</span></a>
        <button type="button" role="menuitem" onClick=${() => { help.close(); startTour?.(); }} style=${`${ROW}; width: 100%; border: 0; background: transparent; font: inherit; color: inherit; cursor: pointer; text-align: left`}><span style=${TILE}>${svg(html`<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>`)}</span><span style="flex: 1">Take the tour</span></button>
      </div>` : null}
    </div>
    <div style="position: relative" ref=${notif.ref}>
      <button type="button" class="glass ic" onClick=${openNotif} aria-haspopup="dialog" aria-expanded=${notif.open} aria-label=${unread ? `${t.notif}: ${unread} unread` : t.notif} title=${unread ? `${t.notif}: ${unread} unread` : t.notif} style="position: relative">${svg(I.bell)}${unread ? html`<span class="bell-count" aria-hidden="true">${unread > 9 ? '9+' : unread}</span>` : null}</button>
      ${notif.open ? html`<div role="dialog" aria-label=${t.notifT} class="hdr-pop" style=${`${POP} right: 0; width: min(400px, calc(100vw - 28px)); box-sizing: border-box; border-radius: 18px; overflow: hidden; text-align: left`}>
        <div style="padding: 14px 16px 10px; border-bottom: 1px solid var(--border)"><span style="font-family: var(--font-d); font-weight: 700; font-size: 16px">${t.notifT}</span></div>
        <div style="max-height: 420px; overflow-y: auto">
          ${!items.length ? html`<p style="margin: 0; padding: 20px 16px; font-size: 13px; color: var(--muted)">Nothing yet. Exports and reports you make show up here.</p>` : items.map((nx) => html`
            <div style=${`display: flex; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--border); background: ${nx.at > lit ? 'var(--cta-soft)' : 'transparent'}`}>
              <span style="flex: none; width: 34px; height: 34px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center">${svg(nx.icon)}</span>
              <div style="flex: 1; min-width: 0">
                <div style="font-size: 13px; font-weight: 700">${nx.title}</div>
                <p style="margin: 2px 0 0; font-size: 12px; color: var(--muted); line-height: 1.45; overflow-wrap: anywhere">${nx.body}</p>
                <div style="display: flex; align-items: center; gap: 10px; margin-top: 4px"><span style="font-size: 11px; color: var(--label)">${fmtTime(new Date(nx.at).toISOString(), tz)}</span><a href=${nx.href} onClick=${notif.close} style="font-size: 12px; font-weight: 700; color: var(--accent-text)">${nx.cta}</a></div>
              </div>
            </div>`)}
        </div>
      </div>` : null}
    </div>
    <a href="/setup" class="glass ic" aria-label=${t.settings} title=${t.settings} aria-current=${path === '/setup' ? 'page' : null} style=${path === '/setup' ? 'background: var(--cta-soft)' : ''}>${svg(I.sliders)}</a>
    <div style="position: relative" ref=${acct.ref}>
      <button type="button" class="glass ic" onClick=${acct.toggle} aria-haspopup="dialog" aria-expanded=${acct.open} aria-label=${person ? `${t.account}: ${person}` : t.account} title=${person || null} style=${`font-size: 12px; font-weight: 700; border-color: var(--cta); color: var(--accent-text)${photo ? '; padding: 0; overflow: hidden' : ''}`}>${face(38)}</button>
      ${acct.open ? html`<div role="dialog" aria-label=${t.account} class="hdr-pop" style=${`${POP} right: 0; width: min(340px, calc(100vw - 28px)); box-sizing: border-box; border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 12px; text-align: left`}>
        ${person ? html`<div style="display: flex; align-items: center; gap: 12px">
          <span aria-hidden="true" style="flex: none; width: 44px; height: 44px; border-radius: 999px; border: 2px solid var(--cta); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center; font-weight: 800; overflow: hidden">${face(40)}</span>
          <div style="min-width: 0"><div style="font-family: var(--font-d); font-weight: 700; font-size: 16px; overflow-wrap: anywhere">${person}</div><div style="font-size: 12px; color: var(--muted); overflow-wrap: anywhere">${me.user}${me.role === 'admin' ? ' · admin' : ''}</div></div>
        </div>` : null}
        <div style="display: flex; align-items: center; gap: 12px">
          <span aria-hidden="true" style="flex: none; width: 44px; height: 44px; border-radius: 999px; border: 2px solid var(--cta); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center; font-weight: 800; overflow: hidden">${ws(40)}</span>
          <div style="min-width: 0; font-family: var(--font-d); font-weight: 700; font-size: 16px; overflow-wrap: anywhere">${accountName}</div>
        </div>
        <div role="group" aria-label=${t.language} style="display: flex; flex-direction: column; gap: 6px">
          <div style="font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--label)">${t.language}</div>
          <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: 999px; background: var(--chip)">
            ${[['EN', 'English'], ['ID', 'Bahasa Indonesia'], ['MY', 'Bahasa Melayu'], ['TH', 'ไทย']].map(([code, name]) => html`<button type="button" onClick=${() => setLang(code)} aria-pressed=${code === lang} title=${name} aria-label=${name} style=${`height: 32px; border-radius: 999px; border: 0; background: ${code === lang ? 'var(--pill-bg)' : 'transparent'}; color: ${code === lang ? 'var(--pill-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 700; letter-spacing: 0.02em`}>${code}</button>`)}
          </div>
        </div>
        <div style="display: flex; flex-direction: column; gap: 2px">
          <button type="button" style=${ROW} onClick=${() => setTheme(theme === 'dark' ? 'light' : 'dark')}><span style=${TILE}>${svg(theme === 'dark' ? I.sun : I.moon)}</span><span style="flex: 1">${t.theme}: ${theme === 'dark' ? t.dark : t.light}</span></button>
          <a href="/setup" onClick=${acct.close} style=${ROW}><span style=${TILE}>${svg(I.gear)}</span><span style="flex: 1">${t.acctSet}</span></a>
          <${SignOut} style=${ROW} tile=${TILE} />
        </div>
      </div>` : null}
    </div>
  </div>
</header>`;
}

// Period + time span + campaigns, as in the canvas filter row.
export function FilterBar({ spanLabel, ranges = ['today', '7d', '30d'], compact = false }) {
  const { t, range, setRange, campaigns, campaignIds, setCampaignIds } = useApp();
  const m = useMenu();
  const [draft, setDraft] = useState(campaignIds);
  const LBL = { today: 'Today', '7d': 'Last 7D', '30d': 'Last 30D', '60d': 'Last 60D', '90d': 'Last 90D' };
  const n = campaignIds.length || campaigns.length;
  const toggle = (id) => setDraft(draft.includes(id) ? draft.filter((x) => x !== id) : [...draft, id]);
  return html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
    ${compact ? null : html`<span style="font-size: 13px; color: var(--muted)">${t.period}</span>`}
    <div role="group" aria-label=${t.period} class="glass" style=${compact ? `display: grid; grid-template-columns: repeat(${ranges.length}, minmax(0, 1fr)); width: 100%; padding: 4px; border-radius: 999px; box-sizing: border-box` : 'display: inline-flex; flex-wrap: wrap; padding: 4px; border-radius: 999px'}>
      ${ranges.map((k) => html`<button type="button" aria-pressed=${k === range} onClick=${() => setRange(k)} style=${`height: 32px; padding: 0 ${compact ? 6 : 16}px; border-radius: 999px; border: 0; background: ${k === range ? 'var(--pill-bg)' : 'transparent'}; color: ${k === range ? 'var(--pill-text)' : 'var(--muted)'}; font-size: ${compact ? 12 : 13}px; font-weight: ${k === range ? 600 : 500}; white-space: nowrap`}>${LBL[k]}</button>`)}
    </div>
    ${spanLabel ? html`<span class="glass" style="height: 40px; padding: 0 14px; border-radius: 999px; color: var(--text); font-size: 13px; font-weight: 600; display: inline-flex; align-items: center">${spanLabel}</span>` : null}
    <div style="position: relative" ref=${m.ref}>
      <button type="button" class="glass" aria-expanded=${m.open} onClick=${() => { setDraft(campaignIds); m.toggle(); }} style="height: 40px; padding: 0 14px; border-radius: 999px; color: var(--text); font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 8px">${t.campaigns} <span style="min-width: 20px; height: 20px; padding: 0 6px; box-sizing: border-box; border-radius: 999px; background: var(--cta); color: var(--on-cta); font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center">${n}</span></button>
      ${m.open ? html`<div role="dialog" aria-label=${t.campaigns} style=${`${POP} left: 0; width: 320px; padding: 6px; display: flex; flex-direction: column`}>
        <div style="display: flex; align-items: center; gap: 8px; padding: 8px 8px 4px"><strong style="font-size: 14px">${t.campaigns}</strong><span style="font-size: 12px; color: var(--muted)">${campaigns.length}</span>
          <button type="button" class="link-btn" style="margin-left: auto" onClick=${() => setDraft([])}>${t.allCampaigns}</button></div>
        <div style="max-height: 300px; overflow: auto; padding: 4px 8px">${campaigns.map((c) => html`<label class="check-row" style="display: flex"><input type="checkbox" checked=${!draft.length || draft.includes(c.id)} onChange=${() => toggle(c.id)} /><span style="flex: 1">${c.role === 'own' ? '★ ' : ''}${c.name}</span>${c.role ? html`<span style=${`font-size: 11px; font-weight: 700; color: ${c.role === 'own' ? 'var(--accent-text)' : 'var(--muted)'}`}>${c.role === 'own' ? 'Your brand' : 'Competitor'}</span>` : null}</label>`)}</div>
        <div style="display: flex; justify-content: flex-end; gap: 8px; padding: 8px; border-top: 1px solid var(--border)">
          <button type="button" class="btn" onClick=${m.close}>Cancel</button>
          <button type="button" class="btn btn-cta" onClick=${() => { setCampaignIds(draft.length === campaigns.length ? [] : draft); m.close(); }}>${t.apply}</button></div>
      </div>` : null}
    </div>
  </div>`;
}

// "DASHBOARD | Home | Key Influencers" underline tabs.
export function DashTabs({ current }) {
  const { t } = useApp();
  const { list, move } = useDashList();
  // Drag a tab's name onto another tab to move it before or after that one; Alt + ← / → does the same from the keyboard.
  const [drag, setDrag] = useState(null), [over, setOver] = useState(null);
  const reorder = (from, to, after) => {
    const hrefs = list.map((x) => x.href).filter((h) => h !== from);
    const i = hrefs.indexOf(to);
    if (i < 0) return;
    hrefs.splice(i + (after ? 1 : 0), 0, from);
    if (hrefs.join() !== list.map((x) => x.href).join()) move(hrefs);
  };
  const end = () => { setDrag(null); setOver(null); };
  const tab = (x, i) => html`<a role="tab" aria-selected=${current === x.href} href=${x.href} draggable="true" title="Drag to move this dashboard (or Alt + ← / →)"
    class=${`dash-tab${drag === x.href ? ' dragging' : ''}${over?.href === x.href ? (over.after ? ' drop-after' : ' drop-before') : ''}`}
    onDragStart=${(e) => { setDrag(x.href); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.label); }}
    onDragEnd=${end}
    onDragOver=${(e) => {
      if (!drag || drag === x.href) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      const r = e.currentTarget.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
      if (over?.href !== x.href || over.after !== after) setOver({ href: x.href, after });
    }}
    onDragLeave=${(e) => { if (over?.href === x.href && !e.currentTarget.contains(e.relatedTarget)) setOver(null); }}
    onDrop=${(e) => { e.preventDefault(); if (drag && over) reorder(drag, over.href, over.after); end(); }}
    onKeyDown=${(e) => {
      if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      const j = i + (e.key === 'ArrowRight' ? 1 : -1);
      if (j < 0 || j >= list.length) return;
      reorder(x.href, list[j].href, e.key === 'ArrowRight');
      setTimeout(() => document.querySelector(`.dash-tabs a[href="${CSS.escape(x.href)}"]`)?.focus(), 50);
    }}
    style=${`font-size: 13px; font-weight: 600; color: ${current === x.href ? 'var(--text)' : 'var(--muted)'}; padding-bottom: 10px; ${current === x.href ? 'border-bottom: 2px solid var(--cta); margin-bottom: -1px' : ''}`}>${x.label}</a>`;
  return html`<div role="tablist" aria-label="Dashboards" class="dash-tabs" style="display: flex; flex-wrap: wrap; align-items: center; gap: 20px; border-bottom: 1px solid var(--border)">
    <span style="font-size: 11px; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; color: var(--label); padding-bottom: 10px">${t.dashboard}</span>
    ${list.map(tab)}
    <a href="/dashboards/new" aria-current=${current === '/dashboards/new' ? 'page' : null} style=${`font-size: 13px; font-weight: 700; color: var(--accent-text); padding-bottom: 10px; ${current === '/dashboards/new' ? 'box-shadow: inset 0 -2px 0 var(--accent-text);' : ''}`}>+ New dashboard</a>
  </div>`;
}
