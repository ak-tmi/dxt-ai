// Comparison view: campaigns side by side on Overall, Voice, Engagement, Sentiment and Channel, with the current
// period drawn over the same stretch of the previous period on one chart.
import { html, useApp, useData, qs, fmtN, fmtCompact, useState, useNarrow, CHANNELS, CHANNEL_COLOR, CHANNEL_ORDER } from '../lib.mjs';
import { Loading, ErrorBox, Empty, CampTag, DataNote } from '../components.mjs';
import { FilterBar, DashTabs } from '../header.mjs';
import { Readout } from './dashboards.mjs';

const H1 = 'margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15';
const CARD = 'border-radius: 20px; padding: 18px; min-width: 0; display: flex; flex-direction: column; gap: 14px';
const TABS = [['overall', 'Overall'], ['voice', 'Voice'], ['engagement', 'Engagement'], ['sentiment', 'Sentiment'], ['channel', 'Channel']];
const roleColor = (r) => (r === 'own' ? 'var(--cta)' : r === 'competitor' ? '#7584FF' : 'var(--neu)');
const signed = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
const label = (k, unit) => (unit === 'hour' ? `${String(k).padStart(2, '0')}:00` : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${k}T00:00:00Z`)));

// Change against the previous period: percent for counts, points for net sentiment and share.
function Delta({ cur, prev, points = false, invert = false }) {
  if (points) { const d = cur - prev; if (Math.abs(d) < 0.05) return html`<span style="color: var(--label)">±0</span>`; return html`<span style=${`color: ${(d > 0) !== invert ? 'var(--pos-text)' : 'var(--neg-text)'}; font-weight: 600`}>${signed(d)} pts</span>`; }
  if (!prev) return html`<span style="color: var(--label)">${cur ? 'new' : '–'}</span>`;
  const d = ((cur - prev) / prev) * 100;
  if (Math.abs(d) < 0.5) return html`<span style="color: var(--label)">±0%</span>`;
  return html`<span style=${`color: ${(d > 0) !== invert ? 'var(--pos-text)' : 'var(--neg-text)'}; font-weight: 600`}>${signed(d, 0)}%</span>`;
}

// Two bars per row: this period (solid) over the previous one (faint), on a shared scale.
function PairBars({ rows, value, display, unitNote, points = false }) {
  const top = Math.max(1, ...rows.flatMap((r) => [value(r.cur), value(r.prev)]));
  return html`<div style="display: flex; flex-direction: column; gap: 12px">
    ${rows.map((r) => html`<div>
      <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 5px; font-size: 13px; font-variant-numeric: tabular-nums"><${CampTag} c=${r} /><span style="margin-left: auto; font-weight: 700">${display(r.cur)}</span><span style="color: var(--label); font-size: 12px">was ${display(r.prev)}</span><span style="width: 68px; text-align: right; font-size: 12px"><${Delta} cur=${value(r.cur)} prev=${value(r.prev)} points=${points} /></span></div>
      <div style="height: 8px; border-radius: 999px; background: var(--track); overflow: hidden"><span style=${`display: block; height: 100%; width: ${(value(r.cur) / top) * 100}%; background: ${roleColor(r.role)}`}></span></div>
      <div style="height: 4px; border-radius: 999px; background: var(--track); overflow: hidden; margin-top: 3px"><span style=${`display: block; height: 100%; width: ${(value(r.prev) / top) * 100}%; background: ${roleColor(r.role)}; opacity: .4`}></span></div>
    </div>`)}
    <p style="margin: 0; font-size: 11px; color: var(--label)">Thick bar: this period. Thin bar: previous period. ${unitNote || ''}</p>
  </div>`;
}

// This period (solid) and the previous period (dashed) on one chart.
function Overlay({ trend, pick, metric, name }) {
  const narrow = useNarrow();
  const W = narrow ? 420 : 1280, H = narrow ? 240 : 280, pad = { l: 44, r: 12, t: 12, b: 26 };
  const cur = pick.cur.map(metric), prev = pick.prev.map(metric), n = trend.keys.length;
  const lo = Math.min(0, ...cur, ...prev), hi = Math.max(1, ...cur, ...prev);
  const x = (i) => pad.l + (n <= 1 ? 0 : (i * (W - pad.l - pad.r)) / (n - 1));
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / (hi - lo || 1));
  const line = (vals) => vals.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const every = Math.ceil(n / (narrow ? 4 : 10));
  const fmt = (v) => (Math.abs(v) >= 1000 ? fmtCompact(v) : Number.isInteger(v) ? String(v) : v.toFixed(1));
  return html`<figure style="margin: 0">
    <svg viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`${name}: this period ${cur.map(fmt).join(', ')}; previous period ${prev.map(fmt).join(', ')}`} style="width: 100%; height: auto">
      ${[lo, (lo + hi) / 2, hi].map((v) => html`<g><line x1=${pad.l} x2=${W - pad.r} y1=${y(v)} y2=${y(v)} stroke="var(--border)" /><text x=${pad.l - 6} y=${y(v) + 4} text-anchor="end" font-size="11" fill="var(--label)">${fmt(v)}</text></g>`)}
      ${lo < 0 ? html`<line x1=${pad.l} x2=${W - pad.r} y1=${y(0)} y2=${y(0)} stroke="var(--muted)" stroke-dasharray="3 4" />` : null}
      <polyline fill="none" stroke="var(--muted)" stroke-width="2" stroke-dasharray="6 5" stroke-linejoin="round" points=${line(prev)} />
      <polyline fill="none" stroke="var(--cta)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points=${line(cur)} />
      ${cur.map((v, i) => html`<circle cx=${x(i)} cy=${y(v)} r="3" fill="var(--cta)"><title>${label(trend.keys[i], trend.unit)} · this period ${fmt(v)} · previous ${fmt(prev[i])}</title></circle>`)}
      ${trend.keys.map((k, i) => (i % every === 0 || i === n - 1 ? html`<text x=${x(i)} y=${H - 8} text-anchor=${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} font-size="11" fill="var(--label)">${label(k, trend.unit)}</text>` : null))}
    </svg>
    <figcaption style="display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12px; color: var(--muted)">
      <span style="display: inline-flex; align-items: center; gap: 6px"><i style="width: 16px; height: 3px; border-radius: 2px; background: var(--cta)"></i>This period</span>
      <span style="display: inline-flex; align-items: center; gap: 6px"><i style="width: 16px; border-top: 2px dashed var(--muted)"></i>Previous period, moved onto the same ${trend.unit}s</span>
    </figcaption>
  </figure>`;
}

export function Comparison() {
  const { tz, campaignIds, range, campaigns } = useApp();
  const [tab, setTab] = useState('overall');
  const [focus, setFocus] = useState('all');
  const r = ['today', '7d', '30d'].includes(range) ? range : 'today';
  const { data, error, loading, reload } = useData(`/api/compare?${qs({ campaigns: campaignIds, range: r })}`);
  const head = html`<h1 style=${H1}>Comparison</h1><${DashTabs} current="/dashboards/comparison" />`;
  if (error) return html`${head}<${ErrorBox} error=${error} onRetry=${reload} />`;
  if (!data) return html`${head}<${FilterBar} /><${Loading} />`;

  const { rows, trend, totals, periods } = data;
  const fmtDay = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  const span = `${fmtDay(periods.cur.from)} – ${fmtDay(periods.cur.to)}  vs  ${fmtDay(periods.prev.from)} – ${fmtDay(periods.prev.to)}`;
  const shown = rows.filter((x) => x.cur.mentions || x.prev.mentions);
  const pick = focus === 'all' ? trend.total : trend.byCampaign.find((x) => String(x.id) === String(focus)) || trend.total;
  const METRIC = {
    overall: [(b) => b.mentions, 'Mentions'], voice: [(b) => b.mentions, 'Mentions'], channel: [(b) => b.mentions, 'Mentions'],
    engagement: [(b) => b.engagement, 'Engagement'],
    sentiment: [(b) => (b.mentions ? ((b.positive - b.negative) / b.mentions) * 100 : 0), 'Net sentiment'],
  }[tab];
  const th = 'padding: 8px 10px; font-weight: 600; text-align: right; white-space: nowrap';
  const td = 'padding: 10px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap';
  const chans = CHANNEL_ORDER.filter((id) => shown.some((x) => x.cur.channels[id] || x.prev.channels[id]));

  return html`${head}
  <${FilterBar} />
  ${data.meta && !data.meta.complete ? html`<${DataNote} meta=${data.meta} onPoll=${reload} />` : null}
  <p style="margin: 0; font-size: 12px; color: var(--muted)">${span} (${tz === 'Asia/Jakarta' ? 'WIB' : tz}). The previous period stops at the same point as now, so both cover the same length of time.</p>
  ${!shown.length ? html`<${Empty} title="Nothing to compare yet" body="No mentions for these campaigns in either period." />` : html`
  <${Readout} page="comparison" range=${r} />
  <div role="tablist" aria-label="Compare by" class="glass" style="display: inline-flex; flex-wrap: wrap; align-self: flex-start; padding: 4px; border-radius: 999px; gap: 2px">
    ${TABS.map(([k, l]) => html`<button type="button" role="tab" aria-selected=${tab === k} onClick=${() => setTab(k)} style=${`height: 34px; padding: 0 16px; border-radius: 999px; border: 0; font-size: 13px; font-weight: ${tab === k ? 700 : 500}; background: ${tab === k ? 'var(--pill-bg)' : 'transparent'}; color: ${tab === k ? 'var(--pill-text)' : 'var(--muted)'}`}>${l}</button>`)}
  </div>

  <section class="glass" aria-label=${`Compare by ${tab}`} style=${`${CARD}; opacity: ${loading ? 0.6 : 1}`}>
    ${tab === 'overall' ? html`<div style="overflow-x: auto">
      <table class="rtable" style="width: 100%; min-width: 760px; border-collapse: collapse; font-size: 13px">
        <thead><tr style="color: var(--label); font-size: 12px"><th scope="col" style=${`${th}; text-align: left`}>Campaign</th><th scope="col" style=${th}>Mentions</th><th scope="col" style=${th}>vs previous</th><th scope="col" style=${th}>Share of voice</th><th scope="col" style=${th}>Engagement</th><th scope="col" style=${th}>vs previous</th><th scope="col" style=${th}>Net sentiment</th><th scope="col" style=${th}>vs previous</th><th scope="col" style=${th}>Authors</th></tr></thead>
        <tbody>${shown.map((x) => html`<tr style="border-top: 1px solid var(--border)">
          <td style="padding: 10px"><${CampTag} c=${x} size="md" /></td>
          <td style=${`${td}; font-weight: 700`}>${fmtN(x.cur.mentions)}</td><td style=${td}><${Delta} cur=${x.cur.mentions} prev=${x.prev.mentions} /></td>
          <td style=${td}>${(x.cur.share * 100).toFixed(1)}%</td>
          <td style=${`${td}; font-weight: 700`}>${fmtCompact(x.cur.engagement)}</td><td style=${td}><${Delta} cur=${x.cur.engagement} prev=${x.prev.engagement} /></td>
          <td style=${`${td}; font-weight: 700; color: ${x.cur.net >= 0 ? 'var(--pos-text)' : 'var(--neg-text)'}`}>${signed(x.cur.net)}</td><td style=${td}><${Delta} cur=${x.cur.net} prev=${x.prev.net} points=${true} /></td>
          <td style=${td}>${fmtN(x.cur.authors)}</td></tr>`)}</tbody>
      </table></div>
      <p style="margin: 0; font-size: 11px; color: var(--label)">Share of voice is each campaign's part of ${fmtN(totals.sumCur)} campaign matches; a mention that matches two campaigns counts for both. Net sentiment = (positive − negative) ÷ mentions × 100. Engagement on recent posts is still growing, so this period tends to read lower than the previous one.</p>`
    : tab === 'voice' ? html`<${PairBars} rows=${shown} value=${(s) => s.share * 100} display=${(s) => `${(s.share * 100).toFixed(1)}% · ${fmtN(s.mentions)}`} unitNote="Share of all campaign matches in each period; the change is in percentage points." points=${true} />`
    : tab === 'engagement' ? html`<${PairBars} rows=${shown} value=${(s) => s.engagement} display=${(s) => `${fmtCompact(s.engagement)}${s.mentions ? ` · ${(s.engagement / s.mentions).toFixed(1)} per mention` : ''}`} unitNote="Likes, comments and shares on the mentions. Recent posts are still collecting engagement, so this period tends to read lower than the previous one; compare campaigns with each other rather than the two periods." />`
    : tab === 'sentiment' ? html`<div style="display: flex; flex-direction: column; gap: 14px">${shown.map((x) => { const bar = (s, h, o) => html`<div style=${`display: flex; gap: 2px; height: ${h}px; border-radius: 999px; overflow: hidden; background: var(--track); opacity: ${o}`}>${[['positive', 'var(--pos)'], ['neutral', 'var(--neu)'], ['negative', 'var(--neg)']].map(([k, c]) => (s[k] ? html`<span style=${`flex: ${s[k]} 0 0; background: ${c}`}></span>` : null))}</div>`; return html`<div>
        <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 5px; font-size: 12px; font-variant-numeric: tabular-nums"><${CampTag} c=${x} /><span style="margin-left: auto; color: var(--pos-text); font-weight: 600">${fmtN(x.cur.positive)}</span><span style="color: var(--neu-text)">${fmtN(x.cur.neutral)}</span><span style="color: var(--neg-text); font-weight: 600">${fmtN(x.cur.negative)}</span><span style=${`font-weight: 700; color: ${x.cur.net >= 0 ? 'var(--pos-text)' : 'var(--neg-text)'}`}>net ${signed(x.cur.net)}</span><span style="color: var(--label)">was ${signed(x.prev.net)}</span><${Delta} cur=${x.cur.net} prev=${x.prev.net} points=${true} /></div>
        ${bar(x.cur, 8, 1)}<div style="margin-top: 3px">${bar(x.prev, 4, 0.5)}</div></div>`; })}
      <p style="margin: 0; font-size: 11px; color: var(--label)">Positive · neutral · negative. Thick bar: this period. Thin bar: previous period.</p></div>`
    : html`<div style="display: flex; flex-direction: column; gap: 14px">${shown.map((x) => { const bar = (s, h, o) => html`<div style=${`display: flex; gap: 2px; height: ${h}px; border-radius: 999px; overflow: hidden; background: var(--track); opacity: ${o}`}>${chans.map((id) => (s.channels[id] ? html`<span title=${`${CHANNELS[id]} ${s.channels[id]}`} style=${`flex: ${s.channels[id]} 0 0; background: ${CHANNEL_COLOR[id]}`}></span>` : null))}</div>`; const topCh = Object.entries(x.cur.channels).sort((a, b) => b[1] - a[1]).slice(0, 3); return html`<div>
        <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 5px; font-size: 12px"><${CampTag} c=${x} /><span style="margin-left: auto; color: var(--muted); font-variant-numeric: tabular-nums">${topCh.map(([id, c]) => `${CHANNELS[id]} ${fmtN(c)} (${((c / x.cur.mentions) * 100).toFixed(0)}%)`).join(' · ') || 'no mentions'}</span></div>
        ${bar(x.cur, 10, 1)}<div style="margin-top: 3px">${bar(x.prev, 4, 0.5)}</div></div>`; })}
      <div style="display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--muted)">${chans.map((id) => html`<span style="display: inline-flex; align-items: center; gap: 6px"><i style=${`width: 10px; height: 10px; border-radius: 3px; background: ${CHANNEL_COLOR[id]}`}></i>${CHANNELS[id]}</span>`)}</div>
      <p style="margin: 0; font-size: 11px; color: var(--label)">Thick bar: this period. Thin bar: previous period.</p></div>`}
  </section>

  <section class="glass" aria-label="Two periods on one chart" style=${CARD}>
    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
      <div style="flex: 1; min-width: 200px"><h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">${METRIC[1]}: this period against the previous one</h2>
        <p style="margin: 3px 0 0; font-size: 13px; color: var(--muted)">Per ${trend.unit}, ${focus === 'all' ? 'all selected campaigns' : campaigns.find((c) => String(c.id) === String(focus))?.name}</p></div>
      <label style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted)">Show
        <select value=${focus} onChange=${(e) => setFocus(e.currentTarget.value)} style="height: 34px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px">
          <option value="all">All selected campaigns</option>${shown.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select></label>
    </div>
    <${Overlay} trend=${trend} pick=${pick} metric=${METRIC[0]} name=${METRIC[1]} />
  </section>`}`;
}
