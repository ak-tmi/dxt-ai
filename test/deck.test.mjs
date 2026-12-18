// Client report decks: counting, the words check, the layout and the slide files, with made-up posts and AI replies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignFacts, planFrom, deckPeriod, termMatcher } from '../src/server/deck/facts.mjs';
import { createNumberCheck, checkCopy, fallbackCopy, factSheet } from '../src/server/deck/copy.mjs';
import { campaignSlides } from '../src/server/deck/campaign.mjs';
import { makeTheme, imageInfo, contrast } from '../src/server/deck/theme.mjs';
import { buildPptx } from '../src/server/deck/pptx.mjs';
import { createDecks } from '../src/server/deck/index.mjs';
import { drawReport, wordsOf } from '../src/server/deck/index.mjs';
import { PAGES, templatePages, cleanOutline } from '../src/server/deck/pages.mjs';
import { createReportEditor, wordLimit, stateOf, withState } from '../src/server/deck/edit.mjs';
import { checkPlan, planReport } from '../src/server/deck/plan.mjs';
import { openStore } from '../src/server/store.mjs';
import { usual } from './sample-pptx.mjs';

const TZ = 'Asia/Jakarta', NOW = Date.parse('2026-12-17T05:00:00Z'), P = deckPeriod('7d', TZ, NOW);
const CH = { 1: 'X (Twitter)', 3: 'Online Media', 7: 'Instagram' };
let n = 0;
const post = (o = {}) => { const ts = o.ts ?? P.start + 3600; return { id: `p${++n}`, ts, publishedAt: new Date(ts * 1000).toISOString(), date: new Date((ts + 7 * 3600) * 1000).toISOString().slice(0, 10), channelId: 1, channel: CH[o.channelId || 1], author: 'someone', handle: '@someone', url: `https://example.com/${n}`, sentiment: 'neutral', text: 'a post', textLen: 6, title: null, image: null, avatar: null, campaignIds: [1], ...o, full: o.text || 'a post', metrics: { engagement: 0, reach: 0, views: 0, followers: 0, ...(o.metrics || {}) } }; };
function world() {
  n = 0;
  const own = [];
  for (let i = 0; i < 60; i++) own.push(post({ text: `win a car #midnightsale ${i}`, sentiment: 'positive', ts: P.start + 86400 + i }));
  for (let i = 0; i < 30; i++) own.push(post({ text: `football league result ${i}`, sentiment: i % 3 ? 'positive' : 'negative', metrics: { engagement: 1234 + i }, ts: P.start + (i % 7) * 86400 + 60 }));
  for (let i = 0; i < 10; i++) own.push(post({ text: `car fire on the toll road ${i}`, channelId: 3, sentiment: 'negative', ts: P.start + 5 * 86400 }));
  for (let i = 0; i < 40; i++) own.push(post({ text: `older football ${i}`, ts: P.prevStart + 60 + i, metrics: { engagement: 100 } }));
  const rival = []; for (let i = 0; i < 50; i++) rival.push(post({ text: i < 5 ? 'a game city' : 'rival car', campaignIds: [2], metrics: { engagement: 20 } }));
  return { own, rival };
}
const PLAN = { themes: [{ name: 'Midnight sale giveaway', about: 'a prize draw', terms: ['midnightsale*'] }, { name: 'Football league', about: 'the sponsorship', terms: ['football'] }], issues: [{ name: 'Toll road fire', about: 'a car burned', terms: ['car fire'] }], noise: [] };
const factsOf = (w, read) => { const plan = planFrom(PLAN, { rivalNames: ['Rival'] }); plan.read = read; return campaignFacts({ brand: 'Acme', posts: w.own, rivals: [{ name: 'Rival', posts: w.rival }], period: P, tz: TZ, plan, typeOf: () => ({ type: 'person' }), isOwned: () => false }); };

