// Entities: named entities the AI found in posts (nine groups), as a treemap or a table, sized by messages or
// engagement and shown by count or by sentiment; plus a word cloud of objects seen in post images.
// Figures cover the posts tagged so far, and the page says how many that is.
import { html, fmtCredits, useApp, useData, qs, fmtN, fmtCompact, useState, useEffect, useRef, useNarrow } from '../lib.mjs';
import { Loading, ErrorBox, Empty, DataNote } from '../components.mjs';
import { FilterBar, DashTabs } from '../header.mjs';
import { WordCloud } from './wordcloud.mjs';

const H1 = 'margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15';
const H2 = 'margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em';
const CARD = 'border-radius: 20px; padding: 18px; min-width: 0; display: flex; flex-direction: column; gap: 14px';
const GROUP_COLOR = { EVENT: '#F0A63A', GROUP: '#B08CFF', LOCATION: '#3FC1C9', ORGANIZATION: '#7584FF', PERSON: '#E46DB5', PRODUCT: '#00B400', WORK_OF_ART: '#D9822B', MONEY: '#7FB069', MISC: '#8A93A8' };
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;

// Squarified treemap on a 100 × 100 box; tiles come back as percentages.
function treemap(items) {
  const total = items.reduce((a, i) => a + i.v, 0);
  if (!total) return [];
  const scale = 10000 / total, out = [];
  let rect = { x: 0, y: 0, w: 100, h: 100 }, row = [];
  const sum = (r) => r.reduce((a, x) => a + x.a, 0);
  const worst = (r, side) => { const s = sum(r), mx = Math.max(...r.map((x) => x.a)), mn = Math.min(...r.map((x) => x.a)); return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)); };
  const place = (r) => {
    const s = sum(r);
    if (rect.w >= rect.h) { const w = s / rect.h; let y = rect.y; for (const x of r) { const h = x.a / w; out.push({ x: rect.x, y, w, h, item: x.item }); y += h; } rect = { x: rect.x + w, y: rect.y, w: rect.w - w, h: rect.h }; }
    else { const h = s / rect.w; let x0 = rect.x; for (const x of r) { const w = x.a / h; out.push({ x: x0, y: rect.y, w, h, item: x.item }); x0 += w; } rect = { x: rect.x, y: rect.y + h, w: rect.w, h: rect.h - h }; }
  };
  for (const it of items.map((i) => ({ a: i.v * scale, item: i }))) {
    const side = Math.min(rect.w, rect.h);
    if (!row.length || worst([...row, it], side) <= worst(row, side)) row.push(it); else { place(row); row = [it]; }
  }
  if (row.length) place(row);
  return out;
}
// Tile colour by net sentiment: red through grey to green.
const sentColor = (net) => (net >= 15 ? `color-mix(in srgb, var(--pos) ${Math.min(90, 35 + net * 0.6)}%, var(--surface2))` : net <= -15 ? `color-mix(in srgb, var(--neg) ${Math.min(90, 35 - net * 0.6)}%, var(--surface2))` : 'color-mix(in srgb, var(--neu) 45%, var(--surface2))');

function Coverage({ c, tagging, range, what }) {
  const pct = c.total ? Math.round((c.tagged / c.total) * 100) : 0;
  const order = ['today', '7d', '30d'];
  const beyond = tagging && order.indexOf(range) > order.indexOf(tagging.window);
  return html`<p role="status" style="margin: 0; font-size: 12px; line-height: 1.5; color: var(--muted)">
    ${c.total && c.tagged >= c.total ? `Based on all ${fmtN(c.total)} ${what} in this period.` : `Based on ${fmtN(c.tagged)} of ${fmtN(c.total)} ${what} tagged so far (${pct}%).`}
    ${!tagging || c.tagged >= c.total ? '' : !tagging.enabled ? html` AI tagging is switched off. <a href="/setup#tagging" style="color: var(--accent-text); font-weight: 600">Turn it on in Setup</a>.`
      : tagging.error ? html` <span style="color: var(--neg-text)">Tagging stopped: ${tagging.error}.</span>`
      : tagging.capReached ? html` Tagging stopped at its limit of ${fmtCredits(tagging.capUsd)}. <a href="/setup#tagging" style="color: var(--accent-text); font-weight: 600">Raise it in Setup</a>.`
      : beyond ? html` Tagging covers ${tagging.window === 'today' ? 'today' : `the last ${tagging.window === '7d' ? 7 : 30} days`}; older posts in this period are not tagged. <a href="/setup#tagging" style="color: var(--accent-text); font-weight: 600">Change in Setup</a>.`
      : tagging.running ? html` <span class="spinner" style="display: inline-block; vertical-align: -2px; width: 11px; height: 11px; border-width: 1.5px"></span> Tagging the rest now.` : ''}
  </p>`;
}

