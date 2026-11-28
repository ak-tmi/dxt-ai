// Live data QC: every figure that appears on more than one page (or in an export) must agree, and every
// total must equal the sum of its parts. Runs against the running app; makes no AI calls and changes nothing.
//   node scripts/qc-live.mjs [base-url]      (default http://localhost:5360)
import zlib from 'node:zlib';
import { sessionHeaders } from './qc-session.mjs';

const BASE = process.argv[2] || 'http://localhost:5360';
const AUTH = await sessionHeaders(BASE);
const get = async (p) => { const r = await fetch(BASE + p, { headers: AUTH }); if (!r.ok) throw new Error(`${p} → ${r.status}`); return r; };
const json = async (p) => (await get(p)).json();
const post = async (p, body) => (await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE, ...AUTH }, body: JSON.stringify(body) })).json();

const results = [];
const check = (area, name, ok, detail = '', warn = false) => results.push({ area, name, ok: Boolean(ok), detail, warn });
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

function csvRows(text) {
  let rows = 0, inQ = false, cols = null, f = 1, bad = 0;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQ) { if (ch === '"') { if (s[i + 1] === '"') i++; else inQ = false; } } else if (ch === '"') inQ = true;
    else if (ch === ',') f++;
    else if (ch === '\r' && s[i + 1] === '\n') { i++; if (cols === null) cols = f; else { rows++; if (f !== cols) bad++; } f = 1; }
  }
  return { rows, bad };
}
function xlsxRows(buf) {
  for (let o = 0; buf.readUInt32LE(o) === 0x04034b50;) {
    const size = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26), el = buf.readUInt16LE(o + 28);
    const name = buf.subarray(o + 30, o + 30 + nl).toString();
    if (name === 'xl/worksheets/sheet1.xml') return (zlib.inflateRawSync(buf.subarray(o + 30 + nl + el, o + 30 + nl + el + size)).toString().match(/<row /g) || []).length - 1;
    o += 30 + nl + el + size;
  }
  return null;
}

for (const range of ['today', '7d']) {
  const A = `period ${range}`;
  const ov = await json(`/api/overview?range=${range}`);
  const o = ov.overview;
  const m = await json(`/api/mentions?range=${range}&size=10`);
  const inf = await json(`/api/influencers?range=${range}`);
  const s = o.sentiment;
  check(A, 'data fully loaded', ov.meta.complete, ov.meta.complete ? '' : 'still syncing; totals below are consistent but may still grow', true);
  check(A, 'Home total = My Data total', o.total === m.total, `${o.total} vs ${m.total}`);
  check(A, 'Home total = Key Influencers total', o.total === inf.total, `${o.total} vs ${inf.total}`);
  check(A, 'sentiment parts = total', s.positive + s.neutral + s.negative + (s.unknown || 0) === o.total, JSON.stringify(s));
  check(A, 'My Data sentiment = Home sentiment', m.sentimentCounts.positive === s.positive && m.sentimentCounts.negative === s.negative && m.sentimentCounts.neutral === s.neutral);
  check(A, 'channels add up to total', sum(o.channels.map((c) => c.count)) === o.total && sum(Object.values(m.channelCounts)) === o.total);
  const tb = o.trend.buckets;
  check(A, 'trend buckets + untimed = total', sum(tb.map((b) => b.total)) + (o.untimed || 0) === o.total, `${sum(tb.map((b) => b.total))} + ${o.untimed || 0}`);
  check(A, 'trend sentiment parts ≤ bucket totals', tb.every((b) => b.positive + b.neutral + b.negative <= b.total));
  const i = inf.influencers;
  check(A, 'influencer tiers: mentions add up to total', sum(i.tiers.map((t) => t.mentions)) === o.total, `${sum(i.tiers.map((t) => t.mentions))}`);
  check(A, 'influencer tiers: authors add up', sum(i.tiers.map((t) => t.authors)) === i.totalAuthors);
  check(A, 'author count matches Home', i.totalAuthors === o.authors, `${i.totalAuthors} vs ${o.authors}`);
  // Peaks and sentiment highs/lows: their figures come from the same buckets.
  for (const e of o.trend.events || []) {
    const b = tb.find((x) => x.key === e.key);
    check(A, `peak/dip ${e.key}: value = bucket`, b && b.total === e.value, `${e.value} vs ${b?.total}`);
    const avg = sum(tb.map((x) => x.total)) / tb.length;
    check(A, `peak/dip ${e.key}: average and % change`, near(e.mean, Math.round(avg * 10) / 10, 0.051) && e.deltaPct === Math.round(((e.value - avg) / avg) * 100), `${e.mean} / ${e.deltaPct}%`);
  }
  for (const e of o.trend.sentimentEvents || []) {
    const b = tb.find((x) => x.key === e.key);
    const net = Math.round(((b.positive - b.negative) / b.total) * 1000) / 10;
    check(A, `sentiment ${e.kind} ${e.key}: net = bucket`, net === e.net, `${e.net} vs ${net}`);
    check(A, `sentiment ${e.kind} ${e.key}: drivers = bucket ${e.kind}`, e.focusCount === b[e.kind], `${e.focusCount} vs ${b[e.kind]}`);
  }
  // Exports carry exactly the visible mentions.
  const csv = csvRows(await (await get(`/api/export.csv?range=${range}`)).text());
  check(A, 'CSV rows = total (and well-formed)', csv.rows === o.total && csv.bad === 0, `${csv.rows} rows, ${csv.bad} malformed`);
  const xr = xlsxRows(Buffer.from(await (await get(`/api/export.xlsx?range=${range}`)).arrayBuffer()));
  check(A, 'XLS rows = total', xr === o.total, `${xr}`);
  // A filtered view stays consistent too.
  const f = await json(`/api/mentions?range=${range}&channel=3&sentiment=negative&size=10`);
  const fcsv = csvRows(await (await get(`/api/export.csv?range=${range}&channel=3&sentiment=negative`)).text());
  check(A, 'filter Online Media + negative: list = CSV', f.total === fcsv.rows, `${f.total} vs ${fcsv.rows}`);
}

