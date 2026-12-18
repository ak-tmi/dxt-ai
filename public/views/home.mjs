// Home, ported from the canvas board (Home.dc.html): AI summary, Dig deeper, KPI tiles, Trend Analysis.
import { html, useApp, useData, qs, api, fmtN, fmtCompact, useState, useEffect, useRef, useNarrow, summaryText } from '../lib.mjs';
import { Loading, ErrorBox, Empty, DataNote } from '../components.mjs';
import { FilterBar, DashTabs } from '../header.mjs';
import { EventBox, DriverBox, usePrewritePoints } from './dashboards.mjs';

const LOCALE = { EN: 'en-GB', ID: 'id-ID', MY: 'ms-MY', TH: 'th-TH' };
const GREET = {
  EN: ['Good morning', 'Good afternoon', 'Good evening'],
  ID: ['Selamat pagi', 'Selamat siang', 'Selamat malam'],
  MY: ['Selamat pagi', 'Selamat petang', 'Selamat malam'],
  TH: ['สวัสดีตอนเช้า', 'สวัสดีตอนบ่าย', 'สวัสดีตอนเย็น'],
};
const RANGE_TEXT = { today: "today's", '7d': "the last 7 days'", '30d': "the last 30 days'" };
const sparkIcon = html`<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent-text)"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/></svg>`;