export function Entities() {
  const { campaignIds, range } = useApp();
  const narrow = useNarrow();
  const r = ['today', '7d', '30d'].includes(range) ? range : 'today';
  const [group, setGroup] = useState('');
  const [view, setView] = useState('treemap');
  const [size, setSize] = useState('messages');
  const [show, setShow] = useState('count');
  // The treemap's real width, so labels can be fitted to their tiles.
  const box = useRef(null);
  const [boxW, setBoxW] = useState(0);
  useEffect(() => { const el = box.current; if (!el) return undefined; const ro = new ResizeObserver(() => setBoxW(el.clientWidth)); ro.observe(el); setBoxW(el.clientWidth); return () => ro.disconnect(); });
  const e = useData(`/api/entities?${qs({ campaigns: campaignIds, range: r, group, sort: size })}`);
  const o = useData(`/api/objects?${qs({ campaigns: campaignIds, range: r })}`);
  // While tagging is still working through this period, refresh every few seconds.
  const busy = (d) => d?.tagging?.enabled && !d.tagging.capReached && !d.tagging.error && (d.tagging.running || d.tagging.entities.pending > 0 || d.tagging.objects.pending > 0);
  useEffect(() => { if (!busy(e.data) && !busy(o.data)) return undefined; const id = setTimeout(() => { e.reload(); o.reload(); }, 4000); return () => clearTimeout(id); }, [e.data, o.data]);

  const head = html`<h1 style=${H1}>Entities</h1><${DashTabs} current="/dashboards/entities" />`;
  if (e.error) return html`${head}<${ErrorBox} error=${e.error} onRetry=${e.reload} />`;
  if (!e.data) return html`${head}<${FilterBar} /><${Loading} />`;
  const d = e.data, names = d.groupNames;
  const rows = d.rows.filter((x) => (size === 'engagement' ? x.engagement > 0 : true));
  const val = (x) => (size === 'engagement' ? x.engagement : x.messages);
  const tiles = treemap(rows.slice(0, narrow ? 18 : 36).map((x) => ({ ...x, v: val(x) })).sort((a, b) => b.v - a.v));
  const pill = (on, label, onClick, extra) => html`<button type="button" aria-pressed=${on} onClick=${onClick} style=${`height: 32px; padding: 0 12px; border-radius: 999px; border: 0; font-size: 12px; font-weight: ${on ? 700 : 500}; white-space: nowrap; background: ${on ? 'var(--pill-bg)' : 'transparent'}; color: ${on ? 'var(--pill-text)' : 'var(--muted)'}`}>${label}${extra ?? ''}</button>`;
  const seg = (label, items) => html`<div role="group" aria-label=${label} class="glass" style="display: inline-flex; padding: 4px; border-radius: 999px; gap: 2px">${items}</div>`;
  const th = 'padding: 8px 10px; font-weight: 600; text-align: right; white-space: nowrap';
  const td = 'padding: 9px 10px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap';

  return html`${head}
  <${FilterBar} />
  ${d.meta && !d.meta.complete ? html`<${DataNote} meta=${d.meta} onPoll=${e.reload} />` : null}
  <${Coverage} c=${d.coverage} tagging=${d.tagging} range=${r} what="mentions" />

  <section class="glass" aria-label="Named entities" style=${CARD}>
    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
      <div style="flex: 1; min-width: 200px"><h2 style=${H2}>Named entities</h2><p style="margin: 3px 0 0; font-size: 13px; color: var(--muted)">${fmtN(d.distinct)} people, places, organisations, products and more, found by AI in the posts</p></div>
      ${seg('View', [pill(view === 'treemap', 'Treemap', () => setView('treemap')), pill(view === 'table', 'Table', () => setView('table'))])}
      ${seg('Size by', [pill(size === 'messages', 'Messages', () => setSize('messages')), pill(size === 'engagement', 'Engagement', () => setSize('engagement'))])}
      ${seg('Show', [pill(show === 'count', 'Count', () => setShow('count')), pill(show === 'sentiment', 'Sentiment', () => setShow('sentiment'))])}
    </div>
    <div role="group" aria-label="Entity group" style="display: flex; flex-wrap: wrap; gap: 6px">
      ${[['', 'All', d.distinct], ...Object.entries(names).map(([k, n]) => [k, n, d.groups[k]])].map(([k, n, c]) => html`<button type="button" aria-pressed=${group === k} disabled=${k && !c} onClick=${() => setGroup(k)} style=${`height: 30px; padding: 0 12px; border-radius: 999px; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; border: ${group === k ? '0' : '1px solid var(--border)'}; background: ${group === k ? 'var(--cta-soft)' : 'transparent'}; color: ${group === k ? 'var(--accent-text)' : 'var(--muted)'}; opacity: ${k && !c ? 0.45 : 1}`}>${k ? html`<i aria-hidden="true" style=${`width: 8px; height: 8px; border-radius: 999px; background: ${GROUP_COLOR[k]}`}></i>` : null}${n} <span style="opacity: .7; font-variant-numeric: tabular-nums">${fmtN(c)}</span></button>`)}
    </div>
    ${!rows.length ? html`<${Empty} title=${d.coverage.tagged ? 'No entities here' : 'Nothing tagged yet'} body=${d.coverage.tagged ? 'Try another group, or size by messages.' : 'Entities appear as posts are tagged.'} />`
    : view === 'treemap' ? html`<div ref=${box} style=${`position: relative; width: 100%; height: ${narrow ? 420 : 460}px; opacity: ${e.loading ? 0.6 : 1}`}>
        ${tiles.map((t) => {
          // Fit the label to the tile: font size, lines of name and whether the figure fits, from the tile's rough size in px.
          const x = t.item, hpx = (t.h / 100) * (narrow ? 420 : 460) - 4, wpx = (t.w / 100) * (boxW || (narrow ? 300 : 1080)) - 4;
          const big = hpx > 80 && wpx > 150, mid = hpx > 34 && wpx > 60, pad = mid ? 8 : 3;
          // Shrink the type (down to 9px) when the longest word would not fit the tile's width, so words are not split.
          const longest = Math.max(...String(x.name).split(/\s+/).map((w) => [...w].length)), want = big ? 15 : mid ? 12 : 10;
          const fit = (px) => Math.floor((wpx - px * 2) / (longest * 0.68));
          const padX = mid && fit(10) >= 11 ? 10 : 5, fs = Math.max(9, Math.min(want, fit(padX)));
          const fig = mid && hpx >= pad * 2 + fs * 1.2 + 15, lines = Math.max(1, Math.floor((hpx - pad * 2 - (fig ? 15 : 0)) / (fs * 1.2)));
          return html`<div title=${`${x.name} · ${names[x.group]} · ${fmtN(x.messages)} mentions · ${fmtN(x.engagement)} engagement · net sentiment ${signed(x.net)}`}
          style=${`position: absolute; left: ${t.x}%; top: ${t.y}%; width: ${t.w}%; height: ${t.h}%; padding: 2px; box-sizing: border-box`}>
          <div style=${`width: 100%; height: 100%; box-sizing: border-box; border-radius: 10px; padding: ${pad}px ${padX}px; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; background: ${show === 'sentiment' ? sentColor(x.net) : `color-mix(in srgb, ${GROUP_COLOR[x.group]} 55%, var(--surface2))`}; color: var(--text)`}>
            <span style=${`font-weight: 700; font-size: ${fs}px; line-height: 1.2; flex: none; overflow: hidden; display: -webkit-box; -webkit-line-clamp: ${Math.min(lines, 3)}; -webkit-box-orient: vertical; overflow-wrap: anywhere`}>${x.name}</span>
            ${fig ? html`<span style="font-size: 11px; font-variant-numeric: tabular-nums; opacity: .9">${show === 'sentiment' ? `net ${signed(x.net)} · ` : ''}${size === 'engagement' ? fmtCompact(x.engagement) : fmtN(x.messages)}</span>` : null}
          </div></div>`; })}
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--muted)">
        ${show === 'sentiment' ? html`<span style="display: inline-flex; align-items: center; gap: 6px"><i style="width: 10px; height: 10px; border-radius: 3px; background: var(--pos)"></i>net positive</span><span style="display: inline-flex; align-items: center; gap: 6px"><i style="width: 10px; height: 10px; border-radius: 3px; background: var(--neu)"></i>mixed</span><span style="display: inline-flex; align-items: center; gap: 6px"><i style="width: 10px; height: 10px; border-radius: 3px; background: var(--neg)"></i>net negative</span>`
          : Object.entries(names).filter(([k]) => tiles.some((t) => t.item.group === k)).map(([k, n]) => html`<span style="display: inline-flex; align-items: center; gap: 6px"><i style=${`width: 10px; height: 10px; border-radius: 3px; background: ${GROUP_COLOR[k]}`}></i>${n}</span>`)}
        <span>Tile size: ${size === 'engagement' ? 'engagement on the posts naming it' : 'posts naming it'}. Top ${tiles.length} shown.</span>
      </div>`
    : html`<div style="overflow-x: auto"><table class="rtable" style="width: 100%; min-width: 720px; border-collapse: collapse; font-size: 13px">
        <thead><tr style="color: var(--label); font-size: 12px"><th scope="col" style=${`${th}; text-align: left`}>Entity</th><th scope="col" style=${`${th}; text-align: left`}>Group</th><th scope="col" style=${th}>Messages</th><th scope="col" style=${th}>Engagement</th>${show === 'sentiment' ? html`<th scope="col" style=${th}>Positive</th><th scope="col" style=${th}>Neutral</th><th scope="col" style=${th}>Negative</th><th scope="col" style=${th}>Net</th>` : null}</tr></thead>
        <tbody>${rows.slice().sort((a, b) => val(b) - val(a)).map((x) => html`<tr style="border-top: 1px solid var(--border)">
          <td style="padding: 9px 10px; font-weight: 700; overflow-wrap: anywhere">${x.name}</td>
          <td style="padding: 9px 10px"><span style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted)"><i aria-hidden="true" style=${`width: 8px; height: 8px; border-radius: 999px; background: ${GROUP_COLOR[x.group]}`}></i>${names[x.group]}</span></td>
          <td style=${`${td}; font-weight: ${size === 'messages' ? 700 : 400}`}>${fmtN(x.messages)}</td><td style=${`${td}; font-weight: ${size === 'engagement' ? 700 : 400}`}>${fmtN(x.engagement)}</td>
          ${show === 'sentiment' ? html`<td style=${`${td}; color: var(--pos-text)`}>${fmtN(x.positive)}</td><td style=${td}>${fmtN(x.neutral)}</td><td style=${`${td}; color: var(--neg-text)`}>${fmtN(x.negative)}</td><td style=${`${td}; font-weight: 700; color: ${x.net >= 0 ? 'var(--pos-text)' : 'var(--neg-text)'}`}>${signed(x.net)}</td>` : null}
        </tr>`)}</tbody></table></div>`}
    <p style="margin: 0; font-size: 11px; color: var(--label)">A post counts once for each entity it names. Sentiment is the post's sentiment, not a judgement about the entity itself. Net = (positive − negative) ÷ messages × 100.</p>
  </section>

  <section class="glass" aria-label="Objects in images" style=${CARD}>
    <div><h2 style=${H2}>Objects in images</h2><p style="margin: 3px 0 0; font-size: 13px; color: var(--muted)">What AI sees in the pictures attached to posts; bigger words appear in more images</p></div>
    ${o.error ? html`<${ErrorBox} error=${o.error} onRetry=${o.reload} />` : !o.data ? html`<${Loading} />` : html`
      <${Coverage} c=${{ tagged: o.data.coverage.tagged, total: o.data.coverage.withImage }} tagging=${o.data.tagging} range=${r} what="images" />
      ${!o.data.rows.length ? html`<${Empty} title=${o.data.coverage.withImage ? 'No objects yet' : 'No images in these posts'} body=${o.data.coverage.withImage ? 'Words appear as images are analysed.' : 'Only posts with a picture can be analysed.'} />`
      : (() => { const top = o.data.rows[0].images, lo = o.data.rows[o.data.rows.length - 1].images; const sz = (n) => 13 + Math.round(((Math.sqrt(n) - Math.sqrt(lo)) / (Math.sqrt(top) - Math.sqrt(lo) || 1)) * (narrow ? 20 : 30)); return html`
        <${WordCloud} height=${narrow ? 300 : 360} max=${narrow ? 40 : 56} label=${`Word cloud of objects seen in images. Most common: ${o.data.rows.slice(0, 6).map((w) => `${w.label} in ${w.images}`).join(', ')}`}
          words=${o.data.rows.slice(0, narrow ? 45 : 80).map((w) => ({ text: w.label, value: w.images, title: `${w.label}: in ${fmtN(w.images)} ${w.images === 1 ? 'image' : 'images'}` }))}
          fallback=${html`
        <div role="list" aria-label="Objects by number of images" style="display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 6px 16px; padding: 8px 0; line-height: 1.15">
          ${o.data.rows.slice(0, narrow ? 40 : 70).map((w, i) => html`<span role="listitem" title=${`${w.label}: in ${fmtN(w.images)} ${w.images === 1 ? 'image' : 'images'}`} style=${`font-family: var(--font-d); font-weight: 700; font-size: ${sz(w.images)}px; color: ${i < 5 ? 'var(--accent-text)' : i < 20 ? 'var(--text)' : 'var(--muted)'}`}>${w.label}</span>`)}
        </div>`} />
        <p style="margin: 0; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums">Most common: ${o.data.rows.slice(0, 6).map((w) => `${w.label} (${fmtN(w.images)})`).join(' · ')}</p>`; })()}`}
  </section>`;
}
