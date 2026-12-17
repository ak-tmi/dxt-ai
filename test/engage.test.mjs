// Engagement updates, comments and followed posts, without a server: real store, a fake DXT360 and a fake clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../src/server/store.mjs';
import { normalizeItem } from '../src/server/normalize.mjs';
import { cursorAt, createDxtClient } from '../src/server/dxt360.mjs';
import { createEngage } from '../src/server/engage.mjs';
import { createCommentLookup, postRef, estimate } from '../src/server/comments.mjs';

const DAY = 864e5, T0 = Date.parse('2026-12-17T03:00:00Z');
const item = (id, ageSec, extra = {}) => ({ uuid_s: id, channel_id_i: 1, published_ts_l: T0 / 1000 - ageSec, content_t: `post ${id}`, author_name_s: `a-${id}`, campaign_id_ls: [1], num_likes_l: 1, num_eng_l: 1, updated_ts_l: T0 / 1000 - ageSec + 60, type_s: 'post', ...extra });

function world(items, { lookup, cap = 2, isFull } = {}) {
  const w = { t: T0, seeks: 0, fail: null, hidden: new Set() };
  const store = openStore(':memory:', { now: () => w.t });
  const sorted = () => items.slice().sort((a, b) => b.published_ts_l - a.published_ts_l);
  const pageFrom = (i) => ({ items: structuredClone(sorted().slice(i, i + 100)), next: i + 100 < items.length ? String(i + 100) : null });
  const dxt = { async seek({ ts }) { w.seeks++; if (w.fail) throw new Error(w.fail); const i = sorted().findIndex((x) => x.published_ts_l <= ts); return i < 0 ? { items: [], next: null } : pageFrom(i); }, async latestPage({ cursor }) { w.seeks++; return pageFrom(Number(cursor)); } };
  for (const i of items) store.upsertMention(normalizeItem(i), i);
  const engage = createEngage({ store, dxt, config: { commentBudgetUsd: cap }, visible: (l) => l.filter((m) => !w.hidden.has(m.id)), now: () => w.t, isFull,
    lookup: lookup || { support: () => ({ platform: null, supported: false, ready: false }), platforms: () => [] } });
  return Object.assign(w, { store, engage, items });
}

test('paging position: rebuilt exactly as the live API writes it', () => {
  // A token the API sent, with the publish time and id of the last post on that page.
  assert.equal(cursorAt(1796919725, '7a2e6e18f5a813855fced3fbcdae9f5b'), 'AoJ9mtrGNT8BN2EyZTZlMThmNWE4MTM4NTVmY2VkM2ZiY2RhZTlmNWI=');
});

test('paging position: an answer that starts somewhere else is refused, not used', async () => {
  const c = createDxtClient({ baseUrl: 'http://x', creds: { DXT360_USERNAME: 'u', DXT360_PASSWORD: 'p', DXT360_API_KEY: 'k' }, fetchImpl: async (u) => ({ ok: true, status: 200, json: async () => (String(u).includes('/login') ? { token: 't' } : { data_list: [{ published_ts_l: 2000 }] }) }) });
  await assert.rejects(c.seek({ campaignIds: [1], ts: 1000 }), /did not go to the time/);
  assert.equal((await c.seek({ campaignIds: [1], ts: 2000 })).items.length, 1);
});

test('engagement: posts close in time share a page; unchanged, changed and vanished posts are told apart', async () => {
  const w = world([item('a', 100), item('b', 200), item('c', 300)]);
  Object.assign(w.items[0], { num_likes_l: 50, num_eng_l: 80, updated_ts_l: T0 / 1000 });
  w.items.splice(2, 1);
  const r = await w.engage.refresh(['a', 'b', 'c']);
  assert.deepEqual(r.map((x) => x.status), ['updated', 'same', 'gone']);
  assert.equal(w.seeks, 2, 'one page for a and b, one look for c');
  assert.equal(r[0].mention.metrics.engagement, 80);
  assert.equal(r[0].asOf, T0);
  assert.equal(w.store.mentionsSince(0).find((m) => m.id === 'a').metrics.engagement, 80, 'the list in memory follows');
});

