// End-to-end: the real server against the local mock DXT360 + OpenRouter.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startMock } from '../scripts/mock-dxt360.mjs';
import { createServer } from '../src/server/index.mjs';
import { usual } from './sample-pptx.mjs';

const SECRET = { DXT360_USERNAME: 'mock-user', DXT360_PASSWORD: 'pw-SHOULD-NEVER-LEAK-91', DXT360_API_KEY: 'appcode-SHOULD-NEVER-LEAK-77', OPENROUTER_API_KEY: 'sk-or-SHOULD-NEVER-LEAK-55', YOUTUBE_API_KEY: 'yt-SHOULD-NEVER-LEAK-33' };
let mock, app, base;
const port = 20000 + Math.floor(Math.random() * 20000);
const logs = [];

before(async () => {
  const mockPort = port + 1;
  mock = await startMock(mockPort);
  const orig = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(orig)) console[k] = (...a) => logs.push(a.join(' '));
  app = await createServer({
    env: { PORT: String(port), LOGIN: '0', SYNC_PAGE_DELAY_MS: '0', AI_RATE_PER_MIN: '120', REQUEST_RATE_PER_MIN: '2000', WEBHOOK_RETRY_MS: '10,10', TAG_ENABLED: '0', DXT360_BASE_URL: `http://127.0.0.1:${mockPort}`, OPENROUTER_BASE_URL: `http://127.0.0.1:${mockPort}/openrouter`, YOUTUBE_API_BASE_URL: `http://127.0.0.1:${mockPort}/youtube` },
    secrets: { values: SECRET, sources: { DXT360_USERNAME: 'env', DXT360_PASSWORD: 'env', DXT360_API_KEY: 'env', OPENROUTER_API_KEY: 'env' } },
    storeFile: ':memory:',
  });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${port}`;
  // First request starts the background sync; wait until the 7-day window is stored.
  for (let i = 0; i < 50; i++) {
    const m = (await (await fetch(`${base}/api/overview?range=7d`)).json()).meta;
    if (m.complete) break;
    await app.sync.run();
  }
});
after(async () => { await app.close(); mock.close(); });

const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers }, body: JSON.stringify(body) });
const allText = [];
const get = async (p, init) => { const r = await fetch(base + p, init); const t = await r.text(); allText.push(t); return { r, t, j: (() => { try { return JSON.parse(t); } catch { return null; } })() }; };

test('security headers on every response', async () => {
  const { r } = await get('/');
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self' 'sha256-/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
});

test('DNS rebinding: unknown Host header is refused', async () => {
  // fetch() cannot override Host, so use node:http directly.
  const status = (host) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/api/status', headers: { Host: host } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  assert.equal(await status(`attacker.example:${port}`), 421);
  assert.equal(await status(`localhost:${port}`), 200);
});

test('CSRF: writes without a same-origin Origin are blocked', async () => {
  assert.equal((await post('/api/excluded', { channelId: 3, author: 'x' }, { Origin: 'https://evil.example' })).status, 403);
  const r = await fetch(base + '/api/excluded', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
});

test('input limits: wrong content type, oversized body, bad params', async () => {
  assert.equal((await fetch(base + '/api/excluded', { method: 'POST', headers: { Origin: base, 'Content-Type': 'text/plain' }, body: 'x' })).status, 415);
  assert.equal((await post('/api/excluded', { author: 'x'.repeat(70 * 1024), channelId: 3 })).status, 413);
  assert.equal((await get('/api/overview?range=forever')).r.status, 400);
  assert.equal((await get('/api/mentions?channel=99')).r.status, 400);
  assert.equal((await get('/api/overview?campaigns=1,2,abc')).r.status, 400);
});

test('static files: no path traversal, no access to server code or data', async () => {
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2fsrc/server/secrets.mjs', '/data/app.db', '/.env.local']) {
    const { r, t } = await get(p);
    assert.ok(r.status === 404 || !t.includes('"dependencies"'), `${p} leaked`);
    assert.ok(!t.includes('keychainSet'), `${p} served server code`);
  }
  const vendor = await get('/vendor/preact.mjs');
  assert.equal(vendor.r.status, 200);
});

test('data endpoints: totals tally and exclusions apply everywhere', async () => {
  const ov = (await get('/api/overview?range=7d')).j.overview;
  const m = (await get('/api/mentions?range=7d&size=100')).j;
  assert.equal(ov.total, m.total);
  assert.equal(Object.values(m.channelCounts).reduce((a, b) => a + b, 0), m.total);
  const victim = m.mentions[0];
  assert.equal((await post('/api/excluded', { channelId: victim.channelId, author: victim.author, mentionId: victim.id })).status, 201);
  const after = (await get('/api/overview?range=7d')).j.overview;
  const removed = m.mentions.filter((x) => x.channelId === victim.channelId && x.author === victim.author).length;
  assert.ok(after.total <= ov.total - removed && after.total < ov.total);
  const csv = (await get('/api/export.csv?range=7d')).t;
  assert.ok(!csv.split('\n').some((l) => l.includes(`,${victim.author},`)), 'excluded account left out of CSV');
  assert.equal(csv.trim().split('\r\n').length - 1, after.total, 'CSV rows = visible mentions');
  assert.match(csv.split('\r\n')[1], /^"?\d\d-\d\d-20\d\d \d\d:\d\d/, 'dates in an export are day first');
});

test('My Data: sentiment counts cover every matching mention, not just the page', async () => {
  const ov = (await get('/api/overview?range=7d')).j.overview;
  const small = (await get('/api/mentions?range=7d&size=10')).j;
  const big = (await get('/api/mentions?range=7d&size=500')).j;
  assert.deepEqual(small.sentimentCounts, big.sentimentCounts, 'page size does not change the tally');
  const s = small.sentimentCounts;
  assert.equal(s.positive + s.neutral + s.negative + s.unscored, small.total);
  assert.equal(s.positive, ov.sentiment.positive); assert.equal(s.negative, ov.sentiment.negative); assert.equal(s.neutral, ov.sentiment.neutral);
  const tally = { positive: 0, neutral: 0, negative: 0, unscored: 0 };
  for (const m of big.mentions) tally[m.sentiment in tally ? m.sentiment : 'unscored']++;
  if (big.mentions.length === big.total) assert.deepEqual(tally, s);
  const neg = (await get('/api/mentions?range=7d&sentiment=negative&size=10')).j;
  assert.equal(neg.sentimentCounts.negative, neg.total);
});

test('media type filter: photos, videos and text only split every post once, and pick by kind', async () => {
  const all = (await get('/api/mentions?range=7d&size=500')).j;
  const kind = (m) => (m.media?.video || m.type === 'video' ? 'video' : m.image || m.media?.images?.length ? 'photo' : 'text');
  const n = {};
  for (const k of ['photo', 'video', 'text']) {
    const r = (await get(`/api/mentions?range=7d&size=500&media=${k}`)).j;
    n[k] = r.total;
    assert.ok(r.mentions.every((m) => kind(m) === k), `${k}: every post is of that kind`);
  }
  assert.equal(n.photo + n.video + n.text, all.total, 'the three add up to all posts');
  assert.equal((await get('/api/mentions?range=7d&size=1&media=photo,video')).j.total, n.photo + n.video, 'two kinds: either');
  assert.equal((await get('/api/mentions?range=7d&size=1&media=photo,video,text')).j.total, all.total, 'all three: no filter');
  assert.equal((await get('/api/mentions?range=7d&size=1&media=bogus')).j.total, all.total, 'unknown kinds are ignored');
});

test('XLS export: a valid workbook with one row per visible mention', async () => {
  const zlib = await import('node:zlib');
  const r = await fetch(base + '/api/export.xlsx?range=7d&channel=3');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /spreadsheetml\.sheet/);
  assert.match(r.headers.get('content-disposition'), /\.xlsx/);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.readUInt32LE(0), 0x04034b50, 'zip container');
  const files = {};
  for (let o = 0; buf.readUInt32LE(o) === 0x04034b50;) {
    const size = buf.readUInt32LE(o + 18), nlen = buf.readUInt16LE(o + 26), elen = buf.readUInt16LE(o + 28);
    const name = buf.subarray(o + 30, o + 30 + nlen).toString();
    const data = buf.subarray(o + 30 + nlen + elen, o + 30 + nlen + elen + size);
    files[name] = zlib.inflateRawSync(data).toString();
    o += 30 + nlen + elen + size;
  }
  assert.ok(files['xl/workbook.xml'] && files['[Content_Types].xml']);
  const sheet = files['xl/worksheets/sheet1.xml'];
  const want = (await get('/api/mentions?range=7d&channel=3&size=10')).j.total;
  assert.equal((sheet.match(/<row /g) || []).length - 1, want, 'rows = filtered mentions');
  assert.match(sheet, /<autoFilter ref="A1:R\d+"\/>/);
  assert.ok(!/<f>/.test(sheet), 'no formulas');
});

test('sync: first request reports progress, then the window is complete and counts match the mock', async () => {
  const { j } = await get('/api/overview?range=7d');
  assert.equal(j.meta.complete, true);
  assert.ok(j.meta.stored >= j.overview.total);
  const multi = (await get('/api/mentions?range=7d&size=100')).j.mentions.filter((m) => m.campaignIds.length > 1);
  assert.ok(multi.length > 0, 'mentions matching two campaigns keep both');
  const one = (await get(`/api/overview?range=7d&campaigns=101`)).j.overview;
  assert.ok(one.campaigns.every((c) => c.id === 101), 'campaign filter counts only the selected campaign');
});

test('delete, restore and purge round trip', async () => {
  const m = (await get('/api/mentions?range=7d&size=10')).j;
  const ids = m.mentions.slice(0, 2).map((x) => x.id);
  assert.equal((await (await post('/api/deleted', { ids })).json()).deleted, 2);
  assert.equal((await get('/api/mentions?range=7d&size=10')).j.total, m.total - 2);
  assert.equal((await (await post('/api/deleted/restore', { ids: [ids[0]] })).json()).restored, 1);
  assert.equal((await (await post('/api/deleted/purge', { ids: [ids[1]] })).json()).purged, 1);
  assert.equal((await get('/api/deleted')).j.deleted.length, 0);
  assert.equal((await get('/api/mentions?range=7d&size=10')).j.total, m.total - 1, 'purged post stays hidden');
});

test('AI: summary, streamed chat and report go through the server only', async () => {
  const s = await (await post('/api/ai/summary', { range: 'today', lang: 'ID' })).json();
  assert.match(s.text, /mock AI/);
  const chat = await (await post('/api/ai/chat', { range: 'today', messages: [{ role: 'user', content: 'hi' }] })).text();
  assert.match(chat, /event: meta/);
  assert.match(chat, /event: chunk/);
  assert.match(chat, /event: done/);
  assert.equal((await post('/api/ai/chat', { range: 'today', messages: [] })).status, 400);
  const rep = await (await post('/api/reports', { template: 'mydata', range: '7d', filters: { channel: '3' } })).json();
  assert.ok(rep.report.id);
  assert.equal((await post('/api/reports', { template: 'nope', range: '7d' })).status, 400);
  // My Data "Generate report": the report covers only the mentions the filters show.
  const want = (await get('/api/mentions?range=7d&channel=3&sentiment=negative&size=10')).j.total;
  const fr = await (await post('/api/reports', { template: 'mydata', range: '7d', filters: { channel: '3', sentiment: 'negative' } })).json();
  assert.equal(fr.report.params.total, want);
  assert.match(fr.report.params.filters, /Online Media · negative only/);
  assert.match(fr.report.title, /^My Data report · /);
  const none = await post('/api/reports', { template: 'mydata', range: '7d', filters: { q: 'zzzz-no-such-term' } });
  assert.equal(none.status, 400);
  const tl = (await get('/api/reports/templates')).j.templates;
  assert.ok(!tl.some((x) => x.id === 'mydata'), 'the filter-only template stays out of the Report Library');
});

test('AI usage: each generation is logged with tokens and cost, counted down from the allowance', async () => {
  // The AI test above made 5 generations that succeeded: a summary and its claim check, a chat answer and two My Data
  // reports (the two rejected report requests made no AI call). The mock charges 1,200 + 300 tokens and $0.0081 each,
  // and the claim check 700 + 20 tokens.
  const u = (await get('/api/usage')).j;
  assert.equal(u.budgetUsd, 10);
  assert.equal(u.generations, 5);
  assert.equal(u.tokens.prompt, 5500); assert.equal(u.tokens.completion, 1220); assert.equal(u.tokens.total, 6720);
  const spent = u.spentUsd;
  assert.ok(Math.abs(spent - 0.0348) < 1e-9, String(spent));
  assert.ok(Math.abs(u.remainingUsd - (10 - spent)) < 1e-9);
  assert.equal(u.estimated, 0, 'costs came from the provider');
  assert.deepEqual(u.byAction.map((x) => x.action).sort(), ['chat', 'mydata-report', 'summary']);
  assert.ok(Math.abs(u.byAction.reduce((a, x) => a + x.costUsd, 0) - u.spentUsd) < 1e-9, 'actions add up to the total');
  assert.equal(u.byAction.reduce((a, x) => a + x.generations, 0), u.generations);
  // A cached summary costs nothing.
  await post('/api/ai/summary', { range: 'today', lang: 'ID' });
  assert.equal((await get('/api/usage')).j.generations, 5);
  // Allowance: validated, saved; restart counts from zero again.
  assert.equal((await post('/api/usage/budget', { budgetUsd: 0.1 })).status, 400);
  assert.equal((await (await post('/api/usage/budget', { budgetUsd: 25 })).json()).budgetUsd, 25);
  assert.equal((await post('/api/usage/budget', { budgetUsd: 5 }, { Origin: 'http://evil.example' })).status, 403);
  const r = await (await post('/api/usage/restart', {})).json();
  assert.equal(r.spentUsd, 0); assert.equal(r.generations, 0);
  await post('/api/usage/budget', { budgetUsd: 10 });
});

test('saved summaries: same settings reuse the stored summary at no cost; regenerate writes a new one', async () => {
  const gens = async () => (await get('/api/usage')).j.generations;
  const body = { range: '7d', lang: 'TH', campaigns: [101, 102] };
  const g0 = await gens();
  const a = await (await post('/api/ai/summary', body)).json();
  assert.equal(a.saved, false); assert.ok(a.basis.total >= 0);
  const b = await (await post('/api/ai/summary', { ...body, campaigns: [102, 101] })).json();
  assert.equal(b.saved, true, 'campaign order does not matter'); assert.equal(b.headline, a.headline);
  assert.equal(await gens(), g0 + 2, 'the reuse made no AI call (writing and the claim check: two)');
  assert.equal((await (await post('/api/ai/summary', { ...body, lang: 'ID' })).json()).saved, false, 'another language is another summary');
  const r = await (await post('/api/ai/summary', { ...body, refresh: true })).json();
  assert.equal(r.saved, false); assert.equal(await gens(), g0 + 6);
  // My Data summary: same filters open the saved report; Regenerate makes a new one.
  const f = { template: 'mydata', range: '7d', filters: { channel: '3', sentiment: 'negative', q: '', scope: 'all' } };
  const r1 = await (await post('/api/reports', f)).json();
  const r2 = await (await post('/api/reports', { ...f, filters: { ...f.filters, scope: 'mentions' } })).json();
  assert.equal(r2.saved, true, 'scope only matters with a search term'); assert.equal(r2.report.id, r1.report.id);
  const r3 = await (await post('/api/reports', { ...f, refresh: true })).json();
  assert.equal(r3.saved, false); assert.notEqual(r3.report.id, r1.report.id);
  assert.equal((await (await post('/api/reports', f)).json()).report.id, r3.report.id, 'the newest one is the saved one now');
});

test('peak summaries: one AI paragraph per chart point, saved and reused', async () => {
  const gens = async () => (await get('/api/usage')).j.generations;
  const ov = (await get('/api/overview?range=7d')).j.overview;
  const b = ov.trend.buckets.find((x) => x.total > 0);
  const body = { range: '7d', lang: 'EN', key: b.key, kind: 'peak' };
  const g0 = await gens();
  const a = await (await post('/api/ai/peak', body)).json();
  assert.equal(a.saved, false); assert.ok(a.text.length > 20); assert.ok(!/^#/.test(a.text), 'headings stripped');
  const again = await (await post('/api/ai/peak', body)).json();
  assert.equal(again.saved, true); assert.equal(again.text, a.text);
  assert.equal(await gens(), g0 + 1, 'reuse is free');
  assert.ok((await get('/api/usage')).j.byAction.some((x) => x.action === 'peak'));
  // A widget-scoped point is a different summary; bad input is refused.
  assert.equal((await (await post('/api/ai/peak', { ...body, params: { scope: 'all', channels: [3] }, series: 'all' })).json()).saved, false);
  assert.equal((await post('/api/ai/peak', { ...body, kind: 'boom' })).status, 400);
  assert.equal((await post('/api/ai/peak', { ...body, key: '../x' })).status, 400);
  assert.equal((await post('/api/ai/peak', { ...body, key: '1999-01-01' })).status, 400, 'no mentions behind that point');
});

test('brand roles: own brand and competitors are tagged, saved and given to the AI', async () => {
  const c0 = (await get('/api/campaigns')).j.campaigns;
  assert.ok(c0.every((c) => c.role === null), 'no BYD in the mock, so no default roles');
  const set = await (await post('/api/brand-roles', { own: [101], competitors: [102, 103, 101, 999] })).json();
  const role = Object.fromEntries(set.campaigns.map((c) => [c.id, c.role]));
  assert.equal(role[101], 'own'); assert.equal(role[102], 'competitor'); assert.equal(role[103], 'competitor');
  assert.ok(!set.campaigns.some((c) => c.id === 999));
  assert.equal(set.campaigns[0].id, 101, 'own brand listed first');
  assert.equal((await post('/api/brand-roles', { own: [101] }, { Origin: 'http://evil.example' })).status, 403);
});

test('deck report: made, shown, branded and downloaded as PowerPoint and Google Slides', async () => {
  const made = await post('/api/reports', { template: 'campaign', range: '7d' }), j = await made.json();
  assert.equal(made.status, 201, JSON.stringify(j)); const id = j.report.id;
  const d = (await get(`/api/reports/${id}/deck`)).j;
  assert.equal(d.slides.length, 12); assert.deepEqual(d.overflow, []);
  assert.ok(!JSON.stringify(d.slides).includes('987,654'), 'an invented number never reaches a page'); assert.ok(d.replaced > 0);
  for (const q of ['', '?for=slides']) {
    const r = await fetch(`${base}/api/reports/${id}/deck.pptx${q}`), b = Buffer.from(await r.arrayBuffer());
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /presentationml/); assert.equal(b.subarray(0, 2).toString(), 'PK'); assert.equal(b.includes('ppt/charts/chart1.xml'), !q);
  }
  assert.equal((await get(`/api/reports/${id}/asset/filed`)).r.status, 404, 'the filing is not a picture'); assert.equal((await get('/api/reports/nope/deck')).r.status, 404);
  assert.equal((await post('/api/brand', { color: 'red' })).status, 400); assert.equal((await post('/api/brand', { color: '#112233' }, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await post('/api/brand', { name: 'Acme', color: '#112233' })).status, 200); assert.equal((await get('/api/brand')).j.color.replace('#', ''), '112233');
});

test('report agent: a change is streamed, kept with its author, counted in the list and undone', async () => {
  const edit = async (id, prompt, h) => { const r = await post(`/api/reports/${id}/edit`, { prompt }, h), t = await r.text(); return { status: r.status, t, steps: [...t.matchAll(/"name":"(\w+)"/g)].map((m) => m[1]), done: JSON.parse(/event: done\ndata: (.*)/.exec(t)?.[1] || 'null') }; };
  const list = async () => (await get('/api/reports')).j.reports;
  const r0 = (await list()).find((r) => r.params.format === 'deck'), deck = async () => (await get(`/api/reports/${r0.id}/deck`)).j; assert.equal(r0.revisions, 0);
  const first = await deck(), e = await edit(r0.id, 'Remove the competitor page and shorten the headline');
  assert.equal(e.status, 200, e.t); assert.equal(e.done.changed, true); assert.deepEqual([e.steps[0], e.steps.at(-1)], ['reading', 'saving']);
  const now = await deck(); assert.equal(now.slides.length, first.slides.length - 1); assert.ok(!now.slides.some((s) => s.id === 'versus')); assert.ok(now.leftOut.length); { const x = (await list()).find((r) => r.id === r0.id); assert.equal(x.revisions, 1); assert.equal(x.revisedBy, 'demo', 'the signed-in user, not the agent'); assert.equal(x.params.by, 'demo'); }
  assert.equal((await edit(r0.id, 'What is this?')).done.changed, false); assert.equal((await list()).find((r) => r.id === r0.id).revisions, 1, 'a question is not a revision');
  const log = (await get(`/api/reports/${r0.id}/revisions`)).j.revisions; assert.equal(log.length, 2); assert.ok(!JSON.stringify(log).includes('"before"'));
  assert.equal((await edit(r0.id, 'Invent a number')).done.changed, false); assert.ok(!JSON.stringify(await deck()).includes('987,654'));
  assert.equal((await post(`/api/reports/${r0.id}/undo`, {})).status, 200); assert.equal((await deck()).slides.length, first.slides.length); assert.equal((await post(`/api/reports/${r0.id}/undo`, {})).status, 400);
  assert.equal((await post(`/api/reports/${r0.id}/edit`, { prompt: ' ' })).status, 400); assert.equal((await post('/api/reports/nope/edit', { prompt: 'x' })).status, 404); assert.equal((await post(`/api/reports/${r0.id}/edit`, { prompt: 'x' }, { Origin: 'http://evil.example' })).status, 403);
  const c = (await get(`/api/reports/${r0.id}/cover`)).j; assert.equal(c.slide.id, 'cover'); assert.equal(c.pages, first.slides.length);
});

test('permanent changes: kept with their wording, made in every new report and named there, and stopped again', async () => {
  const deck = (await get('/api/reports')).j.reports.find((r) => r.params.format === 'deck').id, revs = async () => (await get(`/api/reports/${deck}/revisions`)).j.revisions, rules = async () => (await get('/api/reports/standing')).j.standing;
  const del = (id, h = {}) => fetch(`${base}/api/reports/standing/${id}`, { method: 'DELETE', headers: { Origin: base, ...h } });
  const spent = async () => (await get('/api/usage')).j.spentUsd, s0 = await spent(); await (await post(`/api/reports/${deck}/edit`, { prompt: 'Shorten the headline' })).text();
  const r = (await revs()).at(-1); assert.equal(r.changed, true); assert.equal(r.rule, null);
  assert.ok(r.costUsd > 0); assert.ok(Math.abs(r.costUsd - ((await spent()) - s0)) < 1e-9, 'the cost shown is what the request added to the usage log');
  const word = async (revision) => post(`/api/reports/${deck}/wording`, { revision }), w = await (await word(r.id)).json(), s1 = await spent(); assert.deepEqual(w, { text: 'Shorten the headline of the period in short', fits: true });
  assert.deepEqual(await (await word(r.id)).json(), w); assert.equal(await spent(), s1, 'the wording is kept, so asking again costs nothing'); assert.equal((await word(999999)).status, 404); assert.equal((await rules()).length, 0, 'nothing is permanent until it is saved'); r.standing = w.text;
  const made = await post('/api/reports/standing', { text: r.standing, revision: r.id }); assert.equal(made.status, 201); const rule = (await made.json()).standing;
  assert.equal((await revs()).at(-1).rule, rule.id); assert.equal((await post('/api/reports/standing', { text: r.standing.toUpperCase() })).status, 409); assert.equal((await post('/api/reports/standing', { text: ' ' })).status, 400);
  assert.equal((await post('/api/reports/standing', { text: 'x' }, { Origin: 'http://evil.example' })).status, 403); assert.equal((await del(rule.id, { Origin: 'http://evil.example' })).status, 403); assert.equal((await rules()).length, 1);
  // a report of another type gets it too, next to a rule that has nothing to do there
  await post('/api/reports/standing', { text: 'Do nothing at all' });
  const id = (await (await post('/api/reports', { template: 'social', range: '7d' })).json()).report.id, d = (await get(`/api/reports/${id}/deck`)).j, p = (await get(`/api/reports/${id}`)).j.report.params;
  assert.equal(d.slides.find((s) => s.id === 'summary').title, '[mock AI] A shorter headline'); assert.deepEqual(d.overflow, []);
  assert.deepEqual(p.standing.map((x) => [x.text, x.changes.length]), [[r.standing, 1], ['Do nothing at all', 0]]); assert.ok(p.standing[0].costUsd > 0);
  assert.equal((await get('/api/reports')).j.reports.find((x) => x.id === id).revisions, 0, 'made at creation, so not a revision');
  // reports written as text as well; a saved one is not given back once the list is different
  const text = async () => (await post('/api/reports', { template: 'mydata', range: '7d' })).json(), a = await text(), again = await text(); assert.match(a.report.body, /^\[mock AI\] A first line/); assert.equal(a.report.params.standing.length, 2); assert.equal(again.saved, true);
  for (const x of await rules()) assert.equal((await del(x.id)).status, 200); assert.equal((await del(rule.id)).status, 404); assert.equal((await revs()).at(-1).rule, null);
  const plain = await text(); assert.equal(plain.saved, false); assert.ok(!/A first line/.test(plain.report.body)); assert.equal(plain.report.params.standing, undefined);
  await post(`/api/reports/${deck}/undo`, {});
});

test('report templates: uploaded, picked for a new report, changed beside the report and through the agent, undone', async () => {
  const up = (buf, name, h = {}) => fetch(`${base}/api/report-templates`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Origin: base, 'X-File-Name': encodeURIComponent(name), ...h }, body: buf });
  const list = async () => (await get('/api/report-templates')).j, deck = async (id) => (await get(`/api/reports/${id}/deck`)).j, log = async (id) => (await get(`/api/reports/${id}/revisions`)).j.revisions;
  assert.equal((await up(usual(), 'x.pptx', { Origin: 'http://evil.example' })).status, 403); assert.equal((await up(Buffer.from('nope'), 'x.pptx')).status, 400); assert.equal((await up(Buffer.alloc(0), 'x.pptx')).status, 400); assert.match(await (await up(usual(), 'old.ppt')).text(), /Save the file as .pptx/);
  assert.equal((await post('/api/report-templates', { url: 'https://evil.example/presentation/d/x' })).status, 400);
  const r = await up(usual(), 'Rumah Gaya ✓.pptx'), { id } = await r.json(); assert.equal(r.status, 201); const b = (await (await up(usual({ accent: '00897B' }), 'Green.pptx')).json()).id;
  const l = await list(); assert.equal(l.default, 'standard'); assert.deepEqual(l.templates.map((t) => t.name), ['Brand look', 'Rumah Gaya ✓', 'Green']);
  assert.equal((await get(`/api/report-templates/${id}/preview`)).j.slides.length, 2); assert.equal((await get('/api/report-templates/nope/preview')).r.status, 404); assert.equal((await get(`/api/report-templates/${id}/asset/a9`)).r.status, 404);
  assert.equal((await post('/api/reports', { template: 'social', range: '7d', look: 'nope' })).status, 404);
  const rep = (await (await post('/api/reports', { template: 'social', range: '7d', look: id })).json()).report.id, d0 = await deck(rep); assert.equal(d0.template.id, id); assert.deepEqual(d0.overflow, []);
  // beside the report: no AI, still a revision by the signed-in user
  const spent = async () => (await get('/api/usage')).j.spentUsd, s0 = await spent(); assert.equal((await post(`/api/reports/${rep}/template`, { id: b })).status, 200); assert.equal(await spent(), s0);
  const d1 = await deck(rep), last = (await log(rep)).at(-1); assert.equal(d1.template.name, 'Green'); assert.deepEqual(d1.slides.map((s) => s.title), d0.slides.map((s) => s.title)); assert.equal(last.user, 'demo'); assert.equal(last.changed, true);
  assert.equal((await post(`/api/reports/${rep}/template`, { id: b })).status, 400); assert.equal((await post(`/api/reports/${rep}/template`, { id: 'standard' }, { Origin: 'http://evil.example' })).status, 403);
  // through the agent
  await (await post(`/api/reports/${rep}/edit`, { prompt: 'Use the brand look template' })).text(); assert.equal((await deck(rep)).template.id, 'standard'); assert.ok((await spent()) > s0);
  await post(`/api/reports/${rep}/undo`, {}); assert.equal((await deck(rep)).template.id, b); await post(`/api/reports/${rep}/undo`, {}); assert.equal((await deck(rep)).template.id, id);
  const f = Buffer.from(await (await fetch(`${base}/api/reports/${rep}/deck.pptx`)).arrayBuffer()); assert.equal(f.subarray(0, 2).toString(), 'PK');
  // the default, taken from a report; new reports start with it; removing it falls back and leaves reports alone
  assert.equal((await post('/api/report-template-default', { report: rep })).status, 200); assert.equal((await list()).default, id);
  const next = (await (await post('/api/reports', { template: 'social', range: '7d' })).json()).report.id; assert.equal((await deck(next)).template.id, id);
  assert.equal((await post(`/api/report-templates/${id}`, { name: 'House', color: '#1B5E20' })).status, 200); const del = (x, h = {}) => fetch(`${base}/api/report-templates/${x}`, { method: 'DELETE', headers: { Origin: base, ...h } });
  assert.equal((await del(id, { Origin: 'http://evil.example' })).status, 403); for (const x of [id, b]) assert.equal((await del(x)).status, 200); assert.equal((await del(id)).status, 404);
  assert.equal((await list()).default, 'standard'); assert.equal((await deck(rep)).template.name, 'Rumah Gaya ✓');
});

test('new report with the agent: a description becomes a plan, the plan can be changed, and the report follows it', async () => {
  const ask = async (b, h) => { const r = await post('/api/ai/report-plan', b, h); return { s: r.status, j: await r.json() }; }, spent = async () => (await get('/api/usage')).j.spentUsd;
  assert.equal((await ask({ prompt: ' ' })).s, 400); assert.equal((await ask({ prompt: 'x' }, { Origin: 'http://evil.example' })).s, 403);
  const n0 = (await get('/api/reports')).j.reports.length, s0 = await spent(), q = await ask({ prompt: 'hello' }); assert.equal(q.j.plan, null); assert.match(q.j.reply, /What is the report for/);
  const a = await ask({ prompt: 'How do we compare with a competitor?' }), s1 = await spent(); assert.ok(Math.abs(s1 - s0 - a.j.costUsd - q.j.costUsd) < 1e-9); assert.ok(a.j.costUsd > 0);
  assert.equal(a.j.plan.template, 'competitive'); assert.equal(a.j.plan.look, 'standard'); assert.deepEqual(a.j.plan.outline.map((x) => x.id || x.label), ['cover', 'summary', 'actions', 'about', 'Content plan']);
  const b = await ask({ prompt: 'Make it a month', current: a.j.plan }); assert.equal(b.j.plan.range, '30d'); assert.deepEqual(b.j.plan.outline, a.j.plan.outline); assert.equal(b.j.plan.title, a.j.plan.title);
  assert.equal((await get('/api/reports')).j.reports.length, n0, 'planning writes no report');
  const made = await post('/api/reports', { ...a.j.plan }), j = await made.json(); assert.equal(made.status, 201, JSON.stringify(j)); assert.equal(j.report.title, 'A sample plan');
  const d = (await get(`/api/reports/${j.report.id}/deck`)).j; assert.ok(d.slides.some((x) => /^own/.test(x.id))); assert.ok(!d.slides.some((x) => x.id === 'channels')); assert.deepEqual(d.overflow, []);
});

test('report outline: pages left out, moved and added at creation; a default is saved and cleared', async () => {
  const tpl = async () => (await get('/api/reports/templates')).j.templates.find((t) => t.id === 'campaign'), outline = [{ id: 'themes' }, { id: 'summary' }, { own: true, label: 'Content plan', ask: 'Ideas for next week' }];
  assert.equal((await tpl()).outline, null); assert.equal((await post('/api/reports/outline', { template: 'campaign', outline })).status, 200); assert.equal((await tpl()).outline.length, 4);
  const made = await (await post('/api/reports', { template: 'campaign', range: '7d', outline })).json(), d = (await get(`/api/reports/${made.report.id}/deck`)).j;
  assert.deepEqual(d.slides.map((s) => s.label).slice(2), [d.slides[2].label, 'Content plan']); assert.equal(d.slides.length, 4); assert.equal(made.report.params.missing, undefined);
  await post('/api/reports/outline', { template: 'campaign', outline: null }); assert.equal((await tpl()).outline, null); assert.equal((await post('/api/reports/outline', { template: 'nope', outline })).status, 400);
});

test('engagement and comments are read for social posts only', async () => {
  const news = (await get('/api/mentions?range=7d&size=10&channel=3')).j.mentions[0];
  assert.equal((await (await post('/api/posts/engagement', { ids: [news.id] })).json()).results[0].status, 'not-social');
  assert.equal((await (await post('/api/posts/comments', { ids: [news.id] })).json()).results[0].status, 'not-social');
});

test('deck reports: every type in the Report Library is made, and shares one reading of the posts', async () => {
  const all = (await get('/api/reports/templates')).j.templates; assert.equal(all.length, 7); assert.ok(all.every((t) => t.deck));
  for (const t of all.filter((x) => x.id !== 'campaign')) {
    const made = await post('/api/reports', { template: t.id, range: '7d' }), j = await made.json(); assert.equal(made.status, 201, `${t.id}: ${JSON.stringify(j)}`);
    const d = (await get(`/api/reports/${j.report.id}/deck`)).j; assert.ok(d.slides.length >= 7, `${t.id}: ${d.slides.length} pages`); assert.deepEqual(d.overflow, [], t.id);
    assert.ok(!/undefined|NaN|\[object/.test(JSON.stringify(d.slides)), `${t.id}: a value is missing on a page`);
    for (const q of ['', '?for=slides']) { const r = await fetch(`${base}/api/reports/${j.report.id}/deck.pptx${q}`); assert.equal(r.status, 200, t.id); assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 2).toString(), 'PK'); }
    const text = (await get(`/api/reports/${j.report.id}`)).j.report.body; assert.ok(text.length > 100 && !/undefined|\[object/.test(text), `${t.id}: ${text.slice(0, 200)}`);
  }
});

test('dashboards: AI builder (describe and interview), widget data tallies, save, edit, delete', async () => {
  // Describe mode builds at once; unknown or empty widgets from the AI are dropped by the validator.
  const built = await (await post('/api/ai/dashboard', { mode: 'prompt', messages: [{ role: 'user', content: 'brand vs competitors this week' }] })).json();
  assert.equal(built.error, undefined, built.error);
  assert.equal(built.type, 'dashboard');
  assert.deepEqual(built.spec.widgets.map((w) => w.type), ['kpis', 'share_of_voice', 'trend']);
  // Interview mode asks first, then builds once objective and background are answered.
  const q = await (await post('/api/ai/dashboard', { mode: 'interview', messages: [{ role: 'user', content: 'compare with competitors' }] })).json();
  assert.equal(q.type, 'question'); assert.ok(q.suggestions.length);
  const done = await (await post('/api/ai/dashboard', { mode: 'interview', messages: [{ role: 'user', content: 'compare with competitors' }, { role: 'assistant', content: q.question }, { role: 'user', content: 'the PR team' }] })).json();
  assert.equal(done.type, 'dashboard');
  assert.equal((await post('/api/ai/dashboard', { mode: 'prompt', messages: [] })).status, 400);
  assert.ok((await get('/api/usage')).j.byAction.some((x) => x.action === 'dashboard'), 'builder calls count toward AI usage');

  // Widget data adds up.
  const spec = { title: 'QC board', range: '7d', widgets: [
    { type: 'kpis', params: { scope: 'all' } }, { type: 'share_of_voice', params: { scope: 'all' } }, { type: 'sentiment_by_campaign', params: { scope: 'all' } },
    { type: 'trend', params: { scope: 'all', splitBy: 'sentiment' } }, { type: 'trend', params: { scope: 'all' } }, { type: 'channel_mix', params: { scope: 'all' } },
    { type: 'peak_hours', params: { scope: 'all' } }, { type: 'top_sources', params: { scope: 'all' } }, { type: 'top_posts', params: { scope: 'all', sentiment: 'negative' } },
    { type: 'topic_tracker', params: { scope: 'all', terms: ['sample'] } }] };
  const data = (await (await post('/api/dashboard-data', { spec })).json()).widgets;
  const total = (await get('/api/mentions?range=7d&size=10')).j.total;
  const [kpi, sov, sbc, trS, tr, mix, peak, , posts] = data;
  assert.equal(kpi.data.mentions, total);
  const ks = kpi.data.sentiment; assert.equal(ks.positive + ks.neutral + ks.negative + ks.unscored, total);
  assert.ok(Math.abs(sov.data.rows.reduce((a, r) => a + r.share, 0) - 1) < 1e-9, 'shares add to 100%');
  assert.equal(sov.data.rows.reduce((a, r) => a + r.count, 0), sov.data.sum);
  for (const r of sbc.data.rows) assert.equal(r.positive + r.neutral + r.negative + r.unscored, r.total);
  const timed = tr.data.series[0].values.reduce((a, b) => a + b, 0);
  assert.equal(timed + tr.data.untimed, total, 'trend covers every timed mention');
  const bySent = trS.data.series.reduce((a, x) => a + x.values.reduce((p, q) => p + q, 0), 0);
  assert.ok(bySent <= timed, 'sentiment lines never exceed the timed mentions');
  if (!ks.unscored) assert.equal(bySent, timed, 'with every mention scored, the sentiment lines add up to the trend');
  assert.equal(mix.data.sum, total);
  assert.equal(peak.data.hours.reduce((a, b) => a + b, 0), peak.data.timed);
  assert.ok(posts.data.rows.every((m) => m.sentiment === 'negative'));

  // Save, list, edit, delete.
  const saved = (await (await post('/api/dashboards', { spec: built.spec })).json()).dashboard;
  assert.ok(saved.id); assert.equal(saved.widgets.length, 3);
  assert.ok((await get('/api/dashboards')).j.dashboards.some((d) => d.id === saved.id));
  const edited = (await (await post(`/api/dashboards/${saved.id}`, { spec: { ...saved, title: 'Renamed', widgets: saved.widgets.slice(0, 1) } })).json()).dashboard;
  assert.equal(edited.title, 'Renamed'); assert.equal(edited.widgets.length, 1);
  assert.equal((await post('/api/dashboards', { spec: { title: 'empty', widgets: [] } })).status, 400);
  assert.equal((await post('/api/dashboards', { spec: built.spec }, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await (await fetch(`${base}/api/dashboards/${saved.id}`, { method: 'DELETE', headers: { Origin: base } })).json()).removed, true);
  assert.equal((await get(`/api/dashboards/${saved.id}`)).r.status, 404);
});

test('comparison view: campaigns side by side, this period against the previous one', async () => {
  const c = (await get('/api/compare?range=7d')).j;
  const total = (await get('/api/mentions?range=7d&size=10')).j.total;
  assert.equal(c.totals.cur.mentions, total, 'current period = the 7-day total');
  assert.ok(Math.abs(c.rows.reduce((a, r) => a + r.cur.share, 0) - 1) < 1e-9, 'shares add to 100%');
  assert.equal(c.rows.reduce((a, r) => a + r.cur.mentions, 0), c.totals.sumCur);
  for (const r of c.rows) {
    assert.equal(r.cur.positive + r.cur.neutral + r.cur.negative + r.cur.unscored, r.cur.mentions);
    assert.equal(Object.values(r.cur.channels).reduce((a, b) => a + b, 0), r.cur.mentions, 'channels add up per campaign');
  }
  assert.equal(c.trend.total.cur.length, c.trend.keys.length); assert.equal(c.trend.total.prev.length, c.trend.keys.length);
  assert.equal(c.trend.total.cur.reduce((a, b) => a + b.mentions, 0), c.totals.cur.mentions, 'the chart covers every mention of the period');
  assert.ok(Date.parse(c.periods.prev.to) - Date.parse(c.periods.prev.from) === Date.parse(c.periods.cur.to) - Date.parse(c.periods.cur.from), 'both periods are the same length');
});

test('public API: key required, ten endpoints agree with the app, 50 messages per call, campaign scope', async () => {
  const key = (await (await post('/api/keys', { name: 'test key' })).json()).key;
  assert.match(key, /^dxt_/);
  assert.ok(!(await get('/api/keys')).t.includes(key), 'the key is never listed again');
  const H = { headers: { Authorization: `Bearer ${key}` } };
  assert.equal((await get('/api/v1/summary')).r.status, 401);
  assert.equal((await get('/api/v1/summary', { headers: { Authorization: 'Bearer dxt_wrongwrongwrongwrongwrongwrongwrong' } })).r.status, 401);
  const total = (await get('/api/mentions?range=7d&size=10')).j.total;
  const sum = (await get('/api/v1/summary?range=7d', H)).j;
  assert.equal(sum.data.messages, total);
  const s = sum.data.sentiment; assert.equal(s.positive + s.neutral + s.negative + s.unscored, total);
  // Messages: capped at 50, and paging by cursor returns every message exactly once.
  const first = (await get('/api/v1/messages?range=7d&limit=500', H)).j;
  assert.equal(first.data.length, Math.min(50, total)); assert.equal(first.meta.total, total);
  const seen = new Set(first.data.map((m) => m.id)); let cur = first.meta.nextCursor, guard = 0;
  while (cur && guard++ < 100) { const p = (await get(`/api/v1/messages?range=7d&limit=50&cursor=${encodeURIComponent(cur)}`, H)).j; for (const m of p.data) { assert.ok(!seen.has(m.id), 'no repeats'); seen.add(m.id); } cur = p.meta.nextCursor; }
  assert.equal(seen.size, total);
  assert.equal((await get('/api/v1/messages?cursor=nonsense', H)).r.status, 400);
  // The aggregates add up to the same total.
  assert.equal((await get('/api/v1/summary-per-day?range=7d', H)).j.data.reduce((a, d) => a + d.messages, 0), total);
  assert.equal((await get('/api/v1/channels?range=7d', H)).j.data.reduce((a, d) => a + d.messages, 0), total);
  const sov = (await get('/api/v1/share-of-voice?range=7d', H)).j;
  assert.equal(sov.data.reduce((a, d) => a + d.messages, 0), sov.meta.campaignMatches);
  assert.ok(Math.abs(sov.data.reduce((a, d) => a + d.share, 0) - 100) < 0.5);
  for (const c of (await get('/api/v1/sentiment?range=7d', H)).j.data) assert.equal(c.positive + c.neutral + c.negative + c.unscored, c.messages);
  const wc = (await get('/api/v1/word-cloud?range=7d&limit=10', H)).j;
  assert.ok(wc.data.length > 0 && wc.data.length <= 10); assert.ok(wc.data[0].messages >= wc.data[wc.data.length - 1].messages);
  const users = (await get('/api/v1/top-users?range=7d&limit=5', H)).j;
  assert.ok(users.data.length <= 5); assert.ok(users.data.every((u, i) => !i || users.data[i - 1].messages >= u.messages)); assert.equal(users.meta.rankedBy, 'messages');
  assert.equal((await get('/api/v1/top-influencers?range=7d&by=engagement', H)).j.meta.rankedBy, 'engagement');
  assert.equal((await get('/api/v1/campaigns', H)).j.data.length, (await get('/api/campaigns')).j.campaigns.length);
  // A key limited to one campaign sees only that campaign.
  const scoped = (await (await post('/api/keys', { name: 'one campaign', campaigns: [102] })).json()).key;
  const S = { headers: { Authorization: `Bearer ${scoped}` } };
  assert.deepEqual((await get('/api/v1/campaigns', S)).j.data.map((c) => c.id), [102]);
  assert.equal((await get('/api/v1/summary?campaigns=101', S)).r.status, 403);
  assert.deepEqual((await get('/api/v1/summary', S)).j.meta.campaigns, [102]);
  // Revoking stops it at once; key management itself needs the app's own page.
  const id = (await get('/api/keys')).j.keys.find((k) => k.name === 'one campaign').id;
  await fetch(`${base}/api/keys/${id}`, { method: 'DELETE', headers: { Origin: base } });
  assert.equal((await get('/api/v1/summary', S)).r.status, 401);
  assert.equal((await post('/api/keys', { name: 'x' }, { Origin: 'http://evil.example' })).status, 403);
});

test('AI connector (MCP): initialise, list tools, call tools with a key', async () => {
  const key = (await (await post('/api/keys', { name: 'connector' })).json()).key;
  const rpc = async (body, headers = {}) => { const r = await fetch(`${base}/api/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...headers }, body: JSON.stringify(body) }); return { status: r.status, j: r.status === 200 ? await r.json() : null }; };
  const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  assert.equal(init.j.result.protocolVersion, '2025-03-26'); assert.ok(init.j.result.capabilities.tools);
  assert.equal((await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const tools = (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).j.result.tools;
  assert.deepEqual(tools.map((t) => t.name), ['list_campaigns', 'campaign_summary', 'search_messages', 'compare_campaigns', 'top_influencers']);
  const total = (await get('/api/mentions?range=7d&size=10')).j.total;
  const call = async (name, args) => { const r = (await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } })).j.result; return { ...r, data: r.isError ? null : JSON.parse(r.content[0].text) }; };
  const sum = await call('campaign_summary', { range: '7d' });
  assert.equal(sum.data.data.summary.messages, total);
  assert.equal(sum.data.data.byChannel.reduce((a, c) => a + c.messages, 0), total);
  const one = await call('campaign_summary', { range: '7d', campaign: 'Sample Brand' });
  assert.deepEqual(one.data.meta.campaigns, [101], 'a campaign can be named');
  assert.deepEqual((await call('campaign_summary', { campaign: 'https://app.example/campaigns/102/overview' })).data.meta.campaigns, [102], 'or pasted as a URL');
  assert.equal((await call('campaign_summary', { campaign: 'No Such Campaign' })).isError, true);
  assert.ok((await call('search_messages', { range: '7d', limit: 500 })).data.data.length <= 50);
  assert.ok((await call('compare_campaigns', { range: '7d' })).data.data.length > 0);
  assert.ok((await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'delete_everything' } })).j.error);
  assert.ok((await rpc({ jsonrpc: '2.0', id: 5, method: 'resources/list' })).j.error);
  assert.deepEqual((await get('/api/keys')).j.tools, tools.map((t) => t.name), 'Setup lists the tools the connector has');
  // No key, or a page on another site: refused.
  assert.equal((await fetch(`${base}/api/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await rpc({ jsonrpc: '2.0', id: 6, method: 'ping' }, { Origin: 'http://evil.example' })).status, 403);
});

test('webhooks: signed deliveries, retries, test button, unsafe addresses refused', async () => {
  const crypto = await import('node:crypto');
  const got = []; let failNext = 0;
  const rx = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { got.push({ headers: req.headers, body: b }); if (failNext > 0) { failNext--; res.writeHead(500); } else res.writeHead(204); res.end(); }); });
  await new Promise((r) => rx.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${rx.address().port}/hook`;
  try {
    for (const bad of ['http://example.com/hook', 'https://10.0.0.5/hook', 'https://user:pw@example.com/x', 'ftp://example.com', 'not a url']) assert.equal((await post('/api/webhooks', { url: bad, events: ['mentions.new'] })).status, 400, bad);
    assert.equal((await post('/api/webhooks', { url, events: [] })).status, 400);
    const made = await (await post('/api/webhooks', { url, events: ['mentions.new', 'mention.negative'] })).json();
    assert.match(made.secret, /^whsec_/);
    assert.ok(!(await get('/api/webhooks')).t.includes(made.secret), 'the secret is never listed again');
    // Test button: one signed delivery.
    const t = await (await post(`/api/webhooks/${made.id}/test`, {})).json();
    assert.equal(t.ok, true); assert.equal(got.length, 1);
    const d = got[0];
    const want = `sha256=${crypto.createHmac('sha256', made.secret).update(`${d.headers['x-dxt-timestamp']}.${d.body}`).digest('hex')}`;
    assert.equal(d.headers['x-dxt-signature'], want, 'signature verifies with the secret');
    assert.equal(d.headers['x-dxt-event'], 'webhook.test'); assert.equal(JSON.parse(d.body).event, 'webhook.test');
    // New mentions: one delivery per subscribed event; a failing receiver is retried with the same delivery id.
    got.length = 0; failNext = 1;
    const mk = (id, sentiment) => ({ id, publishedAt: new Date().toISOString(), channel: 'X (Twitter)', channelId: 1, author: 'a', title: '', text: 'x'.repeat(900), url: 'https://x.com/a', sentiment, campaignIds: [101], metrics: { engagement: 3, reach: 9 } });
    await app.hooks.onNewMentions([mk('n1', 'negative'), mk('n2', 'positive')]);
    const events = got.map((g) => g.headers['x-dxt-event']);
    assert.deepEqual(events, ['mentions.new', 'mentions.new', 'mention.negative'], 'first try failed and was retried');
    assert.equal(got[0].headers['x-dxt-delivery'], got[1].headers['x-dxt-delivery'], 'a retry keeps the delivery id');
    const body = JSON.parse(got[1].body);
    assert.equal(body.data.count, 2); assert.equal(body.data.mentions[0].text.length, 280, 'text is cut to a preview');
    assert.equal(JSON.parse(got[2].body).data.count, 1);
    const log = (await get('/api/webhooks')).j.deliveries;
    assert.ok(log.some((x) => x.error === 'answered 500' && x.attempt === 1)); assert.ok(log.some((x) => !x.error && x.attempt === 2));
    assert.equal((await post('/api/webhooks', { url, events: ['mentions.new'] }, { Origin: 'http://evil.example' })).status, 403);
  } finally { rx.close(); }
});

test('quota: deleting posts and removing a campaign return quota; a full quota pauses collection', async () => {
  const q0 = (await get('/api/quota')).j;
  assert.equal(q0.messages.limit, 500_000); assert.equal(q0.campaigns.limit, 50);
  assert.equal(q0.campaigns.used, (await get('/api/campaigns')).j.campaigns.length);
  assert.ok(q0.messages.used >= (await get('/api/mentions?range=7d&size=10')).j.total, 'every shown message counts');
  assert.equal(q0.messages.remaining, q0.messages.limit - q0.messages.used);
  // Deleting returns message quota at once; restoring uses it again.
  const two = (await get('/api/mentions?range=7d&size=10')).j.mentions.slice(0, 2).map((m) => m.id);
  const del = await (await post('/api/deleted', { ids: two })).json();
  assert.equal(del.returned, 2); assert.equal(del.quota.messages.used, q0.messages.used - 2);
  assert.equal((await (await post('/api/deleted/restore', { ids: two })).json()).quota.messages.used, q0.messages.used);
  // Removing a campaign returns its slot and the messages that belong only to it.
  const before7 = (await get('/api/overview?range=7d')).j.overview.total;
  const rem = await (await post('/api/campaigns/103/remove', {})).json();
  assert.equal(rem.returned.campaigns, 1); assert.ok(rem.returned.messages > 0);
  assert.equal(rem.quota.campaigns.used, q0.campaigns.used - 1); assert.equal(rem.quota.messages.used, q0.messages.used - rem.returned.messages);
  const list = (await get('/api/campaigns')).j;
  assert.ok(!list.campaigns.some((c) => c.id === 103)); assert.deepEqual(list.removed.map((c) => c.id), [103]);
  const after7 = (await get('/api/overview?range=7d')).j.overview;
  assert.ok(after7.total < before7, 'its mentions leave the dashboards');
  assert.ok(!after7.campaigns.some((c) => c.id === 103));
  assert.equal((await get('/api/mentions?range=7d&campaigns=103&size=10')).r.status, 400, 'it can no longer be selected');
  // The campaign limit is enforced on restore.
  assert.equal((await post('/api/quota', { messages: 500_000, campaigns: q0.campaigns.used - 1 })).status, 200);
  assert.equal((await post('/api/campaigns/103/restore', {})).status, 400);
  await post('/api/quota', { messages: 500_000, campaigns: 50 });
  const back = await (await post('/api/campaigns/103/restore', {})).json();
  assert.equal(back.quota.campaigns.used, q0.campaigns.used); assert.equal(back.quota.messages.used, q0.messages.used);
  for (let i = 0; i < 20 && !(await get('/api/overview?range=7d')).j.meta.complete; i++) await app.sync.run();
  assert.equal((await get('/api/overview?range=7d')).j.overview.total, before7, 'restored in full');
  // A full message quota pauses collection until space is freed.
  const full = await (await post('/api/quota', { messages: q0.messages.used, campaigns: 50 })).json();
  assert.equal(full.messages.full, true); assert.equal(full.collecting, false);
  assert.equal((await get('/api/status')).j.sync.paused, true);
  const freed = await (await post('/api/deleted', { ids: two })).json();
  assert.equal(freed.quota.messages.full, false, 'deleting frees space');
  await post('/api/deleted/restore', { ids: two });
  await post('/api/quota', { messages: 500_000, campaigns: 50 });
  await new Promise((r) => setTimeout(r, 10));
  // Limits are validated, and changing them needs the app's own page.
  assert.equal((await post('/api/quota', { messages: 5, campaigns: 50 })).status, 400);
  assert.equal((await post('/api/quota', { messages: 1000, campaigns: 0 })).status, 400);
  assert.equal((await post('/api/quota', { messages: 1000, campaigns: 5 }, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await post('/api/campaigns/999/remove', {})).status, 404);
});

// Sets the AI credits allowance so that what is left is `left` (USD); returns a function that puts it back.
async function creditsLeft(left) {
  const was = app.store.kvGet('aiBudgetUsd'), u = (await get('/api/usage')).j;
  app.store.kvSet('aiBudgetUsd', String(Math.max(1e-9, u.spentUsd + left)));
  return () => app.store.kvSet('aiBudgetUsd', was ?? '');
}

test('AI tagging: entities in nine groups and image objects, counted against posts, charged to the AI credits', async () => {
  assert.equal((await get('/api/tagging')).j.enabled, false, 'off in this test server until switched on');
  assert.equal((await get('/api/entities?range=7d')).j.coverage.tagged, 0);
  assert.equal((await post('/api/tagging', { enabled: true }, { Origin: 'http://evil.example' })).status, 403);
  const usage0 = (await get('/api/usage')).j.spentUsd;
  const on = await (await post('/api/tagging', { enabled: true, window: '7d' })).json();
  assert.equal(on.enabled, true); assert.equal(on.window, '7d');
  for (let i = 0; i < 200 && (await get('/api/tagging')).j.running; i++) await app.tagger.done();
  const st = (await get('/api/tagging')).j;
  assert.equal(st.entities.pending, 0); assert.equal(st.objects.pending, 0); assert.equal(st.error, null);
  // Entities: every shown post is tagged; names tie back to the posts that contain them.
  const total = (await get('/api/mentions?range=7d&size=10')).j.total;
  const e = (await get('/api/entities?range=7d')).j;
  assert.deepEqual(e.coverage, { tagged: total, total });
  assert.equal(Object.keys(e.groupNames).length, 9);
  const brand = e.rows.find((r) => r.name === 'Sample Brand');
  assert.equal(brand.group, 'ORGANIZATION', '"ORG" from the model is mapped to the Organization group');
  assert.equal(brand.messages, (await get('/api/mentions?range=7d&size=10&scope=mentions&q=' + encodeURIComponent('"Sample Brand"'))).j.total);
  assert.equal(brand.positive + brand.neutral + brand.negative + brand.unscored, brand.messages);
  const loc = e.rows.filter((r) => r.name.toLowerCase() === 'bandung');
  assert.equal(loc.length, 1, 'the same name in different casing is one entity'); assert.equal(loc[0].group, 'LOCATION');
  assert.ok(!e.rows.some((r) => r.name === 'dropped' || r.name === 'x'), 'unknown groups and one-letter names are dropped');
  assert.ok((await get('/api/entities?range=7d&group=location')).j.rows.every((r) => r.group === 'LOCATION'));
  // Objects: one analysis per distinct picture; a rejected picture is marked done with no labels.
  const o = (await get('/api/objects?range=7d')).j;
  assert.equal(o.coverage.tagged, o.coverage.withImage); assert.ok(o.coverage.withImage > 0);
  assert.deepEqual(o.rows.map((r) => r.label).sort(), ['car', 'charging station', 'road'], 'labels are lower-cased and de-duplicated; one with markup is dropped');
  const news = (await get('/api/mentions?range=7d&size=500&channel=3')).j.mentions;
  assert.equal(o.rows.find((r) => r.label === 'car').images, news.filter((m) => m.image && !m.image.includes('broken')).length);
  const distinct = new Set(news.map((m) => m.image).filter(Boolean)).size;
  assert.equal(st.calls, Math.ceil(total / 8) + distinct - 1, 'one paid request per 8 posts, plus one per distinct picture (the rejected one is not charged)');
  assert.ok(Math.abs(st.spentUsd - (0.0002 * total + 0.0001 * (distinct - 1))) < 1e-6, `spend ${st.spentUsd}`);
  // Tagging is charged to the AI credits, under its own line in the usage log.
  const u = (await get('/api/usage')).j;
  assert.ok(Math.abs(u.spentUsd - usage0 - st.spentUsd) < 1e-6, 'every tagging request is charged to the AI credits');
  assert.ok(u.byAction.some((x) => x.action === 'tagging'));
  // With no AI credits left nothing more is read.
  const restore = await creditsLeft(0);
  assert.equal((await get('/api/tagging')).j.capReached, true); restore();
  await post('/api/tagging', { enabled: false, window: 'today' });
});

test('video: what is said is transcribed and summarised on demand, saved, validated and charged once', async () => {
  const yt = (await get('/api/mentions?range=7d&size=500&channel=7')).j.mentions;
  const ok = yt.find((m) => m.media?.video?.id.startsWith('mockvid')), priv = yt.find((m) => m.media?.video?.id.startsWith('privvid'));
  assert.ok(ok && priv, 'the mock has readable and unreadable videos');
  assert.deepEqual((await get(`/api/video/${ok.id}`)).j, { supported: true, key: `yt:${ok.media.video.id}`, kind: 'youtube', analysis: null, error: null });
  const before = (await get('/api/usage')).j;
  const first = await (await post(`/api/ai/video/${ok.id}`, { lang: 'EN' })).json();
  assert.equal(first.saved, false); assert.equal(first.analysis.language, 'Indonesian'); assert.equal(first.analysis.length, '01:30'); assert.equal(first.analysis.speech, true);
  assert.equal(first.analysis.transcript.split('\n').length, 3);
  assert.ok(!/[<>]/.test(first.analysis.transcript), 'markup in what was said is removed');
  // The summary is checked against the campaign list and the transcript's own times.
  const sm = first.analysis.summary;
  assert.deepEqual(sm.mentions, [{ campaignId: 101, name: 'Sample Brand', said: 'It launches a new model.', sentiment: 'positive', at: '00:12' }], 'unknown brands and duplicates are dropped');
  assert.equal(sm.tone, 'neutral', 'an unknown tone falls back to neutral'); assert.deepEqual(sm.keyPoints, ['New model', 'Price cut', '3']);
  assert.ok(Math.abs(first.analysis.costUsd - 0.0032) < 1e-9);
  const after = (await get('/api/usage')).j;
  assert.equal(after.generations - before.generations, 2, 'two paid steps: the transcript and the summary');
  assert.ok(Math.abs(after.spentUsd - before.spentUsd - 0.0032) < 1e-9);
  assert.equal(after.byAction.find((x) => x.action === 'video').label, 'Video audio analysis');
  // Asking again costs nothing; another language pays for a new summary only.
  const again = await (await post(`/api/ai/video/${ok.id}`, { lang: 'EN' })).json();
  assert.equal(again.saved, true); assert.equal((await get('/api/usage')).j.generations, after.generations);
  const th = await (await post(`/api/ai/video/${ok.id}`, { lang: 'TH' })).json();
  assert.equal(th.saved, false); assert.equal((await get('/api/usage')).j.generations, after.generations + 1);
  assert.equal((await get(`/api/video/${ok.id}?lang=TH`)).j.analysis.summary.summary, sm.summary);
  // A video that cannot be opened, and a platform that gives no video file.
  const bad = await post(`/api/ai/video/${priv.id}`, { lang: 'EN' });
  assert.equal(bad.status, 422); assert.match((await bad.json()).error, /could not be read/);
  const tt = (await get('/api/mentions?range=7d&size=50&channel=11')).j.mentions[0];
  assert.equal((await post(`/api/ai/video/${tt.id}`, { lang: 'EN' })).status, 422);
  assert.equal((await post('/api/ai/video/..%2Fetc', { lang: 'EN' })).status, 400);
  assert.equal((await post('/api/ai/video/nope', { lang: 'EN' })).status, 404);
});

test('translation: a post is translated on demand, saved, charged once per language, and inputs are validated', async () => {
  const m = (await get('/api/mentions?range=7d&size=50&channel=3')).j.mentions[0];
  const full = (await get(`/api/mentions/${m.id}`)).j.mention;
  assert.deepEqual((await get(`/api/translate/${m.id}?lang=EN`)).j, { translation: null, maxChars: 12000 });
  const before = (await get('/api/usage')).j;
  const first = await (await post(`/api/ai/translate/${m.id}`, { lang: 'EN' })).json();
  assert.equal(first.saved, false);
  const t = first.translation;
  assert.deepEqual({ to: t.to, toName: t.toName, from: t.from, fromName: t.fromName, same: t.same, partial: t.partial }, { to: 'EN', toName: 'English', from: 'id', fromName: 'Indonesian', same: false, partial: false });
  assert.equal(t.title, `[English] ${full.title}`); assert.equal(t.text, `[English] ${full.text}`, 'the whole post is sent, not the list preview');
  assert.ok(Math.abs(t.costUsd - 0.0004) < 1e-12);
  const after = (await get('/api/usage')).j;
  assert.equal(after.generations - before.generations, 1); assert.ok(Math.abs(after.spentUsd - before.spentUsd - 0.0004) < 1e-9);
  const row = after.byAction.find((x) => x.action === 'translate');
  assert.equal(row.label, 'Post translation'); assert.match(after.recent[0].label, /^Translation to English · /);
  // Opening it again, or asking again, costs nothing; another language is a new translation; "again" pays again.
  assert.deepEqual((await get(`/api/translate/${m.id}?lang=EN`)).j.translation, t);
  const again = await (await post(`/api/ai/translate/${m.id}`, { lang: 'EN' })).json();
  assert.equal(again.saved, true); assert.deepEqual(again.translation, t); assert.equal((await get('/api/usage')).j.generations, after.generations);
  const th = await (await post(`/api/ai/translate/${m.id}`, { lang: 'TH' })).json();
  assert.equal(th.saved, false); assert.equal(th.translation.toName, 'Thai'); assert.equal(th.translation.text, `[Thai] ${full.text}`);
  assert.equal((await get('/api/usage')).j.generations, after.generations + 1);
  const redo = await (await post(`/api/ai/translate/${m.id}`, { lang: 'EN', refresh: true })).json();
  assert.equal(redo.saved, false); assert.equal((await get('/api/usage')).j.generations, after.generations + 2);
  // Validation: language, id shape, unknown post.
  assert.equal((await post(`/api/ai/translate/${m.id}`, { lang: 'FR' })).status, 400);
  assert.equal((await post(`/api/ai/translate/${m.id}`, {})).status, 400);
  assert.equal((await get(`/api/translate/${m.id}?lang=xx`)).r.status, 400);
  assert.equal((await post('/api/ai/translate/..%2Fetc', { lang: 'EN' })).status, 400);
  assert.equal((await post('/api/ai/translate/nope', { lang: 'EN' })).status, 404);
  assert.equal((await get('/api/translate/nope?lang=EN')).r.status, 404);
});

test('video news: programmes, automatic summaries within a spend cap, and a saved briefing', async () => {
  assert.deepEqual((await get('/api/video-news?range=7d')).j.videos, [], 'nothing is listed until programmes are chosen');
  const sug = (await get('/api/video-news/programmes')).j;
  assert.equal(sug.suggestions[0].name, 'Sample Channel'); assert.equal(sug.suggestions[0].listed, false);
  assert.equal((await post('/api/video-news/programmes', { names: 'Sample Channel' })).status, 400);
  assert.deepEqual((await (await post('/api/video-news/programmes', { names: ['Sample Channel', ' sample channel ', '', 'Other Programme'] })).json()).programmes, ['Sample Channel', 'Other Programme']);
  const yt = (await get('/api/mentions?range=7d&size=500&channel=7')).j.mentions;
  let v = (await get('/api/video-news?range=7d')).j;
  assert.equal(v.counts.videos, new Set(yt.map((m) => m.media.video.id)).size, 'one row per video');
  const tally = (c) => c.summarised + c.noSpeech + c.unreadable + c.waiting;
  assert.equal(tally(v.counts), v.counts.videos);
  assert.equal(v.counts.summarised, 1, 'the video analysed on demand is already summarised');
  assert.equal(v.byProgramme.reduce((a, p) => a + p.videos, 0), v.counts.videos);
  // Automatic summaries: today's videos only, charged to the AI credits.
  const usage0 = (await get('/api/usage')).j;
  assert.equal(v.auto.enabled, false);
  await post('/api/video-news/auto', { enabled: true, lang: 'EN' });
  for (let i = 0; i < 100 && (await get('/api/video-news/programmes')).j.auto.running; i++) await app.videoNews.done();
  const st = (await get('/api/video-news/programmes')).j.auto;
  assert.equal(st.error, null); assert.equal(st.today.pending, 0);
  const today = (await get('/api/video-news?range=today')).j;
  assert.equal(today.counts.waiting, 0); assert.equal(tally(today.counts), today.counts.videos);
  assert.equal(today.counts.unreadable, today.videos.filter((x) => x.key.startsWith('yt:privvid')).length, 'videos that cannot be opened are remembered, not retried');
  assert.ok(today.videos.filter((x) => x.state === 'done').every((x) => x.summary.mentions.every((m) => m.campaignId === 101)));
  const fresh = today.videos.filter((x) => x.state === 'done' && x.key !== `yt:${yt.find((m) => m.media.video.id.startsWith('mockvid')).media.video.id}`).length;
  assert.ok(Math.abs(st.spentUsd - 0.0032 * fresh) < 1e-6, `spend ${st.spentUsd} for ${fresh} videos: a transcript and a summary each, and nothing for unreadable ones`);
  assert.equal(st.calls, 2 * fresh);
  assert.ok(Math.abs((await get('/api/usage')).j.spentUsd - usage0.spentUsd - st.spentUsd) < 1e-6, 'automatic summaries are charged to the AI credits');
  const restore = await creditsLeft(0);
  assert.equal((await get('/api/video-news/programmes')).j.auto.capReached, true); restore();
  await post('/api/video-news/auto', { enabled: false });
  // Briefing: asking whether one is saved generates nothing; writing it is charged once and then reused.
  v = (await get('/api/video-news?range=7d')).j; const gen0 = (await get('/api/usage')).j.generations;
  assert.equal((await (await post('/api/ai/video-news/digest', { range: '7d', peek: true })).json()).text, null);
  assert.equal((await get('/api/usage')).j.generations, gen0);
  const dg = await (await post('/api/ai/video-news/digest', { range: '7d', lang: 'EN' })).json();
  assert.match(dg.text, /Sample Channel/); assert.equal(dg.videos, v.counts.summarised); assert.equal(dg.saved, false);
  assert.equal((await (await post('/api/ai/video-news/digest', { range: '7d', lang: 'EN' })).json()).saved, true);
  assert.equal((await get('/api/usage')).j.generations, gen0 + 1);
  // A summary written again makes the saved briefing stale: the next one is written from the new summaries.
  const one = v.videos.find((x) => x.state === 'done');
  assert.equal((await (await post(`/api/ai/video/${one.id}`, { lang: 'EN', refresh: 'summary' })).json()).saved, false);
  assert.equal((await (await post('/api/ai/video-news/digest', { range: '7d', lang: 'EN', peek: true })).json()).text, null);
  await post('/api/video-news/programmes', { names: [] });
});

test('Lemon8 source: off by default, settings are validated', async () => {
  const st = (await get('/api/lemon8')).j;
  assert.equal(st.available, true); assert.equal(st.enabled, false); assert.deepEqual(st.regions, ['th']);
  assert.deepEqual(st.campaigns.map((c) => c.keywords), [['Sample Brand'], ['Sample Competitor A'], ['Sample Competitor B']], 'each campaign starts with its own name as the keyword');
  assert.equal((await post('/api/lemon8/run', {})).status, 400, 'nothing is collected while it is off');
  assert.equal((await post('/api/lemon8', { regions: ['thai'] })).status, 400);
  assert.equal((await post('/api/lemon8', { keywords: ['x'] })).status, 400);
  assert.equal((await post('/api/lemon8', { enabled: true }, { Origin: 'http://evil.example' })).status, 403);
  const set = await (await post('/api/lemon8', { regions: ['th', 'id'], keywords: { 101: ['Sample Brand', 'sample/brand?x', 'a'], 103: [] } })).json();
  assert.deepEqual(set.regions, ['th', 'id']);
  assert.deepEqual(set.campaigns.find((c) => c.id === 101).keywords, ['Sample Brand', 'sample brand x']);
  assert.deepEqual(set.campaigns.find((c) => c.id === 103).keywords, [], 'an empty list switches a campaign off for Lemon8');
  await post('/api/lemon8', { regions: ['th'], keywords: { 101: null, 103: null } });
});

test('sentiment: the reason is shown, a change by hand wins everywhere and can be undone', async () => {
  const list = (await get('/api/mentions?range=7d&limit=50')).j.mentions;
  const m = list.find((x) => x.sentiment === 'positive') || list[0];
  const before = await (await get('/api/overview?range=7d')).j;
  const info = (await get(`/api/posts/${m.id}/sentiment`)).j;
  assert.equal(info.source, 'dxt360'); assert.equal(info.shown, m.sentiment); assert.equal(info.dxt360.sentiment, m.sentiment); assert.equal(info.manual, null);
  const to = m.sentiment === 'negative' ? 'positive' : 'negative';
  assert.equal((await post('/api/posts/sentiment', { ids: [m.id], sentiment: 'angry' })).status, 400);
  assert.equal((await post('/api/posts/sentiment', { ids: [m.id], sentiment: to }, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await post('/api/posts/sentiment', { ids: ['no-such-post'], sentiment: to })).status, 404);
  const r = await (await post('/api/posts/sentiment', { ids: [m.id], sentiment: to })).json();
  assert.deepEqual(r.mentions, [{ id: m.id, sentiment: to }]);
  const after = (await get(`/api/posts/${m.id}/sentiment`)).j;
  assert.equal(after.source, 'manual'); assert.equal(after.shown, to); assert.equal(after.dxt360.sentiment, m.sentiment, 'what DXT360 said is kept');
  const row = (await get('/api/mentions?range=7d&limit=50')).j.mentions.find((x) => x.id === m.id);
  assert.equal(row.sentiment, to, 'the list shows it'); assert.equal(row.verified, true, 'marked human verified');
  const ov = (await get('/api/overview?range=7d')).j, s = (o) => JSON.stringify(o.kpis?.sentiment ?? o.sentiment ?? null);
  if (m.sentiment !== to && s(before) !== 'null') assert.notEqual(s(ov), s(before), 'dashboard counts follow the change');
  await post('/api/posts/sentiment', { ids: [m.id], sentiment: null });
  const back = (await get(`/api/posts/${m.id}/sentiment`)).j;
  assert.equal(back.source, 'dxt360'); assert.equal(back.shown, m.sentiment);
  assert.equal((await get('/api/mentions?range=7d&limit=50')).j.mentions.find((x) => x.id === m.id).verified, undefined, 'no longer verified');
  assert.equal(s((await get('/api/overview?range=7d')).j), s(before), 'and back again');
});

test('loading older mentions: cancel and resume are same-origin writes and report the sync state', async () => {
  assert.equal((await post('/api/sync/cancel', {}, { Origin: 'http://evil.example' })).status, 403);
  const c = await (await post('/api/sync/cancel', {})).json();
  assert.equal(c.cancelled, true); assert.equal(c.stopped, false, 'everything asked for is already loaded, so nothing shows as stopped');
  assert.equal((await get('/api/overview?range=7d')).j.meta.stopped, false);
  const r = await (await post('/api/sync/resume', {})).json();
  assert.equal(r.stopped, false); assert.equal(r.complete, true);
});

test('dashboard readout: written from the dashboard\'s figures, invented figures dropped, saved and reused', async () => {
  const spec = { title: 'Crisis watch', objective: 'Spot negative coverage early.', background: 'For the PR team.', range: '7d', widgets: [{ type: 'kpis', title: 'Headline numbers', why: '', width: 'full', params: { scope: 'all' } }] };
  const before = (await get('/api/usage')).j;
  assert.deepEqual((await (await post('/api/ai/readout', { spec, range: '7d', peek: true })).json()), { none: true }, 'peek writes nothing');
  const r = await (await post('/api/ai/readout', { spec, range: '7d' })).json();
  const kpi = (await (await post('/api/dashboard-data', { spec, range: '7d' })).json()).widgets[0].data.mentions;
  assert.ok(kpi > 0);
  assert.match(r.headline, new RegExp(kpi.toLocaleString('en-US')), 'the headline carries the widget figure');
  assert.ok(!/98,765/.test(r.summary), 'the invented figure is dropped');
  assert.match(r.summary, /mostly neutral/);
  assert.deepEqual(r.checked, { retried: true, removed: 1, claims: 0, dropped: 0 });
  assert.equal(r.saved, false);
  const after = (await get('/api/usage')).j;
  assert.ok(after.spentUsd > before.spentUsd, 'both AI calls count against the credits');
  const again = await (await post('/api/ai/readout', { spec, range: '7d' })).json();
  assert.equal(again.saved, true, 'opening the dashboard again reuses the saved readout');
  assert.equal((await get('/api/usage')).j.spentUsd, after.spentUsd, 'reusing costs nothing');
  for (const page of ['comparison', 'entities']) {
    const x = await post('/api/ai/readout', { page, range: '7d' });
    assert.ok([200, 409].includes(x.status), `${page}: ${x.status}`);
  }
  assert.equal((await post('/api/ai/readout', { id: 'nope', range: '7d' })).status, 404);
});

test('story readout: the claim check rewrites an unsupported statement; only links to phrases in the text are kept', async () => {
  const spec = { title: 'Story', range: '7d', widgets: [{ type: 'kpis', title: 'Headline numbers', why: '', width: 'full', params: { scope: 'all' } }] };
  const n = (await get('/api/usage')).j;
  const r = await (await post('/api/ai/readout', { spec, range: '7d', style: 'story' })).json();
  assert.match(r.story, /mock topic/);
  assert.ok(!/Every market loved it/.test(r.story), 'the flagged claim is rewritten away');
  assert.equal(r.checked.claims, 1);
  assert.deepEqual(r.links, [{ text: 'the mock topic', terms: ['mocktopic'], sentiment: 'positive' }], 'a link to a phrase not in the readout is dropped');
  assert.ok(r.watch.length && r.why);
  assert.ok(!('facts' in r), 'the fact sheet stays on the server');
  assert.ok((await get('/api/usage')).j.spentUsd > n.spentUsd, 'writing, checking and rewriting count against the credits');
  const f = await (await post('/api/ai/readout', { spec, range: '7d', style: 'story', facts: true })).json();
  assert.ok(f.facts?.widgets && f.facts.previous_period, 'the facts alone, for checking, without an AI call');
});

test('Home summary: the story style, invented figures dropped, claims checked, links only to phrases in the text', async () => {
  const r = await (await post('/api/ai/summary', { range: '7d', refresh: true })).json();
  assert.equal(r.headline, '[mock AI] The sample story of the week');
  assert.equal(r.story, '[mock AI] People talked about the sample launch.', 'the sentence with a figure not in the data is dropped');
  assert.equal(r.text, r.story);
  assert.deepEqual(r.links, [{ text: 'the sample launch', terms: ['sample launch'], sentiment: null }]);
  assert.deepEqual(r.checked, { removed: 1, claims: 0, dropped: 0 });
  assert.ok(r.why && r.watch.length && r.issues.length && r.questions.length);
});

test('dashboard tabs: each person\'s order is kept; only tab addresses are accepted', async () => {
  assert.deepEqual((await get('/api/dashboards')).j.order, [], 'no order until one is set');
  const order = ['/dashboards/video-news', '/', '/dashboards/view?id=abc-123', '/dashboards/entities'];
  const r = await post('/api/dashboard-order', { order: [...order, '/', 'https://evil.example', '/api/status', '/dashboards/view?id=<x>', 42] });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).order, order, 'duplicates and anything that is not a tab are dropped');
  assert.deepEqual((await get('/api/dashboards')).j.order, order);
  assert.equal((await post('/api/dashboard-order', { order: 'x' })).status, 400);
  assert.equal((await post('/api/dashboard-order', { order: [] }, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await post('/api/dashboard-order', { order: [] })).status, 200);
});

test('dashboard links: a day or hour filter matches the trend chart, and issues carry search words', async () => {
  // Every day of the 7-day trend: My Data filtered to that day shows exactly the posts the chart counts there.
  const ov = (await get('/api/overview?range=7d')).j.overview;
  assert.equal(ov.trend.unit, 'day');
  let sum = 0;
  for (const b of ov.trend.buckets) {
    const day = (await get(`/api/mentions?range=7d&size=10&at=${b.key}`)).j;
    assert.equal(day.total, b.total, `posts on ${b.key}`); sum += day.total;
    const neg = (await get(`/api/mentions?range=7d&size=10&at=${b.key}&sentiment=negative`)).j;
    assert.equal(neg.total, b.negative, `negative posts on ${b.key}`);
  }
  assert.equal(sum, ov.total);
  // Hours of today add up to today.
  const today = (await get('/api/overview?range=today')).j.overview;
  let hours = 0;
  for (const b of today.trend.buckets) { const h = (await get(`/api/mentions?range=today&size=10&at=${b.key}`)).j; assert.equal(h.total, b.total, `posts in hour ${b.key}`); hours += h.total; }
  assert.equal(hours, today.total);
  assert.equal((await get('/api/mentions?range=7d&at=2026-13-99x')).r.status, 400);
  assert.equal((await get('/api/mentions?range=7d&at=24')).r.status, 400);
  // The export follows the same filter.
  const b0 = ov.trend.buckets.find((x) => x.total > 0);
  const csv = (await get(`/api/export.csv?range=7d&at=${b0.key}`)).t;
  assert.equal(csv.trim().split('\r\n').length - 1, b0.total);
  // Issues come with search words (cleaned), in the same order; a malformed entry becomes an empty list.
  const s = await (await post('/api/ai/summary', { range: '30d', refresh: true })).json();
  assert.equal(s.issues.length, 3);
  assert.deepEqual(s.issueTerms, [['price cut', 'Sample Brand'], ['battery range test'], []]);
  const found = (await get(`/api/mentions?range=7d&size=10&q=${encodeURIComponent('"price cut"')}`)).j.total;
  assert.ok(found > 0 && found < ov.total, 'an issue\'s words narrow My Data to matching posts');
});

test('custom dashboard links: a point on a split trend chart equals My Data with the same campaign, day and sentiment', async () => {
  const widgets = [{ type: 'trend', title: 'By campaign', params: { scope: 'all', splitBy: 'campaign' } }, { type: 'trend', title: 'By sentiment', params: { campaignIds: [101], splitBy: 'sentiment' } },
    { type: 'trend', title: 'By channel', params: { scope: 'all', splitBy: 'channel' } }, { type: 'topic_tracker', title: 'Terms', params: { scope: 'all', terms: ['price cut'] } }];
  const d = await (await post('/api/dashboard-data', { spec: { title: 'T', range: '7d', widgets } })).json();
  const [byCamp, bySent, byChan, terms] = d.widgets.map((w) => w.data);
  const total = async (query) => (await get(`/api/mentions?range=7d&size=10&${query}`)).j.total;
  // Every non-empty point of every series: the link's filters give the same count as the chart.
  for (const s of byCamp.series) for (const [i, v] of s.values.entries()) if (v) assert.equal(await total(`campaigns=${s.key.slice(1)}&at=${byCamp.keys[i]}`), v, `${s.label} on ${byCamp.keys[i]}`);
  for (const s of bySent.series) for (const [i, v] of s.values.entries()) if (v) assert.equal(await total(`campaigns=101&sentiment=${s.key}&at=${bySent.keys[i]}`), v, `${s.label} on ${bySent.keys[i]}`);
  for (const s of byChan.series) for (const [i, v] of s.values.entries()) if (v) assert.equal(await total(`channel=${s.key.slice(2)}&at=${byChan.keys[i]}`), v, `${s.label} on ${byChan.keys[i]}`);
  assert.ok(byCamp.series.length >= 2 && bySent.series.length === 3 && byChan.series.length >= 2);
  // A tracked term opens the same posts it counts.
  assert.equal(await total(`scope=mentions&q=${encodeURIComponent('"price cut"')}`), terms.rows[0].count);
});

test('Key Influencers: personal, media and official accounts add up to the whole; AI and a person can move an account', async () => {
  const adds = (x) => { const g = Object.values(x.groups), all = x.influencers, sum = (f) => g.reduce((a, y) => a + f(y), 0);
    assert.deepEqual(Object.keys(x.groups), ['personal', 'media', 'official']);
    assert.equal(sum((y) => y.mentions), x.total); assert.equal(sum((y) => y.totalAuthors), all.totalAuthors);
    assert.equal(sum((y) => y.critics), all.critics); assert.equal(sum((y) => y.repeatAuthors), all.repeatAuthors); assert.equal(sum((y) => y.million.authors), all.million.authors);
    for (const y of g) { assert.equal(y.tiers.reduce((a, t) => a + t.mentions, 0), y.mentions); assert.equal(y.tiers.reduce((a, t) => a + t.authors, 0), y.totalAuthors); } };
  const d = (await get('/api/influencers?range=7d')).j;
  const P = d.groups.personal, M = d.groups.media, O = d.groups.official;
  adds(d);
  // Rules, before any AI: news sources are media, social creators are people, the "news" account on X is media.
  assert.ok(M.pool.filter((a) => [3, 5].includes(a.channelId)).length > 0 && !P.pool.some((a) => [3, 5, 8, 9, 10].includes(a.channelId)));
  assert.ok(M.pool.some((a) => a.author === 'sample_news_x')); assert.ok(P.pool.some((a) => a.author === 'sample_user01'));
  assert.ok(P.pool.every((a) => a.type === 'person') && M.pool.every((a) => a.type === 'media') && O.pool.every((a) => a.type === 'org'));
  assert.equal(d.sorting.aiOn, false, 'tagging is off in this test server, so nothing is sent to AI'); assert.equal(d.sorting.sorting, 0);
  // A person moves an account: it changes group, the totals still add up, and the choice is marked.
  const before = P.pool.find((a) => a.author === 'sample_user01');
  assert.equal((await post('/api/account-type', { channelId: 1, author: 'sample_user01', type: 'robot' })).status, 400);
  assert.equal((await post('/api/account-type', { channelId: 1, author: 'sample_user01', type: 'media' }, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await (await post('/api/account-type', { channelId: 1, author: 'sample_user01', type: 'media' })).json()).source, 'user');
  const d2 = (await get('/api/influencers?range=7d')).j;
  assert.equal(d2.groups.personal.mentions, P.mentions - before.mentions); assert.equal(d2.groups.media.mentions, M.mentions + before.mentions);
  assert.equal(d2.groups.media.pool.find((a) => a.author === 'sample_user01').typeSource, 'user');
  // With tagging on, AI sorts the social accounts shown; its answer is charged to the tagging spend only.
  const usage0 = (await get('/api/usage')).j.spentUsd, tag0 = (await get('/api/tagging')).j.spentUsd;
  await post('/api/tagging', { enabled: true, window: 'today' });
  for (let i = 0; i < 200 && (await get('/api/tagging')).j.running; i++) await app.tagger.done();
  await get('/api/influencers?range=7d');
  await app.accounts.done();
  const d3 = (await get('/api/influencers?range=7d')).j;
  assert.equal(d3.sorting.sorting, 0); assert.ok(d3.sorting.byAi > 0); assert.equal(d3.sorting.byUser, 1);
  assert.ok(d3.groups.official.pool.some((a) => a.author === 'Sample Page One'), 'AI: an official page goes to Official accounts');
  assert.ok(!d3.groups.media.pool.some((a) => a.type === 'org') && !d3.groups.personal.pool.some((a) => a.type !== 'person'));
  assert.equal(d3.groups.media.pool.find((a) => a.author === 'sample_user01').typeSource, 'user', 'AI does not overrule a person');
  assert.equal(d3.groups.personal.pool.find((a) => a.author === 'sample.tiktoker').typeSource, 'rule', 'an unknown type from AI is ignored');
  adds(d3);
  // A person can also file an account under Official accounts.
  const pick = d3.groups.personal.pool.find((a) => a.typeSource === 'ai');
  await post('/api/account-type', { channelId: pick.channelId, author: pick.author, type: 'org' });
  const d4 = (await get('/api/influencers?range=7d')).j;
  assert.equal(d4.groups.official.pool.find((a) => a.author === pick.author && a.channelId === pick.channelId).typeSource, 'user'); adds(d4);
  assert.equal(d4.groups.official.mentions, d3.groups.official.mentions + pick.mentions);
  await post('/api/account-type', { channelId: pick.channelId, author: pick.author, type: null });
  const tagged = (await get('/api/tagging')).j.spentUsd - tag0; assert.ok(tagged > 0);
  assert.ok(Math.abs((await get('/api/usage')).j.spentUsd - usage0 - tagged) < 1e-6, 'sorting accounts is charged to the AI credits');
  // Back to automatic.
  assert.equal((await (await post('/api/account-type', { channelId: 1, author: 'sample_user01', type: null })).json()).source, 'rule');
  await post('/api/tagging', { enabled: false, window: 'today' });
});

test('Key Influencers: each account carries its most important post (most engaged, newest on a tie)', async () => {
  const d = (await get('/api/influencers?range=7d')).j;
  const all = (await get('/api/mentions?range=7d&size=500')).j.mentions;
  let checked = 0, withNeg = 0;
  for (const g of Object.values(d.groups)) for (const a of g.pool) {
    const own = all.filter((m) => m.channelId === a.channelId && m.author === a.author);
    assert.equal(own.length, a.mentions);
    const best = (list) => list.slice().sort((x, y) => (y.metrics.engagement || 0) - (x.metrics.engagement || 0) || (y.publishedAt || '').localeCompare(x.publishedAt || ''))[0];
    assert.equal(a.topPost.id, best(own).id, `${a.author}: most engaged post`); assert.equal(a.topPost.engagement, best(own).metrics.engagement || 0);
    const neg = own.filter((m) => m.sentiment === 'negative');
    assert.equal(a.topNegPost ? a.topNegPost.id : null, neg.length ? best(neg).id : null, `${a.author}: most engaged negative post`);
    assert.equal(Boolean(a.topNegPost), a.negative > 0);
    checked++; if (neg.length) withNeg++;
  }
  assert.ok(checked > 5 && withNeg > 0);
  // The post opens by id with its full text.
  const one = Object.values(d.groups).flatMap((g) => g.pool)[0];
  assert.equal((await get(`/api/mentions/${one.topPost.id}`)).j.mention.author, one.author);
});

test('word cloud layout: served from the allow-list only, and the page can import it', async () => {
  const cloud = await get('/vendor/d3-cloud.mjs');
  assert.equal(cloud.r.status, 200); assert.match(cloud.r.headers.get('content-type'), /javascript/); assert.match(cloud.t, /CloudLayout as default/);
  assert.ok(!/\beval\(|new Function\(/.test(cloud.t), 'the layout needs nothing the content policy forbids');
  // Nothing else under node_modules is reachable.
  for (const p of ['/vendor/d3-cloud/package.json', '/vendor/d3.min.js', '/node_modules/d3-cloud/build/d3-cloud.js', '/vendor/../package.json']) assert.equal((await get(p)).r.status, 404, p);
  // The import map names the layout module, and the policy allows that inline map by its hash and scripts from this origin only.
  const page = await get('/');
  assert.match(page.t, /"d3-cloud":"\/vendor\/d3-cloud\.mjs"/);
  const csp = page.r.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/); assert.ok(!/unsafe-inline|unsafe-eval/.test(csp));
  const hash = (await import('node:crypto')).createHash('sha256').update(page.t.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).digest('base64');
  assert.ok(csp.includes(`'sha256-${hash}'`), 'the import map on the page is the one the policy allows');
});

test('account name: a setting shown in the header; the data service gives only a client number', async () => {
  const st = (await get('/api/status')).j;
  assert.deepEqual(st.account, { name: '', icon: null, clientId: null }, 'no name or icon until one is set; the mock token carries no client number');
  const logo = await fetch(base + '/byd-logo.jpg');
  assert.equal(logo.headers.get('content-type'), 'image/jpeg', 'the workspace icon is served as a picture');
  assert.equal((await post('/api/account', { name: 'x'.repeat(61) })).status, 400);
  assert.equal((await post('/api/account', { name: 'Regional Demo' }, { Origin: 'http://evil.example' })).status, 403);
  assert.deepEqual(await (await post('/api/account', { name: '  Regional <b>Demo</b>\n ' })).json(), { name: 'Regional b Demo /b', clientId: null }, 'markup characters and line breaks are removed');
  await post('/api/account', { name: 'Regional Demo' });
  assert.equal((await get('/api/status')).j.account.name, 'Regional Demo');
  await post('/api/account', { name: '' });
  assert.equal((await get('/api/status')).j.account.name, '');
});

test('sign-in: the app\'s API needs a session; the default user is shown only with LOGIN_PREVIEW', async () => {
  // The shared test server runs with sign-in off: everything is open and the session says so.
  assert.deepEqual((await get('/api/session')).j, { loginEnabled: false, authenticated: true, user: null, role: 'admin', held: false, ready: true, profile: null, google: null, accountName: '', preview: null });
  const { createServer } = await import('../src/server/index.mjs');
  const mk = async (p, extra) => { const a = await createServer({ env: { PORT: String(p), SYNC_PAGE_DELAY_MS: '0', TAG_ENABLED: '0', DXT360_BASE_URL: `http://127.0.0.1:${port + 1}`, OPENROUTER_BASE_URL: `http://127.0.0.1:${port + 1}/openrouter`, ...extra },
    secrets: { values: SECRET, sources: { DXT360_USERNAME: 'env', DXT360_PASSWORD: 'env', DXT360_API_KEY: 'env', OPENROUTER_API_KEY: 'env' } }, storeFile: ':memory:' });
    await new Promise((r) => a.server.listen(p, '127.0.0.1', r)); return a; };
  const a = await mk(port + 2, { LOGIN_USER: 'demo', LOGIN_PASSWORD: 'user-pass-for-tests', LOGIN_PREVIEW: '1', ADMIN_USER: 'boss', ADMIN_PASSWORD: 'admin-pass-for-tests' }), b2 = `http://127.0.0.1:${port + 2}`;
  const call = (p, init = {}) => fetch(b2 + p, init);
  const login = (body, headers = {}) => call('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: b2, ...headers }, body: JSON.stringify(body) });
  try {
    // Signed out: pages and scripts load, the app's data does not, and the session shows the preview credentials.
    const s0 = await (await call('/api/session')).json();
    assert.equal(s0.loginEnabled, true); assert.equal(s0.authenticated, false); assert.equal(s0.role, null); assert.ok(!JSON.stringify(s0).includes('admin-pass') && !JSON.stringify(s0).includes('boss'), 'the admin is never shown');
    assert.deepEqual(s0.preview, { username: a.config.loginUser, password: a.config.loginPassword });
    for (const p of ['/', '/my-data', '/app.mjs', '/views/login.mjs', '/vendor/preact.mjs']) assert.equal((await call(p)).status, 200, p);
    for (const p of ['/api/status', '/api/overview?range=today', '/api/mentions?range=today', '/api/campaigns', '/api/usage', '/api/keys', '/api/quota', '/api/export.csv?range=today', '/api/avatar?u=x']) assert.equal((await call(p)).status, 401, p);
    assert.equal((await call('/api/account', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: b2 }, body: '{"name":"x"}' })).status, 401);
    assert.equal((await call('/api/v1/campaigns')).status, 401, 'the public API still asks for its own key');
    // Wrong details get one message; a request from another site is refused.
    const bad1 = await login({ username: a.config.loginUser, password: 'nope' }), bad2 = await login({ username: 'nobody', password: a.config.loginPassword });
    assert.equal(bad1.status, 401); assert.equal(bad2.status, 401); assert.equal((await bad1.json()).error, (await bad2.json()).error);
    assert.equal(bad1.headers.get('set-cookie'), null);
    assert.equal((await login({ username: a.config.loginUser, password: a.config.loginPassword }, { Origin: 'http://evil.example' })).status, 403);
    // Right details: a session cookie that scripts cannot read and other sites cannot send.
    const ok = await login({ username: a.config.loginUser, password: a.config.loginPassword });
    assert.equal(ok.status, 200);
    const set = ok.headers.get('set-cookie');
    assert.match(set, /^dxs=[\w-]+\.\d+\.[\w-]+; HttpOnly; SameSite=Strict; Path=\/; Max-Age=604800$/);
    assert.ok(!set.includes(a.config.loginPassword), 'the password is not in the cookie');
    const cookie = set.split(';')[0], auth = { headers: { Cookie: cookie } };
    assert.equal((await call('/api/status', auth)).status, 200);
    assert.equal((await (await call('/api/session', auth)).json()).user, a.config.loginUser);
    // A changed cookie, or one signed for another moment, is refused.
    const [u, exp, sig] = cookie.slice(4).split('.');
    for (const forged of [`dxs=${u}.${Number(exp) + 1}.${sig}`, `dxs=${Buffer.from('admin').toString('base64url')}.${exp}.${sig}`, `dxs=${u}.${exp}.${sig.slice(0, -2)}xx`, 'dxs=a.b', 'dxs='])
      assert.equal((await call('/api/status', { headers: { Cookie: forged } })).status, 401, forged.slice(0, 24));
    // Signing out clears the cookie.
    const out = await call('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: b2, Cookie: cookie }, body: '{}' });
    assert.match(out.headers.get('set-cookie'), /^dxs=; .*Max-Age=0/);
    // Too many tries from one address are slowed down (10 a minute).
    let limited = 0; for (let i = 0; i < 12; i++) if ((await login({ username: 'x', password: 'y' })).status === 429) limited++;
    assert.ok(limited >= 1, 'sign-in tries are rate limited');
  } finally { await a.close(); }
  // With no password set anywhere there is no way in: no built-in credentials.
  const n = await mk(port + 5, {}), bn = `http://127.0.0.1:${port + 5}`;
  try {
    const s = await (await fetch(`${bn}/api/session`)).json();
    assert.deepEqual([s.ready, s.authenticated, s.preview], [false, false, null]);
    for (const password of ['demopreview', '', 'undefined']) assert.equal((await fetch(`${bn}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: bn }, body: JSON.stringify({ username: 'demo', password }) })).status, 401);
  } finally { await n.close(); }
  // Without LOGIN_PREVIEW the page shows no credentials.
  const c = await mk(port + 3, { LOGIN_USER: 'reviewer', LOGIN_PASSWORD: 'a-long-test-passphrase' }), b3 = `http://127.0.0.1:${port + 3}`;
  try {
    assert.equal((await (await fetch(`${b3}/api/session`)).json()).preview, null);
    const post3 = (body) => fetch(`${b3}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: b3 }, body: JSON.stringify(body) });
    assert.equal((await post3({ username: 'demo', password: a.config.loginPassword })).status, 401);
    assert.equal((await post3({ username: 'reviewer', password: 'a-long-test-passphrase' })).status, 200);
  } finally { await c.close(); }
});

test('hosted: health check is always answered; the host name from the platform is the only one served; a key with "+" works', async () => {
  const { createServer } = await import('../src/server/index.mjs');
  const p = port + 4, token = 'Ab+cd/ef0123456789+xyz=';
  const a = await createServer({ env: { PORT: String(p), HOST: '0.0.0.0', APP_ACCESS_TOKEN: token, RENDER_EXTERNAL_HOSTNAME: 'Demo-App.onrender.com', LOGIN: '0', SYNC_PAGE_DELAY_MS: '0', TAG_ENABLED: '0',
    DXT360_BASE_URL: `http://127.0.0.1:${port + 1}`, OPENROUTER_BASE_URL: `http://127.0.0.1:${port + 1}/openrouter` },
    secrets: { values: SECRET, sources: { DXT360_USERNAME: 'env', DXT360_PASSWORD: 'env', DXT360_API_KEY: 'env', OPENROUTER_API_KEY: 'env' } }, storeFile: ':memory:' });
  await new Promise((r) => a.server.listen(p, '127.0.0.1', r));
  const req = (path, host, headers = {}) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: p, path, headers: { Host: host, ...headers } }, (res) => { let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, body, cookie: res.headers['set-cookie']?.[0] || null })); }).on('error', reject);
  });
  try {
    // The platform's health check comes from inside: any host, no key, no session. It says only that it is up.
    for (const host of ['10.0.0.7:10000', 'demo-app.onrender.com', 'attacker.example']) { const h = await req('/healthz', host); assert.equal(h.status, 200, host); assert.equal(h.body, '{"ok":true}'); }
    assert.equal((await req('/healthz?x=1', 'attacker.example')).status, 421, 'only the exact path is exempt');
    // Only the platform's host name is answered, and nothing without the access key.
    assert.equal((await req('/', 'attacker.example')).status, 421);
    assert.equal((await req('/', 'demo-app.onrender.com')).status, 401);
    assert.equal((await req('/api/status', 'demo-app.onrender.com')).status, 401);
    assert.equal((await req('/?key=wrong', 'demo-app.onrender.com')).status, 401);
    // The key typed as it is shown ("+" not encoded) is accepted, and so is the encoded form.
    const raw = await req(`/?key=${token}`, 'demo-app.onrender.com');
    assert.equal(raw.status, 200); assert.match(raw.cookie, /^dxo=.*HttpOnly; SameSite=Strict/);
    assert.equal((await req(`/?key=${encodeURIComponent(token)}`, 'demo-app.onrender.com')).status, 200);
    assert.equal((await req('/api/status', 'demo-app.onrender.com', { Cookie: raw.cookie.split(';')[0] })).status, 200);
  } finally { await a.close(); }
});

test('hosted: Sign in with Google is offered, starts behind the access key, and Google\'s return is let through', async () => {
  const { createServer } = await import('../src/server/index.mjs');
  const p = port + 6, token = 'key-0123456789abcdef', host = 'demo-app.onrender.com';
  const a = await createServer({ env: { PORT: String(p), HOST: '0.0.0.0', APP_ACCESS_TOKEN: token, RENDER_EXTERNAL_HOSTNAME: 'Demo-App.onrender.com', RENDER_EXTERNAL_URL: 'https://demo-app.onrender.com',
    LOGIN_USER: 'demo', LOGIN_PASSWORD: 'a-long-test-passphrase', GOOGLE_CLIENT_ID: 'cid-1.apps.googleusercontent.com', SYNC_PAGE_DELAY_MS: '0', TAG_ENABLED: '0',
    DXT360_BASE_URL: `http://127.0.0.1:${port + 1}`, OPENROUTER_BASE_URL: `http://127.0.0.1:${port + 1}/openrouter` },
    secrets: { values: { ...SECRET, GOOGLE_CLIENT_SECRET: 'gsec-SHOULD-NEVER-LEAK-12' }, sources: { DXT360_USERNAME: 'env', DXT360_PASSWORD: 'env', DXT360_API_KEY: 'env', OPENROUTER_API_KEY: 'env' } }, storeFile: ':memory:' });
  await new Promise((r) => a.server.listen(p, '127.0.0.1', r));
  const req = (path, headers = {}) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: p, path, headers: { Host: host, ...headers } }, (res) => { let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers })); }).on('error', reject);
  });
  const key = { Cookie: `dxo=${token}` };
  try {
    const s = await req('/api/session', key);
    assert.equal(s.status, 200); assert.deepEqual(JSON.parse(s.body).google, { domains: ['dataxet.com', 'sonar.id'] });
    // The start needs the access key like every other page, and goes to Google with this server's own return address.
    assert.equal((await req('/api/auth/google')).status, 401);
    const st = await req('/api/auth/google', key);
    assert.equal(st.status, 302);
    const to = new URL(st.headers.location);
    assert.equal(to.host, 'accounts.google.com');
    assert.equal(to.searchParams.get('redirect_uri'), 'https://demo-app.onrender.com/api/auth/google/callback');
    assert.match(st.headers['set-cookie'][0], /^dxg=.*SameSite=Lax; Path=\/api\/auth\/google/);
    // Google's return arrives without the (Strict) key cookie: it is answered, and without a valid state it signs
    // nobody in. The page refreshes to the app (a same-site navigation) with a short reason code.
    const back = await req('/api/auth/google/callback?code=x&state=y');
    assert.equal(back.status, 200);
    assert.match(back.body, /http-equiv="refresh" content="0;url=\/\?google=expired"/);
    assert.ok(!(back.headers['set-cookie'] || []).some((c) => c.startsWith('dxs=') && !c.startsWith('dxs=;')), 'no session');
    assert.equal((await req('/api/auth/google/callback?error=access_denied')).body.includes('google=cancelled'), true);
    // Only that exact path skips the key; the rest of the app still needs the key and a session.
    assert.equal((await req('/api/auth/google/callbackx')).status, 401);
    assert.equal((await req('/api/status', key)).status, 401);
    for (const r of [s, st, back]) assert.ok(!JSON.stringify(r).includes('gsec-SHOULD-NEVER-LEAK'), 'the client secret never leaves the server');
  } finally { await a.close(); }
});

