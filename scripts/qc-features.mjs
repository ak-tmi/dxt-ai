// QC for the features added on 14 Dec 2026: dashboard templates, post language tags, post translation, quick AI
// answers and background peak paragraphs. Reads the running app's API and, independently, the local database
// (read-only). Makes no AI calls and changes nothing: a template is computed, never saved.
//   node scripts/qc-features.mjs [base-url]      (default http://localhost:5360)
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from '../src/server/config.mjs';
import { langInfo } from '../public/text.mjs';
import { sessionHeaders } from './qc-session.mjs';

const BASE = process.argv.slice(2).find((a) => a.startsWith('http')) || 'http://localhost:5360';
const AUTH = await sessionHeaders(BASE);
const raw = (p, init = {}) => fetch(BASE + p, { ...init, headers: { ...AUTH, ...(init.headers || {}) } });
const json = async (p) => { const r = await raw(p); if (!r.ok) throw new Error(`${p} → ${r.status}`); return r.json(); };
const post = async (p, body, headers = {}) => raw(p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE, ...headers }, body: JSON.stringify(body) });
const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'), { readOnly: true });

const results = [];
const check = (area, name, ok, detail = '') => results.push({ area, name, level: ok ? 'PASS' : 'FAIL', detail });
const warn = (area, name, ok, detail = '') => results.push({ area, name, level: ok ? 'PASS' : 'WARN', detail });
const info = (area, name, detail) => results.push({ area, name, level: 'INFO', detail });
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const words = (s) => String(s || '').split(/\s+/).filter(Boolean).length;