const hourIn = (tz) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
const hm = (iso, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
const dmShort = (iso, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short' }).format(new Date(iso));
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
const pctOf = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}%` : '0%');

// Round the axis top up to a tidy number with four steps.
function niceScale(maxV) {
  const raw = Math.max(1, maxV) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  return { step, top: step * 4 };
}

// The My Data search for an issue: the words the AI gave for it, or (for summaries saved before those existed)
// the longest words of its label. The search finds posts with any of them.
function issueHref(label, terms) {
  const words = terms?.length ? terms : String(label).split(/[\s,/&]+/).filter((w) => [...w].length >= 4).sort((a, b) => b.length - a.length).slice(0, 3);
  const q = (words.length ? words : [label]).map((x) => String(x).replace(/["]/g, '').trim()).filter(Boolean).map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(' ').slice(0, 200);
  return `/my-data?${qs({ q })}`;
}

function Trend({ trend, tz, net, latest, ready }) {
  const { range, campaignIds, lang, status, navigate } = useApp();
  const aiOn = status?.openrouter?.configured;
  // The AI paragraphs for the marked points are written in the background once the period has fully loaded.
  const reqOf = (e) => ({ range, campaigns: campaignIds, lang, key: e.key, kind: e.kind });
  usePrewritePoints([...(trend.events || []), ...(trend.sentimentEvents || [])].filter((e) => !e.filling).map(reqOf), Boolean(ready && aiOn && status.openrouter.prewrite !== false));
  const [hover, setHover] = useState(null);
  // Clicking a marked point opens My Data on the posts of that day or hour (sentiment markers also filter by
  // that sentiment). On a touch screen the first tap shows the summary box and the second opens the posts.
  const touch = useRef(false);
  const openPosts = (e, sentiment) => navigate(`/my-data?${qs({ at: String(e.key), sentiment })}`);
  const pick = (e, k, cur, setCur, sentiment) => { if (touch.current && cur !== k) setCur(k); else openPosts(e, sentiment); };
  const [sHover, setSHover] = useState(null);
  const b = trend.buckets;
  if (!b.length) return null;
  const n = b.length;
  const X = (i) => (n === 1 ? 50 : 4 + (i / (n - 1)) * 92);
  const label = (k) => (trend.unit === 'hour' ? `${String(k).padStart(2, '0')}:00` : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${k}T00:00:00Z`)));
  // Today's last hour is still running: mark it, like the design does ("10:00*").
  const lastPartial = trend.unit === 'hour' && latest;
  const xLabel = (k, i) => `${label(k)}${lastPartial && i === n - 1 ? '*' : ''}`;
  const { step: ms, top: mTop } = niceScale(Math.max(...b.map((x) => x.total)));
  const mY = (v) => 100 - (v / mTop) * 100;
  const mPts = b.map((x, i) => ({ x: X(i), y: mY(x.total), v: x.total }));
  const mLine = mPts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
  const mArea = `${mLine} L${mPts[n - 1].x} 100 L${mPts[0].x} 100 Z`;
  const peak = b.reduce((a, x) => (x.total > a.total ? x : a), b[0]);
  const sv = b.map((x) => (x.total ? ((x.positive - x.negative) / x.total) * 100 : 0));
  const sMin = Math.min(0, Math.floor(Math.min(...sv) / 20) * 20), sMax = Math.max(20, Math.ceil(Math.max(...sv) / 20) * 20);
  const sY = (v) => ((sMax - v) / (sMax - sMin)) * 100;
  const sPts = b.map((x, i) => ({ x: X(i), y: sY(sv[i]), v: sv[i], c: sv[i] < 0 ? 'var(--neg)' : 'var(--pos)', tc: sv[i] < 0 ? 'var(--neg-text)' : 'var(--text)' }));
  const sLine = sPts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
  const sGrid = []; for (let v = sMax; v >= sMin; v -= 20) sGrid.push(v);
  // Phones: fewer axis and value labels (plus the marked points), and the side labels stack above each chart.
  const narrow = useNarrow();
  const every = Math.ceil(n / (narrow ? 5 : 12));
  const markedM = new Set((trend.events || []).map((e) => e.index)), markedS = new Set((trend.sentimentEvents || []).map((e) => e.index));
  const labelIf = (marked) => (i) => (narrow ? i % every === 0 || i === n - 1 || marked.has(i) : n <= 16 || i % every === 0 || i === n - 1);
  const showLabel = labelIf(markedM), showSLabel = labelIf(markedS);
  const unitText = trend.unit === 'hour' ? 'per hour, today' : 'per day';

  return html`<section class="glass" aria-label="Trend analysis" style="border-radius: 20px; padding: 18px; min-width: 0">
    <div style="display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px">
      <div>
        <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">Trend Analysis</h2>
        <p style="margin: 3px 0 0; font-size: 13px; color: var(--muted)">Mentions and net sentiment ${unitText} (${tz === 'Asia/Jakarta' ? 'WIB' : tz})</p>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 16px; font-size: 12px; color: var(--muted)">
        <span style="display: inline-flex; align-items: center; gap: 6px"><span aria-hidden="true" style="width: 18px; height: 3px; border-radius: 2px; background: var(--peri)"></span>Mentions</span>
        <span style="display: inline-flex; align-items: center; gap: 6px"><span aria-hidden="true" style="width: 18px; height: 3px; border-radius: 2px; background: var(--ink)"></span>Net sentiment</span>
        <span style="display: inline-flex; align-items: center; gap: 6px"><span aria-hidden="true" style="width: 8px; height: 8px; border-radius: 999px; background: var(--pos)"></span>above 0<span aria-hidden="true" style="width: 8px; height: 8px; border-radius: 999px; background: var(--neg); margin-left: 6px"></span>below 0</span>
      </div>
    </div>
    <div style=${`display: grid; grid-template-columns: ${narrow ? 'minmax(0, 1fr)' : '112px minmax(0, 1fr)'}; gap: 0 12px; margin-top: 16px`}>
      <div style=${`padding-top: 4px; ${narrow ? 'margin-bottom: 22px' : ''}`}>
        <div style="font-size: 12px; color: var(--muted)">Mentions</div>
        <div style="font-family: var(--font-d); font-weight: 700; font-size: 22px; letter-spacing: -0.02em; font-variant-numeric: tabular-nums">${fmtN(peak.total)}</div>
        <div style="font-size: 11px; color: var(--label)">peak at ${label(peak.key)}</div>
      </div>
      <div role="img" aria-label=${`Mentions ${unitText}: ${b.map((x) => `${label(x.key)} ${x.total}`).join(', ')}`} style="position: relative; height: 170px">
        ${[0, 1, 2, 3, 4].map((k) => html`<div aria-hidden="true" style=${`position: absolute; left: 0; right: 0; top: ${100 - k * 25}%; border-top: 1px solid var(--track)`}><span style="position: absolute; left: -2px; top: -15px; font-size: 10px; color: var(--label); font-variant-numeric: tabular-nums">${fmtCompact(k * ms)}</span></div>`)}
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" style="position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible">
          <path d=${mArea} fill="var(--peri)" opacity="0.14"></path>
          <path d=${mLine} fill="none" stroke="var(--peri)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"></path>
        </svg>
        ${(trend.events || []).map((e, k) => { const p = mPts[e.index]; if (!p) return null; const up = e.kind === 'peak'; return html`<button type="button" aria-label=${`${up ? 'Peak' : 'Dip'}: ${label(e.key)}, ${e.value} mentions. Open these posts`} onPointerDown=${(ev) => { touch.current = ev.pointerType === 'touch'; }} onMouseEnter=${() => setHover(k)} onMouseLeave=${() => setHover(null)} onFocus=${() => setHover(k)} onBlur=${() => setHover(null)} onClick=${() => pick(e, k, hover, setHover)}
            style=${`position: absolute; z-index: 2; left: ${p.x}%; top: ${p.y}%; width: 26px; height: 26px; margin: -13px 0 0 -13px; padding: 0; border: 0; border-radius: 999px; background: transparent; cursor: pointer; display: flex; align-items: center; justify-content: center`}>
            <span aria-hidden="true" style=${`width: 14px; height: 14px; border-radius: 999px; background: var(--pop); box-shadow: 0 0 0 2.5px ${up ? 'var(--pos)' : 'var(--neg)'}; display: flex; align-items: center; justify-content: center; font-size: 8px; line-height: 1; color: ${up ? 'var(--pos)' : 'var(--neg)'}`}>${up ? '▲' : '▼'}</span>
          </button>`; })}
        ${hover !== null && trend.events?.[hover] && mPts[trend.events[hover].index] ? html`<${EventBox} e=${trend.events[hover]} d=${{ unit: trend.unit, series: [{}] }} aiOn=${aiOn} req=${reqOf(trend.events[hover])} left=${mPts[trend.events[hover].index].x} top=${mPts[trend.events[hover].index].y} />` : null}
        ${mPts.map((p, i) => html`<div aria-hidden="true" style=${`position: absolute; left: ${p.x}%; top: ${p.y}%; width: 0; height: 0`}>
          <span style="position: absolute; left: -5px; top: -5px; width: 10px; height: 10px; border-radius: 999px; background: var(--peri); box-shadow: 0 0 0 2px var(--pop)"></span>
          ${showLabel(i) ? html`<span style="position: absolute; left: -20px; width: 40px; top: -26px; text-align: center; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums">${fmtCompact(p.v)}</span>` : null}
        </div>`)}
      </div>
      <div style=${`padding-top: 22px; ${narrow ? 'margin-bottom: -8px' : ''}`}>
        <div style="font-size: 12px; color: var(--muted)">Net sentiment</div>
        <div style=${`font-family: var(--font-d); font-weight: 700; font-size: 22px; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; color: ${net < 0 ? 'var(--neg-text)' : 'var(--pos-text)'}`}>${signed(net)}</div>
        <div style="font-size: 11px; color: var(--label)">whole period</div>
      </div>
      <div role="img" aria-label=${`Net sentiment ${unitText}: ${b.map((x, i) => `${label(x.key)} ${signed(sv[i])}`).join(', ')}`} style="position: relative; height: 150px; margin-top: 30px">
        ${sGrid.map((v) => html`<div aria-hidden="true" style=${`position: absolute; left: 0; right: 0; top: ${sY(v)}%; border-top: 1px ${v === 0 ? 'dashed var(--muted)' : 'solid var(--track)'}`}><span style="position: absolute; left: -2px; top: -15px; font-size: 10px; color: var(--label); font-variant-numeric: tabular-nums">${v > 0 ? `+${v}` : v}</span></div>`)}
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" style="position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible">
          <path d=${sLine} fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"></path>
        </svg>
        ${(trend.sentimentEvents || []).map((e, k) => { const p = sPts[e.index]; if (!p) return null; const pos = e.kind === 'positive'; return html`<button type="button" aria-label=${`${pos ? 'Positive high' : 'Negative low'}: ${label(e.key)}, net ${signed(e.net)}. Open these posts`} onPointerDown=${(ev) => { touch.current = ev.pointerType === 'touch'; }} onMouseEnter=${() => setSHover(k)} onMouseLeave=${() => setSHover(null)} onFocus=${() => setSHover(k)} onBlur=${() => setSHover(null)} onClick=${() => pick(e, k, sHover, setSHover, e.kind)}
            style=${`position: absolute; z-index: 2; left: ${p.x}%; top: ${p.y}%; width: 26px; height: 26px; margin: -13px 0 0 -13px; padding: 0; border: 0; border-radius: 999px; background: transparent; cursor: pointer; display: flex; align-items: center; justify-content: center`}>
            <span aria-hidden="true" style=${`width: 14px; height: 14px; border-radius: 999px; background: var(--pop); box-shadow: 0 0 0 2.5px ${pos ? 'var(--pos)' : 'var(--neg)'}; display: flex; align-items: center; justify-content: center; font-size: 8px; line-height: 1; color: ${pos ? 'var(--pos)' : 'var(--neg)'}`}>${pos ? '▲' : '▼'}</span>
          </button>`; })}
        ${sHover !== null && trend.sentimentEvents?.[sHover] && sPts[trend.sentimentEvents[sHover].index] ? html`<${DriverBox} e=${trend.sentimentEvents[sHover]} unit=${trend.unit} aiOn=${aiOn} req=${reqOf(trend.sentimentEvents[sHover])} left=${sPts[trend.sentimentEvents[sHover].index].x} top=${sPts[trend.sentimentEvents[sHover].index].y} />` : null}
        ${sPts.map((p, i) => html`<div aria-hidden="true" style=${`position: absolute; left: ${p.x}%; top: ${p.y}%; width: 0; height: 0`}>
          <span style=${`position: absolute; left: -5px; top: -5px; width: 10px; height: 10px; border-radius: 999px; background: ${p.c}; box-shadow: 0 0 0 2px var(--pop)`}></span>
          ${showSLabel(i) ? html`<span style=${`position: absolute; left: -24px; width: 48px; top: ${p.v < 0 ? '8px' : '-26px'}; text-align: center; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; color: ${p.tc}`}>${signed(p.v)}</span>` : null}
        </div>`)}
      </div>
      <div></div>
      <div aria-hidden="true" style="position: relative; height: 22px; margin-top: 8px">
        ${b.map((x, i) => (i % every === 0 || i === n - 1 ? html`<span style=${`position: absolute; left: ${X(i)}%; width: 60px; margin-left: -30px; text-align: center; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums`}>${xLabel(x.key, i)}</span>` : null))}
      </div>
    </div>
    <p style="margin: 12px 0 0; font-size: 12px; color: var(--label)">${trend.events?.length ? html`<span style="color: var(--pos)">▲</span> peaks and <span style="color: var(--neg)">▼</span> dips in mentions: hover for a short summary of the topics and authors, click to open the posts. ` : null}${trend.sentimentEvents?.length ? html`On the sentiment line, <span style="color: var(--pos)">▲</span> / <span style="color: var(--neg)">▼</span> mark the most positive and negative ${trend.unit === 'hour' ? 'hours' : 'days'}: hover for what drove them, click to open those posts. ` : null}Net sentiment = (positive − negative) ÷ all mentions in the ${trend.unit} × 100.${lastPartial ? ` ${label(b[n - 1].key)} covers ${label(b[n - 1].key)}–${latest} only.` : ''}</p>
  </section>`;
}

