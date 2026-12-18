// Custom dashboards: a builder (describe it, or let the agent interview you about objective and background)
// with a live preview on real data, and the saved dashboard view with an edit mode.
import { html, useApp, useData, api, qs, fmtN, fmtCompact, pct, useState, useEffect, useRef, useOutside, CHANNELS, CHANNEL_COLOR, SENT_TONE, safeUrl, useNarrow, summaryText } from '../lib.mjs';
import { Loading, ErrorBox, Avatar, CampTag, DataNote, PostTime, LangTag } from '../components.mjs';
import { DashTabs } from '../header.mjs';
import { createThrottle, runThrottled } from '../pool.mjs';

const H1 = 'margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15';
const CARD = 'border-radius: 20px; padding: 18px; min-width: 0; display: flex; flex-direction: column; gap: 12px';
const RANGES = [['today', 'Today'], ['7d', 'Last 7D'], ['30d', 'Last 30D'], ['60d', 'Last 60D'], ['90d', 'Last 90D']];
const SERIES = ['var(--cta)', '#7584FF', '#F0A63A', '#E46DB5', '#3FC1C9', '#B08CFF'];
const SCOPE_TEXT = { all: 'All campaigns', own: 'Your brand', competitors: 'Competitors', brands: 'Your brand + competitors' };
const EXAMPLES = [
  'Compare our brand with competitors this week: share of voice, sentiment and who drives the conversation',
  'Crisis watch: negative mentions of our brand, where they come from and when they peak',
  'Track how people talk about price, charging and battery for us and competitors over 30 days',
];