test('My Data actions: engagement update, comments, follow and bulk exclude over the API', async () => {
  const list = (await get('/api/mentions?range=7d&size=500')).j.mentions, of = (ch) => list.filter((m) => m.channelId === ch);
  const [x, yt] = [of(1)[0], of(7).find((m) => m.media?.video?.id.startsWith('mockvid'))], yt2 = of(7).find((m) => m.media?.video?.id.startsWith('privvid'));
  const call = async (p, body) => { const r = await post(p, body), t = await r.text(); allText.push(t); return { s: r.status, j: JSON.parse(t) }; };
  // DXT360 updated the post after it was collected.
  const raw = mock.items.find((i) => i.uuid_s === x.id);
  Object.assign(raw, { num_eng_l: 4321, num_likes_l: 4000, updated_ts_l: raw.published_ts_l + 3600 });
  const up = await call('/api/posts/engagement', { ids: [x.id, yt.id, 'not-a-post'] });
  assert.deepEqual(up.j.results.map((r) => [r.status, r.live || false]), [['updated', false], ['updated', true], ['gone', false]]);
  const { likes, comments: nc, shares, views, engagement } = up.j.results[1].mention.metrics;
  assert.deepEqual([likes, nc, views, engagement], [310, 3, 9100, 310 + 3 + shares], 'live figures, engagement added up the same way');
  await app.sync.run();
  assert.equal((await get('/api/mentions?range=7d&size=500')).j.mentions.find((m) => m.id === yt.id).metrics.views, 9100, 'the sync does not turn a newer live figure back');
  assert.equal(up.j.results[0].before.engagement, x.metrics.engagement);
  assert.equal(up.j.results[0].mention.metrics.engagement, 4321);
  assert.equal((await get(`/api/mentions?range=7d&size=500`)).j.mentions.find((m) => m.id === x.id).metrics.engagement, 4321, 'the list shows the new figure');
  const act = (await get(`/api/posts/${x.id}/activity`)).j;
  assert.equal(act.asOf, raw.updated_ts_l * 1000);
  assert.deepEqual(act.stats.map((s) => s.metrics.engagement), [x.metrics.engagement, 4321], 'first figures, then the new ones');
  // Comments: read once, counted once, and text stays text.
  const plan = (await call('/api/posts/plan', { ids: [x.id, yt.id] })).j;
  assert.deepEqual([plan.posts, plan.live, plan.maxCostUsd], [2, 1, 0]);
  const qb = (await get('/api/quota')).j.messages;
  const c1 = (await call('/api/posts/comments', { ids: [yt.id, x.id, yt2.id] })).j.results;
  const qa = (await get('/api/quota')).j.messages;
  assert.deepEqual([qa.posts, qa.comments, qa.used], [qb.posts, qb.comments + 3, qb.used + 3], 'retrieved comments count towards the data quota');
  assert.deepEqual(c1.map((r) => [r.status, r.total, r.added, r.reason]), [['ok', 3, 3, null], ['ok', 0, 0, 'no-source'], ['ok', 0, 0, null]]);
  assert.match(c1[2].note, /switched off/);
  assert.equal((await call('/api/posts/comments', { ids: [yt.id] })).j.results[0].added, 0, 'the same comments are not counted again');
  assert.equal((await get('/api/quota')).j.messages.used, qa.used, 'reading them again adds nothing');
  assert.equal((await call('/api/deleted', { ids: [yt.id] })).j.returned, 4, 'the post and its 3 comments');
  assert.equal((await call('/api/deleted/restore', { ids: [yt.id] })).j.quota.messages.used, qa.used);
  const ca = (await get(`/api/posts/${yt.id}/activity`)).j.comments;
  assert.equal(ca.items.length, 3);
  assert.ok(ca.items.every((c) => c.source === 'live' && typeof c.text === 'string'));
  // Follow: social posts only; the first update is made at once, the next is due a day after the start.
  const news = of(3)[0];
  const f = (await call('/api/posts/follow', { ids: [x.id, news.id] })).j;
  assert.deepEqual([f.followed, f.notSocial, f.already], [[x.id], 1, 0]);
  await app.engage.done();
  const row = (await get('/api/mentions?range=7d&size=500')).j.mentions.find((m) => m.id === x.id);
  assert.deepEqual([row.follow.status, row.follow.updates, row.follow.day], ['active', 1, 0]);
  assert.equal(Date.parse(row.follow.nextAt) - Date.parse(row.follow.startedAt), 864e5);
  assert.equal((await call('/api/posts/follow', { ids: [x.id] })).j.already, 1);
  assert.equal((await call('/api/posts/unfollow', { ids: [x.id] })).j.stopped, 1);
  // Limits and writes.
  assert.equal((await call('/api/posts/engagement', { ids: Array.from({ length: 11 }, (_, i) => `x${i}`) })).s, 400);
  assert.equal((await call('/api/posts/budget', { capUsd: -1 })).s, 400);
  assert.equal((await call('/api/posts/budget', { capUsd: null })).s, 400);
  assert.equal((await call('/api/posts/budget', { capUsd: 3 })).j.capUsd, 3);
  assert.equal((await post('/api/posts/follow', { ids: [x.id] }, { Origin: 'https://evil.example' })).status, 403);
  // Exclude every account behind a selection, and undo exactly that.
  const before = (await get('/api/mentions?range=7d&size=10')).j.total, kept = (await get('/api/excluded')).j.excluded.length;
  const ex = await call('/api/excluded/bulk', { ids: [of(6)[0].id, of(6)[1].id, of(11)[0].id], reason: 'test' });
  assert.deepEqual([ex.s, ex.j.keys.length], [201, 2], 'two posts of one account are one exclusion');
  assert.ok((await get('/api/mentions?range=7d&size=10')).j.total < before);
  assert.equal((await call('/api/excluded/bulk', { ids: [of(6)[0].id] })).s, 404);
  assert.equal((await call('/api/excluded/remove', { keys: ex.j.keys })).j.removed, 2);
  assert.equal((await get('/api/excluded')).j.excluded.length, kept);
  assert.equal((await get('/api/mentions?range=7d&size=10')).j.total, before);
});