test('deck period: full days up to yesterday, and the same number before', () => {
  assert.equal(new Date(P.end * 1000).toISOString(), '2026-12-16T17:00:00.000Z');
  assert.equal(P.end - P.start, 7 * 86400); assert.equal(P.start - P.prevStart, 7 * 86400);
});

test('deck facts: every split adds up, and a giveaway that fills the volume is taken apart', () => {
  const f = factsOf(world());
  for (const k of ['mentions', 'engagement', 'positive', 'neutral', 'negative']) {
    assert.equal([...f.themes, f.other].reduce((s, t) => s + t[k], 0), f.own.cur[k], `themes: ${k}`);
    assert.equal(f.channels.reduce((s, c) => s + c[k], 0), f.own.cur[k], `channels: ${k}`);
    assert.equal(f.voices.reduce((s, c) => s + c[k], 0), f.own.cur[k], `voices: ${k}`);
  }
  assert.equal(f.daily.reduce((s, d) => s + d.total, 0), 100);
  assert.equal(f.burst.name, 'Midnight sale giveaway'); assert.equal(f.burst.withoutCur.mentions, 40);
  assert.equal(f.versus.find((v) => v.own).sov.toFixed(2), (100 / 1.5).toFixed(2)); assert.equal(f.sovWithoutBurst.toFixed(2), ((40 / 90) * 100).toFixed(2));
  assert.equal(f.issues[0].mentions, 10); assert.equal(f.issues[0].negative, 10);
});

test('deck facts: a post read and filed by software counts there, not where a search term would put it', () => {
  const w = world(), a = w.own.find((m) => m.text.startsWith('car fire')), b = w.own.find((m) => m.text.startsWith('football'));
  const f = factsOf(w, { theme: new Map([[b.id, -1]]), issue: new Map([[a.id, -1]]) });
  assert.equal(f.issues[0].mentions, 9); assert.equal(f.themes.find((t) => t.name === 'Football league').mentions, 29);
});

test('search terms: whole words, endings with *, and scripts without spaces', () => {
  assert.equal(termMatcher(['sale'])('a wholesale price'), false); assert.equal(termMatcher(['sale*'])('#sales1212 now'), true); assert.equal(termMatcher(['ไทยลีก'])('ผลบอลไทยลีกวันนี้'), true);
});

test('deck words: a number that is not in the facts is refused, rounding happens once, thousands get commas', () => {
  const f = factsOf(world()), bad = createNumberCheck(f);
  assert.deepEqual(bad('The league earned 100 mentions'), []); assert.deepEqual(bad('It had 8,888 mentions'), ['8,888']);
  // 44.49 must read 44 everywhere: not 44.5, which would then become 45.
  f.sovWithoutBurst = 44.49; assert.equal(factSheet(f).burst.withoutIt.shareOfVoicePercent, 44); assert.deepEqual(createNumberCheck(f)('It holds 45% without it'), ['45%']);
  const j = fallbackCopy(f); j.volume.note = `The league earned ${f.themes[1].engagement} engagement in 2026.`; j.tone.positive = 'About 7,777 people liked it.';
  const { copy, problems } = checkCopy(j, f);
  assert.equal(copy.volume.note, `The league earned ${f.themes[1].engagement.toLocaleString('en-US')} engagement in 2026.`);
  assert.ok(problems.some((p) => p.path === 'tone.positive')); assert.notEqual(copy.tone.positive, 'About 7,777 people liked it.');
});