const sentColor = { positive: 'var(--pos)', neutral: 'var(--neu)', negative: 'var(--neg)' };
const dayLabel = (k, unit) => (unit === 'hour' ? `${String(k).padStart(2, '0')}:00` : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${k}T00:00:00Z`)));

function Seg({ s, h = 8 }) {
  const parts = [['positive', s.positive], ['neutral', s.neutral], ['negative', s.negative]].filter(([, n]) => n);
  return html`<div role="img" aria-label=${`${s.positive} positive, ${s.neutral} neutral, ${s.negative} negative`} style=${`display: flex; gap: 2px; height: ${h}px; border-radius: 999px; overflow: hidden; background: var(--track)`}>
    ${parts.map(([k, n]) => html`<span style=${`flex: ${n} 0 0; background: ${sentColor[k]}`}></span>`)}</div>`;
}

// ---- widget renderers
function Kpis({ d }) {
  const s = d.sentiment, n = d.mentions;
  const tile = (label, value, sub, tone) => html`<div style="padding: 12px 14px; border-radius: 14px; background: var(--surface2); border: 1px solid var(--border); min-width: 0"><div style="font-size: 12px; color: var(--muted)">${label}</div><div style=${`font-family: var(--font-d); font-weight: 700; font-size: 24px; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; ${tone ? `color: ${tone}` : ''}`}>${value}</div>${sub ? html`<div style="font-size: 11px; color: var(--label)">${sub}</div>` : null}</div>`;
  return html`<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px">
    ${tile('Mentions', fmtN(n), `${fmtN(d.authors)} authors`)}
    ${tile('Positive', fmtN(s.positive), pct(s.positive, n), 'var(--pos-text)')}
    ${tile('Negative', fmtN(s.negative), pct(s.negative, n), 'var(--neg-text)')}
    ${tile('Net sentiment', n ? `${(((s.positive - s.negative) / n) * 100).toFixed(1)}` : '–', '(positive − negative) ÷ mentions × 100')}
    ${tile('Engagement', fmtCompact(d.engagement), `${fmtN(d.social)} social posts`)}
  </div>`;
}
function ShareOfVoice({ d }) {
  if (!d.rows.length) return html`<p class="muted small">No mentions for these campaigns in this period.</p>`;
  return html`<div style="display: flex; flex-direction: column; gap: 10px">${d.rows.map((r) => html`<div>
    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 5px"><${CampTag} c=${r} /><span style="margin-left: auto; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums">${(r.share * 100).toFixed(1)}%</span><span style="width: 56px; text-align: right; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums">${fmtN(r.count)}</span></div>
    <div style="height: 8px; border-radius: 999px; background: var(--track); overflow: hidden"><span style=${`display: block; height: 100%; width: ${(r.share * 100).toFixed(2)}%; background: ${r.role === 'own' ? 'var(--cta)' : r.role === 'competitor' ? '#7584FF' : 'var(--neu)'}`}></span></div></div>`)}
    <p style="margin: 0; font-size: 11px; color: var(--label)">Share of ${fmtN(d.sum)} campaign matches; a mention that matches two campaigns counts for both.</p></div>`;
}
function SentimentByCampaign({ d }) {
  if (!d.rows.length) return html`<p class="muted small">No mentions for these campaigns in this period.</p>`;
  return html`<div style="display: flex; flex-direction: column; gap: 12px">${d.rows.map((r) => html`<div>
    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 5px; font-size: 12px; font-variant-numeric: tabular-nums"><${CampTag} c=${r} /><span style="margin-left: auto; color: var(--pos-text); font-weight: 600">${fmtN(r.positive)}</span><span style="color: var(--neu-text)">${fmtN(r.neutral)}</span><span style="color: var(--neg-text); font-weight: 600">${fmtN(r.negative)}</span><span title="Net sentiment: (positive − negative) ÷ mentions × 100" style=${`width: 48px; text-align: right; font-weight: 700; color: ${r.net >= 0 ? 'var(--pos-text)' : 'var(--neg-text)'}`}>${r.net >= 0 ? '+' : ''}${r.net.toFixed(1)}</span></div>
    <${Seg} s=${r} /></div>`)}
    <p style="margin: 0; font-size: 11px; color: var(--label)">Positive · neutral · negative, then net sentiment.</p></div>`;
}
// Hover summaries for points on a trend line (peaks, dips, sentiment highs and lows): one paragraph on the key
// topics and the authors behind them. A paragraph built from the data shows at once; the AI paragraph is written
// on first hover, saved on the server, and replaces it. Results are kept for this page session too.
const POINT_CACHE = new Map();
const POINT_FLIGHT = new Map(); // requests on their way: a hover joins a background request instead of repeating it
function fetchPoint(req) {
  const k = JSON.stringify(req);
  const hit = POINT_CACHE.get(k);
  if (hit) return Promise.resolve(hit);
  if (!POINT_FLIGHT.has(k)) {
    POINT_FLIGHT.set(k, api('/api/ai/peak', { method: 'POST', body: req })
      .then((r) => { const v = { loading: false, text: r.text, error: null }; POINT_CACHE.set(k, v); return v; })
      .finally(() => POINT_FLIGHT.delete(k)));
  }
  return POINT_FLIGHT.get(k);
}
function usePointSummary(req) {
  const k = req ? JSON.stringify(req) : '';
  const [st, set] = useState(() => (req && POINT_CACHE.get(k)) || { loading: Boolean(req), text: null, error: null });
  useEffect(() => {
    if (!req) { set({ loading: false, text: null, error: null }); return undefined; }
    const hit = POINT_CACHE.get(k);
    if (hit) { set(hit); return undefined; }
    let live = true;
    set({ loading: true, text: null, error: null });
    fetchPoint(req).then((v) => { if (live) set(v); }).catch((e) => { if (live) set({ loading: false, text: null, error: e }); });
    return () => { live = false; };
  }, [k]);
  return st;
}
// Pre-writing. Once a chart has drawn, the AI paragraphs for its marked points are asked for in the background,
// three at a time, so a hover shows the paragraph at once. A saved paragraph comes back free; a new one is a
// short call on the fast model. To leave room in the AI rate limit for what the user asks for, at most
// PRE_PER_CHART points of a chart and PRE_PER_MINUTE requests a minute are pre-written; the rest are written on
// hover as before. It waits while the tab is hidden, pauses a minute when the service is rate limiting, and
// stops for the page when the AI allowance is used up or the AI key is missing.
const PREWRITE = { width: 3, perChart: 6, perMinute: 10, delayMs: 1500 };
const preThrottle = createThrottle({ perMinute: PREWRITE.perMinute }); // one limit for every chart on the page
export function usePrewritePoints(reqs, on) {
  const sig = on && reqs.length ? reqs.map((r) => JSON.stringify(r)).join('\n') : '';
  useEffect(() => {
    if (!sig) return undefined;
    const q = runThrottled(reqs.slice(0, PREWRITE.perChart).filter((r) => !POINT_CACHE.has(JSON.stringify(r))), {
      width: PREWRITE.width, throttle: preThrottle, visible: () => document.visibilityState === 'visible',
      // "Slow down": pause a minute and try this point once more. Allowance used up or AI unavailable: stop for this page.
      job: async (req) => {
        try { await fetchPoint(req); } catch (e) { if (e.status === 429) { preThrottle.pause(60_000); return 'retry'; } if (e.status === 402 || e.status === 503) preThrottle.pause(Infinity); }
        return null;
      },
    });
    const t = setTimeout(q.wake, PREWRITE.delayMs);
    const onShow = () => { if (document.visibilityState === 'visible') q.wake(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onShow); q.stop(); };
  }, [sig]);
}
const joinNames = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function PointBox({ head, tone, stat, fallback, req, left, top, aiOn }) {
  const ai = usePointSummary(aiOn ? req : null);
  const flip = left > 62;
  return html`<div role="tooltip" style=${`position: absolute; ${flip ? `right: ${100 - left}%` : `left: ${left}%`}; top: ${top}%; transform: translate(${flip ? '-10px' : '10px'}, ${top > 50 ? 'calc(-100% - 6px)' : '6px'}); z-index: 5; width: 300px; max-width: 80vw; padding: 11px 13px; border-radius: 14px; border: 1px solid var(--border); background: var(--pop); box-shadow: var(--glass-shadow); font-size: 12px; line-height: 1.5; pointer-events: none`}>
    <div style="display: flex; align-items: center; gap: 6px; font-weight: 700"><span style=${`color: ${tone}`}>${head}</span></div>
    <div style="margin-top: 2px; color: var(--muted); font-variant-numeric: tabular-nums">${stat}</div>
    <p style="margin: 7px 0 0; font-size: 13px; line-height: 1.55; color: var(--text)">${summaryText(ai.text || fallback)}</p>
    <div style="margin-top: 6px; display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--label)">
      ${ai.loading ? html`<span class="spinner" style="width: 11px; height: 11px; border-width: 1.5px"></span>Writing the summary…` : ai.text ? 'AI summary of the posts at this point' : ai.error ? `Summary from the data (${ai.error.message})` : 'Summary from the data'}
    </div>
  </div>`;
}

// Peak or dip in mention volume.
export function EventBox({ e, d, left, top, req, aiOn = true }) {
  const up = e.kind === 'peak';
  const series = d.series.length > 1 ? ` · ${e.label}` : '';
  const s = e.sentiment, tot = s ? s.positive + s.neutral + s.negative + s.unscored : 0;
  const voices = (e.topSources || []).map((x) => `${x.author} (${x.count})`);
  const fallback = `${up ? 'Volume rose' : 'Volume fell'} to ${fmtN(e.value)} mentions${e.topChannel ? `, mostly ${e.topChannel.name} (${fmtN(e.topChannel.count)})` : ''}${voices.length ? `, led by ${joinNames(voices)}` : ''}.${tot ? ` ${pct(s.positive, tot)} positive, ${pct(s.negative, tot)} negative.` : ''}${e.topPost?.text ? ` The most engaging post, by ${e.topPost.author}: “${e.topPost.text.slice(0, 110)}${e.topPost.text.length > 110 ? '…' : ''}”` : ''}`;
  return html`<${PointBox} aiOn=${aiOn} req=${req} left=${left} top=${top} tone=${up ? 'var(--pos-text)' : 'var(--neg-text)'}
    head=${`${up ? (e.drivers ? `▲ ${e.label} spike` : '▲ Peak') : (e.drivers ? `▼ ${e.label} drop` : '▼ Dip')} · ${dayLabel(e.key, d.unit)}${e.drivers ? '' : series}`}
    stat=${`${fmtN(e.value)} mentions · ${e.deltaPct > 0 ? '+' : ''}${e.deltaPct}% vs ${fmtN(e.mean)} per ${d.unit} on average`}
    fallback=${fallback} />`;
}

// Sentiment high or low, focused on what drove the tone.
export function DriverBox({ e, unit, left, top, req, aiOn = true }) {
  const pos = e.kind === 'positive';
  const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
  const camps = e.campaigns.map((c) => `${c.name} (${fmtN(c.count)})`);
  const voices = e.topSources.map((x) => `${x.author} (${x.count})`);
  const fallback = `${fmtN(e.focusCount)} ${pos ? 'positive' : 'negative'} mentions set the tone${camps.length ? `, mostly about ${joinNames(camps)}` : ''}${e.topChannel ? ` on ${e.topChannel.name}` : ''}${voices.length ? `, from ${joinNames(voices)}` : ''}.${e.terms.length ? ` Recurring words: ${e.terms.map((t) => t.term).join(', ')}.` : ''}${e.topPosts[0] ? ` Top post, by ${e.topPosts[0].author}: “${e.topPosts[0].text.slice(0, 100)}${e.topPosts[0].text.length > 100 ? '…' : ''}”` : ''}`;
  return html`<${PointBox} aiOn=${aiOn} req=${req} left=${left} top=${top} tone=${pos ? 'var(--pos-text)' : 'var(--neg-text)'}
    head=${`${pos ? '▲ Positive high' : '▼ Negative low'} · ${dayLabel(e.key, unit)}`}
    stat=${`Net ${signed(e.net)} vs ${signed(e.overall)} for the period · ${fmtN(e.focusCount)} ${pos ? 'positive' : 'negative'} of ${fmtN(e.total)}`}
    fallback=${fallback} />`;
}

// Open My Data on the posts behind a figure in a widget: the dashboard's period, the widget's campaigns and
// channels, plus what was clicked (a day or hour, one series of a split chart, or a tracked term). My Data's
// period and campaign filter are set to match, so the count there equals the figure clicked.
function useOpenPosts(range, params) {
  const { campaigns, setRange, setCampaignIds, navigate } = useApp();
  return ({ at, series, q, scope } = {}) => {
    const role = (r) => campaigns.filter((c) => (r === 'brands' ? c.role : c.role === r)).map((c) => c.id);
    let ids = params?.campaignIds?.length ? params.campaignIds : params?.scope === 'own' ? role('own') : params?.scope === 'competitors' ? role('competitor') : params?.scope === 'brands' ? role('brands') : [];
    let channel, sentiment;
    if (/^c\d+$/.test(series || '')) ids = [Number(series.slice(1))];
    else if (/^ch\d+$/.test(series || '')) channel = Number(series.slice(2));
    else if (['positive', 'neutral', 'negative'].includes(series)) sentiment = series;
    setRange(range); setCampaignIds(ids);
    navigate(`/my-data?${qs({ at: at === undefined ? undefined : String(at), sentiment, channel, channels: channel ? undefined : params?.channels, q, scope })}`);
  };
}

function Trend({ d, full, range, params, ready }) {
  const { tz, lang, campaignIds, status } = useApp();
  const [hover, setHover] = useState(null);
  const reqOf = (e) => ({ range, campaigns: campaignIds, lang, key: e.key, kind: e.kind, params, series: e.series });
  usePrewritePoints((d.events || []).filter((e) => !e.filling).map(reqOf), Boolean(ready && status?.openrouter?.configured && status.openrouter.prewrite !== false));
  // Click a marked point to open its posts; on a touch screen the first tap shows the summary box.
  const openPosts = useOpenPosts(range, params);
  const touch = useRef(false);
  // Drawing width follows the card's real width so axis text stays at a normal size (phones get a narrow one).
  const narrow = useNarrow();
  const W = narrow ? 420 : full ? 1280 : 680, H = narrow ? 260 : full ? 300 : 230, pad = { l: 40, r: 12, t: 10, b: 26 };
  const n = d.keys.length;
  const max = Math.max(1, ...d.series.flatMap((s) => s.values));
  const x = (i) => pad.l + (n <= 1 ? 0 : (i * (W - pad.l - pad.r)) / (n - 1));
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const every = Math.ceil(n / (narrow ? 4 : 8));
  const color = (s, i) => (s.sentiment ? sentColor[s.sentiment] : s.channelId ? CHANNEL_COLOR[s.channelId] : s.role === 'own' ? 'var(--cta)' : SERIES[(i % (SERIES.length - 1)) + 1]);
  const single = d.series.length === 1;
  const events = d.events || [];
  const sIdx = (key) => Math.max(0, d.series.findIndex((x) => x.key === key));
  const ev = hover === null ? null : events[hover];
  return html`<figure style="margin: 0; position: relative" onMouseLeave=${() => setHover(null)}>
    <div style="position: relative">
    <svg viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`Trend: ${d.series.map((s) => `${s.label} ${s.values.reduce((a, b) => a + b, 0)}`).join(', ')}`} style="width: 100%; height: auto">
      ${[0, Math.ceil(max / 2), max].map((v) => html`<g><line x1=${pad.l} x2=${W - pad.r} y1=${y(v)} y2=${y(v)} stroke="var(--border)" /><text x=${pad.l - 6} y=${y(v) + 4} text-anchor="end" font-size="11" fill="var(--label)">${fmtCompact(v)}</text></g>`)}
      ${single ? d.series[0].values.map((v, i) => { const bw = Math.max(2, Math.min(24, ((W - pad.l - pad.r) / n) * 0.7)); return html`<rect x=${x(i) - bw / 2} y=${y(v)} width=${bw} height=${Math.max(0, y(0) - y(v))} rx="2" fill="var(--cta)"><title>${dayLabel(d.keys[i], d.unit)} · ${v}</title></rect>`; })
        : d.series.map((s, si) => html`<polyline fill="none" stroke=${color(s, si)} stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points=${s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}><title>${s.label}</title></polyline>`)}
      ${events.map((e, k) => { const cx = x(e.index), cy = y(e.value), up = e.kind === 'peak', c = color(d.series[sIdx(e.series)], sIdx(e.series)); const ty = up ? cy - 12 : cy + 12;
        return html`<g tabindex="0" role="button" aria-label=${`${up ? 'Peak' : 'Dip'}: ${dayLabel(e.key, d.unit)}, ${e.value} mentions${d.series.length > 1 ? `, ${e.label}` : ''}. Open these posts`} style="cursor: pointer; outline: none" onPointerDown=${(evt) => { touch.current = evt.pointerType === 'touch'; }} onMouseEnter=${() => setHover(k)} onFocus=${() => setHover(k)} onBlur=${() => setHover(null)} onKeyDown=${(evt) => { if (evt.key === 'Enter' || evt.key === ' ') { evt.preventDefault(); openPosts({ at: e.key, series: e.series }); } }} onClick=${() => { if (touch.current && hover !== k) setHover(k); else openPosts({ at: e.key, series: e.series }); }}>
          <circle cx=${cx} cy=${cy} r="14" fill="transparent" />
          <circle cx=${cx} cy=${cy} r=${hover === k ? 6.5 : 5} fill="var(--pop)" stroke=${c} stroke-width="2.5" />
          <path d=${up ? `M${cx - 5} ${ty + 3} L${cx} ${ty - 4} L${cx + 5} ${ty + 3} Z` : `M${cx - 5} ${ty - 3} L${cx} ${ty + 4} L${cx + 5} ${ty - 3} Z`} fill=${up ? 'var(--pos)' : 'var(--neg)'} />
        </g>`; })}
      ${d.keys.map((k, i) => (i % every === 0 || i === n - 1 ? html`<text x=${x(i)} y=${H - 8} text-anchor=${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} font-size="11" fill="var(--label)">${dayLabel(k, d.unit)}</text>` : null))}
    </svg>
    ${ev ? html`<${EventBox} e=${ev} d=${d} aiOn=${status?.openrouter?.configured} req=${reqOf(ev)} left=${(x(ev.index) / W) * 100} top=${(y(ev.value) / H) * 100} />` : null}
    </div>
    <figcaption style="display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--muted)">
      ${single ? html`<span>${d.unit === 'hour' ? `Mentions per hour (${tz})` : `Mentions per day (${tz})`}</span>` : d.series.map((s, si) => html`<span style="display: inline-flex; align-items: center; gap: 6px"><i style=${`width: 10px; height: 3px; border-radius: 2px; background: ${color(s, si)}`}></i>${s.label} <b style="color: var(--text)">${fmtN(s.values.reduce((a, b) => a + b, 0))}</b></span>`)}
      ${d.untimed ? html`<span>${fmtN(d.untimed)} without a time left out</span>` : null}
      ${events.length ? html`<span><span style="color: var(--pos)">▲</span> peaks and <span style="color: var(--neg)">▼</span> dips: hover for a summary, click to open the posts</span>` : null}
    </figcaption>
  </figure>`;
}
function ChannelMix({ d }) {
  if (!d.rows.length) return html`<p class="muted small">No mentions on these channels in this period.</p>`;
  const top = Math.max(...d.rows.map((r) => r.count));
  return html`<div style="display: flex; flex-direction: column; gap: 8px">${d.rows.map((r) => html`<div style="display: grid; grid-template-columns: 110px 1fr 90px; align-items: center; gap: 10px; font-size: 13px">
    <span style="font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${r.name}</span>
    <span style="height: 8px; border-radius: 999px; background: var(--track); overflow: hidden"><span style=${`display: block; height: 100%; width: ${(r.count / top) * 100}%; background: ${CHANNEL_COLOR[r.id]}`}></span></span>
    <span style="text-align: right; font-variant-numeric: tabular-nums"><b>${fmtN(r.count)}</b> <span style="color: var(--label); font-size: 12px">${pct(r.count, d.sum)}</span></span></div>`)}</div>`;
}
function PeakHours({ d }) {
  const { tz } = useApp();
  const max = Math.max(1, ...d.hours);
  const peak = d.hours.indexOf(Math.max(...d.hours));
  return html`<div>
    <div role="img" aria-label=${d.hours.map((v, h) => `${h}:00 ${v}`).join(', ')} style="display: grid; grid-template-columns: repeat(24, 1fr); align-items: end; gap: 3px; height: 120px">
      ${d.hours.map((v, h) => html`<span title=${`${String(h).padStart(2, '0')}:00 · ${v}`} style=${`height: ${Math.max(2, (v / max) * 100)}%; border-radius: 3px; background: ${h === peak && v ? 'var(--cta)' : 'color-mix(in srgb, var(--cta) 35%, transparent)'}`}></span>`)}
    </div>
    <div style="display: flex; justify-content: space-between; font-size: 11px; color: var(--label); margin-top: 6px"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>23:00</span></div>
    <p style="margin: 6px 0 0; font-size: 12px; color: var(--muted)">${d.timed ? `Busiest: ${String(peak).padStart(2, '0')}:00–${String(peak).padStart(2, '0')}:59 (${tz}) with ${fmtN(d.hours[peak])} mentions.` : 'No timed mentions.'}</p></div>`;
}
function TopSources({ d, sortBy }) {
  if (!d.rows.length) return html`<p class="muted small">No sources in this period.</p>`;
  return html`<div style="display: flex; flex-direction: column">${d.rows.map((r, i) => html`<div style="display: flex; align-items: center; gap: 10px; padding: 8px 0; border-top: ${i ? '1px solid var(--border)' : '0'}">
    <span style="width: 16px; font-size: 12px; color: var(--label); text-align: right">${i + 1}</span>
    <${Avatar} name=${r.author} channelId=${r.channelId} src=${r.avatar} size=${30} />
    <span style="flex: 1; min-width: 0"><span style="display: block; font-size: 13px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${r.author}</span><span style="font-size: 12px; color: var(--label)">${r.channel}${r.negative ? html` · <span style="color: var(--neg-text)">${r.negative} negative</span>` : ''}</span></span>
    <span style="text-align: right; font-variant-numeric: tabular-nums"><b style="font-size: 13px">${sortBy === 'reach' ? (r.reach ? fmtCompact(r.reach) : '–') : fmtN(r.mentions)}</b><span style="display: block; font-size: 11px; color: var(--label)">${sortBy === 'reach' ? `reach · ${fmtN(r.mentions)} ${r.mentions === 1 ? 'mention' : 'mentions'}` : `${r.mentions === 1 ? 'mention' : 'mentions'}${r.reach ? ` · ${fmtCompact(r.reach)} reach` : ''}`}</span></span></div>`)}</div>`;
}
function TopPosts({ d, sortBy }) {
  const { tz, campaigns } = useApp();
  if (!d.rows.length) return html`<p class="muted small">No posts match in this period.</p>`;
  return html`<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 10px">${d.rows.map((m) => { const tone = SENT_TONE[m.sentiment] || SENT_TONE.null; const url = safeUrl(m.url); const c = campaigns.filter((x) => m.campaignIds.includes(x.id))[0]; return html`<article style="padding: 12px; border-radius: 14px; background: var(--surface2); border: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; min-width: 0">
    <div style="display: flex; align-items: center; gap: 8px"><${Avatar} name=${m.author} channelId=${m.channelId} src=${m.avatar} size=${26} /><span style="flex: 1; min-width: 0"><span style="display: block; font-size: 12px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${m.author}</span><span style="display: flex; align-items: center; gap: 5px; font-size: 11px; color: var(--label)"><span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${m.channel} · <${PostTime} at=${m.publishedAt} tz=${tz} /></span><${LangTag} m=${m} /></span></span><span style=${`padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: ${tone[0]}; color: ${tone[1]}`}>${m.sentiment || '–'}</span></div>
    <p style="margin: 0; font-size: 13px; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden">${m.title ? html`<b>${m.title}</b> ` : null}${m.text}</p>
    <div style="display: flex; align-items: center; gap: 8px; margin-top: auto; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums">${c ? html`<${CampTag} c=${c} />` : null}<span style="margin-left: auto"><b style="color: var(--text)">${sortBy === 'reach' ? fmtCompact(m.reach) : fmtN(m.engagement)}</b> ${sortBy === 'reach' ? 'reach' : 'engagement'}</span>${url ? html`<a href=${url} target="_blank" rel="noopener noreferrer" style="color: var(--accent-text); font-weight: 600">Open</a>` : null}</div>
  </article>`; })}</div>`;
}
function TopicTracker({ d, range, params }) {
  const openPosts = useOpenPosts(range, params);
  const top = Math.max(1, ...d.rows.map((r) => r.count));
  return html`<div style="display: flex; flex-direction: column; gap: 12px">${d.rows.map((r) => html`<div>
    <div style="display: flex; align-items: baseline; gap: 8px; margin-bottom: 5px; font-size: 13px"><button type="button" title="Open the posts with this term in My Data" onClick=${() => openPosts({ q: `"${r.term}"`, scope: 'mentions' })} style="padding: 0; border: 0; background: none; color: var(--text); font: inherit; font-weight: 700; text-decoration: underline; text-decoration-color: var(--border); text-underline-offset: 3px; cursor: pointer">“${r.term}”</button><span style="margin-left: auto; font-variant-numeric: tabular-nums"><b>${fmtN(r.count)}</b> <span style="font-size: 12px; color: var(--label)">mentions · ${fmtN(r.negative)} negative</span></span></div>
    <div style=${`width: ${Math.max(4, (r.count / top) * 100)}%`}><${Seg} s=${r} /></div></div>`)}
    <p style="margin: 0; font-size: 11px; color: var(--label)">Counts mentions whose title or text contains the term. Click a term to open its posts.</p></div>`;
}

