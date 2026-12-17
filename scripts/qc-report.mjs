// QC of a saved client report deck against the posts in the database. Nothing from src/server/deck/facts.mjs is used
// to recount: every figure is computed here again from the raw rows, then compared with what the report, the page,
// the PowerPoint file and the Google Slides file say.
//   node scripts/qc-report.mjs [report id | report type | all] [--base http://localhost:5360]      (default: the latest deck)
// Types: campaign, competitive, industry, social, mainstream, spokesperson, brand. "all" checks the latest of each.
// It only reads. Posts marked as noise or collected after the report was made can shift a count; the script says so.
import fs from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { sessionHeaders } from './qc-session.mjs';

setDefaultAutoSelectFamilyAttemptTimeout(10000); // the app may be busy building a file
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : d; };
const BASE = opt('--base', 'http://localhost:5360');
const db = new DatabaseSync(process.env.DATA_DIR ? path.join(process.env.DATA_DIR, 'app.db') : new URL('../data/app.db', import.meta.url).pathname, { readOnly: true });
const KINDS = ['campaign', 'competitive', 'industry', 'social', 'mainstream', 'spokesperson', 'brand'], MODULE = { spokesperson: 'figures', brand: 'content' };
if (args[0] === 'all') { // one process per type, so a failure in one does not hide the others
  let bad = 0; for (const k of KINDS) { try { process.stdout.write(execFileSync(process.execPath, [new URL(import.meta.url).pathname, k, '--base', BASE])); } catch (e) { bad++; process.stdout.write(String(e.stdout || e)); } }
  process.exit(bad ? 1 : 0);
}
const latest = (k) => db.prepare("SELECT * FROM reports WHERE params LIKE '%deck%' AND (? = '' OR template = ?) ORDER BY created_at DESC LIMIT 1").get(k, k);
const rep = KINDS.includes(args[0]) ? latest(args[0]) : args[0] ? db.prepare('SELECT * FROM reports WHERE id LIKE ?').get(`${args[0]}%`) : latest('');
if (!rep) { console.error('No report deck found'); process.exit(1); }
const body = JSON.parse(rep.body), { facts: f, copy, theme } = body, kind = rep.template;
// Changes made with the report agent, and the figures the client dictated (they cannot be recounted).
const edits = db.prepare("SELECT COUNT(*) AS n FROM report_revisions WHERE report_id = ? AND undone = 0 AND changes <> '[]'").get(rep.id).n, given = body.given || [];
let pass = 0, fail = 0, warn = 0;
const ok = (name, cond, detail = '') => { cond ? pass++ : fail++; if (!cond) console.log(`FAIL  ${name}${detail ? `: ${detail}` : ''}`); };
const same = (name, a, b, tol = 1e-6) => ok(name, !Number.isFinite(b) ? a === null || a === 0 : Math.abs(a - b) <= tol, `report ${a}, recount ${b}`);
const note = (t) => { warn++; console.log(`NOTE  ${t}`); };
const section = (t) => console.log(`\n${t}`);

const SOCIAL = new Set([1, 2, 6, 7, 11, 12]); // X, Facebook, Instagram, YouTube, TikTok, Lemon8
// ---- the raw posts, as the app shows them (through the API, so excluded accounts and noise are out)
const H = await sessionHeaders(BASE), get = async (p) => { const r = await fetch(BASE + p, { headers: H }); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r; };
const day = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: f.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts * 1000));
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const prevFrom = addDays(f.period.from, -f.period.days), prevTo = addDays(f.period.from, -1);
const camps = (await (await get('/api/campaigns')).json()).campaigns;
const gone = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().some((t) => t.name === 'deleted_posts') ? db.prepare('SELECT id FROM deleted_posts').all().map((r) => r.id) : []);
const all = db.prepare('SELECT ts, data FROM mentions').all().map((r) => ({ ts: r.ts, ...JSON.parse(r.data) })).map((m) => ({ ...m, date: day(m.ts) })).filter((m) => m.date >= prevFrom && m.date <= f.period.to && !gone.has(m.id));
const idOf = (name) => camps.find((c) => c.name === name)?.id;
// Some reports look at social media or at the news only; their totals are counted over those channels.
const NEWS = new Set([3, 8, 9, 10]), every = all, inScope = kind === 'social' || kind === 'brand' ? (m) => SOCIAL.has(m.channelId) : kind === 'mainstream' ? (m) => NEWS.has(m.channelId) : () => true;
const own = all.filter(inScope).filter((m) => m.campaignIds.includes(idOf(f.brand))), cur = own.filter((m) => m.date >= f.period.from), prev = own.filter((m) => m.date <= prevTo);
const sum = (l) => l.reduce((s, m) => s + (m.metrics.engagement || 0), 0), tone = (l, t) => l.filter((m) => m.sentiment === t).length;
const net = (l) => (l.length ? ((tone(l, 'positive') - tone(l, 'negative')) / l.length) * 100 : 0);
const row = (name, r, l) => { same(`${name}: mentions`, r.mentions, l.length); same(`${name}: engagement`, r.engagement, sum(l)); for (const t of ['positive', 'neutral', 'negative']) if (r[t] !== undefined) same(`${name}: ${t}`, r[t], tone(l, t)); if (r.net !== undefined) same(`${name}: net sentiment`, r.net, net(l), 1e-6); };

