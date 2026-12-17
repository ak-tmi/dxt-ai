// Reports, ported from the canvas boards (Reports.dc.html list, ReportsNew.dc.html new report).
// Reports are written from the seven DXT360 Report Library templates and saved on this computer.
import { html, useApp, useData, qs, api, fmtN, fmtCompact, fmtCredits, useState, useEffect, useRef, RichText, pref, dmy, summaryText } from '../lib.mjs';
import { Loading, ErrorBox, DataNote } from '../components.mjs';
import { DeckView, Thumb } from './deck.mjs';
import { Outline, startOutline, toSend } from './outline.mjs';
import { WithAgent } from './reportagent.mjs';
import { LookPreview, LookPicker } from './templates.mjs';

const RANGE_LBL = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', '60d': 'Last 60 days', '90d': 'Last 90 days' };
const FILE = html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/></svg>`;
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

// Reports written as text have no cover page: a small sheet stands in for one.
const TextThumb = () => html`<span style="display: flex; flex-direction: column; gap: 5px; width: 128px; height: 72px; box-sizing: border-box; padding: 8px 10px; border-radius: 6px; background: #fff"><span style="height: 16px; border-radius: 3px; background: #0C1B34"></span>${[100, 92, 96, 60].map((w) => html`<span style=${`height: 4px; width: ${w}%; border-radius: 2px; background: #C9CFDD`}></span>`)}</span>`;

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
        <p style="margin: 6px 0 0; font-size: 13px; color: var(--muted)">Client reports written from your DXT360 data, in your brand’s look or a template of your own, as PDF, PowerPoint and Google Slides.</p>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 10px"><a href="/setup#report-template" class="btn" style="height: 44px; box-sizing: border-box; padding: 0 18px">Report Template</a>
      ${aiOn ? html`<a href="/reports/new" style="height: 44px; padding: 0 20px; border-radius: 999px; box-sizing: border-box; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 700; display: inline-flex; align-items: center; gap: 8px"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>New report</a>` : null}</div>
    </div>
    ${!aiOn ? html`<p style="margin: 0; padding: 12px 16px; border-radius: 14px; background: var(--chip); font-size: 13px; color: var(--muted)">Add an AI key with <code>npm run setup</code> to write reports.</p>` : null}

    <section class="glass" aria-label="Your reports" style="border-radius: 22px; padding: 18px; min-width: 0">
      <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px">
        <div role="tablist" aria-label="Report type" style="display: inline-flex; gap: 4px; padding: 4px; border-radius: 999px; background: var(--chip)">
          <button type="button" role="tab" aria-selected="true" style="height: 34px; padding: 0 14px; border-radius: 999px; border: 0; background: var(--pill-bg); color: var(--pill-text); font-size: 13px; font-weight: 600"><span>Reports · ${list.data?.reports.length ?? 0}</span></button>
        </div>
        <label style="display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--muted); min-width: min(220px, 100%); box-sizing: border-box">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
          <span class="sr">Search reports</span>
          <input type="search" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} placeholder="Search reports" style="flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text); font: inherit; font-size: 13px" />
        </label>
      </div>
      ${list.error ? html`<${ErrorBox} error=${list.error} onRetry=${list.reload} />` : list.loading && !list.data ? html`<${Loading} />` : !reports.length
        ? html`<p style="margin: 14px 0 4px; font-size: 13px; color: var(--muted)">${q ? 'No reports match.' : 'No reports yet. Choose New report to make the first one.'}</p>`
        : html`<div style="overflow-x: auto; margin-top: 14px">
        <table class="rtable" style="width: 100%; min-width: 980px; border-collapse: collapse; font-size: 13px">
          <thead><tr style="text-align: left; color: var(--label); font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase">
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Report</th><th scope="col" style="padding: 8px 6px; font-weight: 600">Data</th>
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Generated by</th>
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Revisions</th>
            <th scope="col" style="padding: 8px 6px; font-weight: 600">Status</th><th scope="col" style="padding: 8px 6px; width: 120px"><span class="sr">Actions</span></th></tr></thead>
          <tbody>${reports.map((r) => html`<tr style="border-top: 1px solid var(--border)">
            <td style="padding: 12px 6px"><div style="display: flex; align-items: center; gap: 14px">
              <a href=${`/reports/view?id=${r.id}`} tabindex="-1" aria-hidden="true" class="report-thumb">${r.params.format === 'deck' ? html`<${Thumb} id=${r.id} at=${r.revisedAt} />` : html`<${TextThumb} />`}</a>
              <div style="min-width: 0"><div style="font-weight: 700">${r.title}</div><div style="margin-top: 2px"><span style="padding: 1px 8px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 600">${tplName(r.template)}</span></div></div></div></td>
            <td style="padding: 12px 6px"><div>${RANGE_LBL[r.params.range] || r.params.range} · ${fmtN(r.params.total)} mentions</div><div style="font-size: 12px; color: var(--label)">${r.params.campaigns.length} campaigns · ${r.params.lang}</div></td>
            <td style="padding: 12px 6px"><div>${r.params.by}</div><div style="font-size: 12px; color: var(--label); font-variant-numeric: tabular-nums">${fmtDate(r.createdAt, tz)}</div></td>
            <td style="padding: 12px 6px"><div style="font-variant-numeric: tabular-nums">${r.revisions ? r.revisions : html`<span style="color: var(--label)">None</span>`}</div>${r.revisedAt ? html`<div style="font-size: 12px; color: var(--label); font-variant-numeric: tabular-nums">${r.revisedBy} · ${fmtDate(r.revisedAt, tz)}</div>` : null}</td>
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

// New report, client deck: what it will cover, the brand look it will carry, and the cover picture. No AI until Create.
function DeckPreview({ setup, cover, setCover, tz, kind, name, look }) {
  const d = setup.data, [ownCover, setOwnCover] = useState(false), own = look && look !== 'standard';
  if (setup.error) return html`<${ErrorBox} error=${setup.error} onRetry=${setup.reload} />`;
  if (!d) return html`<${Loading} />`;
  const day = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
  const color = d.brand.color ? `#${d.brand.color}` : '#1F4E79', chosen = d.covers.find((c) => c.id === cover) || d.covers[0];
  return html`
    ${!d.complete ? html`<p role="status" style="margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--chip); font-size: 13px; color: var(--muted)">Older mentions for the comparison are still loading. The report can be made once they are in.</p>` : null}
    ${!d.brand.hasLogo && !own ? html`<p role="status" style="margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--chip); font-size: 13px; color: var(--text)">No logo is set yet, so the report would carry the brand name only. <a href="/setup#report-template" style="color: var(--accent-text); font-weight: 700">Add the brand look</a></p>` : null}
    ${own ? html`<${LookPreview} id=${look} title=${kind === 'campaign' ? 'Brand performance report' : name} period=${`${day(d.period.from)}${d.period.days > 1 ? ` to ${day(d.period.to)}` : ''}`} picture=${chosen?.image} onData=${(x) => setOwnCover(x.ownCover)} />` : html`<div style="aspect-ratio: 16 / 9; width: 100%; border-radius: 14px; overflow: hidden; background: #fff; color: #16181D; display: flex; box-shadow: var(--glass-shadow); font-family: Arial, Helvetica, sans-serif">
      <div style="flex: 0 0 52%; padding: 4.5%; box-sizing: border-box; display: flex; flex-direction: column">${d.brand.hasLogo ? html`<img src="/api/brand/logo" alt=${`${d.brand.name} logo`} style="width: 30%; height: auto" />` : html`<b style=${`font-size: 20px; color: ${color}`}>${d.brand.name}</b>`}
        <div style="margin-top: 16%; font-size: clamp(18px, 2.6vw, 32px); font-weight: 700; line-height: 1.12">${kind === 'campaign' ? 'Brand performance report' : name}</div>
        <div style="margin-top: auto; font-size: 12px"><b>${day(d.period.from)}${d.period.days > 1 ? ` to ${day(d.period.to)}` : ''}</b></div></div>
      <div style=${`flex: 1; background: ${color}`}>${chosen ? html`<img src=${chosen.image} alt="Cover picture" style="width: 100%; height: 100%; object-fit: cover; object-position: 50% 62%; display: block" />` : null}</div>
    </div>`}
    ${own && ownCover ? html`<p style="margin: 0; font-size: 12px; color: var(--muted)">This template has a cover of its own, so no post picture is used there.</p>` : d.covers.length ? html`<div><div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Cover picture, from your own recent posts</div><div role="radiogroup" aria-label="Cover picture" style="display: flex; flex-wrap: wrap; gap: 8px">
      ${d.covers.map((c) => html`<button type="button" role="radio" aria-checked=${c.id === chosen?.id} aria-label=${`Picture from ${c.author}, ${day(c.date)}`} onClick=${() => setCover(c.id)} style=${`width: 72px; height: 72px; padding: 0; border-radius: 12px; overflow: hidden; border: 3px solid ${c.id === chosen?.id ? 'var(--cta)' : 'transparent'}; background: var(--chip)`}><img src=${c.image} alt="" loading="lazy" style="width: 100%; height: 100%; object-fit: cover; display: block" /></button>`)}</div></div>` : null}`;
}

// The changes made permanent in the report agent: what every new report will get, and a way to stop one.
function Standing() {
  const { notify } = useApp(), d = useData('/api/reports/standing'), list = d.data?.standing || [];
  if (!list.length) return null;
  const stop = async (x) => { try { await api(`/api/reports/standing/${x.id}`, { method: 'DELETE' }); notify({ msg: 'New reports no longer get this change.' }); } catch (e) { notify({ msg: e.message }); } d.reload(); };
  return html`<div><div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Changes in every new report</div>
    <ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px">${list.map((x) => html`<li key=${x.id} style="display: flex; align-items: flex-start; gap: 8px; padding: 8px 6px 8px 12px; border-radius: 12px; background: var(--chip); font-size: 12px; line-height: 1.45"><span style="flex: 1; min-width: 0; overflow-wrap: anywhere">${x.text}</span>
      <button type="button" class="outline-btn" aria-label=${`Stop: ${x.text}`} title="Stop making this change" onClick=${() => stop(x)}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button></li>`)}</ul></div>`;
}

// The first question of a new report: start from a template, or say what it is for and let the agent plan it.
const ico = (d, size = 22) => html`<svg aria-hidden="true" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d=${d} /></svg>`;
const I = { grid: 'M4 4h16v16H4zM4 9h16M9 9v11', list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4', chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z', check: 'm5 12.5 4.5 4.5L19 7.5', spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16v4M17 18h4' };
// Small drawings of what each way does: slides laid out from a design, and a request that turns into pages.
const bars = (x, y, hs) => hs.map((h, i) => html`<rect x=${x + i * 13} y=${y - h} width="8" height=${h} rx="2" fill="var(--cta)" opacity=${0.45 + i * 0.18} />`);
const slide = (x, y, w, h, inner) => html`<g><rect x=${x} y=${y} width=${w} height=${h} rx="8" fill="var(--pop)" stroke="var(--border)" stroke-width="1.5" />${inner}</g>`;
const rule = (x, y, w, o = 0.35) => html`<rect x=${x} y=${y} width=${w} height="6" rx="3" fill="var(--muted)" opacity=${o} />`;
const ART = {
  template: html`<svg viewBox="0 0 400 170" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
    ${slide(14, 32, 116, 74, html`<rect x="72" y="33" width="57" height="72" rx="6" fill="var(--cta)" opacity=".55" />${rule(26, 56, 36, 0.7)}${rule(26, 70, 24)}`)}
    ${slide(142, 14, 116, 74, html`${rule(154, 26, 50, 0.7)}${bars(156, 78, [14, 22, 18, 34, 28, 40])}`)}
    ${slide(270, 32, 116, 74, html`${rule(282, 44, 44, 0.7)}${rule(282, 60, 92)}${rule(282, 74, 80)}${rule(282, 88, 60)}`)}
    ${slide(78, 100, 116, 60, html`<circle cx="104" cy="130" r="17" fill="none" stroke="var(--cta)" stroke-width="8" opacity=".8" stroke-dasharray="70 37" />${rule(132, 118, 48, 0.7)}${rule(132, 132, 36)}`)}
    ${slide(206, 100, 116, 60, html`${rule(218, 112, 44, 0.7)}<path d="M218 146l20-12 18 6 22-16 28 8" fill="none" stroke="var(--cta)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />`)}</svg>`,
  agent: html`<svg viewBox="0 0 400 170" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
    <path d="M26 34h138a12 12 0 0 1 12 12v46a12 12 0 0 1-12 12H60l-18 16v-16H26a12 12 0 0 1-12-12V46a12 12 0 0 1 12-12z" fill="var(--cta)" opacity=".85" />
    <g fill="var(--on-cta)"><rect x="30" y="52" width="124" height="6" rx="3" /><rect x="30" y="66" width="104" height="6" rx="3" /><rect x="30" y="80" width="66" height="6" rx="3" /></g>
    <path d="M192 78h26m-9-9 9 9-9 9" fill="none" stroke="var(--muted)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
    ${slide(234, 12, 152, 146, html`${rule(250, 28, 70, 0.7)}${[50, 74, 98, 122].map((y, i) => html`<circle cx="258" cy=${y + 4} r="8" fill="var(--cta)" opacity=".9" /><path d=${`M254 ${y + 4}l3 3 5-6`} fill="none" stroke="var(--on-cta)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />${rule(276, y + 1, [92, 76, 86, 60][i])}`)}`)}
    <path d="M196 20l3.4 9.6L209 33l-9.6 3.4L196 46l-3.4-9.6L183 33l9.6-3.4z" fill="var(--accent-text)" /></svg>`,
};
const WAYS = [
  ['template', 'Use a template', 'Pick one of seven report types, then set its pages, period and design yourself.', [['Pick a report type', I.grid], ['Set the outline', I.list], ['Create the report', I.file]]],
  ['agent', 'Create with the agent', 'Say what the report is for. The agent plans the type, pages, period and design for you to check.', [['Say what you need', I.chat], ['Check the plan', I.list], ['Create the report', I.file]]],
];
function Start() {
  return html`<section aria-labelledby="start-h" class="start">
    <h2 id="start-h" style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em">How would you like to start?</h2>
    <div class="start-ways">
      ${WAYS.map(([id, name, about, steps]) => html`<a href=${`/reports/new?start=${id}`} class="glass start-way" aria-label=${`${name}. ${about}`}>
        <span class="start-art">${ART[id]}</span>
        <span class="start-text"><span class="start-name">${name}</span><span class="start-about">${about}</span></span>
        <span class="start-steps">${steps.map(([label, d]) => html`<span><i aria-hidden="true">${ico(d, 18)}</i>${label}</span>`)}</span>
      </a>`)}
    </div></section>`;
}
// Where the new report stands: three steps across the page, each with what was chosen so far.
function Steps({ list }) {
  return html`<ol class="steps" aria-label="Steps">${list.map(([label, sub, d, state], i) => html`<li class=${`step ${state}`} aria-current=${state === 'now' ? 'step' : null}>
    <span class="step-dot" aria-hidden="true">${ico(state === 'done' ? I.check : d, 22)}</span>
    <span class="step-text"><small>Step ${i + 1}${state === 'done' ? html`<span class="sr">, done</span>` : ''}</small><b>${label}</b><span>${sub}</span></span></li>`)}</ol>`;
}
const IDEAS = ['A weekly update for our management: what happened and what we should do next', 'How we compare with our competitors this month, and where we can win', 'Which of our posts worked on social media, with ideas for next week'];
// The request to the agent, and after that its plan in words; changes go through the same box.
function PlanBox({ plan, busy, onAsk, summary }) {
  const [text, setText] = useState(''), box = useRef(null);
  useEffect(() => { if (!plan?.ready) box.current?.focus(); }, []);
  const send = async (e) => { e?.preventDefault(); const q = text.trim(); if (!q || busy) return; if (await onAsk(q)) setText(''); };
  const ready = Boolean(plan?.ready);
  const form = html`<form onSubmit=${send} class="plan-form">
    <label><span class="sr">${ready ? 'Change the plan' : 'What the report is for'}</span><textarea ref=${box} rows=${ready ? 3 : 6} maxlength="1500" value=${text} disabled=${busy} onInput=${(e) => setText(e.currentTarget.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) send(e); }}
      placeholder=${ready ? 'For example: leave out the channels page, use 30 days' : 'What it is for, who reads it, and what it should answer'}></textarea></label>
    <div><button class=${`btn ${ready ? '' : 'btn-cta'}`} disabled=${busy || !text.trim()}>${busy ? 'Planning…' : ready ? 'Change the plan' : 'Plan the report'}</button></div>
  </form>`;
  return html`<section class=${`glass plan ${ready ? '' : 'ask'}`} aria-labelledby="plan-h">
    <div class="plan-col">
      <h2 id="plan-h">${ready ? 'The agent’s plan' : 'What should the report be about?'}</h2>
      <div role="status" aria-live="polite" style=${plan ? 'display: flex; flex-direction: column; gap: 10px; font-size: 15px; line-height: 1.5' : 'display: contents'}>${plan ? html`
        <p style="font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere">You asked: ${plan.asked}</p>
        <p style="overflow-wrap: anywhere">${plan.reply}</p>
        ${ready ? html`<p style="display: flex; flex-wrap: wrap; gap: 6px">${summary.map((x) => html`<span style="padding: 5px 12px; border-radius: 999px; background: var(--chip); font-size: 12.5px; font-weight: 600">${x}</span>`)}</p>` : null}
        ${plan.costUsd ? html`<span style="font-size: 11px; color: var(--label); font-variant-numeric: tabular-nums">${fmtCredits(plan.costUsd)} used</span>` : null}` : null}</div>
      ${ready ? null : form}
    </div>
    <div class="plan-col plan-side">${ready ? html`<h3>Change the plan</h3>${form}` : html`<h3>For example</h3>
      ${IDEAS.map((x) => html`<button type="button" class="plan-idea" disabled=${busy} onClick=${() => { setText(x); box.current?.focus(); }}>${ico(I.chat, 18)}<span>${x}</span></button>`)}`}</div>
  </section>`;
}

function NewReport() {
  const { t, tz, lang, campaigns, campaignIds, notify, navigate } = useApp();
  const tpls = useData('/api/reports/templates');
  const params = new URLSearchParams(location.search);
  // Which way was picked is in the address, so the Back button returns to the question.
  const fromUrl = () => { const q = new URLSearchParams(location.search); return ['template', 'agent'].includes(q.get('start')) ? q.get('start') : q.get('template') ? 'template' : null; };
  const [start, setStart] = useState(fromUrl), [plan, setPlan] = useState(null), [planning, setPlanning] = useState(false);
  useEffect(() => { const on = () => { if (location.pathname === '/reports/new') setStart(fromUrl()); }; addEventListener('popstate', on); return () => removeEventListener('popstate', on); }, []);
  const [tpl, setTpl] = useState(params.get('template') || 'campaign');
  const [range, setRange] = useState('7d');
  const [ids, setIds] = useState(campaignIds);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const ov = useData(`/api/overview?${qs({ campaigns: ids, range })}`);
  const tp = tpls.data?.templates.find((x) => x.id === tpl), deck = Boolean(tp?.deck);
  const setup = useData(deck ? `/api/report-setup?range=${range}` : null);
  const [cover, setCover] = useState(null);
  const looks = useData('/api/report-templates'), [picked, setLook] = useState(null), look = picked || looks.data?.default;
  const [outline, setOutline] = useState([]);
  // The agent's plan stands for its own report type; picking another type by hand starts from that type's outline.
  const planned = useRef(null), agent = start === 'agent', shown = start === 'template' || (agent && plan?.ready);
  useEffect(() => { if (!tp?.pages) return; const p = agent && planned.current?.template === tp.id ? planned.current : null; setOutline(startOutline(p ? { ...tp, outline: p.outline } : tp)); }, [tp?.id, planned.current, agent]);
  const ask = async (prompt) => {
    setPlanning(true); setError(null);
    try {
      const r = await api('/api/ai/report-plan', { method: 'POST', body: { prompt, lang, ...(plan?.ready ? { current: { template: tpl, range, title, look, outline: toSend(outline) } } : {}) } });
      if (r.plan) { planned.current = r.plan; setTpl(r.plan.template); setRange(r.plan.range); setTitle(r.plan.title); setLook(r.plan.look); }
      setPlan({ asked: prompt, reply: r.reply, costUsd: r.costUsd, ready: Boolean(r.plan || plan?.ready) }); return true;
    } catch (e) { e.planning = true; setError(e); return false; } finally { setPlanning(false); }
  };
  const ready = deck ? setup.data?.complete : ov.data?.meta?.complete;
  const PERIOD = deck ? { today: 'Yesterday', '7d': '7 full days', '30d': '30 full days' } : { today: 'Today', '7d': 'Last 7D', '30d': 'Last 30D' };
  const o = ov.data?.overview;
  // done: behind you; now: what this page waits for; next: still to come.
  const last = busy ? 'now' : 'next', pagesOn = outline.filter((x) => x.on).length, planSum = `${tp?.name || ''} · ${pagesOn} pages · ${PERIOD[range]}`;
  const steps = agent ? [['Say what you need', plan?.ready ? 'The agent has your request' : 'Describe the report in your own words', I.chat, plan?.ready ? 'done' : 'now'],
    ['Check the plan', plan?.ready ? planSum : 'Type, pages, period and design', I.list, busy ? 'done' : plan?.ready ? 'now' : 'next'], ['Create the report', busy ? 'Being written now' : deck ? 'PDF, PowerPoint or Google Slides' : 'Read it here', I.file, last]]
    : [['Pick a report type', tp?.name || 'Seven to choose from', I.grid, 'done'], [deck ? 'Set the outline' : 'Check the preview', deck ? `${pagesOn} pages · ${PERIOD[range]}` : PERIOD[range], I.list, busy ? 'done' : 'now'], ['Create the report', busy ? 'Being written now' : deck ? 'PDF, PowerPoint or Google Slides' : 'Read it here', I.file, last]];
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const { report } = await api('/api/reports', { method: 'POST', body: { template: tpl, range, campaigns: ids, title, lang, ...(deck ? { outline: toSend(outline) } : {}), ...(deck && cover ? { cover } : {}), ...(deck && look ? { look } : {}) } });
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
        <h1 style="margin: 4px 0 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">New report</h1></div>
      ${!start ? null : html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px"><a href=${`/reports/new?start=${agent ? 'template' : 'agent'}`} style="display: inline-flex; align-items: center; gap: 7px; min-height: 44px; font-size: 13.5px; font-weight: 600; color: var(--accent-text)">${ico(agent ? I.grid : I.spark, 17)}${agent ? 'Use a template instead' : 'Create with the agent instead'}</a>
      ${!shown ? null : html`<button type="button" disabled=${busy || planning || !ready} onClick=${create} style="height: 44px; padding: 0 22px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 700; opacity: ${busy ? 0.7 : planning || !ready ? 0.45 : 1}">${busy ? (deck ? 'Writing the report, about five minutes…' : 'Writing the report…') : 'Create report'}</button>`}</div>`}
    </div>
    ${!start ? html`<${Start} />` : html`
    <${Steps} list=${steps} />
    ${error ? html`<${ErrorBox} error=${error} title=${error.planning ? 'The plan was not made' : 'The report was not created'} />` : null}
    ${agent ? html`<${PlanBox} plan=${plan} busy=${planning} onAsk=${ask} summary=${[tp?.name, PERIOD[range], `${outline.filter((x) => x.on).length} pages`, looks.data?.templates.find((x) => x.id === look)?.name].filter(Boolean)} />` : html`<section aria-labelledby="lib-h" style="min-width: 0">
      <div style="display: flex; align-items: baseline; justify-content: space-between; gap: 10px">
        <h2 id="lib-h" style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">Pick a report type</h2>
        <span style="font-size: 12px; color: var(--label)">${tpls.data?.templates.length || 7} report types</span>
      </div>
      <div role="radiogroup" aria-labelledby="lib-h" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-top: 12px">
        ${(tpls.data?.templates || []).map((x) => html`<button type="button" role="radio" aria-checked=${x.id === tpl} onClick=${() => setTpl(x.id)} class="glass" style=${`border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 8px; min-height: 132px; box-sizing: border-box; text-align: left; font: inherit; border: 2px solid ${x.id === tpl ? 'var(--cta)' : 'transparent'}`}>
          <span aria-hidden="true" style=${`width: 32px; height: 32px; border-radius: 10px; background: ${x.id === tpl ? 'var(--cta)' : 'var(--cta-soft)'}; color: ${x.id === tpl ? 'var(--on-cta)' : 'var(--accent-text)'}; display: inline-flex; align-items: center; justify-content: center`}>${FILE}</span>
          <span style="font-size: 14px; font-weight: 700; color: var(--text)">${x.name}</span>
          <span style="font-size: 12px; line-height: 1.45; color: var(--muted)">${x.description}</span></button>`)}
      </div>
    </section>`}
    ${!shown ? null : html`<div style="display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-start">
      ${deck && outline.length ? html`<div style="flex: 1 1 340px; max-width: 420px; min-width: 0"><${Outline} tpl=${tp} list=${outline} setList=${setOutline} onSaved=${tpls.reload} /></div>` : null}
      <section aria-label="Preview" style="flex: 999 1 420px; min-width: 0; display: flex; flex-direction: column; gap: 10px">
        <div style="font-size: 13px; color: var(--muted)">Preview of <strong style="color: var(--text)">${tp?.name || ''}</strong> with ${deck ? PERIOD[range].toLowerCase() : RANGE_LBL[range].toLowerCase()} data</div>
        ${deck ? html`<${DeckPreview} setup=${setup} cover=${cover} setCover=${setCover} tz=${tz} kind=${tpl} name=${tp?.name || ''} look=${look} />` : html`${ov.data && !ov.data.meta.complete ? html`<${DataNote} meta=${ov.data.meta} onPoll=${ov.reload} />` : null}
        ${!o ? html`<${Loading} />` : html`<${Sheet} title=${title || tp?.name || ''} sub=${`${ids.length ? `${ids.length} campaigns` : `All ${campaigns.length} campaigns`} · ${RANGE_LBL[range].toLowerCase()}`}>
          <h3 style="margin: 0; font-size: 15px; font-weight: 700">Executive summary</h3>
          <p style="margin: 0; font-size: 13px; line-height: 1.6">The project recorded ${fmtN(o.total)} mentions, mostly from online media (${fmtN(chan(3))}) and X (${fmtN(chan(1))}). Neutral was ${pct(o.sentiment.neutral)} of sentiment, with ${pct(o.sentiment.positive)} positive and ${pct(o.sentiment.negative)} negative.${top ? ` ${top.name} was the busiest campaign with ${fmtN(top.count)} mentions.` : ''}</p>
          <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px">
            ${kpi(t.mentions, fmtN(o.total))}${kpi('Net sentiment', `${net > 0 ? '+' : ''}${net.toFixed(1)}`, net < 0 ? '#A3171F' : '#146B3E')}${kpi('Engagements', fmtCompact(o.totals.socialEngagement))}${kpi(t.channels, o.channels.length)}
          </div>
          <div style="font-size: 12px; color: #44506B; border-top: 1px solid #E8E6F0; padding-top: 10px">${ov.data?.meta?.complete ? 'Preview only. The AI writes the full report when you create it (up to a minute).' : 'Partial: older mentions for this period are still loading, so these figures will grow. Create report unlocks when loading finishes.'}</div>
        </${Sheet}>`}`}
      </section>
      <section class="glass" aria-label="Report settings" style="flex: 1 1 280px; max-width: 340px; border-radius: 22px; padding: 18px; box-sizing: border-box; display: flex; flex-direction: column; gap: 14px">
        <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 15px; letter-spacing: -0.02em">Settings</h2>
        <div><label for="rep-title" style="display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); margin-bottom: 6px"><span>Title</span><span style="color: var(--label)">${title.length} / 140</span></label>
          <input id="rep-title" type="text" maxlength="140" value=${title} onInput=${(e) => setTitle(e.currentTarget.value)} placeholder=${tp ? `${tp.name} · ${RANGE_LBL[range]}` : ''} style=${INPUT} /></div>
        <div><div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Period</div>
          <div role="group" aria-label="Period" style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: 16px; background: var(--chip)">
            ${['today', '7d', '30d'].map((k) => html`<button type="button" aria-pressed=${range === k} onClick=${() => setRange(k)} style=${`height: 32px; border-radius: 999px; border: 0; background: ${range === k ? 'var(--pill-bg)' : 'transparent'}; color: ${range === k ? 'var(--pill-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`}>${PERIOD[k]}</button>`)}
          </div></div>
        ${deck ? html`<${LookPicker} looks=${looks} value=${look} onPick=${setLook} /><div><div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Brands</div><p style="margin: 0; font-size: 13px; line-height: 1.5">Your brand and its competitors are set in <a href="/setup#campaigns" style="color: var(--accent-text); font-weight: 600">Setup, Campaigns</a>.</p></div>` : html`<div><div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Data source</div>
          <div style="display: flex; flex-wrap: wrap; gap: 6px">
            ${campaigns.map((c) => { const on = !ids.length || ids.includes(c.id); return html`<button type="button" aria-pressed=${on} onClick=${() => { const cur = ids.length ? ids : campaigns.map((x) => x.id); const next = cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id]; setIds(next.length === campaigns.length || !next.length ? [] : next); }} style=${`height: 28px; padding: 0 10px; border-radius: 999px; border: ${on ? '0' : '1px solid var(--border)'}; background: ${on ? 'var(--cta-soft)' : 'transparent'}; color: ${on ? 'var(--accent-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`}>${c.name}</button>`; })}
          </div></div>`}
        <div><div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Language</div>
          <div style="height: 40px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); display: flex; align-items: center; font-size: 13px">${{ EN: 'English', ID: 'Bahasa Indonesia', MY: 'Bahasa Melayu', TH: 'Thai' }[lang]} (interface language)</div></div>
        <${Standing} />
        <p style="margin: 0; font-size: 12px; line-height: 1.5; color: var(--label)">Email delivery and schedules are not in this prototype. Reports are saved on this computer; open one to ${deck ? 'download it as PDF, PowerPoint or Google Slides' : 'copy it'}.</p>
      </section>
    </div>`}`}`;
}

function ReportView() {
  const { tz, notify } = useApp();
  const id = new URLSearchParams(location.search).get('id');
  const rep = useData(id ? `/api/reports/${encodeURIComponent(id)}` : null);
  const tpls = useData('/api/reports/templates');
  const [open, setOpen] = useState(pref.get('reportAgent', true)), show = (v) => { setOpen(v); pref.set('reportAgent', v); };
  if (rep.loading && !rep.data) return html`${BACK}<${Loading} />`;
  if (rep.error) return html`${BACK}<${ErrorBox} error=${rep.error} />`;
  const r = rep.data.report;
  if (r.params.format === 'deck') return html`<${DeckView} report=${r} back=${BACK} />`;
  const tplName = r.template === 'mydata' ? 'My Data report' : tpls.data?.templates.find((x) => x.id === r.template)?.name || r.template;
  const words = r.template === 'mydata' ? summaryText(r.body) : dmy(r.body);
  const copy = async () => { try { await navigator.clipboard.writeText(`${r.title}\n\n${words}`); notify({ msg: 'Report copied as text.' }); } catch { notify({ msg: 'Copy failed; select the text instead.' }); } };
  return html`
    <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
      <div style="min-width: 0">${BACK}
        <h1 style="margin: 4px 0 0; font-family: var(--font-d); font-weight: 800; font-size: 32px; letter-spacing: -0.025em; line-height: 1.2">${r.title}</h1>
        <p style="margin: 6px 0 0; font-size: 13px; color: var(--muted)">${tplName} · ${RANGE_LBL[r.params.range] || r.params.range} · ${fmtN(r.params.total)} mentions (${r.params.sample} read in full) · ${fmtDate(r.createdAt, tz)}</p></div>
      <div style="display: flex; flex-wrap: wrap; gap: 8px">${!open ? html`<button type="button" class="btn" onClick=${() => show(true)} style="height: 44px; padding: 0 18px">Edit with the agent</button>` : null}
      <button type="button" onClick=${copy} style="height: 44px; padding: 0 20px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 700">Copy as text</button></div>
    </div>
    <${WithAgent} open=${open} report=${r} onHide=${() => show(false)} onChange=${rep.reload}><div style="max-width: 880px; width: 100%; margin: 0 auto">
      <${Sheet} title=${r.title} sub=${r.params.filters ? `Filters: ${r.params.filters}` : `${r.params.campaigns.join(', ')} · ${(RANGE_LBL[r.params.range] || r.params.range).toLowerCase()}`}>
        <div style="font-size: 14px; line-height: 1.65; color: #0C1B34" class="rt-light"><${RichText} text=${words} /></div>
        <div style="font-size: 12px; color: #44506B; border-top: 1px solid #E8E6F0; padding-top: 10px">Written by AI from DXT360 data. Check figures against My Data before sending it on.</div>
      </${Sheet}>
    </div></${WithAgent}>`;
}

export function Reports() {
  const path = location.pathname;
  if (path === '/reports/new') return html`<${NewReport} />`;
  if (path === '/reports/view') return html`<${ReportView} />`;
  return html`<${ReportList} />`;
}