const RENDER = { kpis: Kpis, share_of_voice: ShareOfVoice, sentiment_by_campaign: SentimentByCampaign, trend: Trend, channel_mix: ChannelMix, peak_hours: PeakHours, top_sources: TopSources, top_posts: TopPosts, topic_tracker: TopicTracker };

function scopeLabel(p, campaigns) {
  if (p.campaignIds?.length) return campaigns.filter((c) => p.campaignIds.includes(c.id)).map((c) => c.name).join(', ');
  return SCOPE_TEXT[p.scope] || SCOPE_TEXT.all;
}

function WidgetCard({ w, range, editing, onRemove, onMove, first, last, ready }) {
  const { campaigns } = useApp();
  const R = RENDER[w.type];
  const btn = 'width: 30px; height: 30px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--muted); display: inline-flex; align-items: center; justify-content: center; padding: 0';
  return html`<section class="glass" aria-label=${w.title} style=${`${CARD}; grid-column: ${w.width === 'full' ? '1 / -1' : 'auto'}`}>
    <div style="display: flex; align-items: flex-start; gap: 10px">
      <div style="flex: 1; min-width: 0">
        <h3 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">${w.title}</h3>
        <div style="margin-top: 2px; font-size: 12px; color: var(--label)">${scopeLabel(w.params, campaigns)}${w.params.channels?.length ? ` · ${w.params.channels.map((c) => CHANNELS[c]).join(', ')}` : ''} · ${fmtN(w.total)} ${w.total === 1 ? 'mention' : 'mentions'}</div>
      </div>
      ${editing ? html`<div style="display: flex; gap: 4px">
        <button type="button" aria-label="Move up" title="Move up" disabled=${first} onClick=${() => onMove(-1)} style=${btn}>↑</button>
        <button type="button" aria-label="Move down" title="Move down" disabled=${last} onClick=${() => onMove(1)} style=${btn}>↓</button>
        <button type="button" aria-label=${`Remove ${w.title}`} title="Remove" onClick=${onRemove} style=${btn}>✕</button></div>` : null}
    </div>
    ${w.why ? html`<p style="margin: -4px 0 0; font-size: 12px; line-height: 1.45; color: var(--muted)">${w.why}</p>` : null}
    ${R && w.data ? html`<${R} d=${w.data} sortBy=${w.params.sortBy} full=${w.width === 'full'} range=${range} params=${w.params} ready=${ready} />` : html`<p class="muted small">This widget has no data.</p>`}
  </section>`;
}

