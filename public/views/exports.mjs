// Exports, ported from the canvas board (Exports.dc.html). Raw data exports are CSV files built from live data.
import { html, useApp, useData, qs, fmtN, useState, CHANNELS, CHANNEL_ORDER } from '../lib.mjs';
import { Loading, ErrorBox } from '../components.mjs';

const RANGES = [['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['60d', 'Last 60 days'], ['90d', 'Last 90 days']];
const RANGE_LBL = Object.fromEntries(RANGES);
const DL = html`<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>`;
const seg = (on) => `height: 34px; border-radius: 999px; border: 0; background: ${on ? 'var(--pill-bg)' : 'transparent'}; color: ${on ? 'var(--pill-text)' : 'var(--muted)'}; font-size: 13px; font-weight: 600`;

export function Exports() {
  const { t, tz, campaigns, status } = useApp();
  const hist = useData('/api/exports');
  const [open, setOpen] = useState(true);
  const [range, setRange] = useState('today');
  const [ids, setIds] = useState([]);
  const [channel, setChannel] = useState('all');
  const [name, setName] = useState('');
  const [q, setQ] = useState('');
  const today = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());
  const fileName = name.trim() || `Posts · ${RANGE_LBL[range]} · ${today}`;
  const href = `/api/export.csv?${qs({ campaigns: ids, range, channel, name: fileName })}`;
  const rows = (hist.data?.exports || []).filter((x) => !q || x.name.toLowerCase().includes(q.toLowerCase()));
  const gen = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  const again = (x) => `/api/export.csv?${qs({ campaigns: x.params.campaignIds || [], range: x.params.range, channel: x.params.channel, channels: x.params.channels, sentiment: x.params.sentiment, q: x.params.q, scope: x.params.scope, name: x.name })}`;

  return html`
  <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
    <div style="min-width: 0">
      <div style="font-size: 13px; color: var(--muted)">${t.reports}</div>
      <h1 style="margin: 2px 0 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">${t.exports}</h1>
      <p style="margin: 6px 0 0; font-size: 13px; color: var(--muted)">Download your mention data as spreadsheets (CSV, opens in any spreadsheet app).</p>
    </div>
    ${status?.dxt360?.configured ? html`<button type="button" onClick=${() => setOpen(!open)} aria-expanded=${open} style="height: 44px; padding: 0 20px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 700; display: inline-flex; align-items: center; gap: 8px"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>New export</button>` : null}
  </div>

  ${open && status?.dxt360?.configured ? html`<section class="glass" aria-label="New export" style="border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 16px">
    <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px">
      <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em">New export</h2>
      <button type="button" onClick=${() => setOpen(false)} aria-label="Close" style="width: 36px; height: 36px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); display: inline-flex; align-items: center; justify-content: center"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
    </div>
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 14px">
      <div>
        <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">What to export</div>
        <div role="group" aria-label="Export type" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: 999px; background: var(--chip)">
          <button type="button" aria-pressed="true" style=${seg(true)}>Raw data</button>
          <button type="button" disabled title="Analytic exports are not in this prototype" style=${`${seg(false)}; opacity: .55`}>Analytic</button>
        </div>
        <p style="margin: 6px 0 0; font-size: 12px; color: var(--label)">Every mention with its metrics, one row each.</p>
      </div>
      <div>
        <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Date range</div>
        <div role="group" aria-label="Date range" style="display: flex; flex-wrap: wrap; gap: 6px">
          ${RANGES.map(([k, l]) => html`<button type="button" aria-pressed=${range === k} onClick=${() => setRange(k)} style=${`height: 34px; padding: 0 12px; border-radius: 999px; border: 1px solid ${range === k ? 'var(--accent-text)' : 'var(--border)'}; background: ${range === k ? 'var(--cta-soft)' : 'transparent'}; color: ${range === k ? 'var(--accent-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`}>${l}</button>`)}
        </div>
      </div>
      <div>
        <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Sources</div>
        <div style="display: flex; flex-direction: column; gap: 6px">
          <label style="position: relative; height: 38px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font-size: 13px; display: flex; align-items: center; justify-content: space-between">
            <span>${channel === 'all' ? 'All channels' : CHANNELS[channel]}</span><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
            <select aria-label="Channel" value=${channel} onChange=${(e) => setChannel(e.currentTarget.value)} style="position: absolute; inset: 0; opacity: 0; cursor: pointer"><option value="all">All channels</option>${CHANNEL_ORDER.map((id) => html`<option value=${id}>${CHANNELS[id]}</option>`)}</select>
          </label>
        </div>
      </div>
    </div>
    <div>
      <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">${t.campaigns} · ${ids.length ? `${ids.length} of ${campaigns.length}` : `All ${campaigns.length} campaigns`}</div>
      <div style="display: flex; flex-wrap: wrap; gap: 6px">
        ${campaigns.map((c) => { const on = !ids.length || ids.includes(c.id); return html`<button type="button" aria-pressed=${on} onClick=${() => { const cur = ids.length ? ids : campaigns.map((x) => x.id); const next = cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id]; setIds(next.length === campaigns.length || !next.length ? [] : next); }} style=${`height: 30px; padding: 0 12px; border-radius: 999px; border: ${on ? '0' : '1px solid var(--border)'}; background: ${on ? 'var(--cta-soft)' : 'transparent'}; color: ${on ? 'var(--accent-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`}>${c.name}</button>`; })}
      </div>
    </div>
    <div style="display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px">
      <div style="flex: 1 1 320px">
        <label for="exp-name" style="display: block; font-size: 12px; color: var(--muted); margin-bottom: 6px">File name</label>
        <input id="exp-name" type="text" maxlength="120" value=${name} placeholder=${fileName} onInput=${(e) => setName(e.currentTarget.value)} style="width: 100%; box-sizing: border-box; height: 40px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px" />
      </div>
      <a href=${href} download onClick=${() => setTimeout(hist.reload, 1500)} style="height: 42px; padding: 0 22px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 13px; font-weight: 700; display: inline-flex; align-items: center; gap: 8px">${DL}Start export</a>
    </div>
    <p style="margin: 0; font-size: 12px; color: var(--label)">Excluded accounts and posts marked as noise are left out. Cells that start with = + - or @ get a leading apostrophe so spreadsheets don't run them as formulas.</p>
  </section>` : null}

  <div style="display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-start">
    <nav aria-label="Export types" class="glass" style="flex: 1 1 220px; max-width: 260px; border-radius: 22px; padding: 10px; box-sizing: border-box; display: flex; flex-direction: column; gap: 4px">
      <a href="/exports" aria-current="page" style="padding: 12px 14px; border-radius: 14px; background: var(--cta-soft); display: flex; flex-direction: column; gap: 2px"><span style="font-size: 14px; font-weight: 700; color: var(--text)">Raw data exports</span><span style="font-size: 12px; color: var(--accent-text); font-weight: 600">${fmtN(hist.data?.exports.length ?? 0)} exports</span></a>
      <span title="Not in this prototype" style="padding: 12px 14px; border-radius: 14px; display: flex; flex-direction: column; gap: 2px; opacity: .6"><span style="font-size: 14px; font-weight: 600; color: var(--text)">Analytic exports</span><span style="font-size: 12px; color: var(--label)">Not in this prototype</span></span>
    </nav>
    <section class="glass" aria-label="Raw data exports" style="flex: 999 1 640px; min-width: 0; border-radius: 22px; padding: 18px">
      <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px">
        <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">Raw data exports</h2>
        <label style="display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--muted); min-width: min(240px, 100%); box-sizing: border-box">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
          <span class="sr">Search exports</span>
          <input type="search" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} placeholder="Search exports" style="flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text); font: inherit; font-size: 13px" />
        </label>
      </div>
      ${hist.error ? html`<${ErrorBox} error=${hist.error} onRetry=${hist.reload} />` : hist.loading && !hist.data ? html`<${Loading} />` : !rows.length
        ? html`<p style="margin: 14px 0 4px; font-size: 13px; color: var(--muted)">${q ? 'No exports match.' : 'No exports yet. Exports made from this computer are listed here.'}</p>`
        : html`<div style="overflow-x: auto; margin-top: 14px">
        <table class="rtable" style="width: 100%; min-width: 900px; border-collapse: collapse; font-size: 13px">
          <thead><tr style="text-align: left; color: var(--label); font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase">
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Export</th><th scope="col" style="padding: 8px 6px; font-weight: 600">Date range</th>
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Generated</th><th scope="col" style="padding: 8px 6px; font-weight: 600; text-align: right">Rows</th>
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Status</th><th scope="col" style="padding: 8px 6px; width: 150px"><span class="sr">Actions</span></th></tr></thead>
          <tbody>${rows.map((x) => html`<tr style="border-top: 1px solid var(--border)">
            <td style="padding: 12px 6px"><div style="display: flex; align-items: center; gap: 10px; min-width: 0">
              <span aria-hidden="true" style="flex: none; width: 34px; height: 34px; border-radius: 10px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 800">CSV</span>
              <span style="min-width: 0"><span style="display: block; font-weight: 700; max-width: 340px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${x.name}</span>
                <span style="display: block; font-size: 12px; color: var(--label)">${x.params.campaigns.length} campaigns · ${x.params.channel === 'all' ? 'all channels' : CHANNELS[x.params.channel]}${x.params.q ? ` · "${x.params.q}"` : ''}</span></span></div></td>
            <td style="padding: 12px 6px; white-space: nowrap">${RANGE_LBL[x.params.range] || x.params.range}</td>
            <td style="padding: 12px 6px; font-variant-numeric: tabular-nums; white-space: nowrap">${gen(x.createdAt)}</td>
            <td style="padding: 12px 6px; text-align: right; font-variant-numeric: tabular-nums; color: var(--muted)">${fmtN(x.rows)}</td>
            <td style="padding: 12px 6px"><span style="display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; background: var(--pos-soft); color: var(--pos-text); font-size: 12px; font-weight: 700"><span aria-hidden="true" style="width: 6px; height: 6px; border-radius: 999px; background: currentColor"></span>Completed</span></td>
            <td style="padding: 12px 6px; text-align: right; white-space: nowrap">
              <a href=${again(x)} download title="Downloads again with the current data" style="height: 32px; padding: 0 12px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; vertical-align: middle">${DL}Download</a></td></tr>`)}</tbody>
        </table></div>`}
      ${rows.length ? html`<p style="margin: 12px 0 0; font-size: 12px; color: var(--label)">Download builds the file again from the current data with the same filters.</p>` : null}
    </section>
  </div>`;
}