test('deck layout and slide files: twelve pages, nothing spills, native charts in one and shapes in the other', () => {
  const f = factsOf(world()), { copy } = checkCopy(fallbackCopy(f), f), theme = makeTheme({ name: 'Acme', color: 'FFE000' });
  assert.ok(contrast(theme.colors.primary, 'FFFFFF') >= 4.5, 'a pale brand colour is darkened until it can be read');
  const { slides, overflow } = campaignSlides({ facts: f, copy, theme, assets: {} });
  assert.equal(slides.length, 12); assert.deepEqual(overflow, []);
  for (const s of slides) for (const e of s.els) assert.ok(e.x >= 0 && e.y >= 0 && e.x + (e.w || 0) <= 13.34 && e.y + (e.h || 0) <= 7.51, `page ${s.no}: ${JSON.stringify(e).slice(0, 80)}`);
  const a = buildPptx({ slides, theme, assets: {}, title: 'T & <t>' }), b = buildPptx({ slides, theme, assets: {}, title: 'T', forSlides: true });
  assert.equal(a.subarray(0, 2).toString(), 'PK'); assert.ok(a.includes('ppt/charts/chart1.xml')); assert.ok(a.includes('ppt/embeddings/')); assert.ok(!b.includes('ppt/charts/chart1.xml'));
});