// Renders a spec's widgets with real data. In edit mode, widgets can be moved or removed.
function Board({ spec, range, editing, onSpec }) {
  const { campaignIds } = useApp();
  const [st, set] = useState({ loading: true, data: null, error: null });
  const key = JSON.stringify({ w: spec.widgets, range, campaignIds });
  const load = async () => {
    set((s) => ({ ...s, loading: true, error: null }));
    try { set({ loading: false, data: await api('/api/dashboard-data', { method: 'POST', body: { spec, range, campaigns: campaignIds } }), error: null }); }
    catch (e) { set({ loading: false, data: null, error: e }); }
  };
  useEffect(() => { load(); }, [key]);
  const ws = st.data?.widgets || [];
  const move = (i, dir) => { const w = spec.widgets.slice(); const [x] = w.splice(i, 1); w.splice(i + dir, 0, x); onSpec({ ...spec, widgets: w }); };
  const remove = (i) => onSpec({ ...spec, widgets: spec.widgets.filter((_, j) => j !== i) });
  if (st.error) return html`<${ErrorBox} error=${st.error} onRetry=${load} />`;
  if (!st.data) return html`<${Loading} label="Building the widgets from your data" />`;
  return html`<div style="display: flex; flex-direction: column; gap: 12px">
    ${st.data.meta && !st.data.meta.complete ? html`<${DataNote} meta=${st.data.meta} onPoll=${load} />` : null}
    <div class="dash-grid" style=${`opacity: ${st.loading ? 0.6 : 1}; transition: opacity 150ms`}>
      ${ws.map((w, i) => html`<${WidgetCard} key=${i} w=${w} range=${st.data.range} editing=${editing} ready=${!editing && !st.loading && st.data.meta?.complete !== false} first=${i === 0} last=${i === ws.length - 1} onMove=${(d) => move(i, d)} onRemove=${() => remove(i)} />`)}
    </div></div>`;
}