function SummaryCards({ campaignIds, range, o, ready }) {
  const { t, lang, status, openAgent, tz } = useApp();
  const [s, set] = useState({ loading: false, data: null, error: null });
  const aiOn = status?.openrouter?.configured;
  // Opens the saved summary for these settings if there is one; refresh=true writes a new one.
  const run = (refresh = false) => {
    set({ loading: true, data: null, error: null });
    api('/api/ai/summary', { method: 'POST', body: { campaigns: campaignIds, range, lang, refresh } })
      .then((data) => set({ loading: false, data, error: null }))
      .catch((error) => set({ loading: false, data: null, error }));
  };
  useEffect(() => { if (aiOn && ready && o.total > 0) run(); }, [campaignIds.join(','), range, lang, ready, aiOn]);
  const sc = o.sentiment;
  const today = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());
  const qList = s.data?.questions?.length ? s.data.questions.map(summaryText) : t.sugg;
  const chip = (dot, text) => html`<span style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 999px; background: var(--chip); font-size: 13px"><span aria-hidden="true" style=${`width: 8px; height: 8px; border-radius: 999px; background: ${dot}`}></span>${text}</span>`;

  return html`<div style="display: flex; flex-wrap: wrap; gap: 14px; align-items: stretch">
    <section class="glass" style="flex: 2 1 560px; min-width: 0; border-radius: 22px; padding: 20px; box-sizing: border-box; background: var(--hero); display: flex; flex-direction: column; gap: 12px">
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; color: var(--muted)">
        ${sparkIcon}<span>${t.summary} · ${today} · ${s.data?.basis ? `from ${fmtN(s.data.basis.total)} mentions` : `from ${RANGE_TEXT[range]} ${fmtN(o.total)} mentions`}${s.data?.savedAt ? ` · ${s.data.saved ? 'saved' : 'written'} ${new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(s.data.savedAt))}` : ''}</span>
        ${s.data ? html`<button type="button" class="icon-btn" aria-label="Regenerate summary" title="Regenerate summary" onClick=${() => run(true)} style="margin-left: auto"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/></svg></button>` : null}
      </div>
      ${!aiOn ? html`<p style="margin: 0; font-size: 15px; line-height: 1.65; color: var(--muted)">Add an AI key with <code>npm run setup</code> to get an AI summary of this period.</p>`
        : !ready ? html`<p style="margin: 0; font-size: 15px; line-height: 1.65; color: var(--muted)">The summary is written once the mentions for this period have loaded.</p>`
        : s.loading ? html`<${Loading} label="Reading the mentions…" />`
        : s.error ? html`<${ErrorBox} error=${s.error} onRetry=${() => run()} />`
        : s.data ? html`
          ${s.data.headline ? html`<h2 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 24px; letter-spacing: -0.025em; line-height: 1.25">${summaryText(s.data.headline)}</h2>` : null}
          <p style="margin: 0; font-size: 15px; line-height: 1.65; white-space: pre-wrap">${summaryText(s.data.text)}</p>
          ${s.data.basis && s.data.basis.total !== o.total ? html`<p style="margin: 0; font-size: 12px; color: var(--muted)">Written from ${fmtN(s.data.basis.total)} mentions; ${o.total > s.data.basis.total ? `${fmtN(o.total - s.data.basis.total)} more have arrived since` : 'the count has changed since'}. <button type="button" class="link-btn" onClick=${() => run(true)}>Regenerate</button></p>` : null}` : null}
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 2px">
        ${s.data?.basis && s.data.basis.total !== o.total ? html`<span style="font-size: 12px; font-weight: 700; color: var(--label)">Now</span>` : null}
        <span style="padding: 4px 12px; border-radius: 999px; background: var(--chip); font-size: 13px"><strong style="font-weight: 700">${fmtN(o.total)}</strong> mentions${range === 'today' ? ' today' : ''}</span>
        ${chip('var(--pos)', `positive ${pctOf(sc.positive, o.total)}`)}
        ${chip('var(--neu)', `neutral ${pctOf(sc.neutral, o.total)}`)}
        ${chip('var(--neg)', `negative ${pctOf(sc.negative, o.total)}`)}
      </div>
      ${s.data?.issues?.length ? html`<div style="border-top: 1px solid var(--border); padding-top: 12px; margin-top: auto">
        <div style="font-size: 12px; font-weight: 600; color: var(--muted); margin-bottom: 8px">Main issues</div>
        <div style="display: flex; flex-wrap: wrap; gap: 8px">
          ${s.data.issues.map((x, i) => html`<a href=${issueHref(x, s.data.issueTerms?.[i])} title="Open the posts about this in My Data" style="height: 34px; padding: 0 14px; border-radius: 999px; background: var(--chip); color: var(--text); font-size: 13px; font-weight: 500; display: inline-flex; align-items: center; gap: 6px">${x}<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="opacity: .6"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>`)}
        </div>
      </div>` : null}
    </section>
    <section class="glass" style="flex: 1 1 320px; min-width: 0; border-radius: 22px; padding: 20px; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px">
      <div style="display: flex; align-items: center; gap: 8px">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent-text)"><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.4 8.4 0 1 1 21 11.5z"/></svg>
        <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">Dig deeper with the agent</h2>
      </div>
      <div style="font-size: 13px; color: var(--muted)">${s.data?.questions?.length ? 'Follow-up questions from this summary' : 'Suggested questions'}</div>
      ${aiOn ? qList.slice(0, 3).map((q) => html`<button type="button" onClick=${() => openAgent(q)} style="min-height: 44px; padding: 10px 14px; border-radius: 14px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 13px; text-align: left">${q}</button>`) : html`<p style="margin: 0; font-size: 13px; color: var(--muted)">Needs an AI key.</p>`}
      ${aiOn ? html`<button type="button" onClick=${() => openAgent()} style="margin-top: auto; min-height: 44px; padding: 10px 14px; border-radius: 14px; border: 1px dashed var(--accent-text); background: var(--cta-soft); color: var(--accent-text); font-size: 13px; font-weight: 600; text-align: left; display: flex; align-items: center; gap: 8px">
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>
        Write your own question</button>` : null}
    </section>
  </div>`;
}

