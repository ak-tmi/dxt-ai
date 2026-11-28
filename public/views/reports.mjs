// Reports, ported from the canvas boards (Reports.dc.html list, ReportsNew.dc.html new report).
// AI reports are written from the seven DXT360 Report Library templates and saved on this computer.
import { html, useApp, useData, qs, api, fmtN, fmtCompact, useState, useEffect, RichText } from '../lib.mjs';
import { Loading, ErrorBox, DataNote } from '../components.mjs';

const RANGE_LBL = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', '60d': 'Last 60 days', '90d': 'Last 90 days' };
const FILE = html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/></svg>`;
const SPARK = html`<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>`;
const BACK = html`<a href="/reports" style="font-size: 13px; color: var(--accent-text); font-weight: 600; display: inline-flex; align-items: center; gap: 4px"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>Back to reports</a>`;
const fmtDate = (ms, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
const INPUT = 'width: 100%; box-sizing: border-box; height: 40px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px';

// The white report sheet used for the preview and for reading a saved report.
function Sheet({ title, sub, children }) {
  return html`<article style="border-radius: 18px; background: #FFFFFF; color: #0C1B34; padding: 22px; display: flex; flex-direction: column; gap: 14px; box-shadow: var(--glass-shadow)">
    <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px">
      <img src="/dxt360-logo.svg" alt="DXT360" style="height: 22px; width: auto; display: block" />
      <span style="font-size: 12px; color: #44506B">DXT360 Analytics · ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date())}</span>
    </div>
    <div style="border-radius: 14px; background: #0C1B34; color: #F3F5FF; padding: 18px">
      <div style="font-family: var(--font-d); font-weight: 800; font-size: 20px; letter-spacing: -0.02em">${title}</div>
      <div style="font-size: 13px; opacity: 0.8; margin-top: 4px">${sub}</div>
    </div>
    ${children}
  </article>`;
}

const kpi = (label, value, color) => html`<div style="padding: 10px; border-radius: 12px; background: #F0F3FF"><div style="font-size: 11px; color: #44506B">${label}</div><div style=${`font-family: var(--font-d); font-weight: 700; font-size: 18px; font-variant-numeric: tabular-nums; ${color ? `color: ${color}` : ''}`}>${value}</div></div>`;

function ReportList() {
  const { t, tz, status, notify } = useApp();
  const list = useData('/api/reports');
  const tpls = useData('/api/reports/templates');
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(null);
  const aiOn = status?.openrouter?.configured;
  const reports = (list.data?.reports || []).filter((r) => !q || r.title.toLowerCase().includes(q.toLowerCase()));
  const tplName = (id) => (id === 'mydata' ? 'My Data report' : tpls.data?.templates.find((x) => x.id === id)?.name || id);
  const remove = async (id) => { setMenu(null); await api(`/api/reports/${id}`, { method: 'DELETE' }); list.reload(); notify({ msg: 'Report deleted.' }); };
  return html`
    <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
      <div style="min-width: 0">
        <h1 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">${t.reports}</h1>
        <p style="margin: 6px 0 0; font-size: 13px; color: var(--muted)">AI reports written from your live DXT360 data with the Report Library templates.</p>
      </div>
      ${aiOn ? html`<a href="/reports/new" style="height: 44px; padding: 0 20px; border-radius: 999px; box-sizing: border-box; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 700; display: inline-flex; align-items: center; gap: 8px"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>New report</a>` : null}
    </div>
    ${!aiOn ? html`<p style="margin: 0; padding: 12px 16px; border-radius: 14px; background: var(--chip); font-size: 13px; color: var(--muted)">Add an AI key with <code>npm run setup</code> to write reports.</p>` : null}

    <section aria-labelledby="lib-h" style="min-width: 0">
      <div style="display: flex; align-items: baseline; justify-content: space-between; gap: 10px">
        <h2 id="lib-h" style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">Start from a template</h2>
        <span style="font-size: 12px; color: var(--label)">${tpls.data?.templates.length || 7} AI templates in the Report Library</span>
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 190px), 1fr)); gap: 12px; margin-top: 12px">
        ${(tpls.data?.templates || []).map((tp) => html`<a href=${`/reports/new?template=${tp.id}`} class="glass" style="border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 8px; min-height: 120px; box-sizing: border-box">
          <span aria-hidden="true" style="width: 32px; height: 32px; border-radius: 10px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center">${FILE}</span>
          <span style="font-size: 14px; font-weight: 700; color: var(--text)">${tp.name}</span>
          <span style="font-size: 12px; line-height: 1.45; color: var(--muted)">${tp.description}</span></a>`)}
      </div>
    </section>

    <section class="glass" aria-label="Your reports" style="border-radius: 22px; padding: 18px; min-width: 0">
      <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px">
        <div role="tablist" aria-label="Report type" style="display: inline-flex; gap: 4px; padding: 4px; border-radius: 999px; background: var(--chip)">
          <button type="button" role="tab" aria-selected="true" style="height: 34px; padding: 0 14px; border-radius: 999px; border: 0; background: var(--pill-bg); color: var(--pill-text); font-size: 13px; font-weight: 600"><span>AI reports · ${list.data?.reports.length ?? 0}</span></button>
        </div>
        <label style="display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--muted); min-width: min(220px, 100%); box-sizing: border-box">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
          <span class="sr">Search reports</span>
          <input type="search" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} placeholder="Search reports" style="flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text); font: inherit; font-size: 13px" />
        </label>
      </div>
      ${list.error ? html`<${ErrorBox} error=${list.error} onRetry=${list.reload} />` : list.loading && !list.data ? html`<${Loading} />` : !reports.length
        ? html`<p style="margin: 14px 0 4px; font-size: 13px; color: var(--muted)">${q ? 'No reports match.' : 'No reports yet. Pick a template above to write the first one.'}</p>`
        : html`<div style="overflow-x: auto; margin-top: 14px">
        <table class="rtable" style="width: 100%; min-width: 900px; border-collapse: collapse; font-size: 13px">
          <thead><tr style="text-align: left; color: var(--label); font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase">
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Report</th><th scope="col" style="padding: 8px 6px; font-weight: 600">Data</th>
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Created</th>
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Status</th><th scope="col" style="padding: 8px 6px; width: 120px"><span class="sr">Actions</span></th></tr></thead>
          <tbody>${reports.map((r) => html`<tr style="border-top: 1px solid var(--border)">
            <td style="padding: 12px 6px"><div style="display: flex; align-items: center; gap: 10px">
              <span aria-hidden="true" style="flex: none; width: 32px; height: 32px; border-radius: 10px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center">${SPARK}</span>
              <div><div style="font-weight: 700">${r.title}</div><div style="margin-top: 2px"><span style="padding: 1px 8px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 600">${tplName(r.template)}</span></div></div></div></td>
            <td style="padding: 12px 6px"><div>${RANGE_LBL[r.params.range] || r.params.range} · ${fmtN(r.params.total)} mentions</div><div style="font-size: 12px; color: var(--label)">${r.params.campaigns.length} campaigns · ${r.params.lang}</div></td>
            <td style="padding: 12px 6px; font-variant-numeric: tabular-nums">${fmtDate(r.createdAt, tz)}</td>
            <td style="padding: 12px 6px"><span style="display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; background: var(--pos-soft); color: var(--pos-text); font-size: 12px; font-weight: 700"><span aria-hidden="true" style="width: 6px; height: 6px; border-radius: 999px; background: currentColor"></span>Ready</span></td>
            <td style="padding: 12px 6px; text-align: right; white-space: nowrap; position: relative">
              <a href=${`/reports/view?id=${r.id}`} style="height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); color: var(--accent-text); font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; vertical-align: middle">View</a>
              <button type="button" aria-label="More actions" aria-expanded=${menu === r.id} onClick=${() => setMenu(menu === r.id ? null : r.id)} style="width: 32px; height: 32px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--muted); display: inline-flex; align-items: center; justify-content: center; vertical-align: middle"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg></button>
              ${menu === r.id ? html`<div role="menu" style="position: absolute; right: 6px; top: 48px; z-index: 20; min-width: 160px; padding: 6px; border-radius: 14px; border: 1px solid var(--border); background: var(--pop); box-shadow: var(--glass-shadow); text-align: left">
                <button type="button" role="menuitem" onClick=${() => remove(r.id)} style="width: 100%; min-height: 36px; padding: 0 10px; border-radius: 10px; border: 0; background: transparent; color: var(--neg-text); font-size: 13px; font-weight: 600; text-align: left">Delete report</button></div>` : null}
            </td></tr>`)}</tbody>
        </table></div>`}
    </section>`;
}

function NewReport() {
  const { t, tz, lang, campaigns, campaignIds, notify, navigate } = useApp();
  const tpls = useData('/api/reports/templates');
  const params = new URLSearchParams(location.search);
  const [tpl, setTpl] = useState(params.get('template') || 'campaign');
  const [range, setRange] = useState('7d');
  const [ids, setIds] = useState(campaignIds);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const ov = useData(`/api/overview?${qs({ campaigns: ids, range })}`);
  const tp = tpls.data?.templates.find((x) => x.id === tpl);
  const o = ov.data?.overview;
  const steps = [['1', 'Pick a template', true], ['2', 'Check the preview', true], ['3', 'Generate', false]];
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const { report } = await api('/api/reports', { method: 'POST', body: { template: tpl, range, campaigns: ids, title, lang } });
      notify({ msg: 'Report ready.' });
      navigate(`/reports/view?id=${report.id}`);
    } catch (e) { setError(e); setBusy(false); }
  };
  const net = o && o.total ? ((o.sentiment.positive - o.sentiment.negative) / o.total) * 100 : 0;
  const pct = (n) => (o?.total ? `${((n / o.total) * 100).toFixed(1)}%` : '0%');
  const top = o?.campaigns[0];
  const chan = (id) => o?.channels.find((c) => c.id === id)?.count || 0;
  return html`
    <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
      <div style="min-width: 0">${BACK}
        <h1 style="margin: 4px 0 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">New AI report</h1></div>
      <button type="button" disabled=${busy || !ov.data?.meta?.complete} onClick=${create} style="height: 44px; padding: 0 22px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 700; opacity: ${busy ? 0.7 : 1}">${busy ? 'Writing the report…' : 'Create report'}</button>
    </div>
    <ol style="list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px">
      ${steps.map(([n, label, on]) => html`<li style=${`display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 14px 0 6px; border-radius: 999px; background: ${on ? 'var(--cta-soft)' : 'var(--chip)'}; color: ${on ? 'var(--accent-text)' : 'var(--muted)'}; font-size: 13px; font-weight: 600`}><span style=${`width: 26px; height: 26px; border-radius: 999px; background: ${on ? 'var(--cta)' : 'var(--chip)'}; color: ${on ? 'var(--on-cta)' : 'var(--muted)'}; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700`}>${n}</span>${label}</li>`)}
    </ol>
    ${error ? html`<${ErrorBox} error=${error} />` : null}
    <div style="display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-start">
      <section class="glass" aria-label="Report Library" style="flex: 1 1 240px; max-width: 280px; border-radius: 22px; padding: 14px; box-sizing: border-box">
        <h2 style="margin: 4px 6px 10px; font-family: var(--font-d); font-weight: 700; font-size: 15px; letter-spacing: -0.02em">Report Library</h2>
        <div role="radiogroup" aria-label="Template" style="display: flex; flex-direction: column; gap: 4px">
          ${(tpls.data?.templates || []).map((x) => html`<button type="button" role="radio" aria-checked=${x.id === tpl} onClick=${() => setTpl(x.id)} style=${`min-height: 42px; padding: 8px 12px; border-radius: 12px; border: 1px solid ${x.id === tpl ? 'var(--accent-text)' : 'transparent'}; background: ${x.id === tpl ? 'var(--cta-soft)' : 'transparent'}; color: var(--text); font-size: 13px; font-weight: 600; text-align: left`}>${x.name}</button>`)}
        </div>
      </section>
      <section aria-label="Preview" style="flex: 999 1 460px; min-width: 0; display: flex; flex-direction: column; gap: 10px">
        <div style="font-size: 13px; color: var(--muted)">Preview of <strong style="color: var(--text)">${tp?.name || ''}</strong> with ${RANGE_LBL[range].toLowerCase()} data</div>
        ${tp ? html`<p style="margin: 0; font-size: 13px; color: var(--muted); padding: 10px 14px; border-radius: 14px; background: var(--chip)">${tp.description}</p>` : null}
        ${ov.data && !ov.data.meta.complete ? html`<${DataNote} meta=${ov.data.meta} onPoll=${ov.reload} />` : null}
        ${!o ? html`<${Loading} />` : html`<${Sheet} title=${title || tp?.name || ''} sub=${`${ids.length ? `${ids.length} campaigns` : `All ${campaigns.length} campaigns`} · ${RANGE_LBL[range].toLowerCase()}`}>
          <h3 style="margin: 0; font-size: 15px; font-weight: 700">Executive summary</h3>
          <p style="margin: 0; font-size: 13px; line-height: 1.6">The project recorded ${fmtN(o.total)} mentions, mostly from online media (${fmtN(chan(3))}) and X (${fmtN(chan(1))}). Neutral was ${pct(o.sentiment.neutral)} of sentiment, with ${pct(o.sentiment.positive)} positive and ${pct(o.sentiment.negative)} negative.${top ? ` ${top.name} was the busiest campaign with ${fmtN(top.count)} mentions.` : ''}</p>
          <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px">
            ${kpi(t.mentions, fmtN(o.total))}${kpi('Net sentiment', `${net > 0 ? '+' : ''}${net.toFixed(1)}`, net < 0 ? '#A3171F' : '#146B3E')}${kpi('Engagements', fmtCompact(o.totals.socialEngagement))}${kpi(t.channels, o.channels.length)}
          </div>
          <div style="font-size: 12px; color: #44506B; border-top: 1px solid #E8E6F0; padding-top: 10px">${ov.data?.meta?.complete ? 'Preview only. The AI writes the full report when you create it (up to a minute).' : 'Partial: older mentions for this period are still loading, so these figures will grow. Create report unlocks when loading finishes.'}</div>
        </${Sheet}>`}
      </section>
      <section class="glass" aria-label="Report settings" style="flex: 1 1 320px; max-width: 380px; border-radius: 22px; padding: 18px; box-sizing: border-box; display: flex; flex-direction: column; gap: 14px">
        <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 15px; letter-spacing: -0.02em">Settings</h2>
        <div><label for="rep-title" style="display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); margin-bottom: 6px"><span>Title</span><span style="color: var(--label)">${title.length} / 140</span></label>
          <input id="rep-title" type="text" maxlength="140" value=${title} onInput=${(e) => setTitle(e.currentTarget.value)} placeholder=${tp ? `${tp.name} · ${RANGE_LBL[range]}` : ''} style=${INPUT} /></div>
        <div><div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Period</div>
          <div role="group" aria-label="Period" style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: 16px; background: var(--chip)">
            ${['today', '7d', '30d'].map((k) => html`<button type="button" aria-pressed=${range === k} onClick=${() => setRange(k)} style=${`height: 32px; border-radius: 999px; border: 0; background: ${range === k ? 'var(--pill-bg)' : 'transparent'}; color: ${range === k ? 'var(--pill-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`}>${{ today: 'Today', '7d': 'Last 7D', '30d': 'Last 30D' }[k]}</button>`)}
          </div></div>
        <div><div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Data source</div>
          <div style="display: flex; flex-wrap: wrap; gap: 6px">
            ${campaigns.map((c) => { const on = !ids.length || ids.includes(c.id); return html`<button type="button" aria-pressed=${on} onClick=${() => { const cur = ids.length ? ids : campaigns.map((x) => x.id); const next = cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id]; setIds(next.length === campaigns.length || !next.length ? [] : next); }} style=${`height: 28px; padding: 0 10px; border-radius: 999px; border: ${on ? '0' : '1px solid var(--border)'}; background: ${on ? 'var(--cta-soft)' : 'transparent'}; color: ${on ? 'var(--accent-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`}>${c.name}</button>`; })}
          </div></div>
        <div><div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Language</div>
          <div style="height: 40px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); display: flex; align-items: center; font-size: 13px">${{ EN: 'English', ID: 'Bahasa Indonesia', MY: 'Bahasa Melayu', TH: 'Thai' }[lang]} (interface language)</div></div>
        <p style="margin: 0; font-size: 12px; line-height: 1.5; color: var(--label)">Email delivery and schedules are not in this prototype. Reports are saved on this computer; open one to copy it.</p>
      </section>
    </div>`;
}

function ReportView() {
  const { tz, notify } = useApp();
  const id = new URLSearchParams(location.search).get('id');
  const rep = useData(id ? `/api/reports/${encodeURIComponent(id)}` : null);
  const tpls = useData('/api/reports/templates');
  if (rep.loading && !rep.data) return html`${BACK}<${Loading} />`;
  if (rep.error) return html`${BACK}<${ErrorBox} error=${rep.error} />`;
  const r = rep.data.report;
  const tplName = r.template === 'mydata' ? 'My Data report' : tpls.data?.templates.find((x) => x.id === r.template)?.name || r.template;
  const copy = async () => { try { await navigator.clipboard.writeText(`${r.title}\n\n${r.body}`); notify({ msg: 'Report copied as text.' }); } catch { notify({ msg: 'Copy failed; select the text instead.' }); } };
  return html`
    <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
      <div style="min-width: 0">${BACK}
        <h1 style="margin: 4px 0 0; font-family: var(--font-d); font-weight: 800; font-size: 32px; letter-spacing: -0.025em; line-height: 1.2">${r.title}</h1>
        <p style="margin: 6px 0 0; font-size: 13px; color: var(--muted)">${tplName} · ${RANGE_LBL[r.params.range] || r.params.range} · ${fmtN(r.params.total)} mentions (${r.params.sample} read in full) · ${fmtDate(r.createdAt, tz)}</p></div>
      <button type="button" onClick=${copy} style="height: 44px; padding: 0 20px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 700">Copy as text</button>
    </div>
    <div style="max-width: 880px; width: 100%">
      <${Sheet} title=${r.title} sub=${r.params.filters ? `Filters: ${r.params.filters}` : `${r.params.campaigns.join(', ')} · ${(RANGE_LBL[r.params.range] || r.params.range).toLowerCase()}`}>
        <div style="font-size: 14px; line-height: 1.65; color: #0C1B34" class="rt-light"><${RichText} text=${r.body} /></div>
        <div style="font-size: 12px; color: #44506B; border-top: 1px solid #E8E6F0; padding-top: 10px">Written by AI from DXT360 data. Check figures against My Data before sending it on.</div>
      </${Sheet}>
    </div>`;
}

export function Reports() {
  const path = location.pathname;
  if (path === '/reports/new') return html`<${NewReport} />`;
  if (path === '/reports/view') return html`<${ReportView} />`;
  return html`<${ReportList} />`;
}