// "+ Add widget": pick a type and a scope; it goes to the end of the dashboard.
function AddWidget({ onAdd }) {
  const cat = useData('/api/dashboard-widgets');
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState('brands');
  const [terms, setTerms] = useState('');
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const add = (type) => {
    const params = { scope };
    if (type === 'topic_tracker') { params.terms = terms.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5); if (!params.terms.length) return; }
    if (type === 'trend') params.splitBy = scope === 'all' ? 'none' : 'campaign';
    const w = cat.data.widgets.find((x) => x.type === type);
    onAdd({ type, title: w.name, why: '', width: ['trend', 'top_posts'].includes(type) ? 'full' : 'half', params });
    setOpen(false); setTerms('');
  };
  return html`<div style="position: relative" ref=${ref}>
    <button type="button" class="btn" onClick=${() => setOpen(!open)} aria-expanded=${open}>+ Add widget</button>
    ${open && cat.data ? html`<div role="dialog" aria-label="Add widget" style="position: absolute; right: 0; top: calc(100% + 8px); z-index: 40; width: min(380px, calc(100vw - 28px)); padding: 12px; border-radius: 16px; border: 1px solid var(--border); background: var(--pop); box-shadow: var(--glass-shadow); display: flex; flex-direction: column; gap: 10px">
      <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Scope
        <select value=${scope} onChange=${(e) => setScope(e.currentTarget.value)} style="height: 34px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; padding: 0 8px">${Object.entries(cat.data.scopes).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></label>
      <div style="display: flex; flex-direction: column; gap: 2px; max-height: 320px; overflow-y: auto">${cat.data.widgets.map((w) => html`<button type="button" onClick=${() => add(w.type)} disabled=${w.type === 'topic_tracker' && !terms.trim()} style="text-align: left; padding: 8px 10px; border-radius: 10px; border: 0; background: transparent; color: var(--text)">
        <span style="display: block; font-size: 13px; font-weight: 700">${w.name}</span><span style="display: block; font-size: 12px; color: var(--muted); line-height: 1.4">${w.desc.replace(/params\.[\s\S]*$/, '').trim()}</span>
        ${w.type === 'topic_tracker' ? html`<input type="text" placeholder="Terms, comma-separated (e.g. harga, charging)" value=${terms} onClick=${(e) => e.stopPropagation()} onInput=${(e) => setTerms(e.currentTarget.value)} maxlength="200" style="margin-top: 6px; width: 100%; box-sizing: border-box; height: 32px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 12px; padding: 0 8px" />` : null}
      </button>`)}</div>
    </div>` : null}
  </div>`;
}