test('secrets never appear in any response or log line', async () => {
  allText.push(JSON.stringify((await get('/api/status')).j));
  const hay = allText.join('\n') + '\n' + logs.join('\n');
  for (const v of Object.values(SECRET).filter((x) => x.includes('LEAK'))) assert.ok(!hay.includes(v), 'secret leaked');
  const st = (await get('/api/status')).j;
  // "prewrite" is an on/off setting (background peak paragraphs), not a credential.
  assert.deepEqual(Object.keys(st.openrouter).sort(), ['configured', 'model', 'models', 'prewrite', 'source']);
  assert.equal(typeof st.openrouter.prewrite, 'boolean');
});

// After the AI tagging test, which counts the running total from zero (own tags are charged to it too), and before
// the rate limit test, which uses up the AI requests.
test('sentiment: Brand perspective reads from the own brand side, new posts only or all, on the model picked for it', async () => {
  const save = async (b) => { const r = await post('/api/checks/sentiment', b); return { status: r.status, j: await r.json() }; };
  const st = (await get('/api/checks/sentiment')).j;
  const brand = st.items.find((x) => x.id === 'brand');
  assert.ok(brand && brand.standard && /\{brand\}/.test(brand.prompt), 'a standard option with the brand left to fill in');
  // models: listed per task, searched in the model list, checked before they are used
  const m = (await get('/api/ai/models')).j;
  assert.ok(m.canChange && m.tasks.some((t) => t.key === 'sentimentModel') && m.tasks.every((t) => t.model));
  const found = (await get('/api/ai/models/search?q=haiku&task=sentimentModel')).j.models;
  assert.deepEqual(found.map((x) => x.id), ['anthropic/claude-haiku-5.5']);
  assert.equal((await get('/api/ai/models/search?task=speechModel')).j.models[0].id, 'google/gemini-3.5-flash-lite', 'models that take audio first for speech');
  assert.equal((await post('/api/ai/models', { task: 'sentimentModel', model: 'made/up' })).status, 400);
  assert.equal((await post('/api/ai/models', { task: 'speechModel', model: 'anthropic/claude-haiku-5.5' })).status, 400, 'speech needs audio');
  assert.equal((await post('/api/ai/models', { task: 'nothing', model: 'anthropic/claude-haiku-5.5' })).status, 400);
  assert.equal((await post('/api/ai/models', { task: 'sentimentModel', model: 'anthropic/claude-haiku-5.5' })).status, 200);
  assert.equal((await get('/api/checks/sentiment')).j.model, 'anthropic/claude-haiku-5.5');
  // chosen for new posts: only a post stored afterwards is read, from BYD's side, on that model
  const before = (await get('/api/mentions?range=7d&size=1')).j;
  const camps = (await get('/api/campaigns')).j.campaigns, roles0 = { own: camps.filter((c) => c.role === 'own').map((c) => c.id), competitors: camps.filter((c) => c.role === 'competitor').map((c) => c.id) };
  await post('/api/brand-roles', { own: [], competitors: [] });
  await save({ active: 'brand', scope: 'new' }); app.store.upsertMention({ ...app.store.getMention(before.mentions[0].id), id: 'brand-first-post', publishedAt: new Date().toISOString() }, null);
  app.checks.kick(); await app.checks.done();
  assert.match((await get('/api/checks/sentiment')).j.error, /Set your own brand/, 'without an own brand it says what to do');
  app.store.addDeleted(app.store.getMention('brand-first-post'), 'test post');
  await post('/api/brand-roles', { own: [camps[0].id], competitors: [camps[1].id] });
  assert.equal((await save({ active: 'brand', scope: 'new' })).status, 200); await app.checks.done();
  assert.deepEqual((await get('/api/mentions?range=7d&size=1')).j.sentimentCounts, before.sentimentCounts, 'nothing stored is relabelled');
  const one = app.store.getMention(before.mentions[0].id);
  app.store.upsertMention({ ...one, id: 'brand-new-post', sentiment: 'positive', publishedAt: new Date().toISOString() }, null);
  app.checks.kick(); await app.checks.done();
  assert.equal(app.store.getMention('brand-new-post').sentiment, 'negative');
  const asked = mock.asked.filter((b) => String(b.messages?.[0]?.content ?? '').startsWith('You label')).at(-1);
  assert.equal(asked.model, 'anthropic/claude-haiku-5.5');
  assert.ok(asked.messages[1].content.includes(`point of view of ${camps[0].name},`) && asked.messages[1].content.includes(`(${camps[1].name})`)); assert.doesNotMatch(asked.messages[1].content, /\{brand\}|\{competitors\}/);
  assert.equal((await get('/api/checks/sentiment')).j.scope, 'new');
  // all posts: refused when the estimate is more than the credits left
  const left = (await get('/api/usage')).j;
  app.store.kvSet('aiBudgetUsd', String(left.spentUsd + 0.000001));
  const tooMuch = await save({ scope: 'all' });
  assert.equal(tooMuch.status, 402); assert.match(tooMuch.j.error, /needs about .* credits/);
  app.store.kvSet('aiBudgetUsd', String(left.budgetUsd));
  // back to the default, and the models back to theirs
  await save({ active: null }); for (const id of ['brand-new-post']) app.store.addDeleted(app.store.getMention(id), 'test post');
  await post('/api/brand-roles', roles0);
  assert.equal((await post('/api/ai/models', { task: 'sentimentModel', model: null })).status, 200);
});