// Custom dashboard widgets against the same data.
const dashes = (await json('/api/dashboards')).dashboards;
for (const d of dashes) {
  const spec = (await json(`/api/dashboards/${d.id}`)).dashboard;
  const data = await post('/api/dashboard-data', { spec });
  const A = `dashboard "${spec.title}"`;
  for (const w of data.widgets) {
    if (w.type === 'kpis') { const k = w.data.sentiment; check(A, `${w.title}: sentiment parts = mentions`, k.positive + k.neutral + k.negative + k.unscored === w.data.mentions); }
    if (w.type === 'share_of_voice') { check(A, `${w.title}: shares add to 100%`, near(sum(w.data.rows.map((r) => r.share)), 1, 1e-9) && sum(w.data.rows.map((r) => r.count)) === w.data.sum); }
    if (w.type === 'sentiment_by_campaign') check(A, `${w.title}: each row adds up`, w.data.rows.every((r) => r.positive + r.neutral + r.negative + r.unscored === r.total && near(r.net, r.total ? ((r.positive - r.negative) / r.total) * 100 : 0)));
    if (w.type === 'channel_mix') check(A, `${w.title}: channels add up`, sum(w.data.rows.map((r) => r.count)) === w.data.sum);
    if (w.type === 'peak_hours') check(A, `${w.title}: hours add up`, sum(w.data.hours) === w.data.timed);
    if (w.type === 'trend' && w.params.splitBy === 'none') check(A, `${w.title}: trend + untimed = mentions`, sum(w.data.series[0].values) + w.data.untimed === w.total);
  }
}

// AI usage: the breakdown adds up to the totals.
const u = await json('/api/usage');
check('AI usage', 'actions add up to spend', near(sum(u.byAction.map((x) => x.costUsd)), u.spentUsd, 1e-9), `$${u.spentUsd.toFixed(4)}`);
check('AI usage', 'actions add up to generations', sum(u.byAction.map((x) => x.generations)) === u.generations);
check('AI usage', 'tokens in + out = total', u.tokens.prompt + u.tokens.completion === u.tokens.total);
check('AI usage', 'remaining = allowance − spent', near(u.remainingUsd, Math.max(0, u.budgetUsd - u.spentUsd), 1e-9));

const failed = results.filter((r) => !r.ok && !r.warn), warned = results.filter((r) => !r.ok && r.warn);
for (const r of results) console.log(`${r.ok ? 'ok  ' : r.warn ? 'warn' : 'FAIL'}  [${r.area}] ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
console.log(`\n${results.length - failed.length - warned.length}/${results.length} checks passed${failed.length ? `, ${failed.length} failed` : ''}${warned.length ? `, ${warned.length} warnings` : ''}.`);
process.exitCode = failed.length ? 1 : 0;