// The AI readout at the top of a dashboard: a headline and a short paragraph reading this dashboard's figures for
// what it is for. Written when the dashboard opens (and saved, so opening it again costs nothing). While widgets are
// being added or removed it does not rewrite itself on every change: it offers to update instead.
const SPARK = html`<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent-text)"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/></svg>`;
// A readout sentence with its key phrases linked to My Data, filtered to the posts behind them (search words and,
// when given, a sentiment; the period and campaigns follow the page). Each phrase is linked once, where it first appears.
export function linkedText(text, links = [], used = new Set()) {
  const t = summaryText(text || '');
  const hits = [];
  for (const l of links) {
    // Readouts saved before short words were refused: a short Latin word ("vs") would find nearly every post.
    const terms = (l.terms || []).filter((x) => x.replace(/\s/g, '').length >= 3 || /[^\p{Script=Latin}\p{N}\s.'-]/u.test(x));
    if (used.has(l.text) || !terms.length) continue;
    const at = t.indexOf(summaryText(l.text));
    if (at < 0 || hits.some((h) => at < h.end && at + l.text.length > h.at)) continue;
    used.add(l.text);
    hits.push({ at, end: at + summaryText(l.text).length, l: { ...l, terms } });
  }
  if (!hits.length) return t;
  hits.sort((a, b) => a.at - b.at);
  const out = [];
  let i = 0;
  for (const h of hits) {
    out.push(t.slice(i, h.at));
    const q = h.l.terms.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(' ');
    out.push(html`<a class="readout-link" href=${`/my-data?${qs({ q, ...(h.l.sentiment ? { sentiment: h.l.sentiment } : {}), sort: 'engagement' })}`} title=${`See the posts in My Data: ${h.l.terms.join(', ')}${h.l.sentiment ? ` (${h.l.sentiment})` : ''}`}>${t.slice(h.at, h.end)}</a>`);
    i = h.end;
  }
  out.push(t.slice(i));
  return out;
}

export function Readout({ page = 'custom', id = null, spec = null, range, auto = true, total = null }) {
  const { lang, campaignIds, status } = useApp();
  const aiOn = status?.openrouter?.configured;
  const [s, set] = useState({ loading: false, data: null, error: null });
  const widgets = spec ? JSON.stringify(spec.widgets.map((w) => [w.type, w.params])) : '';
  const first = useRef(widgets);
  const key = JSON.stringify({ page, id, widgets, range, campaignIds, lang });
  const run = (mode) => {
    set((x) => ({ loading: mode !== 'peek', data: mode === 'peek' ? x.data : null, error: null, stale: false }));
    api('/api/ai/readout', { method: 'POST', body: { page, id, spec: spec && { ...spec, range }, range, campaigns: campaignIds, lang, style: 'story', refresh: mode === 'refresh', peek: mode === 'peek' } })
      .then((data) => set(data.none ? (x) => ({ loading: false, data: x.data, error: null, stale: Boolean(x.data) || 'none' }) : { loading: false, data, error: null }))
      .catch((error) => set({ loading: false, data: null, error }));
  };
  useEffect(() => { if (aiOn) run(auto || widgets === first.current ? 'open' : 'peek'); }, [key, aiOn]);
  const regen = html`<button type="button" class="icon-btn" aria-label="Rewrite the AI readout" title="Rewrite the AI readout (uses AI credits)" onClick=${() => run('refresh')} style="margin-left: auto"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg></button>`;
  return html`<section class="glass readout" aria-label="AI readout" style="border-radius: 20px; padding: 16px 18px; background: var(--hero); display: flex; flex-direction: column; gap: 8px">
    <div style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted)">
      ${SPARK}
      ${s.data && !s.loading ? regen : null}
    </div>
    ${!aiOn ? html`<p style="margin: 0; font-size: 14px; color: var(--muted)">Add an AI key in Settings to get an AI readout of this dashboard.</p>`
      : s.loading ? html`<${Loading} label="Reading this dashboard…" />`
      : s.error ? html`<${ErrorBox} error=${s.error} onRetry=${() => run('open')} />`
      : s.data?.empty ? html`<p style="margin: 0; font-size: 14px; color: var(--muted)">No mentions in this period, so there is nothing to read out yet.</p>`
      : s.data ? html`
        ${s.stale ? html`<p style="margin: 0; font-size: 12px; color: var(--muted)">The widgets have changed since this was written. <button type="button" class="link-btn" onClick=${() => run('open')}>Update the readout</button></p>` : null}
        ${(() => { const used = new Set(), L = s.data.links || [];
          return html`
          ${s.data.headline ? html`<h2 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 20px; letter-spacing: -0.02em; line-height: 1.3">${linkedText(s.data.headline, L, used)}</h2>` : null}
          <p style="margin: 0; font-size: 14px; line-height: 1.6">${linkedText(s.data.story || s.data.summary, L, used)}</p>
          ${s.data.why ? html`<p style="margin: 0; font-size: 14px; line-height: 1.6"><b>Why it matters.</b> ${linkedText(s.data.why, L, used)}</p>` : null}
          ${s.data.watch?.length ? html`<div style="font-size: 14px; line-height: 1.6"><b>Worth watching</b><ul style="margin: 2px 0 0; padding-left: 18px">${s.data.watch.map((w) => html`<li>${linkedText(w, L, used)}</li>`)}</ul></div>` : null}`; })()}
        ${total != null && s.data.basis && total !== s.data.basis.total ? html`<p style="margin: 0; font-size: 12px; color: var(--muted)">Written from ${fmtN(s.data.basis.total)} mentions; the count is ${fmtN(total)} now. <button type="button" class="link-btn" onClick=${() => run('refresh')}>Rewrite</button></p>` : null}`
      : s.stale === 'none' ? html`<p style="margin: 0; font-size: 14px; color: var(--muted)">The readout is written from the widgets on this dashboard. <button type="button" class="link-btn" onClick=${() => run('open')}>Write the readout</button> (uses AI credits)</p>`
      : html`<${Loading} label="Reading this dashboard…" />`}
  </section>`;
}

function RangePills({ range, setRange }) {
  return html`<div role="group" aria-label="Period" class="glass" style="display: inline-flex; flex-wrap: wrap; padding: 4px; border-radius: 999px; gap: 2px">
    ${RANGES.map(([k, l]) => html`<button type="button" aria-pressed=${range === k} onClick=${() => setRange(k)} style=${`height: 32px; padding: 0 12px; border-radius: 999px; border: 0; font-size: 12px; font-weight: ${range === k ? 700 : 500}; background: ${range === k ? 'var(--pill-bg)' : 'transparent'}; color: ${range === k ? 'var(--pill-text)' : 'var(--muted)'}`}>${l}</button>`)}</div>`;
}

// ---- recommended templates (New dashboard, before anything is built)
// A small sample drawing of each widget type. It shows the kind of chart, not real figures.
const THUMB = { P: 'var(--cta)', Q: '#7584FF', O: '#F0A63A', C: '#3FC1C9', G: 'var(--pos)', N: 'var(--neu)', R: 'var(--neg)', T: 'var(--track)', L: 'var(--label)' };
function Thumb({ type, params = {} }) {
  const { P, Q, O, C, G, N, R, T, L } = THUMB;
  const hbars = (rows) => rows.map(([wd, c], i) => html`<rect x="8" y=${10 + i * 13} width=${wd} height="8" rx="4" fill=${c} />`);
  const stacked = (rows, x0 = 8) => rows.map(([a, b, c], i) => html`<g><rect x=${x0} y=${10 + i * 13} width=${a} height="8" rx="2" fill=${G} /><rect x=${x0 + a + 1.5} y=${10 + i * 13} width=${b} height="8" rx="2" fill=${N} /><rect x=${x0 + a + b + 3} y=${10 + i * 13} width=${c} height="8" rx="2" fill=${R} /></g>`);
  const line = (ys, c) => html`<polyline fill="none" stroke=${c} stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points=${ys.map((y, i) => `${8 + i * (80 / (ys.length - 1))},${y}`).join(' ')} />`;
  const vbars = (hs, hot) => hs.map((h, i) => html`<rect x=${8 + i * (80 / hs.length)} y=${48 - h} width=${80 / hs.length - 2} height=${h} rx="1.5" fill=${P} opacity=${hot === undefined || hot === i ? 1 : 0.35} />`);
  const base = html`<line x1="8" x2="88" y1="48.5" y2="48.5" stroke="var(--border)" />`;
  let body = null;
  if (type === 'kpis') body = [P, G, R].map((c, i) => html`<g><rect x=${8 + i * 28} y="12" width="24" height="32" rx="6" fill=${T} /><rect x=${13 + i * 28} y="20" width="14" height="7" rx="2" fill=${c} /><rect x=${13 + i * 28} y="33" width="10" height="3" rx="1.5" fill=${L} opacity="0.55" /></g>`);
  else if (type === 'share_of_voice') body = hbars([[76, P], [50, Q], [28, N]]);
  else if (type === 'sentiment_by_campaign') body = stacked([[30, 32, 14], [20, 28, 10], [12, 22, 6]]);
  else if (type === 'trend') body = params.splitBy === 'sentiment' ? [base, line([34, 30, 32, 22, 26, 18, 22], G), line([24, 26, 20, 24, 16, 20, 14], N), line([44, 42, 44, 36, 41, 30, 38], R)]
    : params.splitBy === 'campaign' ? [base, line([38, 30, 34, 18, 24, 14, 20], P), line([42, 40, 36, 38, 30, 34, 28], Q), line([46, 44, 45, 40, 43, 39, 41], O)]
    : params.splitBy === 'channel' ? [base, line([36, 28, 32, 20, 26, 16, 22], Q), line([42, 38, 40, 32, 36, 30, 31], O), line([46, 45, 42, 44, 40, 42, 38], C)]
    : [base, ...vbars([14, 20, 16, 30, 36, 24, 18, 22])];
  else if (type === 'channel_mix') body = hbars([[72, Q], [54, O], [36, C]]);
  else if (type === 'peak_hours') body = [base, ...vbars([4, 3, 6, 10, 16, 22, 30, 36, 28, 20, 14, 8], 7)];
  else if (type === 'top_sources') body = [0, 1, 2].map((i) => html`<g><circle cx="13" cy=${14 + i * 13} r="4.5" fill=${[P, Q, O][i]} /><rect x="22" y=${11.5 + i * 13} width=${[40, 32, 36][i]} height="5" rx="2.5" fill=${L} opacity="0.55" /><rect x=${[74, 78, 80][i]} y=${11.5 + i * 13} width=${[14, 10, 8][i]} height="5" rx="2.5" fill=${T} /></g>`);
  else if (type === 'top_posts') body = [0, 1].map((i) => html`<g><rect x=${8 + i * 42} y="10" width="38" height="36" rx="6" fill="none" stroke="var(--border)" /><circle cx=${15 + i * 42} cy="18" r="3" fill=${L} opacity="0.55" /><rect x=${21 + i * 42} y="16" width="12" height="4" rx="2" fill=${params.sentiment === 'negative' ? R : params.sentiment === 'positive' ? G : [G, N][i]} /><rect x=${13 + i * 42} y="26" width="28" height="3" rx="1.5" fill=${L} opacity="0.45" /><rect x=${13 + i * 42} y="32" width="22" height="3" rx="1.5" fill=${L} opacity="0.45" /><rect x=${13 + i * 42} y="38" width="14" height="3" rx="1.5" fill=${P} /></g>`);
  else if (type === 'topic_tracker') body = [[0, 1, 2].map((i) => html`<rect x="8" y=${12.5 + i * 13} width=${[16, 12, 14][i]} height="3" rx="1.5" fill=${L} opacity="0.55" />`), stacked([[22, 26, 8], [14, 20, 6], [8, 14, 4]], 28)];
  return html`<svg aria-hidden="true" viewBox="0 0 96 56" style="display: block; width: 100%; height: auto; border-radius: 8px; background: var(--surface2)">${body}</svg>`;
}

const RANGE_LABEL = Object.fromEntries(RANGES);
function Templates({ onPick }) {
  const t = useData('/api/dashboard-templates');
  const list = t.data?.templates || [];
  if (t.loading && !t.data) return html`<${Loading} label="Loading recommended dashboards" />`;
  // Without templates (the list could not be read, or there are none), the plain prompt to start is shown.
  if (!list.length) return html`<div class="glass" style="border-radius: 22px; padding: 40px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px">
    <div style="font-family: var(--font-d); font-weight: 700; font-size: 20px">Your dashboard appears here</div>
    <p style="margin: 0; max-width: 460px; font-size: 13px; line-height: 1.5; color: var(--muted)">Describe what you need, or let the agent ask about your objective and background. You can edit the widgets before saving.</p>
  </div>`;
  // A card is one button: sample charts on top, then the name and what the dashboard is for.
  return html`<div style="display: flex; flex-direction: column; gap: 14px">
    <div>
      <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 20px; letter-spacing: -0.02em">Recommended dashboards</h2>
      <p style="margin: 4px 0 0; font-size: 13px; line-height: 1.5; color: var(--muted)">Pick one to open it with your data, then edit and save. The charts on the cards are samples.</p>
    </div>
    <ul class="tpl-grid" aria-label="Recommended dashboards">
      ${list.map((x) => html`<li><button type="button" class="glass tpl-card" aria-label=${`Use the template ${x.title}. ${x.objective}`} onClick=${() => onPick(x)}>
        <span class="tpl-charts">${x.widgets.slice(0, 4).map((w) => html`<span title=${w.title}><${Thumb} type=${w.type} params=${w.params} /></span>`)}</span>
        <span class="tpl-name">${x.title}</span>
        <span class="tpl-desc">${x.objective}</span>
        <span class="tpl-meta">${x.widgets.length} charts · ${RANGE_LABEL[x.range] || x.range}</span>
      </button></li>`)}
    </ul>
  </div>`;
}

// ---- builder
export function DashboardNew() {
  const { status, lang, notify, navigate } = useApp();
  const [mode, setMode] = useState('prompt');
  const [prompt, setPrompt] = useState('');
  const [chat, setChat] = useState([{ role: 'assistant', content: 'What is the objective of this dashboard? What should it help you see or decide?', suggestions: ['Compare our brand with competitors', 'Watch for a crisis around our brand', 'Measure a campaign or launch', 'See which channels and voices matter'] }]);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [spec, setSpec] = useState(null);
  const [fromTemplate, setFromTemplate] = useState(false); // a template is free to reopen; a built dashboard is not
  const [range, setRange] = useState('7d');
  const [saving, setSaving] = useState(false);
  const aiOn = status?.openrouter?.configured;

  const build = async (messages, m) => {
    setBusy(true);
    try {
      const r = await api('/api/ai/dashboard', { method: 'POST', body: { mode: m, messages: messages.map(({ role, content }) => ({ role, content })), lang } });
      if (r.type === 'question') setChat([...messages, { role: 'assistant', content: r.question, suggestions: r.suggestions }]);
      else { setSpec(r.spec); setRange(r.spec.range); setFromTemplate(false); if (m === 'interview') setChat([...messages, { role: 'assistant', content: `Built “${r.spec.title}” with ${r.spec.widgets.length} widgets. Adjust it on the right, then save.` }]); }
    } catch (e) { notify({ msg: e.message }); } finally { setBusy(false); }
  };
  const sendAnswer = (text) => { const t = text.trim(); if (!t || busy) return; const next = [...chat, { role: 'user', content: t }]; setChat(next); setAnswer(''); build(next, 'interview'); };
  const save = async () => {
    setSaving(true);
    try { const { dashboard } = await api('/api/dashboards', { method: 'POST', body: { spec: { ...spec, range } } }); notify({ msg: 'Dashboard saved.' }); dispatchEvent(new Event('dashboards-changed')); navigate(`/dashboards/view?id=${dashboard.id}`); }
    catch (e) { notify({ msg: e.message }); setSaving(false); }
  };
  const tabBtn = (k, l) => html`<button type="button" role="tab" aria-selected=${mode === k} onClick=${() => setMode(k)} style=${`flex: 1; height: 36px; border-radius: 999px; border: 0; font-size: 13px; font-weight: ${mode === k ? 700 : 500}; background: ${mode === k ? 'var(--pill-bg)' : 'transparent'}; color: ${mode === k ? 'var(--pill-text)' : 'var(--muted)'}`}>${l}</button>`;

  return html`
  <h1 style=${H1}>New dashboard</h1>
  <${DashTabs} current="/dashboards/new" />
  <div style="display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start">
    <aside class="glass rail-float" aria-label="Build my own" style="flex: 1 1 320px; max-width: 400px; border-radius: 22px; padding: 16px; box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; position: sticky; top: 16px; max-height: calc(100vh - 32px); overflow-y: auto">
      <div>
        <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 20px; letter-spacing: -0.02em">Build my own</h2>
        <p style="margin: 4px 0 0; font-size: 13px; line-height: 1.5; color: var(--muted)">Describe the dashboard you need and it is built from your data.</p>
      </div>
      <div role="tablist" aria-label="How to build" style="display: flex; gap: 4px; padding: 4px; border-radius: 999px; background: var(--chip)">${tabBtn('prompt', 'Describe it')}${tabBtn('interview', 'Guide me')}</div>
      ${!aiOn ? html`<p style="margin: 0; font-size: 13px; color: var(--muted)">The builder needs an AI key (npm run setup).</p>` : mode === 'prompt' ? html`
        <form onSubmit=${(e) => { e.preventDefault(); if (prompt.trim()) build([{ role: 'user', content: prompt.trim() }], 'prompt'); }} style="display: flex; flex-direction: column; gap: 10px">
          <label for="dash-prompt" style="font-size: 13px; font-weight: 700">What should this dashboard show?</label>
          <textarea id="dash-prompt" rows="5" maxlength="2000" value=${prompt} onInput=${(e) => setPrompt(e.currentTarget.value)} placeholder="The objective, who it is for, the brands and the period" style="resize: vertical; padding: 10px 12px; border-radius: 14px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; line-height: 1.5"></textarea>
          <button class="btn btn-cta" disabled=${busy || !prompt.trim()}>${busy ? 'Building…' : spec ? 'Rebuild' : 'Build dashboard'}</button>
        </form>
        <div style="display: flex; flex-direction: column; gap: 6px"><span style="font-size: 12px; color: var(--label)">Try</span>${EXAMPLES.map((x) => html`<button type="button" onClick=${() => setPrompt(x)} style="text-align: left; padding: 8px 10px; border-radius: 12px; border: 1px solid var(--border); background: transparent; color: var(--muted); font-size: 12px; line-height: 1.4">${x}</button>`)}</div>`
      : html`
        <div role="log" aria-live="polite" style="display: flex; flex-direction: column; gap: 10px">
          ${chat.map((m, i) => html`<div style=${`align-self: ${m.role === 'user' ? 'flex-end' : 'flex-start'}; max-width: 92%`}>
            <div style=${`padding: 9px 12px; border-radius: 14px; font-size: 13px; line-height: 1.45; ${m.role === 'user' ? 'background: var(--cta-soft); color: var(--text)' : 'background: var(--surface2); border: 1px solid var(--border)'}`}>${m.content}</div>
            ${m.role === 'assistant' && m.suggestions?.length && i === chat.length - 1 && !busy ? html`<div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px">${m.suggestions.map((s) => html`<button type="button" onClick=${() => sendAnswer(s)} style="padding: 5px 10px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--accent-text); font-size: 12px; font-weight: 600">${s}</button>`)}</div>` : null}
          </div>`)}
          ${busy ? html`<div style="font-size: 12px; color: var(--muted); display: flex; align-items: center; gap: 8px"><span class="spinner" style="width: 14px; height: 14px"></span>Thinking…</div>` : null}
        </div>
        <form onSubmit=${(e) => { e.preventDefault(); sendAnswer(answer); }} style="display: flex; gap: 8px">
          <input type="text" aria-label="Your answer" value=${answer} maxlength="2000" onInput=${(e) => setAnswer(e.currentTarget.value)} placeholder="Type your answer" style="flex: 1; min-width: 0; height: 38px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px" />
          <button class="btn btn-cta" disabled=${busy || !answer.trim()}>Send</button>
        </form>
        ${chat.length > 1 ? html`<button type="button" class="link-btn" style="align-self: flex-start" onClick=${() => { setChat(chat.slice(0, 1)); setSpec(null); }}>Start over</button>` : null}`}
      <p style="margin: 0; font-size: 11px; line-height: 1.5; color: var(--label)">Each build is one AI generation and counts toward the AI allowance. Widgets use only data DXT360 sends: audience demographics and spokesperson quotes are not available.</p>
    </aside>

    <section aria-label="Preview" style="flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 14px">
      ${!spec && busy ? html`<div class="glass" style="border-radius: 22px; padding: 40px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px">
        <div style="font-family: var(--font-d); font-weight: 700; font-size: 20px">Building your dashboard…</div>
        <p style="margin: 0; max-width: 460px; font-size: 13px; line-height: 1.5; color: var(--muted)">Picking widgets for your objective and filling them with your data.</p>
        <span class="spinner" style="width: 22px; height: 22px"></span>
      </div>` : !spec ? html`<${Templates} onPick=${({ id, ...s }) => { setSpec(s); setRange(s.range); setFromTemplate(true); }} />` : html`
        <div class="glass" style="border-radius: 22px; padding: 18px; display: flex; flex-direction: column; gap: 10px; position: relative; z-index: 3">
          <button type="button" class="link-btn" style="align-self: flex-start" onClick=${() => { if (fromTemplate || confirm('Leave this dashboard? It has not been saved, and building it again uses AI.')) setSpec(null); }}>← All templates</button>
          <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Dashboard name
            <input type="text" value=${spec.title} maxlength="80" onInput=${(e) => setSpec({ ...spec, title: e.currentTarget.value })} style="height: 40px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font-family: var(--font-d); font-size: 18px; font-weight: 700" /></label>
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
            <${RangePills} range=${range} setRange=${setRange} />
            <span style="margin-left: auto; display: flex; gap: 8px"><${AddWidget} onAdd=${(w) => setSpec({ ...spec, widgets: [...spec.widgets, w] })} /><button type="button" class="btn btn-cta" disabled=${saving || !spec.widgets.length || !spec.title.trim()} onClick=${save}>${saving ? 'Saving…' : 'Save dashboard'}</button></span>
          </div>
        </div>
        <${Readout} spec=${spec} range=${range} auto=${false} />
        <${Board} spec=${spec} range=${range} editing=${true} onSpec=${setSpec} />`}
    </section>
  </div>`;
}

// ---- saved dashboard
export function DashboardView() {
  const { notify, navigate } = useApp();
  const [id, setId] = useState(new URLSearchParams(location.search).get('id'));
  useEffect(() => { const on = () => setId(new URLSearchParams(location.search).get('id')); addEventListener('popstate', on); return () => removeEventListener('popstate', on); }, []);
  const d = useData(id ? `/api/dashboards/${encodeURIComponent(id)}` : null);
  const [spec, setSpec] = useState(null);
  const [range, setRange] = useState(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (d.data) { setSpec(d.data.dashboard); setRange(d.data.dashboard.range); setEditing(false); } }, [d.data]);

  if (d.error) return html`<${ErrorBox} error=${d.error} onRetry=${d.reload} />`;
  if (!spec) return html`<${Loading} />`;
  const save = async () => {
    setSaving(true);
    try { await api(`/api/dashboards/${encodeURIComponent(id)}`, { method: 'POST', body: { spec: { ...spec, range } } }); notify({ msg: 'Dashboard saved.' }); setEditing(false); dispatchEvent(new Event('dashboards-changed')); d.reload(); }
    catch (e) { notify({ msg: e.message }); } finally { setSaving(false); }
  };
  const del = async () => {
    if (!confirm(`Delete the dashboard “${spec.title}”? This can't be undone.`)) return;
    try { await api(`/api/dashboards/${encodeURIComponent(id)}`, { method: 'DELETE' }); notify({ msg: 'Dashboard deleted.' }); dispatchEvent(new Event('dashboards-changed')); navigate('/'); }
    catch (e) { notify({ msg: e.message }); }
  };
  return html`
  <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 14px">
    ${editing ? html`<input type="text" aria-label="Dashboard name" value=${spec.title} maxlength="80" onInput=${(e) => setSpec({ ...spec, title: e.currentTarget.value })} style=${`${H1}; flex: 1; min-width: 240px; background: var(--surface2); border: 1px solid var(--border); border-radius: 14px; color: var(--text); padding: 4px 12px`} />` : html`<h1 style=${H1}>${spec.title}</h1>`}
    <div style="display: flex; flex-wrap: wrap; gap: 8px">
      ${editing ? html`<${AddWidget} onAdd=${(w) => setSpec({ ...spec, widgets: [...spec.widgets, w] })} />
        <button type="button" class="btn" onClick=${() => { setSpec(d.data.dashboard); setEditing(false); }}>Cancel</button>
        <button type="button" class="btn btn-cta" disabled=${saving || !spec.widgets.length || !spec.title.trim()} onClick=${save}>Save</button>`
      : html`<button type="button" class="btn" onClick=${() => setEditing(true)}>Edit</button><button type="button" class="btn" onClick=${del}>Delete</button>`}
    </div>
  </div>
  <${DashTabs} current=${`/dashboards/view?id=${id}`} />
  <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px"><${RangePills} range=${range} setRange=${setRange} />${editing && range !== d.data.dashboard.range ? html`<span style="font-size: 12px; color: var(--muted)">Saving keeps this period as the default.</span>` : null}</div>
  <${Readout} id=${id} spec=${spec} range=${range} auto=${!editing} />
  <${Board} spec=${spec} range=${range} editing=${editing} onSpec=${setSpec} />`;
}