test('engagement: a post sharing its second with more than a page of others is still found', async () => {
  const w = world([...Array.from({ length: 150 }, (_, i) => item(`n${i}`, 500)), item('z', 500, { num_eng_l: 7 })]);
  assert.equal((await w.engage.refresh(['z']))[0].status, 'same');
});

test('engagement: when DXT360 fails, every post says so and it is asked once', async () => {
  const w = world([item('a', 100), item('b', 9e5)]);
  w.fail = 'DXT360 timed out';
  const r = await w.engage.refresh(['a', 'b']);
  assert.deepEqual(r.map((x) => [x.status, x.error]), [['error', 'DXT360 timed out'], ['error', 'DXT360 timed out']]);
  assert.equal(w.seeks, 1);
});

test('comments: replies, quotes and comments DXT360 collected are found under their post; hidden ones are left out', async () => {
  const w = world([item('p', 900), item('r1', 100, { type_s: 'reply', engaged_uuid_s: 'p' }), item('q1', 200, { type_s: 'quote', engaged_uuid_s: 'p' }), item('c1', 300, { type_s: 'comment-as-post', engaged_uuid_s: 'p', origin_post_uuid_s: 'p' }), item('o', 400, { origin_post_uuid_s: 'o' })]);
  const p = w.store.getMention('p');
  assert.deepEqual(w.engage.activity(p).comments.items.map((c) => [c.id, c.kind]), [['r1', 'reply'], ['q1', 'quote'], ['c1', 'comment']]);
  assert.equal(w.store.childrenOf('o').length, 0, 'a post is not its own comment');
  w.hidden.add('q1');
  assert.equal(w.engage.activity(p).comments.total, 2);
  const r = await w.engage.retrieve('p');
  assert.deepEqual([r.total, r.added, r.reason], [2, 2, 'no-source']);
  assert.equal((await w.engage.retrieve('p')).added, 0);
});

test('comments: the reply index also covers posts stored before it existed', () => {
  const w = world([item('p', 900), item('r1', 100, { type_s: 'reply', engaged_uuid_s: 'p' }), item('x', 50)]);
  const s = w.store;
  s.kvSet('linksIndexed', null);
  while (s.indexLinks(1));
  assert.equal(s.kvGet('linksIndexed'), 'done');
  assert.deepEqual(s.childrenOf('p').map((c) => ({ ...c })), [{ id: 'r1', kind: 'reply' }]);
});

const FB = { uuid_s: 'f', channel_id_i: 2, message_t: 'fb', author_name_s: 'Page', permalink_s: 'https://www.facebook.com/page/posts/1', num_comments_l: 9, campaign_id_ls: [1], published_ts_l: T0 / 1000 - 10 };
test('comments: a live lookup counts its cost, stops at the cap, and never repeats a comment', async () => {
  let calls = 0;
  const lookup = { support: () => ({ platform: 'Facebook', supported: true, ready: true }), platforms: () => [], fetch: async () => { calls++; return { costUsd: 0.1, note: null, list: [{ id: '1', author: 'A', text: 'hi', likes: calls, replies: 0, publishedAt: T0 }, { id: String(calls + 1), author: 'B', text: `n${calls}`, likes: 0, replies: 0, publishedAt: null }] }; } };
  const w = world([FB], { lookup, cap: 0.25 });
  assert.equal(w.engage.plan(['f']).maxCostUsd, 0.125);
  assert.deepEqual([(await w.engage.retrieve('f')).added, (await w.engage.retrieve('f')).added], [2, 1]);
  assert.equal(w.store.commentsOf('f').find((c) => c.id === '1').likes, 2, 'a comment seen again is updated');
  const r = await w.engage.retrieve('f');
  assert.deepEqual([r.status, r.reason, calls], ['error', 'cap', 2], '0.20 spent, the next could cost 0.125: over 0.25');
  assert.equal(r.total, 3, 'what was read stays');
});