export function Home() {
  const { t, tz, lang, campaignIds, range, status, notify } = useApp();
  // A Google user is greeted by first name ("Good evening, Amien").
  const prof = useData('/api/session').data?.profile;
  const first = prof?.given || prof?.name?.split(/\s+/)[0] || null;
  const ready = status?.dxt360?.configured;
  const { loading, data, error, reload } = useData(ready ? `/api/overview?${qs({ campaigns: campaignIds, range })}` : null);
  const h = hourIn(tz);
  const greet = GREET[lang][h < 11 ? 0 : h < 17 ? 1 : 2];
  const date = new Intl.DateTimeFormat(LOCALE[lang], { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  const tzName = tz === 'Asia/Jakarta' ? 'WIB' : tz;
  const o = data?.overview;
  const span = o?.earliest && o?.latest
    ? (range === 'today' ? `Today · ${hm(o.earliest, tz)}–${hm(o.latest, tz)} ${tzName}` : `${dmShort(o.earliest, tz)} – ${dmShort(o.latest, tz)}`)
    : null;
  const csv = `/api/export.csv?${qs({ campaigns: campaignIds, range, name: `Mentions ${range}` })}`;

  const head = html`
    <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
      <div style="min-width: 0">
        <div style="font-size: 13px; color: var(--muted)">${date}</div>
        <h1 style="margin: 2px 0 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">${greet}${first ? `, ${first}` : ''}</h1>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 10px">
        <button type="button" onClick=${() => notify({ msg: 'Custom dashboards are not in this prototype yet.' })} style="height: 44px; padding: 0 18px; border-radius: 999px; border: 1px dashed var(--border); background: transparent; color: var(--text); font-size: 14px; font-weight: 600">+ ${t.newDash}</button>
        <a href=${csv} download style="height: 44px; padding: 0 20px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 600; display: inline-flex; align-items: center; gap: 8px">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>
          Export
        </a>
      </div>
    </div>
    <${DashTabs} current="/" />
    <${FilterBar} spanLabel=${span} />`;

  if (!ready) return html`${head}<${Empty} icon="key" title="Connect DXT360 to see your data" body="Run npm run setup in the project folder. It asks for your DXT360 API login and app code and your AI key, checks them, and stores them securely on this computer." />`;
  if (loading && !data) return html`${head}<${Loading} />`;
  if (error) return html`${head}<${ErrorBox} error=${error} onRetry=${reload} />`;
  const s = o.sentiment;
  const net = o.total ? ((s.positive - s.negative) / o.total) * 100 : 0;
  const w = o.widestReach;
  const tile = (label, value, sub, color, href) => {
    const body = html`
      <div style="font-size: 13px; color: var(--muted)">${label}</div>
      <div style=${`font-family: var(--font-d); font-weight: 700; font-size: 32px; letter-spacing: -0.03em; line-height: 1.2; font-variant-numeric: tabular-nums; margin-top: 2px; ${color ? `color: ${color}` : ''}`}>${value}</div>
      <div style="font-size: 12px; color: var(--label); margin-top: 2px; overflow-wrap: anywhere">${sub}</div>`;
    return href ? html`<a href=${href} class="glass" style="display: block; border-radius: 20px; padding: 18px; min-width: 0">${body}</a>`
      : html`<div class="glass" style="border-radius: 20px; padding: 18px; min-width: 0">${body}</div>`;
  };

  return html`${head}
    <${DataNote} meta=${data.meta} onPoll=${reload} />
    ${o.total === 0 && data.meta.complete ? html`<${Empty} title=${t.noData} body="Try a longer period or more campaigns." />` : html`
    <${SummaryCards} campaignIds=${campaignIds} range=${range} o=${o} ready=${data.meta.complete} />
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); gap: 14px">
      ${tile(range === 'today' ? 'Mentions today' : t.mentions, fmtN(o.total), `${span ? `${span.replace(/^Today · /, '')} · ` : ''}${o.channels.length} channels`, null, '/my-data')}
      ${tile('Net sentiment', signed(net), `${fmtN(s.positive)} positive · ${fmtN(s.negative)} negative`, net < 0 ? 'var(--neg-text)' : 'var(--pos-text)')}
      ${tile('Engagements', fmtN(o.totals.socialEngagement), `across ${fmtN(o.totals.socialPosts)} social posts`, 'var(--accent-text)')}
      ${tile('Highest reach', w ? fmtCompact(w.reach) : '–', w ? `${w.author} · ${fmtN(w.count)} mentions` : '')}
    </div>
    <${Trend} trend=${o.trend} tz=${tz} net=${net} ready=${!loading && data.meta.complete} latest=${range === 'today' && o.latest ? hm(o.latest, tz) : null} />
    <p style="margin: 0; font-size: 12px; color: var(--label)">Data: DXT360 My Data, ${fmtN(o.total)} mentions${span ? ` captured ${span.replace(/^Today · /, 'today ')}` : ''}, synced ${data.meta.syncedAt ? hm(data.meta.syncedAt, tz) : '–'} ${tzName}${o.totals.untimed ? `. ${fmtN(o.totals.untimed)} mentions have no time and are left out of the trend lines` : ''}.</p>`}`;
}