section(`${rep.title}\n${f.period.label} against ${f.period.prevLabel}; ${cur.length} and ${prev.length} posts held`);
const stored = db.prepare("SELECT body FROM report_assets WHERE report_id = ? AND key = 'filed'").get(rep.id), filed = stored ? JSON.parse(Buffer.from(stored.body).toString('utf8')) : null;
if (kind !== 'industry') {
section('1. Totals, days and channels');
row('This period', f.own.cur, cur); row('Period before', f.own.prev, prev);
same('Mentions change', f.own.mentionsChange, ((cur.length - prev.length) / prev.length) * 100, 1e-6); same('Engagement change', f.own.engagementChange, ((sum(cur) - sum(prev)) / sum(prev)) * 100, 1e-6);
if (f.daily) {
same('Days add up to the total', f.daily.reduce((s, d) => s + d.total, 0), f.own.cur.mentions);
for (const d of f.daily) { same(`Day ${d.date}`, d.total, cur.filter((m) => m.date === d.date).length); same(`Day ${d.date}: lead plus rest`, d.lead + d.rest, d.total); }
}
if (f.channels && kind !== 'competitive') {
same('Channels add up to the total', f.channels.reduce((s, c) => s + c.mentions, 0), f.own.cur.mentions); same('Channel engagement adds up', f.channels.reduce((s, c) => s + c.engagement, 0), f.own.cur.engagement);
for (const c of f.channels) { row(`Channel ${c.name}`, c, cur.filter((m) => m.channelId === c.id)); same(`Channel ${c.name}: before`, c.prevMentions, prev.filter((m) => m.channelId === c.id).length); same(`Channel ${c.name}: share of engagement`, c.shareEngagement, (c.engagement / f.own.cur.engagement) * 100, 1e-6); }
}
}

if (f.themes && f.other) {
section('2. Themes and issues, from the saved filing of each post');
const everyTheme = [...f.themes, f.other];
for (const k of ['mentions', 'engagement', 'positive', 'neutral', 'negative']) same(`Themes plus everything else: ${k}`, everyTheme.reduce((s, t) => s + t[k], 0), f.own.cur[k]);
same('Theme shares add up to 100%', everyTheme.reduce((s, t) => s + t.shareMentions, 0), 100, 1e-6); same('Theme engagement shares add up to 100%', everyTheme.reduce((s, t) => s + t.shareEngagement, 0), f.own.cur.engagement ? 100 : 0, 1e-6);
if (!filed || !Object.keys(filed.posts).length) note('The filing of posts is not saved with this report, so themes were only checked as sums');
else {
  const un = cur.filter((m) => !filed.posts[m.id]); if (un.length) note(`${un.length} posts arrived after the report was made`);
  // Posts filed by search terms carry no number; they belong to the lead story or to the term fallback.
  const at = (l, k, i) => l.filter((m) => filed.posts[m.id]?.[k] === i), blank = cur.filter((m) => filed.posts[m.id]?.[0] === null).length; let over = 0;
  for (const t of f.themes) { const i = filed.themes.indexOf(t.name), l = at(cur, 0, i); if (t.mentions !== l.length) { over += t.mentions - l.length; } else row(`Theme ${t.name}`, t, l); }
  const rest = at(cur, 0, -1).length; over += f.other.mentions - rest;
  same('Posts filed by search terms are all accounted for', over, blank);
  for (const s of f.issues || []) { const i = filed.issues.indexOf(s.name), l = at(cur, 1, i), b = cur.filter((m) => filed.posts[m.id]?.[1] === null).length; if (s.mentions === l.length) row(`Issue ${s.name}`, s, l); else ok(`Issue ${s.name}: mentions`, s.mentions >= l.length && s.mentions - l.length <= b, `report ${s.mentions}, filed ${l.length}`); same(`Issue ${s.name}: days add up`, s.daily.reduce((a, n) => a + n, 0), s.mentions); }
}
if (f.burst && f.daily) { const t = f.themes.find((x) => x.name === f.burst.name), w = f.burst.withoutCur; same('Without the burst: mentions', w.mentions, f.own.cur.mentions - t.mentions); same('Without the burst: engagement', w.engagement, f.own.cur.engagement - t.engagement); for (const k of ['positive', 'negative', 'neutral']) same(`Without the burst: ${k}`, w[k], f.own.cur[k] - t[k]); same('Without the burst: net sentiment', w.net, ((w.positive - w.negative) / w.mentions) * 100, 1e-6); same('Days: burst adds up', f.daily.reduce((s, d) => s + d.lead, 0), t.mentions); }
}