test('comments: one DXT360 collected too counts once towards the quota, and a full quota stops the lookup', async () => {
  let full = false, calls = 0;
  const lookup = { support: () => ({ platform: 'Facebook', supported: true, ready: true }), platforms: () => [], fetch: async () => { calls++; return { costUsd: 0, note: null, list: [{ id: '1', author: 'a-r', text: 'post r', likes: 0, replies: 0, publishedAt: T0 }, { id: '2', author: 'B', text: 'new', likes: 0, replies: 0, publishedAt: T0 }] }; } };
  const w = world([FB], { lookup, isFull: () => full });
  const rev = w.store.commentRev();
  await w.engage.retrieve('f');
  assert.ok(w.store.commentRev() > rev);
  assert.deepEqual([...w.store.commentCounts().by], [['f', 2]]);
  assert.equal(w.engage.extraComments(w.store.getMention('f')), 2);
  full = true;
  const r = await w.engage.retrieve('f');
  assert.deepEqual([r.status, r.reason, r.total, calls], ['error', 'quota', 2, 1], 'what was read stays, nothing new is read');
});

test('follow: one update at once, then one a day for three days, at the same time of day', async () => {
  const w = world([item('a', 100), item('news', 120, { channel_id_i: 3 })]);
  const out = await w.engage.follow(['a', 'news']);
  assert.deepEqual([out.followed, out.notSocial], [['a'], 1]);
  await w.engage.done();
  const f = () => w.engage.followOf('a');
  assert.deepEqual([f().updates, f().nextAt], [1, new Date(T0 + DAY).toISOString()]);
  w.t = T0 + DAY - 1000; await w.engage.tick(); assert.equal(f().updates, 1, 'not before its time');
  for (const d of [1, 2, 3]) {
    Object.assign(w.items[0], { num_eng_l: d * 100 });
    w.t = T0 + d * DAY + 40_000; await w.engage.tick();
    assert.deepEqual([f().updates, f().day, f().status], [d + 1, d, d === 3 ? 'done' : 'active']);
  }
  assert.equal(f().nextAt, null);
  assert.deepEqual(w.engage.activity(w.store.getMention('a')).stats.map((s) => s.metrics.engagement), [1, 1, 100, 200, 300], 'as collected, at the start, and each day');
  w.t = T0 + 9 * DAY; await w.engage.tick(); assert.equal(f().updates, 4, 'and then it stops');
});

test('follow: days the app was off are not made up; a failed update is tried again after 30 minutes', async () => {
  const w = world([item('a', 100)]);
  await w.engage.follow(['a']); await w.engage.done();
  w.t = T0 + 2.5 * DAY; await w.engage.tick();
  let f = w.engage.followOf('a');
  assert.deepEqual([f.updates, f.day, f.nextAt], [2, 2, new Date(T0 + 3 * DAY).toISOString()]);
  w.t = T0 + 3 * DAY; w.fail = 'DXT360 unreachable'; await w.engage.tick();
  f = w.engage.followOf('a');
  assert.deepEqual([f.status, f.error, f.nextAt], ['active', 'DXT360 unreachable', new Date(w.t + 30 * 60_000).toISOString()]);
  w.t += 31 * 60_000; w.fail = null; await w.engage.tick();
  f = w.engage.followOf('a');
  assert.deepEqual([f.status, f.error, f.updates], ['done', null, 3]);
});

test('follow: stopping it, and marking the post as noise, both end it', async () => {
  const w = world([item('a', 100), item('b', 200)]);
  await w.engage.follow(['a', 'b']); await w.engage.done();
  assert.equal(w.engage.unfollow(['a', 'nobody']), 1);
  w.hidden.add('b'); w.t = T0 + DAY; await w.engage.tick();
  assert.deepEqual([w.engage.followOf('a').status, w.engage.followOf('b').status, w.engage.followOf('b').updates], ['stopped', 'stopped', 1]);
  assert.match(w.engage.followOf('b').error, /noise/);
});