// 1 × 1 PNG header padded to be read as a 200 × 100 picture.
const png = (w = 200, h = 100) => { const b = Buffer.alloc(64); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const reply = (text) => ({ text: typeof text === 'string' ? text : JSON.stringify(text), model: 'm', usage: { cost: 0.01 }, cut: false });
function fakeAi(over = {}) {
  const calls = [];
  return { calls, configured: () => true, async complete({ messages }) {
    const s = messages[0].content, u = messages[1].content, items = [...u.matchAll(/^\{"i":(\d+),.*$/gm)].map((m) => [Number(m[1]), m[0]]);
    const kind = /sort social media and news/.test(s) ? 'plan' : /^You file/.test(s) ? 'read' : /^You check/.test(s) ? 'confirm' : /fact checker/.test(s) ? 'review' : /^You add links/.test(s) ? 'links' : /^You sort social/.test(s) ? 'noise' : 'copy'; calls.push(kind);
    if (over[kind]) return reply(over[kind](messages, items));
    if (kind === 'plan') return reply(PLAN);
    if (kind === 'read') return reply({ results: items.map(([i, t]) => ({ i, t: /league result 7/.test(t) ? 0 : /football|car fire on the toll road 9/.test(t) ? (/football/.test(t) ? 2 : 1) : /midnightsale/.test(t) ? 1 : 0, k: /car fire/.test(t) ? 1 : 0 })) });
    if (kind === 'confirm') return reply({ results: items.map(([i, t]) => ({ i, a: /road 3/.test(t) ? 'n' : 'y' })) });
    if (kind === 'noise') return reply({ results: items.map(([i, t]) => ({ i, a: /game city/.test(t) ? 'x' : 'b' })) });
    if (kind === 'links') return reply({ links: [{ text: 'A giveaway filled', terms: ['midnightsale'], sentiment: 'any' }, { text: 'not in the summary', terms: ['x'] }] });
    if (kind === 'review') return reply({ fixes: { volume: { headline: 'A giveaway filled the week' } }, notes: ['one'] });
    const f = JSON.parse(u.slice(u.indexOf('{'), u.lastIndexOf('}') + 1));
    return reply({ cover: 'A giveaway filled the volume', summary: { headline: 'x', happened: 'x', worked: 'x', watch: 'x' }, volume: { headline: 'Wrong', note: 'x' }, themes: { headline: 'x', note: 'x' }, content: { headline: 'x', cards: f.topContent.slice(0, 4).map((p) => ({ id: p.id, title: 'x', why: 'x' })) }, channels: { headline: 'x', note: 'x' }, versus: { headline: 'x', note: 'x' }, tone: { headline: 'x', positive: 'x', negative: 'x' }, voices: { headline: 'x', note: 'x' }, issues: { headline: 'x', items: f.issues.map((i) => ({ name: i.name, level: 'Monitor', what: 'x', stance: 'x' })) }, actions: { headline: 'x', items: [1, 2, 3, 4].map(() => ({ do: 'x', why: 'x', measure: 'x' })) } });
  } };
}
function decks(ai, fetchImpl) { const store = openStore(':memory:', { now: () => NOW }); return { store, d: createDecks({ store, ai, config: { tz: TZ, model: 'm', fastModel: 'f' }, log: { warn() {} }, fetchImpl: fetchImpl || (async () => { throw new Error('no network'); }) }) }; }

test('making a deck: posts are read, small groups twice, shared names found, the review applied, usage recorded', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const ai = fakeAi(), { d } = decks(ai), w = world(), used = [];
  const out = await d.generate({ own: { name: 'Acme', posts: w.own }, rivals: [{ name: 'Rival', posts: w.rival }], range: '7d', languageName: 'English', typeOf: () => ({ type: 'person' }), record: (k, o) => used.push([k, o.usage.cost]) });
  const f = out.body.facts;
  assert.equal(f.issues[0].mentions, 9, 'the second reading took one out'); assert.equal(f.themes.find((x) => x.name === 'Football league').mentions, 30, 'and put one back that the first reading missed'); assert.equal(f.burst.mentions, 60);
  assert.deepEqual([f.noise[0].brand, f.noise[0].mentions], ['Rival', 5]); assert.equal(out.body.copy.volume.headline, 'A giveaway filled the week');
  assert.deepEqual(used.map((x) => x[0]), ['themes', 'reading posts', 'copy', 'review', 'links']); assert.ok(used[1][1] > 0.01);
  const filed = JSON.parse(out.assets.filed.body); assert.equal(Object.values(filed.posts).filter((x) => x[1] === 0).length, 9);
});

test('making a deck: an unfinished AI answer is tried again, then nothing is saved', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const ai = fakeAi({ copy: () => 'not json' }), { d, store } = decks(ai), w = world();
  await assert.rejects(d.generate({ own: { name: 'Acme', posts: w.own }, rivals: [], range: '7d', languageName: 'English', typeOf: () => ({ type: 'person' }), record: () => {} }), /nothing was saved/);
  assert.equal(ai.calls.filter((x) => x === 'copy').length, 2);
  // The reading is kept: the next try starts at the writing step.
  const ok = fakeAi(); ai.complete = ok.complete; const out = await d.generate({ own: { name: 'Acme', posts: w.own }, rivals: [], range: '7d', languageName: 'English', typeOf: () => ({ type: 'person' }), record: () => {} });
  assert.deepEqual(ok.calls, ['copy', 'review', 'links']); assert.equal(out.body.facts.issues[0].mentions, 9);
  const said = Object.values(out.body.copy.summary).join(' ');
  assert.ok(out.body.links.every((l) => said.includes(l.text) && /^http:\/\/localhost:\d+\/my-data\?q=midnightsale&sort=engagement&range=7d$/.test(l.href)), 'only phrases in the summary link, to My Data for the period');
  assert.ok(!out.body.links.some((l) => l.text === 'not in the summary'));
  ok.calls.length = 0; await d.generate({ own: { name: 'Acme', posts: w.own }, rivals: [], range: '7d', languageName: 'English', typeOf: () => ({ type: 'person' }), record: () => {} });
  assert.deepEqual(ok.calls, ['copy', 'review', 'links'], 'a second report of the period reads nothing again');
  // A report of another period in between does not push the reading out; only the last four are kept.
  const go = (range, languageName = 'English') => d.generate({ own: { name: 'Acme', posts: w.own }, rivals: [], range, languageName, typeOf: () => ({ type: 'person' }), record: () => {} });
  await go('30d'); ok.calls.length = 0; const again = await go('7d'); assert.deepEqual(ok.calls, ['copy', 'review', 'links'], 'still nothing to read for the first period'); assert.deepEqual(again.body.facts.themes.map((x) => x.mentions), out.body.facts.themes.map((x) => x.mentions));
  for (const l of ['Thai', 'Malay', 'Indonesian', 'French']) await go('7d', l);
  assert.equal(JSON.parse(store.kvGet('deckReadingKept')).length, 4); ok.calls.length = 0; await go('7d'); assert.ok(ok.calls.includes('plan'), 'the oldest reading made room');
});

