// Setup: one box per setup function (connections, campaigns, quota, AI tagging, video news, Lemon8, API keys,
// webhooks, AI, local data). A box shows its current state and opens that function on its own.
// Secrets are entered in the terminal (npm run setup), never in the browser.
import { html, useApp, useData, fmtN, api, useState, useEffect } from '../lib.mjs';
import { CampTag } from '../components.mjs';
import { LookupSettings } from './postactions.mjs';
import { ApiKeys, Webhooks, Quota, Tagging, VideoProgrammes, Lemon8Source, useQuota, quotaChanged } from './integrations.mjs';

const H2 = 'margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em';
const SUB = 'margin: 4px 0 0; font-size: 13px; color: var(--muted)';
const SRC = { keychain: 'the system key store', env: 'environment variables', file: '.env.local (owner-only file)', mock: 'local mock' };

export function Setup() {
  const { t, tz, status, reloadStatus, campaigns, removedCampaigns = [], reloadCampaigns, notify } = useApp();
  // Account name: the DXT360 data API gives a client number but no name, so the name is kept here.
  const [nameDraft, setNameDraft] = useState(null);
  const saveName = async (e) => { e.preventDefault(); try { await api('/api/account', { method: 'POST', body: { name: nameDraft } }); notify({ msg: 'Account name saved.' }); setNameDraft(null); reloadStatus(); } catch (err) { notify({ msg: err.message }); } };
  // Removing a campaign here returns its campaign slot and its messages to the quota. DXT360 is not changed.
  const removeCampaign = async (c) => {
    if (!confirm(`Remove “${c.name}” from this app? Its mentions are hidden and no longer collected, and its quota is returned. You can restore it later.`)) return;
    try { const r = await api(`/api/campaigns/${c.id}/remove`, { method: 'POST', body: {} }); notify({ msg: `${c.name} removed. Returned 1 campaign and ${fmtN(r.returned.messages)} ${r.returned.messages === 1 ? 'message' : 'messages'} to your quota.` }); reloadCampaigns(); quotaChanged(); }
    catch (e) { notify({ msg: e.message }); }
  };
  const restoreCampaign = async (c) => {
    try { await api(`/api/campaigns/${c.id}/restore`, { method: 'POST', body: {} }); notify({ msg: `${c.name} restored. Mentions from while it was removed are being collected again.` }); reloadCampaigns(); quotaChanged(); }
    catch (e) { notify({ msg: e.message }); }
  };
  const [saving, setSaving] = useState(false);
  // Which box is open: kept in the address (/setup#tagging), so links from other pages and the Back button work.
  const fromHash = () => { const h = location.hash.slice(1); return h === 'brand' ? 'campaigns' : h || null; };
  const [open, setOpen] = useState(fromHash);
  useEffect(() => { const on = () => setOpen(fromHash()); addEventListener('popstate', on); addEventListener('hashchange', on); return () => { removeEventListener('popstate', on); removeEventListener('hashchange', on); }; }, []);
  const go = (id) => { history.pushState(null, '', id ? `/setup#${id}` : '/setup'); setOpen(id); scrollTo(0, 0); };
  // The state line on each box (read again whenever the boxes come back into view).
  const q = useQuota(), tg = useData('/api/tagging'), vn = useData('/api/video-news/programmes'), l8 = useData('/api/lemon8'), lk = useData('/api/posts/status'), keys = useData('/api/keys'), hooks = useData('/api/webhooks');
  useEffect(() => { if (open === null) { tg.reload(); vn.reload(); l8.reload(); lk.reload(); keys.reload(); hooks.reload(); q.reload(); } }, [open]);
  if (!status) return null;
  // Brand roles: one own brand (more allowed for sub-brands), any number of competitors, the rest are topics.
  const setRole = async (id, role) => {
    const own = campaigns.filter((c) => c.role === 'own' && c.id !== id).map((c) => c.id);
    const competitors = campaigns.filter((c) => c.role === 'competitor' && c.id !== id).map((c) => c.id);
    if (role === 'own') own.push(id); else if (role === 'competitor') competitors.push(id);
    setSaving(true);
    try { await api('/api/brand-roles', { method: 'POST', body: { own, competitors } }); reloadCampaigns(); notify({ msg: 'Brand roles saved. The AI writes from your brand\'s side.' }); }
    catch (e) { notify({ msg: e.message }); } finally { setSaving(false); }
  };
  const st = status.sync || {};
  const fmt = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  const conn = (ok, name, detail) => html`<div style="display: flex; align-items: center; gap: 12px; padding: 14px; border-radius: 16px; background: var(--surface2); border: 1px solid var(--border)">
    <span aria-hidden="true" style=${`flex: none; width: 36px; height: 36px; border-radius: 999px; background: ${ok ? 'var(--pos-soft)' : 'var(--neg-soft)'}; color: ${ok ? 'var(--pos-text)' : 'var(--neg-text)'}; display: inline-flex; align-items: center; justify-content: center`}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ok ? html`<path d="m5 12 5 5 9-10"/>` : html`<path d="M18 6 6 18M6 6l12 12"/>`}</svg></span>
    <div style="flex: 1; min-width: 0"><div style="font-size: 14px; font-weight: 700">${name}</div><div style="font-size: 12px; color: var(--muted)">${detail}</div></div>
    <span style=${`padding: 3px 10px; border-radius: 999px; background: ${ok ? 'var(--pos-soft)' : 'var(--neg-soft)'}; color: ${ok ? 'var(--pos-text)' : 'var(--neg-text)'}; font-size: 12px; font-weight: 700`}>${ok ? 'Connected' : 'Not set'}</span></div>`;
  const fact = (k, v) => html`<div><dt style="font-size: 12px; color: var(--muted)">${k}</dt><dd style="margin: 2px 0 0; font-size: 14px; font-weight: 600">${v}</dd></div>`;

  const head = html`
  <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
    <div style="min-width: 0">
      <h1 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">${t.setup}</h1>
      <p style="margin: 6px 0 0; font-size: 13px; color: var(--muted); max-width: 680px">Choose a box to open that part of the setup. Each one shows where it stands now.</p>
    </div>
    ${st.error ? html`<div style="display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 16px; background: var(--neg-soft); color: var(--neg-text); font-size: 13px; font-weight: 600">Last DXT360 sync failed: ${st.error}</div>` : null}
  </div>
  `;
  // Each setup function is one of these blocks; the page shows them as boxes and opens one at a time.
  const connections = html`<section id="connections" class="glass" aria-labelledby="c-h" style="border-radius: 22px; padding: 20px; display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start">
    <div style="flex: 1 1 420px; min-width: 0; display: flex; flex-direction: column; gap: 12px">
      <div><h2 id="c-h" style=${H2}>${t.connection}</h2><p style=${SUB}>The server calls DXT360 and the AI service; the browser never sees the keys.</p></div>
      ${conn(status.dxt360.configured, 'DXT360 data API', status.dxt360.configured ? `Login and app code in ${SRC[status.dxt360.source] || 'a secure store'}.` : 'Needs the DXT360 API username, password and app code.')}
      ${conn(status.openrouter.configured, 'AI service', status.openrouter.configured ? `Key in ${SRC[status.openrouter.source] || 'a secure store'}.` : 'Needs an AI key for summaries, the agent and reports.')}
      <form onSubmit=${saveName} style="display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; padding: 14px; border-radius: 16px; background: var(--surface2); border: 1px solid var(--border)">
        <label style="flex: 1 1 240px; min-width: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Account name (shown in the header)
          <input value=${nameDraft ?? status.account?.name ?? ''} maxlength="60" placeholder="DXT360 Analytics" onInput=${(e) => setNameDraft(e.currentTarget.value)} style="height: 36px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: 14px" /></label>
        ${nameDraft !== null ? html`<button class="btn btn-cta">Save</button><button type="button" class="btn" onClick=${() => setNameDraft(null)}>Cancel</button>` : null}
        <p style="flex: 1 1 100%; margin: 0; font-size: 12px; color: var(--label)">DXT360's data service identifies this account only by a number${status.account?.clientId ? ` (client ${status.account.clientId})` : ''}; it does not send the account's name, so the name is kept here.</p>
      </form>
    </div>
  </section>`;
  const campaignsBox = html`<section id="campaigns" class="glass" aria-labelledby="k-h" style="border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 12px">
    <div id="brand"><h2 id="k-h" style=${H2}>${t.campaigns}</h2><p style=${SUB}>Read from DXT360. Set which campaign is your brand and which are competitors: the app tags them everywhere and the AI writes from your brand's side. Keywords, booleans, alerts and the daily digest are edited in DXT360.</p></div>
    <div style="overflow-x: auto; border-radius: 16px; border: 1px solid var(--border)">
      <table class="rtable" style="width: 100%; min-width: 520px; border-collapse: collapse; font-size: 13px">
        <thead><tr style="background: var(--surface2); text-align: left; color: var(--label); font-size: 12px"><th scope="col" style="padding: 10px 14px; font-weight: 600">Campaign</th><th scope="col" style="padding: 10px 14px; font-weight: 600">Role</th><th scope="col" style="padding: 10px 14px; font-weight: 600">DXT360 id</th><th scope="col" style="padding: 10px 14px; font-weight: 600">Status</th><th scope="col" style="padding: 10px 14px; font-weight: 600">Quota</th></tr></thead>
        <tbody>${campaigns.map((c) => html`<tr style="border-top: 1px solid var(--border)"><td style="padding: 12px 14px; font-weight: 700"><${CampTag} c=${c} size="md" /></td><td style="padding: 8px 14px"><select aria-label=${`Role of ${c.name}`} disabled=${saving} value=${c.role || ''} onChange=${(e) => setRole(c.id, e.currentTarget.value || null)} style="height: 34px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px"><option value="own">Your brand</option><option value="competitor">Competitor</option><option value="">Topic (no role)</option></select></td><td style="padding: 12px 14px; color: var(--muted); font-variant-numeric: tabular-nums">${c.id}</td><td style="padding: 12px 14px"><span style="padding: 3px 10px; border-radius: 999px; background: var(--pos-soft); color: var(--pos-text); font-size: 12px; font-weight: 700">${c.status ? c.status.charAt(0).toUpperCase() + c.status.slice(1) : 'Active'}</span></td><td style="padding: 8px 14px"><button type="button" class="btn btn-sm" disabled=${campaigns.length <= 1} onClick=${() => removeCampaign(c)}>Remove</button></td></tr>`)}</tbody>
      </table>
    </div>
    ${removedCampaigns.length ? html`<div style="display: flex; flex-direction: column; gap: 6px"><div style="font-size: 12px; font-weight: 700; color: var(--label)">Removed campaigns (not collected, quota returned)</div>
      ${removedCampaigns.map((c) => html`<div style="display: flex; align-items: center; gap: 10px; font-size: 13px"><span style="font-weight: 600">${c.name}</span><span style="color: var(--label); font-size: 12px">${c.id}</span><button type="button" class="btn btn-sm" style="margin-left: auto" onClick=${() => restoreCampaign(c)}>Restore</button></div>`)}</div>` : null}
  </section>`;
  const aiBox = html`<section id="ai" class="glass" aria-labelledby="a-h" style="border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 12px">
      <div><h2 id="a-h" style=${H2}>AI</h2><p style=${SUB}>Summaries, the agent, reports and the dashboard builder.</p></div>
      <dl style="margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">
        ${fact('Language', 'Follows the interface (EN / ID / MY / TH)')}${fact('Reads per question', 'Stats for the whole period plus up to 60 mentions')}
      </dl>
  </section>`;
  const dataBox = html`<section id="data" class="glass" aria-labelledby="d-h" style="border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 12px">
      <div><h2 id="d-h" style=${H2}>Data on this computer</h2><p style=${SUB}>The app keeps a local copy of your mentions so pages load fast.</p></div>
      <dl style="margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">
        ${fact('Mentions stored', fmtN(st.stored || 0))}${fact('Covers from', st.coveredFrom ? fmt(st.coveredFrom) : '–')}
        ${fact('Last synced', st.syncedAt ? fmt(st.syncedAt) : '–')}${fact('Kept for', '95 days (periods up to 90)')}
        ${fact('Noise kept for', `${status.retentionDays} days`)}${fact('Mode', status.demo ? 'Mock (synthetic data)' : 'Live DXT360')}
      </dl>
  </section>`;

  const own = campaigns.filter((c) => c.role === 'own').length, comp = campaigns.filter((c) => c.role === 'competitor').length;
  const connected = [status.dxt360.configured, status.openrouter.configured].filter(Boolean).length;
  const usd = (n) => `$${Number(n || 0).toFixed(2)}`;
  const icon = (d) => html`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  // id, title, what it is for, current state (one line), tone of the state, icon, the block it opens
  const BOXES = [
    ['connections', t.connection, 'The data service, the AI service and the account name', `${connected} of 2 connected${status.account?.name ? ` · ${status.account.name}` : ''}`, connected === 2 ? 'ok' : 'warn', icon(html`<path d="M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8"/>`), connections],
    ['campaigns', t.campaigns, 'Your brand, competitors and topics; remove or restore a campaign', `${fmtN(campaigns.length)} campaigns · ${own} own brand, ${comp} ${comp === 1 ? 'competitor' : 'competitors'}`, own ? 'ok' : 'warn', icon(html`<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>`), campaignsBox],
    ['quota', 'Plan and quota', 'Messages held and campaigns against your plan', q.data ? `${q.data.messages.percent}% of messages · ${q.data.campaigns.used} of ${q.data.campaigns.limit} campaigns` : '…', q.data?.messages?.full ? 'warn' : 'ok', icon(html`<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6 4"/>`), html`<${Quota} />`],
    ['tagging', 'AI tagging', 'Named entities in posts and objects in pictures', tg.data?.entities ? `${tg.data.enabled ? 'On' : 'Off'} · ${usd(tg.data.spentUsd)} of ${usd(tg.data.capUsd)} spent` : '…', tg.data?.enabled ? 'ok' : 'off', icon(html`<path d="M3 12l9-9h8v8l-9 9z"/><circle cx="16" cy="8" r="1.5"/>`), html`<${Tagging} />`],
    ['video-news', 'Video news programmes', 'YouTube news programmes to follow and summarise', vn.data ? `${fmtN(vn.data.programmes.length)} ${vn.data.programmes.length === 1 ? 'programme' : 'programmes'} · automatic ${vn.data.auto.enabled ? 'on' : 'off'}` : '…', vn.data?.programmes?.length ? 'ok' : 'off', icon(html`<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/>`), html`<${VideoProgrammes} />`],
    ['lemon8', 'Lemon8 source', 'Collect Lemon8 posts by keyword into your campaigns', l8.data?.available ? `${l8.data.enabled ? 'On' : 'Off'} · ${fmtN(l8.data.stored || 0)} ${l8.data.stored === 1 ? 'post' : 'posts'} held` : '…', l8.data?.enabled ? 'ok' : 'off', icon(html`<circle cx="12" cy="12" r="9"/><path d="M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18M3 12h18"/>`), html`<${Lemon8Source} />`],
    ['lookup', 'Live lookup and follows', 'Live figures and comments for posts, and the posts you follow', lk.data ? `${lk.data.platforms.filter((p) => p.ready).length} of ${lk.data.platforms.length} platforms · ${fmtN(lk.data.follows.filter((x) => x.status === 'active').length)} followed` : '…', lk.data?.platforms.some((p) => p.ready) ? 'ok' : 'off', icon(html`<path d="M21 12a8 8 0 0 1-8 8H4l2.2-2.9A8 8 0 1 1 21 12z"/><path d="M9 12h.01M13 12h.01M17 12h.01"/>`), html`<${LookupSettings} />`],
    ['api', 'API and AI connector', 'Keys for the public API and for AI tools', keys.data ? `${fmtN(keys.data.keys.length)} ${keys.data.keys.length === 1 ? 'key' : 'keys'}` : '…', keys.data?.keys?.length ? 'ok' : 'off', icon(html`<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>`), html`<${ApiKeys} />`],
    ['webhooks', 'Webhooks', 'Push new mentions and spikes to your own systems', hooks.data ? `${fmtN(hooks.data.webhooks.length)} ${hooks.data.webhooks.length === 1 ? 'webhook' : 'webhooks'}` : '…', hooks.data?.webhooks?.length ? 'ok' : 'off', icon(html`<path d="M4 12h10M10 6l6 6-6 6M20 5v14"/>`), html`<${Webhooks} />`],
    ['ai', 'AI', 'How summaries, the agent and reports read your data', 'Language follows the interface', 'ok', icon(html`<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/>`), aiBox],
    ['data', 'Data on this computer', 'The local copy of your mentions and how long it is kept', `${fmtN(st.stored || 0)} mentions stored`, 'ok', icon(html`<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>`), dataBox],
  ];
  const TONE = { ok: 'var(--pos-text)', warn: 'var(--neg-text)', off: 'var(--label)' };
  const cur = BOXES.find((b) => b[0] === open);
  if (cur) return html`
    <nav aria-label="Breadcrumb" style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
      <button type="button" class="btn" onClick=${() => go(null)} style="display: inline-flex; align-items: center; gap: 6px"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>All setup</button>
      <span style="font-size: 13px; color: var(--muted)">${t.setup} / <b style="color: var(--text)">${cur[1]}</b></span>
    </nav>
    ${cur[6]}`;
  return html`${head}
  <div role="list" aria-label="Setup functions" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr)); gap: 14px">
    ${BOXES.map(([id, title, about, state, tone, ic]) => html`<div role="listitem" style="display: flex">
      <button type="button" class="glass" onClick=${() => go(id)} aria-label=${`${title}: ${state}. Open`} style="flex: 1; min-width: 0; text-align: left; border-radius: 20px; padding: 18px; display: flex; flex-direction: column; gap: 12px; color: var(--text); cursor: pointer">
        <span style="display: flex; align-items: center; gap: 12px">
          <span aria-hidden="true" style="flex: none; width: 42px; height: 42px; border-radius: 14px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center">${ic}</span>
          <span style="flex: 1; min-width: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">${title}</span>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex: none; color: var(--label)"><path d="M9 6l6 6-6 6"/></svg>
        </span>
        <span style="font-size: 13px; line-height: 1.45; color: var(--muted); flex: 1">${about}</span>
        <span style=${`display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; color: ${TONE[tone]}`}><i aria-hidden="true" style=${`width: 8px; height: 8px; border-radius: 999px; background: ${TONE[tone]}`}></i>${state}</span>
      </button></div>`)}
  </div>`;
}