test('post checks: noise rules, own sentiment and own tags', async () => {
  const job = (j) => get(`/api/checks/${j}`).then((r) => r.j), save = async (j, b) => { const r = await post(`/api/checks/${j}`, b); return { status: r.status, j: await r.json() }; };
  const all = async (q = '') => (await get(`/api/mentions?range=7d&size=500${q}`)).j;
  const before = await all(), usage0 = (await get('/api/usage')).j.spentUsd;
  const jobSpend = async () => (await job('noise')).spentUsd + (await job('sentiment')).spentUsd + (await job('tags')).spentUsd, jobs0 = await jobSpend();
  let n = await job('noise');
  assert.equal(n.enabled, false, 'off until someone switches it on');
  assert.equal(n.running, false, 'and it does not say it is reading while it is off');
  assert.deepEqual(n.items.map((x) => x.name), ['Non SEA languages', 'Prohibited themes', 'E-commerce sellers', 'Job vacancies']);
  assert.equal((await save('noise', { items: [{ name: '', prompt: 'x' }] })).status, 400);
  assert.equal((await save('noise', { items: [{ name: 'A', prompt: 'x'.repeat(1501) }] })).status, 400);
  assert.equal((await save('noise', { items: [{ name: 'A', prompt: 'x' }, { name: 'a', prompt: 'y' }] })).status, 400);
  assert.equal((await post('/api/checks/nothing', {})).status, 404);
  // trying a rule changes nothing
  const tried = await (await post('/api/ai/checks/noise/try', { items: n.items })).json();
  assert.ok(tried.posts.length > 5 && tried.posts.some((x) => x.result === 'Job vacancies') && tried.posts.every((x) => x.result !== 'Non SEA languages'), 'the language rule needs the post language to agree');
  assert.equal((await all()).total, before.total);
  // switched on: posts that match go to Noise, with the rule as the reason
  await save('noise', { enabled: true, window: '7d' }); await app.checks.done();
  n = await job('noise');
  const jobs = n.items.find((x) => x.id === 'jobs').marked, gone = (await get('/api/deleted')).j.deleted.filter((x) => x.reason === 'AI Noise: Job vacancies');
  assert.ok(jobs > 0); assert.equal(gone.length, jobs); assert.equal((await all()).total, before.total - jobs); assert.equal(n.posts.pending, 0); assert.ok(n.spentUsd > 0);
  // restored posts are not marked again, not even after the rules change
  const back = await (await post('/api/checks/noise/restore', { rule: 'jobs' })).json();
  assert.equal(back.restored, jobs); assert.equal((await all()).total, before.total);
  await save('noise', { items: [...n.items.map(({ id, name, prompt, on }) => ({ id, name, prompt, on })), { name: 'Property ads', prompt: 'Houses for sale.' }] }); await app.checks.done();
  const again = new Set((await get('/api/deleted')).j.deleted.map((x) => x.id)); assert.ok(gone.every((x) => !again.has(x.id)), 'a restored post stays');
  await save('noise', { enabled: false }); await post('/api/checks/noise/restore', { rule: 'jobs' });
  assert.equal((await all()).total, before.total);
  // sentiment: own prompt replaces the default everywhere; default brings it back; a sync keeps the original
  const sp = await save('sentiment', { items: [{ name: 'Ours', prompt: 'Everything is negative.' }] });
  assert.equal(sp.j.active, null); assert.deepEqual((await all()).sentimentCounts, before.sentimentCounts, 'saving a prompt changes nothing');
  assert.equal(sp.j.items[0].name, 'Brand perspective', 'Brand perspective is the standard option');
  const ours = sp.j.items.find((x) => x.name === 'Ours').id;
  // new posts only: nothing stored is relabelled
  await save('sentiment', { active: ours }); await app.checks.done();
  assert.deepEqual((await all()).sentimentCounts, before.sentimentCounts); assert.equal((await job('sentiment')).scope, 'new');
  // every post: an estimate first, then charged to the AI credits
  const est = (await post('/api/checks/sentiment/estimate', { active: ours, scope: 'all' }).then((r) => r.json()));
  assert.ok(est.posts >= before.total && est.totalUsd > 0 && est.perDayUsd > 0 && est.creditsLeftUsd > 0, JSON.stringify(est));
  const credits0 = (await get('/api/usage')).j.spentUsd;
  await save('sentiment', { scope: 'all' }); await app.checks.done();
  const charged = (await get('/api/usage')).j.spentUsd - credits0;
  assert.ok(charged > 0, 'relabelling uses AI credits');
  const neg = await all(); assert.equal(neg.sentimentCounts.negative, before.total); assert.equal((await get('/api/overview?range=7d')).j.overview.sentiment.negative, neg.total);
  const one = app.store.getMention(neg.mentions[0].id); assert.equal(one.sentiment, 'negative'); app.store.upsertMention(one, null);
  await save('sentiment', { active: null }); assert.deepEqual((await all()).sentimentCounts, before.sentimentCounts);
  // own tags: on the post and as a filter; made-up letters are dropped; charged to the AI credits
  const tg = await save('tags', { items: [{ name: 'Purchase intent', prompt: 'Wants to buy.' }], enabled: true, window: '7d' }); await app.checks.done();
  const tagged = await all(`&tag=${tg.j.items[0].id}`);
  assert.ok(tagged.total > 0 && tagged.total < before.total && tagged.mentions.every((m) => m.ownTags.length === 1 && m.ownTags[0] === 'Purchase intent'));
  await save('tags', { enabled: false, items: [] }); assert.ok((await all()).mentions.every((m) => !m.ownTags));
  const jobsDelta = (await jobSpend()) - jobs0;
  assert.ok(jobsDelta > charged, 'noise and own tags were read too');
  assert.ok(Math.abs((await get('/api/usage')).j.spentUsd - usage0 - jobsDelta) < 1e-6, 'noise, sentiment and own tags are all charged to the AI credits');
  // no AI credits left stops it
  const restore = await creditsLeft(0);
  await save('noise', { enabled: true }); assert.equal((await job('noise')).capReached, true); assert.equal((await post('/api/ai/checks/noise/try', { items: n.items })).status, 402);
  restore(); await save('noise', { enabled: false });
});