test('making a deck: a reading that failed does not pass for one', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const ai = fakeAi({ read: () => 'nothing useful' }), { d } = decks(ai), w = world();
  await assert.rejects(d.generate({ own: { name: 'Acme', posts: w.own }, rivals: [], range: '7d', languageName: 'English', typeOf: () => ({ type: 'person' }), record: () => {} }), /could not read all the posts/);
  assert.ok(!ai.calls.includes('copy'));
});

test('brand look: a logo must be a PNG or JPG, a colour a hex code; pictures only from the networks’ own hosts', async () => {
  const asked = []; const { d } = decks(fakeAi(), async (u) => { asked.push(String(u)); return new Response(png(), { status: 200 }); });
  assert.throws(() => d.saveBrand({ logo: 'data:image/svg+xml;base64,PHN2Zz4=' }), /PNG or JPG/); assert.throws(() => d.saveBrand({ color: 'red' }), /hex/);
  d.saveBrand({ name: ' Acme ', color: '#e30214', logo: `data:image/png;base64,${png().toString('base64')}` });
  const l = d.brandLook('x'); assert.deepEqual([l.name, l.color, l.logo.w, l.logo.h], ['Acme', 'E30214', 200, 100]);
  assert.equal(imageInfo(Buffer.from('<svg>')), null);
  assert.equal(await d.suggestLogo('Acme', [post({ author: 'Acme', avatar: 'https://internal.example/a.png' }), post({ author: 'Acme', avatar: 'https://127.0.0.1/a.png' })]), null); assert.deepEqual(asked, []);
  assert.ok(await d.suggestLogo('Acme', [post({ author: 'Acme', avatar: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' })])); assert.deepEqual(asked, ['https://pbs.twimg.com/profile_images/1/a_400x400.jpg']);
});
test('making a deck: a reading that stopped half way goes on where it stopped', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const ok = fakeAi(), ai = { ...ok }, { d, store } = decks(ai), w = world();
  const run = () => d.generate({ own: { name: 'Acme', posts: w.own }, rivals: [], range: '7d', languageName: 'English', typeOf: () => ({ type: 'person' }), record: () => {} });
  let left = 2; ai.complete = async (o) => { if (left-- <= 0) throw Object.assign(new Error('no credit'), { status: 402 }); return ok.complete(o); };
  await assert.rejects(run(), /could not read/); const begun = JSON.parse(store.kvGet('deckBegun'));
  assert.ok(begun.theme.length >= 40, 'the posts that were read are kept');
  ok.calls.length = 0; ai.complete = ok.complete; const out = await run();
  assert.ok(!ok.calls.includes('plan'), 'the themes are not asked for again'); assert.ok(out.body.facts.themes.length); assert.equal(store.kvGet('deckBegun'), '');
});

// ---- outline and the report agent
const reportBody = () => { const f = factsOf(world()), { copy } = checkCopy(fallbackCopy(f), f); return { kind: 'campaign', facts: f, copy, theme: makeTheme({ name: 'Acme', color: '112233' }) }; };
const agent = (...answers) => { const asked = []; return { asked, e: createReportEditor({ config: { editModel: 'f' }, draw: drawReport, wordsOf, ai: { async complete({ messages }) { asked.push(messages); return reply(/fact checker/.test(messages[0].content) ? { fixes: {} } : answers.length > 1 ? answers.shift() : answers[0]); } } }) }; };
const run = (body, prompt, ...answers) => { const a = agent(...answers); return a.e.edit({ body, title: 'T', assets: {}, prompt, languageName: 'English', record: async () => {} }).then((o) => ({ ...o, asked: a.asked, ids: drawReport(o.body, {}).slides.map((s) => s.id), overflow: drawReport(o.body, {}).overflow })); };

test('outline: the pages on offer are the pages a report draws, in the same order; a saved outline is checked', () => {
  assert.deepEqual(drawReport(reportBody(), {}).slides.map((s) => s.id), PAGES.campaign.map((p) => p[0]));
  const all = templatePages('campaign', 'Acme').map((p) => p.id);
  assert.equal(cleanOutline('campaign', all), null, 'the template order is no outline of its own');
  const o = cleanOutline('campaign', ['themes', 'summary', { own: true, label: 'Plan', ask: 'Posts for next week' }]);
  assert.equal(o[0].id, 'cover'); assert.deepEqual(o.slice(1).map((x) => x.id || x.label), ['themes', 'summary', 'Plan']);
  assert.deepEqual(cleanOutline('campaign', ['nope', 'summary']), [{ id: 'cover' }, { id: 'summary' }], 'a page the template no longer has is skipped'); assert.equal(cleanOutline('campaign', ['nope']), null);
  const d = drawReport({ ...reportBody(), outline: ['cover', 'themes', 'summary'] }, {}); assert.deepEqual(d.slides.map((s) => [s.no, s.id]), [[1, 'cover'], [2, 'themes'], [3, 'summary']]); assert.deepEqual(d.overflow, []);
});

test('report plan: only what exists gets in, and a title carries no figure the client did not give', () => {
  const types = [{ id: 'campaign', name: 'Campaign Performance' }], looks = { default: 'standard', list: [{ id: 'standard' }, { id: 'abc' }] }, plan = (j, prompt = 'x', current) => checkPlan({ type: 'campaign', ...j }, { types, looks, prompt, current }).plan;
  const own = (label) => ({ own: true, label, ask: 'Ideas' }), p = plan({ pages: ['themes', 'nope', 'themes', 'summary', own('1st'), own('2nd'), own('3rd'), own('4th'), own('5th')], period: '90d', title: '1,250 mentions', design: 'zzz' });
  assert.deepEqual(p.outline.map((x) => x.id || x.label), ['cover', 'themes', 'summary', '1st', '2nd', '3rd', '4th']); assert.deepEqual([p.range, p.title, p.look], ['7d', '', 'standard']);
  assert.equal(plan({ title: 'Plan for 2027' }, 'a report for 2027').title, 'Plan for 2027'); assert.equal(plan({ pages: PAGES.campaign.map((x) => x[0]) }).outline, null, 'all pages in their own order is the template itself');
  const kept = plan({}, 'x', { range: '30d', look: 'abc', title: '' }); assert.deepEqual([kept.range, kept.look], ['30d', 'abc'], 'what is not named stays');
  for (const j of [null, {}, { type: 'made-up' }]) { const r = checkPlan(j, { types, looks, prompt: 'x' }); assert.equal(r.plan, null); assert.ok(r.reply); }
});

test('report plan: a page limit holds, also when the AI does not keep to it', async () => {
  const pages = ['summary', 'themes', 'content', 'versus', 'actions', 'about'], types = [{ id: 'campaign', name: 'Campaign Performance', description: 'x', pages: PAGES.campaign.map(([id, label, about]) => ({ id, label, about })) }], looks = { default: 'standard', list: [{ id: 'standard', name: 'Standard' }] };
  const ask = async (...sent) => { const asked = []; const r = await planReport({ ai: { complete: async ({ messages }) => { asked.push(messages.at(-1).content); return { text: sent[Math.min(asked.length, sent.length) - 1], usage: {} }; } }, config: {}, prompt: 'At most 5 pages', types, looks, brand: 'Acme', rivals: [], languageName: 'English', record: async () => {} }); return { ...r, asked, ids: (r.plan.outline || []).map((x) => x.id) }; };
  const j = (p, limit = 5) => JSON.stringify({ reply: 'Here it is.', type: 'campaign', pages: p, limit });
  const fixed = await ask(j(pages), j(['summary', 'versus', 'actions'])); assert.equal(fixed.asked.length, 2); assert.match(fixed.asked[1], /7 pages.*allow 5/); assert.deepEqual(fixed.ids, ['cover', 'summary', 'versus', 'actions']);
  const firm = await ask(j(pages)); assert.deepEqual(firm.ids, ['cover', 'summary', 'themes', 'content', 'actions'], 'trimmed here when it is still too long');
  assert.deepEqual((await ask(j(pages), 'no plan')).ids, firm.ids, 'a broken second answer does not lose the first');
  assert.equal((await ask(j(PAGES.campaign.map((x) => x[0])))).ids.length, 5, 'the whole template is cut too'); assert.equal((await ask(j(pages, null))).asked.length, 1, 'no limit, no second call');
});

test('report agent: pages are removed, moved and added, texts rewritten, and one undo state holds it all', async () => {
  const body = reportBody(); body.copy.actions = { headline: 'Two steps for next week', items: ['Brief the team', 'Plan the posts'].map((x) => ({ do: x, why: 'It worked', measure: 'Engagement' })) }; const was = JSON.stringify(body);
  const r = await run(body, 'change it', { reply: 'Done.', ops: [{ op: 'remove', page: 'versus' }, { op: 'move', page: 'themes', after: 'cover' }, { op: 'text', page: 'summary', field: 'headline', text: 'A shorter headline' },
    { op: 'add', after: 'cover', label: 'Plan', headline: 'Three posts for next week', points: [{ head: 'Monday', text: 'A league recap' }] }, { op: 'drop', page: 'actions', item: 1 }] });
  assert.deepEqual(r.refused, []); assert.ok(!r.ids.includes('versus')); assert.equal(r.ids[2], 'themes'); assert.match(r.ids[1], /^own/); assert.deepEqual(r.overflow, []);
  assert.equal(r.body.copy.summary.headline, 'A shorter headline'); assert.equal(r.body.copy.actions.items.length, body.copy.actions.items.length - 1);
  assert.equal(JSON.stringify(body), was, 'the report itself is untouched until it is saved'); assert.deepEqual(drawReport(withState(r.body, stateOf(body)), {}).slides, drawReport(body, {}).slides);
});

test('report agent: an invented number is sent back and refused, a figure the client gives is kept and named', async () => {
  const bad = { reply: 'Done.', ops: [{ op: 'text', page: 'summary', field: 'headline', text: 'It had 987,654 mentions' }] }, r = await run(reportBody(), 'say it was big', bad);
  assert.equal(r.changes.length, 0); assert.equal(r.refused.length, 1); assert.ok(!JSON.stringify(r.body).includes('987,654')); assert.equal(r.asked.length, 2, 'one chance to correct it');
  const ok = await run(reportBody(), 'say it had 987,654 mentions', bad); assert.equal(ok.body.copy.summary.headline, 'It had 987,654 mentions'); assert.ok(ok.changes.some((c) => /Figures from you.*987,654/.test(c)));
});

test('report agent: a word limit in the request is counted by the server', async () => {
  const long = { op: 'text', page: 'summary', field: 'headline', text: 'One two three four five six seven' }, note = { op: 'text', page: 'summary', field: 'worked', text: 'One two three four five six seven' }, short = { ...long, text: 'One two three' };
  const r = await run(reportBody(), 'Make headlines at most 5 words', { reply: 'Done.', ops: [long, note] }, { reply: 'Done.', ops: [short] }); assert.equal(r.body.copy.summary.headline, 'One two three'); assert.equal(r.body.copy.summary.worked, note.text, 'the limit is about headlines'); assert.deepEqual(r.refused, []);
  assert.deepEqual(wordLimit('judul maksimal 6 kata'), { max: 6, heads: true }); assert.deepEqual(wordLimit('every line in 12 words or fewer'), { max: 12, heads: false }); assert.equal(wordLimit('use other words'), null);
});

test('permanent changes: made when a report is written; one that fails leaves the report as it was', async () => {
  const op = { op: 'text', page: 'summary', field: 'headline', text: 'A shorter headline' };
  const same = reportBody(); same.copy.summary.headline = op.text; const r = await run(same, 'x', { reply: 'I changed it.', ops: [op] }); assert.equal(r.changes.length, 0); assert.match(r.reply, /already reads that way/);
  const ai = fakeAi(), complete = ai.complete, log = []; ai.complete = async (o) => { if (!o.messages[0].content.startsWith('You edit a finished')) return complete.call(ai, o); if (/break/.test(o.messages.at(-1).content)) throw new Error('down'); return reply({ reply: 'Done.', ops: [op] }); };
  const w = world(), out = await decks(ai).d.generate({ kind: 'campaign', own: { name: 'Acme', posts: w.own }, rivals: [{ name: 'Rival', posts: w.rival }], range: '7d', languageName: 'English', typeOf: () => ({ type: 'person' }), record: async (l) => { log.push(l); return 0.01; }, standing: [{ id: 'a', text: 'break it' }, { id: 'b', text: 'Keep the headline short' }] });
  assert.deepEqual(out.standing.map((x) => [x.id, Boolean(x.failed), x.changes.length]), [['a', true, 0], ['b', false, 1]]); assert.equal(out.body.copy.summary.headline, 'A shorter headline'); assert.ok(log.some((l) => l.startsWith('standing change'))); assert.ok(out.standing[1].costUsd > 0);
});

test('report template: every page fits on a dark and a light design, figures stay, and both slide files are built', () => {
  const { d } = decks(fakeAi()), b = reportBody(), plain = drawReport(b, {}), words = (x) => JSON.stringify(x.slides.map((s) => [s.id, s.title]));
  for (const [name, o] of [['light', {}], ['dark', { bg: '101418', ink: 'F5F5F5', accent: '00B894' }]]) {
    const id = d.addTemplate(usual(o), { name, source: 'file' }), r = d.retemplate({ title: 'T', body: JSON.stringify(b) }, id), body = JSON.parse(r.body), out = drawReport(body, r.assets);
    assert.equal(body.look.id, id); assert.equal(words(out), words(plain)); assert.deepEqual(out.overflow, [], name); assert.ok(out.frame.page.els.length);
    for (const s of out.slides.slice(1)) for (const e of s.els) assert.ok(e.y + (e.h || 0) <= 7.15, `${name} page ${s.no}: ${JSON.stringify(e).slice(0, 300)} stays above the bar at the foot`);
    for (const forSlides of [false, true]) assert.equal(buildPptx({ slides: out.slides, theme: out.theme, assets: r.assets, frame: out.frame, title: 'T', forSlides }).subarray(0, 2).toString(), 'PK');
    assert.throws(() => d.retemplate({ title: 'T', body: r.body }, id), /already uses/); d.removeTemplate(id); assert.equal(words(drawReport(body, r.assets)), words(plain), 'a report keeps its look when the template is removed');
    const back = withState(body, r.before.state); assert.equal(back.look, undefined); assert.deepEqual(drawReport(back, {}).slides, plain.slides);
  }
});

test('report agent: too much text, unknown pages, the cover and the last page are refused; numbers keep one style', async () => {
  const r = await run(reportBody(), 'x', { reply: 'Done.', ops: [{ op: 'text', page: 'summary', field: 'headline', text: 'word '.repeat(80) }, { op: 'remove', page: 'cover' }, { op: 'remove', page: 'nope' }, { op: 'dance' }] });
  assert.equal(r.changes.length, 0); assert.equal(r.refused.length, 4);
  const few = await run({ ...reportBody(), outline: ['cover', 'summary'] }, 'x', { reply: 'Done.', ops: [{ op: 'remove', page: 'summary' }] }); assert.deepEqual(few.ids, ['cover', 'summary']);
  const b = reportBody(), n = Math.round(b.facts.own.cur.engagement), dotted = String(n).replace(/\B(?=(\d{3})+$)/g, '.');
  const t = await run(b, 'x', { reply: 'Done.', ops: [{ op: 'text', page: 'summary', field: 'headline', text: `Engagement ${dotted}` }] }); assert.equal(t.body.copy.summary.headline, `Engagement ${dotted.replace(/\./g, ',')}`);
});