if (kind !== 'industry') {
section('3. Competitors');
let vm = 0, ve = 0;
for (const v of f.versus) { const l = all.filter(inScope).filter((m) => m.campaignIds.includes(idOf(v.name))); row(`${v.name} this period`, v.cur, l.filter((m) => m.date >= f.period.from)); row(`${v.name} before`, v.prev, l.filter((m) => m.date <= prevTo)); vm += v.cur.mentions; ve += v.cur.engagement; }
for (const v of f.versus) { same(`${v.name}: share of voice`, v.sov, (v.cur.mentions / vm) * 100, 1e-6); same(`${v.name}: share of engagement`, v.soe, (v.cur.engagement / ve) * 100, 1e-6); }
if (f.burst) same('Share of voice without the burst', f.sovWithoutBurst, (f.burst.withoutCur.mentions / (vm - f.burst.mentions)) * 100, 1e-6);
for (const n of f.noise || []) { const ids = new Set(filed?.noise?.find((x) => x.brand === n.brand)?.ids || []); if (ids.size) { const l = all.filter(inScope).filter((m) => ids.has(m.id)); same(`${n.brand}, posts about something else`, n.mentions, l.length); same(`${n.brand}, engagement on them`, n.engagement, sum(l)); } }
}

if (kind === 'campaign') {
section('4. Voices and content');
for (const k of ['mentions', 'engagement']) same(`Voice groups add up: ${k}`, f.voices.reduce((s, v) => s + v[k], 0), f.own.cur[k]);
for (const v of f.voices) for (const a of v.top) { const l = cur.filter((m) => m.author === a.author && m.channel === a.channel); same(`${a.author}: posts`, a.posts, l.length); same(`${a.author}: engagement`, a.engagement, sum(l)); }
const byId = new Map(all.map((m) => [m.id, m])), best = cur.slice().sort((a, b) => b.metrics.engagement - a.metrics.engagement)[0];
same('First content card is the most engaged post', f.content[0].engagement, best.metrics.engagement);
for (const k of copy.content.cards) { const p = f.content.find((x) => x.id === k.id), m = byId.get(k.id); ok(`Card ${k.title}: post, platform, date and engagement`, m && p.engagement === m.metrics.engagement && p.channel === m.channel && p.date === m.date && p.author === m.author && p.url === m.url, JSON.stringify(p)); ok(`Card ${k.title}: link`, /^https?:\/\//.test(p.url || '')); }
const cardIds = new Set(copy.content.cards.map((k) => k.id)), low = Math.min(...f.content.slice(0, 4).map((x) => x.engagement)); if (edits) note(`Changed ${edits} times by the agent, so the cards need not be the four most engaged posts`); else ok('Cards are the four most engaged posts', f.content.filter((x) => x.engagement > low).every((x) => cardIds.has(x.id)));
} else { section(`4. ${rep.title.replace(/,.*/, '')}: its own figures`); (await import('./qc-report-kinds.mjs'))[kind]({ f, copy, filed, all: every, cur, prev, own, idOf, ok, same, row, sum, tone, net, note, NEWS, SOCIAL, db }); }

section('5. Every number in the words');
const { createNumberCheck, checkCopy } = await import('../src/server/deck/copy.mjs');
const mod = kind === 'campaign' ? null : await import(`../src/server/deck/${MODULE[kind] || kind}.mjs`), recheck = mod ? mod.words.check : checkCopy;
const { wordsOf, drawReport } = await import('../src/server/deck/index.mjs'), numbers = createNumberCheck(f, wordsOf(kind).sheet(f)), mine = (l) => l.filter((x) => !given.includes(x));
if (given.length) note(`Figures dictated by the client, not in the data: ${given.join(', ')}`);
const bad = mod ? () => [] : (t) => mine(numbers(t)), words = []; (function walk(x, p) { if (typeof x === 'string') { if (!/\.(id|level|name|tag|verdict)$/.test(p)) words.push([p, x]); } else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, `${p}.${k}`); })(copy, '');
for (const [p, t] of words) { const w = bad(t); ok(`Numbers in ${p}`, !w.length, `${w.join(', ')} in "${t}"`); ok(`${p}: no five-digit number without a comma`, !/(?<![\d,.])(?!20[2-3]\d\b)\d{4,}(?![\d,])/.test(t), t); }
const extra = []; (function walk(x, p) { if (typeof x === 'string') { if (!/\.(id|visual)$/.test(p)) extra.push([p, x]); } else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, `${p}.${k}`); })({ own: body.own, labels: body.labels, title: body.coverTitle }, 'added');
for (const [p, t] of extra) { const w = mine(numbers(t)); ok(`Numbers in ${p}`, !w.length, `${w.join(', ')} in "${t}"`); ok(`${p}: no five-digit number without a comma`, !/(?<![\d,.])(?!20[2-3]\d\b)\d{4,}(?![\d,])/.test(t), t); }
// A change may run a little past the length the writer aims for, when it still fits the page; dictated figures are named above.
const left = recheck(copy, f).problems.filter((p) => !(edits && (/^too long/.test(p.problem) || (/^numbers not in the facts/.test(p.problem) && !mine(numbers(p.text || '')).length)))), blank = left.filter((p) => p.problem === 'missing' || p.path === 'actions.items');
ok('Copy passes the app’s own check again', left.length === blank.length, JSON.stringify(left)); if (blank.length) note(`Not written: ${blank.map((p) => p.path).join(', ')}`);