test('AI rate limit kicks in', async () => {
  let last;
  for (let i = 0; i < 130 && last?.status !== 429; i++) last = await post('/api/ai/summary', { range: 'today' });
  assert.equal(last.status, 429);
});

test('dashboard templates: the page gets six, each fills with data and can be saved; peak pre-writing is announced', async () => {
  const { r, j } = await get('/api/dashboard-templates');
  assert.equal(r.status, 200);
  assert.equal(j.templates.length, 6);
  assert.equal(new Set(j.templates.map((t) => t.id)).size, j.templates.length);
  const usedBefore = (await get('/api/usage')).j.generations;
  for (const t of j.templates) {
    assert.ok(t.title && t.objective && t.widgets.length >= 3, `${t.id} has a name, an objective and charts`);
    const { id, ...spec } = t;
    const d = await (await post('/api/dashboard-data', { spec })).json();
    assert.equal(d.widgets.length, spec.widgets.length, `${id}: every widget is computed`);
    assert.ok(d.widgets.every((w) => w.data), `${id}: every widget has data`);
    assert.equal(d.range, spec.range);
  }
  assert.equal((await get('/api/usage')).j.generations, usedBefore, 'templates use no AI');
  const { id, ...first } = j.templates[0];
  const saved = (await (await post('/api/dashboards', { spec: first })).json()).dashboard;
  assert.equal(saved.title, first.title);
  assert.equal(saved.widgets.length, first.widgets.length);
  assert.equal((await (await fetch(`${base}/api/dashboards/${saved.id}`, { method: 'DELETE', headers: { Origin: base } })).json()).removed, true);
  assert.equal((await get('/api/status')).j.openrouter.prewrite, true);
});

