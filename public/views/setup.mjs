// Setup: connection, campaigns, plan and quota, and the AI that reads posts (tagging, noise, sentiment). A box shows
// its current state and opens that function on its own. Settings that belong to one page are reached from that page
// (report templates from Reports, programmes from Video news, live lookup from My Data); their addresses still open here.
// Saved secrets are only ever shown redacted. The DXT360 key can be changed here by an admin (connection.mjs); the other
// keys are entered in the terminal (npm run setup).
import { html, useApp, useData, fmtN, fmtCredits, creditsNumber, api, useState, useEffect } from '../lib.mjs';
import { CampTag, Loading } from '../components.mjs';
import { LookupSettings } from './postactions.mjs';
import { ReportTemplates } from './templates.mjs';
import { Check } from './checks.mjs';
import { AiModels } from './models.mjs';
import { DxtKey } from './connection.mjs';
import { Uploads } from './uploads.mjs';
import { ApiKeys, Mcp, Webhooks, Quota, Tagging, VideoProgrammes, Lemon8Source, useQuota, quotaChanged } from './integrations.mjs';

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
  const fromHash = () => { const h = location.hash.slice(1); return { brand: 'campaigns', 'report-brand': 'report-template' }[h] || h || null; };
  const [open, setOpen] = useState(fromHash);
  useEffect(() => { const on = () => setOpen(fromHash()); addEventListener('popstate', on); addEventListener('hashchange', on); return () => { removeEventListener('popstate', on); removeEventListener('hashchange', on); }; }, []);
  const go = (id) => { history.pushState(null, '', id ? `/setup#${id}` : '/setup'); setOpen(id); scrollTo(0, 0); };
  // Wide screens show the list and the open part side by side (the first part when none is chosen); narrow screens
  // show the list of boxes, and a chosen part on its own page.
  const wideQ = '(min-width: 960px)';
  const [wide, setWide] = useState(() => matchMedia(wideQ).matches);
  useEffect(() => { const m = matchMedia(wideQ), on = () => setWide(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  // The state line on each box (read again whenever the boxes come back into view).
  const q = useQuota(), tg = useData('/api/tagging'), ns = useData('/api/checks/noise'), sn = useData('/api/checks/sentiment'), tags = useData('/api/checks/tags'), wh = useData('/api/webhooks'), ky = useData('/api/keys'), md = useData('/api/ai/models'), up = useData('/api/uploads');
  useEffect(() => { if (open === null) { tg.reload(); ns.reload(); sn.reload(); tags.reload(); q.reload(); wh.reload(); ky.reload(); md.reload(); } }, [open]);
  if (!status) return html`<${Loading} />`;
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
      <div><h2 id="c-h" style=${H2}>${t.connection}</h2><p style=${SUB}>The server calls DXT360 and the AI service; the browser only ever sees them redacted.</p></div>
      ${conn(status.dxt360.configured, 'DXT360 data API', status.dxt360.configured ? `Login and API key in ${SRC[status.dxt360.source] || 'a secure store'}.` : 'Needs the DXT360 API username, password and API key.')}
      <${DxtKey} />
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
  const dataBox = html`<section id="data" class="glass" aria-labelledby="d-h" style="border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 12px">
      <div><h2 id="d-h" style=${H2}>Data on this computer</h2><p style=${SUB}>The app keeps a local copy of your mentions so pages load fast.</p></div>
      <dl style="margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">
        ${fact('Mentions stored', fmtN(st.stored || 0))}${fact('Covers from', st.coveredFrom ? fmt(st.coveredFrom) : '–')}
        ${fact('Last synced', st.syncedAt ? fmt(st.syncedAt) : '–')}${fact('Kept for', '95 days (periods up to 90)')}
        ${fact('Noise kept for', `${status.retentionDays} days`)}${fact('Mode', status.demo ? 'Mock (synthetic data)' : 'Live DXT360')}
      </dl>
  </section>`;

  const owned = campaigns.filter((c) => c.role === 'own').length, comp = campaigns.filter((c) => c.role === 'competitor').length;
  const connected = [status.dxt360.configured, status.openrouter.configured].filter(Boolean).length;
  const rules = (ns.data?.items || []).filter((x) => x.on !== false).length, own = (n, one) => `${fmtN(n)} ${one}${n === 1 ? '' : 's'} of your own`, chosen = sn.data?.items.find((x) => x.id === sn.data.active);
  const icon = (d) => html`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const hooks = wh.data?.webhooks.length || 0, last = wh.data?.deliveries[0], keys = ky.data?.keys.length || 0;
  // id, title, what it is for, current state (one line), tone of the state, icon, the block it opens
  const BOXES = [
    ['connections', t.connection, 'The data service, the AI service and the account name', `${connected} of 2 connected${status.account?.name ? ` · ${status.account.name}` : ''}`, connected === 2 ? 'ok' : 'warn', icon(html`<path d="M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8"/>`), connections],
    ['campaigns', t.campaigns, 'Your brand, competitors and topics; remove or restore a campaign', `${fmtN(campaigns.length)} campaigns · ${owned} own brand, ${comp} ${comp === 1 ? 'competitor' : 'competitors'}`, owned ? 'ok' : 'warn', icon(html`<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>`), campaignsBox],
    ['quota', 'Plan and quota', 'Messages held and campaigns against your plan', q.data ? `${q.data.messages.percent}% of messages · ${q.data.campaigns.used} of ${q.data.campaigns.limit} campaigns` : '…', q.data?.messages?.full ? 'warn' : 'ok', icon(html`<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6 4"/>`), html`<${Quota} />`],
    ['tagging', 'AI tagging', 'Names, places and products in posts, objects in pictures, and tags of your own', tg.data?.entities ? `${tg.data.enabled ? 'On' : 'Off'} · ${fmtCredits(tg.data.spentUsd)} used${tags.data?.items.length ? ` · ${own(tags.data.items.length, 'tag')}` : ''}` : '…', tg.data?.enabled ? 'ok' : 'off', icon(html`<path d="M3 12l9-9h8v8l-9 9z"/><circle cx="16" cy="8" r="1.5"/>`), html`<${Tagging} /><${Check} job="tags" />`],
    ['noise', 'AI Noise', 'Rules for posts that should leave your data: other languages, prohibited themes, sellers, job ads, and your own', ns.data ? `${ns.data.enabled ? 'On' : 'Off'} · ${fmtN(rules)} ${rules === 1 ? 'rule' : 'rules'}` : '…', ns.data?.enabled ? 'ok' : 'off', icon(html`<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>`), html`<${Check} job="noise" />`],
    ['sentiment', 'Sentiment analysis', 'DXT360\'s sentiment, your brand\'s perspective, or your own instructions', sn.data ? (chosen ? (chosen.standard ? chosen.name : `Your prompt: ${chosen.name}`) : 'Default (DXT360)') : '…', 'ok', icon(html`<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>`), html`<${Check} job="sentiment" />`],
    ['models', 'AI models', 'Which model does each AI task, what it costs, and the option to pick another', md.data ? (() => { const n = md.data.tasks.filter((x) => x.changed).length; return `${md.data.tasks.length} tasks · ${n ? `${n} changed` : 'all on defaults'}`; })() : '…', 'ok', icon(html`<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>`), html`<${AiModels} />`],
    ['upload', 'Upload content', 'Add posts by hand from links or a CSV / Excel file, up to 500 rows at a time', up.data ? (() => { const run = up.data.uploads.filter((u) => u.status === 'queued' || u.status === 'running').length; return run ? `${fmtN(run)} ${run === 1 ? 'upload' : 'uploads'} in the queue` : up.data.uploads.length ? `${fmtN(up.data.uploads.length)} ${up.data.uploads.length === 1 ? 'upload' : 'uploads'} · last ${up.data.uploads[0].status === 'done' ? 'finished' : up.data.uploads[0].status}` : 'Nothing uploaded yet'; })() : '…', up.data?.uploads.length ? 'ok' : 'off', icon(html`<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>`), html`<${Uploads} />`],
    ['webhooks', 'Webhooks', 'A signed message to your own address when mentions arrive, turn negative or spike', wh.data ? (hooks ? `${fmtN(hooks)} ${hooks === 1 ? 'webhook' : 'webhooks'}${last ? ` · last delivery ${last.error ? 'failed' : 'arrived'}` : ''}` : 'None yet') : '…', !hooks ? 'off' : last?.error ? 'warn' : 'ok', icon(html`<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>`), html`<${Webhooks} />`],
    ['mcp', 'MCP', 'Connect an AI tool to your campaign data and ask it questions there', ky.data ? (keys ? `${fmtN(keys)} ${keys === 1 ? 'key' : 'keys'}` : 'No key yet') : '…', keys ? 'ok' : 'off', icon(html`<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5"/>`), html`<${Mcp} />`],
  ];
  // Opened from the page they belong to, not listed here.
  const ELSEWHERE = [
    ['report-template', 'Report Template', '/reports', html`<${ReportTemplates} />`], ['video-news', 'Video news programmes', '/dashboards/video-news', html`<${VideoProgrammes} />`], ['lookup', 'Live lookup and follows', '/my-data', html`<${LookupSettings} />`],
    ['lemon8', 'Lemon8 source', '/setup', html`<${Lemon8Source} />`], ['api', 'API', '/setup', html`<${ApiKeys} />`], ['data', 'Data on this computer', '/setup', dataBox],
  ];
  const TONE = { ok: 'var(--pos-text)', warn: 'var(--neg-text)', off: 'var(--label)' };
  const other = ELSEWHERE.find((b) => b[0] === open);
  if (other) return html`<nav aria-label="Breadcrumb"><a class="btn" href=${other[2]} style="display: inline-flex; align-items: center; gap: 6px">← ${{ '/reports': 'Reports', '/my-data': 'My Data', '/dashboards/video-news': 'Video news' }[other[2]] || 'All setup'}</a></nav>${other[3]}`;
  const cur = BOXES.find((b) => b[0] === open);
  if (wide) {
    const shown = cur || BOXES[0];
    return html`
    <div style="display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 14px; margin-bottom: 14px">
      <h1 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 30px; letter-spacing: -0.025em; line-height: 1.15">${t.setup}</h1>
      ${st.error ? html`<span style="font-size: 13px; font-weight: 600; color: var(--neg-text)">Last DXT360 sync failed: ${st.error}</span>` : null}
    </div>
    <div class="setup-split">
      <nav aria-label="Setup functions" class="glass setup-rail">
        ${BOXES.map(([id, title, about, state, tone, ic]) => html`
        <button type="button" class=${`setup-item${id === shown[0] ? ' on' : ''}`} aria-current=${id === shown[0] ? 'page' : null} onClick=${() => go(id)} title=${about} aria-label=${`${title}: ${state}`}>
          <span aria-hidden="true" class="setup-ic">${ic}</span>
          <span style="min-width: 0; display: flex; flex-direction: column; gap: 2px">
            <span style="font-weight: 700; font-size: 14px; line-height: 1.25">${title}</span>
            <span style=${`display: flex; align-items: baseline; gap: 6px; font-size: 11.5px; line-height: 1.3; font-weight: 600; color: ${TONE[tone]}`}><i aria-hidden="true" style=${`flex: none; width: 6px; height: 6px; border-radius: 999px; background: ${TONE[tone]}; transform: translateY(-1px)`}></i><span style="min-width: 0">${state}</span></span>
          </span>
        </button>`)}
      </nav>
      <div style="min-width: 0; display: flex; flex-direction: column; gap: 16px">${shown[6]}</div>
    </div>`;
  }
  if (cur) return html`
    <nav aria-label="Breadcrumb" style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
      <button type="button" class="btn" onClick=${() => go(null)} style="display: inline-flex; align-items: center; gap: 6px"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>All setup</button>
      <span style="font-size: 13px; color: var(--muted)">${t.setup} / <b style="color: var(--text)">${cur[1]}</b></span>
    </nav>
    ${cur[6]}`;
  return html`${head}
  <div role="list" aria-label="Setup functions" class="setup-grid">
    ${BOXES.map(([id, title, about, state, tone, ic]) => html`<div role="listitem" style="display: flex">
      <button type="button" class="glass setup-box" onClick=${() => go(id)} aria-label=${`${title}: ${state}. Open`} title=${about}>
        <span style="display: flex; align-items: center; gap: 10px">
          <span aria-hidden="true" style="flex: none; width: 34px; height: 34px; border-radius: 11px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center">${ic}</span>
          <span style="flex: 1; min-width: 0; font-family: var(--font-d); font-weight: 700; font-size: 15.5px; letter-spacing: -0.02em; line-height: 1.2">${title}</span>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex: none; color: var(--label)"><path d="M9 6l6 6-6 6"/></svg>
        </span>
        <span class="setup-about">${about}</span>
        <span style=${`display: flex; align-items: baseline; gap: 7px; font-size: 12px; line-height: 1.35; font-weight: 700; font-variant-numeric: tabular-nums; color: ${TONE[tone]}; min-width: 0`}><i aria-hidden="true" style=${`flex: none; width: 7px; height: 7px; border-radius: 999px; background: ${TONE[tone]}; transform: translateY(-1px)`}></i><span style="min-width: 0">${state}</span></span>
      </button></div>`)}
  </div>`;
}