section('6. The three formats say the same');
const deck = await (await get(`/api/reports/${rep.id}/deck`)).json();
ok('No text runs out of its box', deck.overflow.length === 0, JSON.stringify(deck.overflow));
const textOf = (els) => els.flatMap((e) => (e.t === 'text' ? e.paras.map((p) => (p.runs ? p.runs.map((r) => r.text).join('') : p.text)) : e.t === 'group' ? textOf(e.els) : e.t === 'table' ? [e.head, ...e.rows].flat().map((c) => (typeof c === 'string' ? c : c.text)) : []));
const norm = (s) => s.replace(/\s+/g, ' ').trim(), un = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qcdeck-'));
const drawn = drawReport(body, deck.assets).slides.flatMap((s) => s.els.filter((e) => e.t === 'chart'));
for (const [kind, q] of [['PowerPoint', ''], ['Google Slides', '?for=slides']]) {
  const file = path.join(tmp, `${kind[0]}.pptx`); fs.writeFileSync(file, Buffer.from(await (await get(`/api/reports/${rep.id}/deck.pptx${q}`)).arrayBuffer()));
  const names = execFileSync('unzip', ['-Z1', file]).toString().split('\n'), read = (n) => execFileSync('unzip', ['-p', file, n], { maxBuffer: 1e8 }).toString('utf8');
  ok(`${kind}: ${deck.slides.length} slides`, names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length === deck.slides.length);
  const charts = names.filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n)).length; ok(kind === 'PowerPoint' ? 'PowerPoint: charts are real charts with their data' : 'Google Slides: charts are drawn from shapes, so they stay editable', kind === 'PowerPoint' ? charts === drawn.length && names.filter((n) => /embeddings\/.*\.xlsx$/.test(n)).length === charts : charts === 0, `${charts} charts`);
  for (const s of deck.slides) {
    const xml = read(`ppt/slides/slide${s.no}.xml`), have = norm([...xml.matchAll(/<a:p>(.*?)<\/a:p>/gs)].map((p) => un([...p[1].matchAll(/<a:t>(.*?)<\/a:t>/gs)].map((t) => t[1]).join(''))).join(' ¶ '));
    const els = kind === 'PowerPoint' ? s.els.filter((e) => e.t !== 'group') : s.els, miss = textOf(els).map(norm).filter((t) => t && !have.includes(t));
    ok(`${kind} slide ${s.no}: same words and figures as the page`, !miss.length, miss.slice(0, 3).join(' | '));
    ok(`${kind} slide ${s.no}: no picture of text or chart`, (xml.match(/<p:pic>/g) || []).length <= s.els.filter((e) => e.t === 'image').length);
  }
  // Charts in PowerPoint: the numbers behind them.
  if (kind === 'PowerPoint') {
    const vals = (n) => [...read(n).matchAll(/<c:ser>(.*?)<\/c:ser>/gs)].map((x) => [...x[1].slice(x[1].indexOf('<c:val>')).matchAll(/<c:v>(.*?)<\/c:v>/g)].map((v) => Number(v[1])));
    const got = names.filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n)).flatMap(vals), near = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 0.06 || Math.abs(x * 100 - b[i]) < 0.06);
    for (const e of drawn) for (const x of e.series) ok(`PowerPoint chart "${e.name}", ${x.name}: holds the page's figures`, got.some((g) => near(g, x.values)), JSON.stringify(x.values.slice(0, 4)));
  }
}
fs.rmSync(tmp, { recursive: true });
ok('Brand look: logo and colour', Boolean(deck.assets.logo) && /^[0-9A-F]{6}$/.test(theme.colors.primary));
console.log(`\n${pass} passed, ${fail} failed, ${warn} notes`);
process.exit(fail ? 1 : 0);