test('request limit: the page files are not counted, data requests are', async () => {
  const { createServer } = await import('../src/server/index.mjs');
  const p = port + 9;
  const a = await createServer({ env: { PORT: String(p), LOGIN: '0', REQUEST_RATE_PER_MIN: '60', SYNC_PAGE_DELAY_MS: '0', TAG_ENABLED: '0',
    DXT360_BASE_URL: `http://127.0.0.1:${port + 1}`, OPENROUTER_BASE_URL: `http://127.0.0.1:${port + 1}/openrouter` },
    secrets: { values: SECRET, sources: { DXT360_USERNAME: 'env', DXT360_PASSWORD: 'env', DXT360_API_KEY: 'env', OPENROUTER_API_KEY: 'env' } }, storeFile: ':memory:' });
  await new Promise((r) => a.server.listen(p, '127.0.0.1', r));
  const status = async (path) => (await fetch(`http://127.0.0.1:${p}${path}`)).status;
  try {
    for (let i = 0; i < 150; i++) assert.equal(await status(['/', '/app.mjs', '/styles.css', '/views/setup.mjs', '/vendor/preact.mjs'][i % 5]), 200, `page file ${i}`);
    assert.equal(await status('/api/status'), 200, 'page files used none of the 60 data requests');
    let limited = false; for (let i = 0; i < 70 && !limited; i++) limited = (await status('/api/status')) === 429;
    assert.ok(limited, 'data requests are still limited');
    assert.equal(await status('/app.mjs'), 200, 'and the page still loads');
  } finally { await a.close(); }
});

// Runs last: every AI reply the mock OpenRouter sent during this file (summaries, chat, reports, readouts, video,
// translation, tagging, sentiment, account profiles…) must be in the AI credit log, token for token. A call that is
// made but not recorded would never be deducted from the AI credits.
test('AI credits: every OpenRouter reply in the whole suite is logged and deducted', async () => {
  let tot;
  for (let i = 0; i < 50; i++) { // background jobs may still be writing their last row
    tot = app.store.usageSince(0).tot;
    if (tot.p === mock.billed.prompt && tot.c === mock.billed.completion) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (process.env.AI_AUDIT) process.stderr.write(`AUDIT ${JSON.stringify({ billed: mock.billed.by, logged: app.store.usageSince(0).by })}\n`);
  assert.ok(mock.billed.requests > 20, `the suite made AI calls (${mock.billed.requests})`);
  assert.equal(mock.billed.unmetered, 0, 'every request asked OpenRouter for its usage figures');
  assert.deepEqual({ prompt: tot.p, completion: tot.c }, { prompt: mock.billed.prompt, completion: mock.billed.completion }, 'tokens logged = tokens billed');
  assert.ok(tot.cost > 0);
});