test('store: what hangs on a post goes when the post does', () => {
  const w = world([item('a', 100), item('r', 90, { type_s: 'reply', engaged_uuid_s: 'a' })]);
  w.store.addStats('a', {}); w.store.putComments('a', [{ id: '1', text: 'x' }]); w.store.putFollow({ id: 'a', startedAt: T0, slot: 0, status: 'active', runs: 0 });
  w.store.pruneMentions(T0 / 1000);
  assert.deepEqual([w.store.statsOf('a').length, w.store.commentsOf('a').length, w.store.childrenOf('a').length, w.store.follows().size], [0, 0, 0, 0]);
});

// ---- the platform readers, against answers in the shape of the real ones
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const reader = (fetchImpl) => createCommentLookup({ secrets: { YOUTUBE_API_KEY: 'k1', TIKHUB_API_KEY: 'k2', APIFY_API_KEY: 'k3' }, config: { youtubeApiBaseUrl: 'https://yt.test', socialApiBaseUrl: 'https://s.test', facebookCommentsUrl: 'https://fb.test/run', facebookPostsUrl: 'https://fb.test/posts' }, fetchImpl, sleep: async () => {} });
const TT = { channelId: 11, url: 'https://www.tiktok.com/@a.b/video/7301234567890123456' }, IG = { channelId: 6, url: 'https://www.instagram.com/reel/Cxyz_12-3/' };

test('live comments: only real post addresses are looked up', () => {
  assert.equal(postRef(TT), '7301234567890123456');
  assert.equal(postRef(IG), 'Cxyz_12-3');
  assert.equal(postRef({ channelId: 2, url: 'https://evil.example/facebook.com/x' }), null);
  assert.equal(postRef({ channelId: 2, url: 'http://169.254.169.254/' }), null);
  assert.equal(postRef({ channelId: 1, url: 'https://x.com/a/status/1' }), null);
  assert.equal(postRef({ channelId: 7, url: 'https://youtu.be/abcdefghijk' }), 'abcdefghijk');
  assert.deepEqual([estimate(7), estimate(11), estimate(6), estimate(2), estimate(3)], [0, 0.004, 0.008, 0.125, 0]);
});

test('live comments: TikTok and Instagram page through, with the key in a header and the cost per page', async () => {
  const asked = [];
  const tt = reader(async (u, init) => { asked.push([u, init.headers.Authorization]); const c = Number(new URL(u).searchParams.get('cursor')); return reply({ data: { has_more: 1, cursor: c + 50, comments: Array.from({ length: 50 }, (_, i) => ({ cid: c + i, text: ` t${c + i} `, digg_count: 3, create_time: 1765383773, reply_comment_total: 1, user: { unique_id: 'h', nickname: 'H' } })) } }); });
  const a = await tt.fetch(TT);
  assert.deepEqual([a.list.length, a.costUsd, asked.length], [100, 0.004, 2]);
  assert.deepEqual(a.list[0], { id: '0', author: 'H', handle: '@h', text: 't0', likes: 3, replies: 1, publishedAt: 1765383773000 });
  assert.ok(asked.every(([u, h]) => h === 'Bearer k2' && !u.includes('k2')));
  const ig = reader(async (u) => { const p = new URL(u).searchParams.get('pagination_token'); return reply({ data: { data: { items: [{ id: p ? 'b' : 'a', text: 'x', user: { username: 'u' } }, { id: 'same', text: 'y' }, { id: 'empty', text: ' ' }] }, pagination_token: p ? '' : 'next' } }); });
  const b = await ig.fetch(IG);
  assert.deepEqual(b.list.map((c) => c.id), ['a', 'same', 'b'], 'no repeats, no empty ones');
  assert.equal(b.costUsd, 0.004);
});

