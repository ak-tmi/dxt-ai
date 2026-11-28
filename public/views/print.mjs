// Printable My Data (Export → PDF): a plain white page of the filtered mentions that opens the print dialog,
// where the browser's "Save as PDF" makes the file. The list is capped at 500 rows; XLS and CSV carry everything.
import { html, useApp, useData, fmtN, fmtTime, pct, CHANNELS, useEffect, useRef } from '../lib.mjs';

const RANGE = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', '60d': 'Last 60 days', '90d': 'Last 90 days' };
const CAP = 500;

export function PrintMyData() {
  const { tz, campaigns } = useApp();
  const q = new URLSearchParams(location.search);
  const autoprint = q.get('autoprint') !== '0';
  q.delete('autoprint'); q.set('size', String(CAP)); q.set('page', '1');
  const { data, error } = useData(`/api/mentions?${q}`);
  const printed = useRef(false);

  useEffect(() => {
    document.documentElement.classList.add('print-page');
    return () => document.documentElement.classList.remove('print-page');
  }, []);
  // Print once, after the rows are on the page and the period has finished loading.
  useEffect(() => {
    if (!autoprint || !data || printed.current || !data.meta?.complete) return undefined;
    printed.current = true;
    const id = setTimeout(() => window.print(), 300);
    return () => clearTimeout(id);
  }, [data]);

  if (error) return html`<div class="sheet"><p>Couldn't load the mentions: ${error.message}</p></div>`;
  if (!data) return html`<div class="sheet"><p>Loading…</p></div>`;

  const ids = (q.get('campaigns') || '').split(',').filter(Boolean);
  const campNames = (ids.length ? campaigns.filter((c) => ids.includes(c.id)) : campaigns).map((c) => c.name);
  const ch = q.get('channel') && q.get('channel') !== 'all' ? [CHANNELS[q.get('channel')]] : (q.get('channels') || '').split(',').map((x) => CHANNELS[x]).filter(Boolean);
  const filters = [
    ['Period', RANGE[q.get('range')] || RANGE.today],
    ['Campaigns', campNames.length ? campNames.join(', ') : 'All'],
    ['Sources', ch.length ? ch.join(', ') : 'All sources'],
    ['Sentiment', ['positive', 'neutral', 'negative'].includes(q.get('sentiment')) ? `${q.get('sentiment')} only` : 'All'],
    q.get('q') ? ['Search', `"${q.get('q')}"${q.get('scope') && q.get('scope') !== 'all' ? ` in ${q.get('scope')}` : ''}`] : null,
  ].filter(Boolean);
  const s = data.sentimentCounts || {};
  const chans = Object.entries(data.channelCounts || {}).sort((a, b) => b[1] - a[1]);
  const rows = data.mentions;

  return html`<div class="sheet">
    <div class="no-print sheet-bar">
      <button type="button" class="btn" onClick=${() => window.print()}>Print / Save as PDF</button>
      <button type="button" class="btn btn-ghost" onClick=${() => history.length > 1 ? history.back() : window.close()}>Close</button>
      ${!data.meta?.complete ? html`<span>The period is still loading, so these numbers are partial. Wait, then reload this page.</span>` : null}
    </div>
    <header>
      <div class="sheet-kicker">DXT360 · My Data</div>
      <h1>Mentions report</h1>
      <div class="sheet-meta">Generated ${fmtTime(new Date().toISOString(), tz)} (${tz})</div>
    </header>
    <dl class="sheet-filters">${filters.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
    <section class="sheet-stats">
      <div><span>Mentions</span><b>${fmtN(data.total)}</b></div>
      <div><span>Positive</span><b>${fmtN(s.positive)}</b><small>${pct(s.positive, data.total)}</small></div>
      <div><span>Neutral</span><b>${fmtN(s.neutral)}</b><small>${pct(s.neutral, data.total)}</small></div>
      <div><span>Negative</span><b>${fmtN(s.negative)}</b><small>${pct(s.negative, data.total)}</small></div>
      ${s.unscored ? html`<div><span>Unscored</span><b>${fmtN(s.unscored)}</b><small>${pct(s.unscored, data.total)}</small></div>` : null}
    </section>
    ${chans.length ? html`<p class="sheet-chans"><b>By source${ch.length || (q.get('channel') && q.get('channel') !== 'all') ? ' (before the source filter)' : ''}:</b> ${chans.map(([id, n]) => `${CHANNELS[id]} ${fmtN(n)}`).join(' · ')}</p>` : null}
    <p class="sheet-note">${rows.length < data.total ? `Listing the ${fmtN(rows.length)} newest of ${fmtN(data.total)} mentions. Use XLS or CSV export for the full list.` : `All ${fmtN(rows.length)} mentions listed.`}</p>
    <table>
      <thead><tr><th>#</th><th>Published</th><th>Source</th><th>Author</th><th>Mention</th><th>Sentiment</th><th class="num">Engagement</th></tr></thead>
      <tbody>${rows.map((m, i) => html`<tr>
        <td class="num">${i + 1}</td>
        <td class="nowrap">${m.publishedAt ? fmtTime(m.publishedAt, tz) : '–'}</td>
        <td>${m.channel}</td>
        <td>${m.author}${m.handle ? html`<br/><small>${m.handle}</small>` : null}</td>
        <td>${m.title ? html`<b>${m.title}</b><br/>` : null}${String(m.text || '').slice(0, 280)}${String(m.text || '').length > 280 ? '…' : ''}${m.url ? html`<br/><small class="url">${m.url}</small>` : null}</td>
        <td class=${`sent sent-${m.sentiment || 'none'}`}>${m.sentiment || '–'}</td>
        <td class="num">${fmtN(m.metrics?.engagement)}</td>
      </tr>`)}</tbody>
    </table>
  </div>`;
}