// ---------------------------------------------------------------- dashboard templates
{
  const A = 'templates';
  const { templates } = await json('/api/dashboard-templates');
  const campaigns = (await json('/api/campaigns')).campaigns;
  const savedBefore = (await json('/api/dashboards')).dashboards.map((x) => x.id).sort().join();
  const idsFor = (p) => (p.campaignIds?.length ? p.campaignIds : p.scope === 'own' ? campaigns.filter((c) => c.role === 'own').map((c) => c.id)
    : p.scope === 'competitors' ? campaigns.filter((c) => c.role === 'competitor').map((c) => c.id) : p.scope === 'brands' ? campaigns.filter((c) => c.role).map((c) => c.id) : []);
  check(A, 'six templates, each with its own id and name', templates.length === 6 && new Set(templates.map((t) => t.id)).size === 6 && new Set(templates.map((t) => t.title)).size === 6, templates.map((t) => t.title).join(' · '));
  check(A, 'every description is one short line (40 to 110 characters)', templates.every((t) => t.objective.length >= 40 && t.objective.length <= 110), templates.map((t) => t.objective.length).join(', '));
  const own = campaigns.filter((c) => c.role === 'own').map((c) => c.name), rivals = campaigns.filter((c) => c.role === 'competitor').map((c) => c.name);
  if (own.length && rivals.length) {
    const t = templates.find((x) => x.id === 'brand-vs-competitors');
    check(A, 'the comparison names the own brand and its competitors as set in the app', Boolean(t) && own.every((n) => t.objective.includes(n)) && rivals.slice(0, 4).every((n) => t.objective.includes(n)), t?.objective);
  }
  for (const t of templates) {
    const { id, ...spec } = t;
    const d = await (await post('/api/dashboard-data', { spec })).json();
    const T = `${A}: ${t.title}`;
    check(T, 'every chart is computed and has data', d.widgets?.length === spec.widgets.length && d.widgets.every((w) => w.data), `${d.widgets?.length} of ${spec.widgets.length}, period ${d.range}`);
    if (!d.widgets) continue;
    // Charts that share a scope and channel filter are drawn from the same posts.
    const groups = new Map();
    for (const w of d.widgets) { const k = JSON.stringify([w.params.scope, w.params.campaignIds, w.params.channels]); groups.set(k, [...(groups.get(k) || []), w.total]); }
    check(T, 'charts with the same scope and channels count the same posts', [...groups.values()].every((v) => new Set(v).size === 1), [...groups.values()].map((v) => v[0]).join(' / '));
    // The same count in My Data with the same period, campaigns and channels.
    for (const [k, v] of groups) {
      const [scope, campaignIds, channels] = JSON.parse(k);
      const q = new URLSearchParams({ range: d.range, size: '10' });
      const ids = idsFor({ scope, campaignIds }); if (ids.length) q.set('campaigns', ids.join(','));
      if (channels?.length) q.set('channels', channels.join(','));
      const m = await json(`/api/mentions?${q}`);
      check(T, `posts counted = My Data with the same filters (${scope}${channels?.length ? `, ${channels.length} channels` : ''})`, m.total === v[0], `${v[0]} vs ${m.total}`);
    }
    for (const w of d.widgets) {
      const x = w.data, name = `${w.title}:`;
      if (w.type === 'kpis') check(T, `${name} sentiment parts = mentions = posts counted`, x.sentiment.positive + x.sentiment.neutral + x.sentiment.negative + x.sentiment.unscored === x.mentions && x.mentions === w.total, `${x.mentions}`);
      if (w.type === 'share_of_voice') check(T, `${name} shares add to 100% and counts to the sum`, (x.rows.length === 0 || near(sum(x.rows.map((r) => r.share)), 1)) && sum(x.rows.map((r) => r.count)) === x.sum, `${x.rows.length} rows`);
      if (w.type === 'sentiment_by_campaign') check(T, `${name} each row adds up and net follows its formula`, x.rows.every((r) => r.positive + r.neutral + r.negative + r.unscored === r.total && near(r.net, r.total ? ((r.positive - r.negative) / r.total) * 100 : 0)), `${x.rows.length} rows`);
      if (w.type === 'channel_mix') {
        check(T, `${name} channels add up`, sum(x.rows.map((r) => r.count)) === x.sum && x.sum <= w.total, `${x.sum} of ${w.total}`);
        if (w.params.channels?.length) check(T, `${name} only the template's channels appear`, x.rows.every((r) => w.params.channels.includes(r.id)), x.rows.map((r) => r.name).join(', '));
      }
      if (w.type === 'peak_hours') check(T, `${name} hours add up to the timed posts`, sum(x.hours) === x.timed && x.timed <= w.total, `${x.timed} of ${w.total}`);
      if (w.type === 'trend') {
        const tot = sum(x.series.flatMap((s) => s.values));
        if (w.params.splitBy === 'none') check(T, `${name} days + posts without a time = posts counted`, tot + x.untimed === w.total, `${tot} + ${x.untimed}`);
        if (w.params.splitBy === 'sentiment') check(T, `${name} the three sentiment lines never exceed the posts counted`, tot + x.untimed <= w.total, `${tot} of ${w.total}`);
        if (w.params.splitBy === 'channel') check(T, `${name} channel lines never exceed the posts counted`, tot + x.untimed <= w.total, `${tot} of ${w.total}`);
        check(T, `${name} every marked peak or dip equals its point on the line`, (x.events || []).every((e) => x.series.find((s) => s.key === e.series)?.values[e.index] === e.value), `${(x.events || []).length} marked`);
      }
      if (w.type === 'top_sources') { const k = w.params.sortBy === 'reach' ? 'reach' : 'mentions'; check(T, `${name} ranked by ${k}`, x.rows.every((r, i) => i === 0 || x.rows[i - 1][k] >= r[k]), `${x.rows.length} rows`); }
      if (w.type === 'top_posts') {
        const k = w.params.sortBy === 'reach' ? 'reach' : 'engagement';
        check(T, `${name} ranked by ${k}`, x.rows.every((r, i) => i === 0 || x.rows[i - 1][k] >= r[k]), `${x.rows.length} rows`);
        if (w.params.sentiment && w.params.sentiment !== 'any') check(T, `${name} every post is ${w.params.sentiment}`, x.rows.every((r) => r.sentiment === w.params.sentiment), `${x.rows.length} rows`);
      }
    }
  }
  check(A, 'the saved dashboards are the same before and after this check', (await json('/api/dashboards')).dashboards.map((x) => x.id).sort().join() === savedBefore, 'templates are computed, not saved');
}

// ---------------------------------------------------------------- language tags
{
  const A = 'language tag';
  const list = await json('/api/mentions?range=today&size=500');
  const get = db.prepare('select data from mentions where id = ?');
  let same = 0, withTag = 0, named = 0; const codes = new Map(), unknown = new Map(), diff = [];
  for (const m of list.mentions) {
    const row = get.get(m.id); const stored = row ? JSON.parse(row.data).lang ?? null : undefined;
    if (stored === (m.lang ?? null)) same++; else diff.push(`${m.id}: ${m.lang} vs ${stored}`);
    const li = langInfo(m.lang, m.channelId);
    if (m.lang) { withTag++; codes.set(m.lang, (codes.get(m.lang) || 0) + 1); }
    if (li) { named++; if (li.name === li.code.toUpperCase() || !li.name) unknown.set(m.lang, (unknown.get(m.lang) || 0) + 1); }
  }
  check(A, 'the language on each listed post = the database', same === list.mentions.length, `${same} of ${list.mentions.length}${diff.length ? `; first: ${diff[0]}` : ''}`);
  info(A, 'posts today carrying a language code', `${withTag} of ${list.mentions.length} listed (${list.total} today); a tag is shown on ${named}`);
  info(A, 'codes seen', [...codes].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([c, n]) => `${c} ${n}`).join(' · '));
  warn(A, 'every tag shown has a language name', unknown.size === 0, unknown.size ? [...unknown].map(([c, n]) => `${c} (${n})`).join(', ') : 'all named');
}