test('live comments: Facebook is priced per comment; refusals are explained without naming the supplier', async () => {
  const fb = reader(async (u, init) => { assert.equal(init.headers.Authorization, 'Bearer k3'); assert.ok(!u.includes('k3')); assert.equal(JSON.parse(init.body).resultsLimit, 50); return reply([{ commentId: '1', text: 'a', profileName: 'P', likesCount: '4', date: '2026-06-05T04:06:45.000Z' }, { error: 'x' }]); });
  const r = await fb.fetch({ channelId: 2, url: FB.permalink_s });
  assert.deepEqual([r.list[0].likes, r.list[0].author, r.costUsd, r.list.length], [4, 'P', 0.0025, 1]);
  for (const [status, re] of [[401, /key for TikTok comments was refused/], [402, /no credit/], [404, /did not find/], [500, /not available right now/]]) await assert.rejects(reader(async () => reply({}, status)).fetch(TT), re);
  await assert.rejects(reader(async () => { throw new Error('ECONNRESET https://s.test?key'); }).fetch(TT), (e) => /could not be reached/.test(e.message) && !/s\.test/.test(e.message));
});

test('live figures: each platform is read into the same four, and what it does not give is left out', async () => {
  const of = (body, m) => reader(async () => reply(body)).stats(m), YT = { channelId: 7, url: 'https://youtu.be/abcdefghijk' }, F = { channelId: 2, url: FB.permalink_s };
  assert.deepEqual(await of({ items: [{ statistics: { viewCount: '10', likeCount: '2' } }] }, YT), { likes: 2, views: 10 });
  assert.deepEqual(await of({ data: { itemInfo: { itemStruct: { stats: { diggCount: 1, commentCount: 0, shareCount: 3, playCount: 4 } } } } }, TT), { likes: 1, comments: 0, shares: 3, views: 4 });
  assert.deepEqual(await of({ data: { data: { metrics: { like_count: 5, comment_count: 6, play_count: null } } } }, IG), { likes: 5, comments: 6 });
  assert.deepEqual(await of([{ likes: 146, shares: 27 }], F), { likes: 146, shares: 27 });
  assert.equal(await of({ items: [] }, YT), null);
  assert.equal(await of([{ likes: -1 }], F), null, 'nonsense is not believed');
});

test('live figures: they stand until DXT360 has newer ones, count against the cap, and fill in when DXT360 fails', async () => {
  let likes = 40, reads = 0;
  const lookup = { support: () => ({ platform: 'Facebook', supported: true, ready: true }), platforms: () => [], statCost: () => 0.1, stats: async () => { reads++; return { likes, views: 900 }; } };
  const raw = { ...FB, num_shares_l: 2, updated_ts_l: T0 / 1000 - 5 }, w = world([raw], { lookup, cap: 0.25 });
  const r = (await w.engage.refresh(['f']))[0];
  assert.deepEqual([r.status, r.live, r.mention.metrics.engagement, r.asOf], ['updated', true, 40 + 9 + 2, T0]);
  w.store.upsertMention(normalizeItem(raw), raw);
  assert.equal(w.store.getMention('f').metrics.likes, 40, 'older DXT360 figures do not replace them');
  w.fail = 'DXT360 timed out'; likes = 41; w.t += 1000;
  assert.deepEqual((await w.engage.refresh(['f'])).map((x) => [x.status, x.mention.metrics.likes]), [['updated', 41]]);
  w.fail = null; w.t += 1000;
  const c = (await w.engage.refresh(['f']))[0];
  assert.deepEqual([reads, c.status, c.live], [2, 'same', undefined], 'the cap is reached: DXT360 only');
  const newer = { ...raw, num_likes_l: 60, updated_ts_l: w.t / 1000 + 60 };
  w.store.upsertMention(normalizeItem(newer), newer);
  assert.equal(w.store.getMention('f').metrics.likes, 60, 'newer DXT360 figures do');
  w.store.remapFromRaw(normalizeItem);
  assert.equal(w.store.getMention('f').metrics.likes, 60);
});