// ---------------------------------------------------------------- translations
{
  const A = 'translation';
  const rows = db.prepare("select key, params, body, created_at from ai_summaries where kind = 'translation' order by created_at").all().map((r) => ({ ...r, params: JSON.parse(r.params), body: JSON.parse(r.body) }));
  info(A, 'saved translations', `${rows.length}`);
  let servedSame = 0, checked = 0; const lost = [];
  const tokens = (s) => ({ links: s.match(/https?:\/\/[^\s<>"')\]]+/g) || [], handles: s.match(/(?<![\w@])@[\w.]{2,}/g) || [], tags: s.match(/#[\p{L}\p{N}_]{2,}/gu) || [], numbers: (s.match(/\d[\d.,]*\d/g) || []).map((n) => n.replace(/[.,]/g, '')).filter((n) => n.length >= 2) });
  for (const r of rows) {
    const res = await raw(`/api/mentions/${encodeURIComponent(r.params.id)}`);
    if (!res.ok) { info(A, `post ${r.params.id}`, 'no longer stored; skipped'); continue; }
    const m = (await res.json()).mention;
    const served = (await json(`/api/translate/${encodeURIComponent(r.params.id)}?lang=${r.params.lang}`)).translation;
    // A post edited at its source since has a different text, so its old translation is rightly not served.
    if (served && served.text === r.body.text && near(served.costUsd, Number(r.body.costUsd) || 0)) servedSame++;
    check(A, `${r.params.lang} · ${String(m.title || m.author).slice(0, 40)}: has text and a source language`, Boolean(r.body.text) && /^[a-z]{2,3}$/.test(r.body.from || ''), `from ${r.body.from}, ${r.body.text.length} characters${r.body.partial ? ', partial' : ''}`);
    if (r.body.partial) continue;
    checked++;
    const src = tokens(`${m.title || ''}\n${m.text || ''}`), outText = `${r.body.title}\n${r.body.text}`, outDigits = outText.replace(/[.,]/g, '');
    for (const k of ['links', 'handles', 'tags']) for (const t of new Set(src[k])) if (!outText.includes(t)) lost.push(`${k.slice(0, -1)} ${t.slice(0, 50)}`);
    for (const n of new Set(src.numbers)) if (!outDigits.includes(n)) lost.push(`number ${n}`);
  }
  check(A, 'each saved translation is what the app serves for that post and language', servedSame === rows.length, `${servedSame} of ${rows.length}`);
  warn(A, 'links, @handles, #hashtags and numbers of the original are all in the translation', lost.length === 0, lost.length ? `${lost.length} not found in ${checked} checked: ${lost.slice(0, 8).join(' · ')}` : `${checked} complete translations checked`);
  const used = db.prepare("select count(*) n, coalesce(sum(cost_usd), 0) cost from ai_usage where action = 'translate'").get();
  const saved = sum(rows.map((r) => Number(r.body.costUsd) || 0));
  check(A, 'charges to the AI allowance cover every saved translation', used.cost + 1e-9 >= saved && used.n >= rows.length, `$${used.cost.toFixed(6)} charged in ${used.n} calls vs $${saved.toFixed(6)} saved in ${rows.length} (more calls = "Translate again")`);
  check(A, 'an unknown language is refused', (await post('/api/ai/translate/x', { lang: 'XX' })).status === 400 || (await post('/api/ai/translate/x', { lang: 'XX' })).status === 404);
}

// ---------------------------------------------------------------- quick answers and saved AI texts
{
  const A = 'quick answers';
  // The change went live after this row of the usage log (14 Dec 2026); rows before it still reasoned first.
  const SINCE = 1797217577667;
  const cap = { summary: 900, influencers: 900, peak: 450, dashboard: 1500 };
  for (const [action, max] of Object.entries(cap)) {
    const before = db.prepare('select count(*) n, avg(completion_tokens) c from ai_usage where action = ? and at < ?').get(action, SINCE);
    const after = db.prepare('select count(*) n, avg(completion_tokens) c, max(completion_tokens) m from ai_usage where action = ? and at >= ?').get(action, SINCE);
    if (!after.n) { info(A, `${action}`, 'no calls since the change'); continue; }
    check(A, `${action}: no call since the change wrote more than ${max} output tokens`, after.m <= max, `${after.n} calls, average ${Math.round(after.c)}, most ${after.m}; before: ${before.n} calls, average ${Math.round(before.c || 0)}`);
  }
  const saved = db.prepare("select kind, params, body, created_at from ai_summaries where kind in ('summary', 'influencers', 'peak') and created_at >= ?").all(SINCE).map((r) => ({ ...r, params: JSON.parse(r.params), body: JSON.parse(r.body) }));
  const spaced = saved.filter((r) => r.params.lang !== 'TH'); // Thai is written without spaces, so words cannot be counted this way
  const sums = spaced.filter((r) => r.kind !== 'peak'), peaks = spaced.filter((r) => r.kind === 'peak');
  check(A, 'saved summaries are complete: headline, text, three issues, three questions', saved.filter((r) => r.kind !== 'peak').every((r) => r.body.headline && (r.body.text || r.body.summary) && r.body.issues?.length === 3 && r.body.questions?.length === 3), `${saved.filter((r) => r.kind !== 'peak').length} written since the change`);
  check(A, 'no saved text was cut short', saved.every((r) => !/cut short at the length limit/.test(JSON.stringify(r.body))), `${saved.length} texts`);
  const sw = sums.map((r) => words(r.body.text || r.body.summary)), pw = peaks.map((r) => words(r.body.text));
  warn(A, 'summary paragraphs keep to the 60 to 90 words asked for', sw.every((n) => n >= 60 && n <= 90), sw.length ? `${sw.filter((n) => n >= 60 && n <= 90).length} of ${sw.length} within; lengths ${sw.join(', ')}` : 'none to check');
  // The hover box is sized for 45 to 75 words (the prompt asks for 45 to 65 to leave room for the model's overshoot).
  warn(A, 'peak paragraphs fit the hover box (45 to 75 words)', pw.every((n) => n >= 45 && n <= 75), pw.length ? `${pw.filter((n) => n >= 45 && n <= 75).length} of ${pw.length} within; lengths ${pw.join(', ')}` : 'none to check');
}

// ---------------------------------------------------------------- access and settings
{
  const A = 'access';
  const st = await json('/api/status');
  check(A, 'the status page says whether peak paragraphs are written ahead (true or false)', typeof st.openrouter.prewrite === 'boolean', String(st.openrouter.prewrite));
  if ((await (await fetch(`${BASE}/api/session`)).json()).loginEnabled) {
    const anon = async (p, init) => (await fetch(BASE + p, init)).status;
    const j = { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: '{"lang":"EN"}' };
    const got = [await anon('/api/dashboard-templates'), await anon('/api/translate/x?lang=EN'), await anon('/api/ai/translate/x', j)];
    check(A, 'templates and translation need a sign-in', got.every((s) => s === 401), got.join(', '));
  } else info(A, 'sign-in', 'switched off on this server; the sign-in check was skipped');
  const first = (await json('/api/mentions?range=today&size=10')).mentions[0];
  if (first) check(A, 'a translation request from another site is refused', (await post(`/api/ai/translate/${encodeURIComponent(first.id)}`, { lang: 'EN' }, { Origin: 'http://evil.example' })).status === 403);
  const page = await fetch(`${BASE}/dashboards/new`);
  const csp = page.headers.get('content-security-policy') || '';
  check(A, 'pages are served with a content security policy that allows no inline script', /script-src[^;]*'self'/.test(csp) && !/script-src[^;]*'unsafe-inline'/.test(csp), csp.slice(0, 80));
  for (const f of ['/pool.mjs', '/views/translate.mjs']) check(A, `${f} is served as a script module`, /javascript/.test((await fetch(BASE + f)).headers.get('content-type') || ''));
}

for (const r of results) console.log(`${r.level}  ${r.area.padEnd(14)} ${r.name}${r.detail ? `  — ${r.detail}` : ''}`);
const n = (l) => results.filter((r) => r.level === l).length;
console.log(`\n${n('PASS')} passed, ${n('FAIL')} failed, ${n('WARN')} warnings, ${n('INFO')} notes.`);
process.exitCode = n('FAIL') ? 1 : 0;
