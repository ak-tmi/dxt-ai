// Upload / inject content: reading tables, reading links per channel, the queue, error messages and erasing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, readTable, SheetError } from '../src/server/sheets.mjs';
import { buildXlsx } from '../src/server/xlsx.mjs';
import { openStore } from '../src/server/store.mjs';
import { createUploads, canonicalUrl, channelOfUrl, RowError, MAX_ROWS } from '../src/server/uploads.mjs';

test('sheets: CSV with quotes, separators and a BOM; xlsx; refused formats', () => {
  assert.deepEqual(parseCsv('\uFEFFurl,text\r\n"https://a.com/x","Hello, ""world""\nline two"\r\n\r\n'), [['url', 'text'], ['https://a.com/x', 'Hello, "world"\nline two']]);
  assert.deepEqual(parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']], 'semicolons');
  assert.deepEqual(parseCsv('url\nhttps://a.com/1\n\nhttps://a.com/2\n\n'), [['url'], ['https://a.com/1'], [''], ['https://a.com/2']], 'empty rows keep their place');
  const x = buildXlsx(['url', 'text'], [['https://a.com/1', 'one'], ['', ''], ['', 'two & <three>']]);
  assert.deepEqual(readTable('posts.xlsx', x), [['url', 'text'], ['https://a.com/1', 'one'], [], ['', 'two & <three>']], 'an empty row keeps its place');
  assert.throws(() => readTable('old.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4, 5])), (e) => e instanceof SheetError && /\.xls\)/.test(e.message));
  assert.throws(() => readTable('report.pdf', Buffer.from('%PDF-1.4')), /Only \.csv and \.xlsx/);
  assert.throws(() => readTable('fake.xlsx', Buffer.from('url\nhttps://a.com')), /not an Excel workbook/);
});

test('uploads: link channels, canonical links', () => {
  assert.equal(channelOfUrl('https://x.com/a/status/1'), 1);
  assert.equal(channelOfUrl('https://www.instagram.com/p/abc/'), 6);
  assert.equal(channelOfUrl('https://vt.tiktok.com/ZS123/'), 11);
  assert.equal(channelOfUrl('https://news.example.com/a', 4), 4, 'web links take the chosen channel');
  assert.equal(canonicalUrl('https://www.youtube.com/watch?v=abcdefghijk&utm_source=x&si=1#t'), 'https://youtube.com/watch?v=abcdefghijk');
  assert.equal(canonicalUrl('https://news.example.com/a/?utm_medium=s'), 'https://news.example.com/a');
  assert.equal(canonicalUrl('javascript:alert(1)'), null);
  assert.equal(canonicalUrl('not a link'), null);
});

function harness({ secrets = { YOUTUBE_API_KEY: 'k' }, channels = [1, 3, 7] } = {}) {
  const store = openStore(':memory:');
  for (const [i, ch] of channels.entries()) store.upsertMention({ id: `seed${i}`, publishedAt: '2026-12-01T00:00:00Z', channelId: ch, channel: 'x', author: 'A', title: '', text: 'seed', url: `https://held.example.com/${i}`, sentiment: null, campaignIds: [1], metrics: {} });
  const calls = [];
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const page = (status, html, type = 'text/html; charset=utf-8') => new Response(html, { status, headers: { 'content-type': type } });
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const u = new URL(url);
    if (u.hostname === 'publish.twitter.com') {
      if (u.searchParams.get('url').endsWith('/40400000')) return json(404, {});
      return json(200, { author_name: 'BYD Fan', author_url: 'https://twitter.com/bydfan', html: '<blockquote><p lang="id">Mobil <a href="#">listrik</a> baru!</p>&mdash; BYD Fan (@bydfan)</blockquote>' });
    }
    if (u.pathname.endsWith('/videos')) return u.searchParams.get('id') === 'missing0000' ? json(200, { items: [] }) : json(200, { items: [{ snippet: { title: 'Review BYD Atto 1', description: 'Video text', channelTitle: 'Oto TV', publishedAt: '2026-12-10T03:00:00Z', thumbnails: { high: { url: 'https://i.ytimg.com/a.jpg' } } }, statistics: { viewCount: '1200', likeCount: '50', commentCount: '7' } }] });
    if (u.hostname === 'www.youtube.com' && u.pathname === '/watch') return page(200, '<html>no video here</html>');
    if (u.hostname === 'news.example.com') {
      if (u.pathname === '/gone') return page(404, 'nope');
      if (u.pathname === '/file.pdf') return page(200, '%PDF', 'application/pdf');
      if (u.pathname === '/empty') return page(200, '<html><body><div>menu</div></body></html>');
      return page(200, `<html><head><meta property="og:title" content="Penjualan BYD naik"><meta property="og:site_name" content="Example News"><meta property="article:published_time" content="2026-12-11T08:00:00+07:00"><meta property="og:image" content="https://news.example.com/i.jpg"></head><body><article><p>${'Penjualan mobil listrik BYD naik tajam bulan ini menurut data terbaru. '.repeat(2)}</p><script>x()</script></article></body></html>`);
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const lookup = async (host) => [{ address: host === 'internal.example.com' ? '10.0.0.5' : '93.184.216.34' }];
  const added = [];
  const uploads = createUploads({ store, config: { youtubeApiBaseUrl: 'https://yt.test/youtube/v3', commentBudgetUsd: 1 }, secrets, fetchImpl, lookup, campaigns: async () => [{ id: 1, name: 'BYD' }], onNew: (ms) => added.push(...ms) });
  return { store, uploads, calls, added };
}

test('uploads: a link list is queued, read per channel, with an error message for each known problem', async () => {
  const { store, uploads, added } = harness();
  const links = [
    'https://x.com/bydfan/status/2132061946190913889?s=20',
    'https://www.youtube.com/watch?v=abcdefghijk',
    'https://news.example.com/byd-sales?utm_source=wa',
    'https://www.instagram.com/p/Cabc123/',
    'not a link',
    'https://news.example.com/byd-sales',
    'https://held.example.com/1',
    'https://www.youtube.com/watch?v=missing0000',
    'https://news.example.com/gone',
    'https://news.example.com/file.pdf',
    'https://news.example.com/empty',
    'https://internal.example.com/a',
    'https://x.com/bydfan/status/40400000',
    'https://x.com/bydfan',
  ].join('\n');
  const job = await uploads.enqueue({ kind: 'links', name: 'test', rows: uploads.rowsFromLinks(links), campaignIds: [1] });
  assert.equal(job.total, 14);
  await uploads.done();
  const rows = uploads.get(job.id).rows, at = (n) => rows.find((r) => r.n === n);
  assert.equal(at(1).status, 'added'); assert.equal(at(2).status, 'added'); assert.equal(at(3).status, 'added');
  const x = store.getMention(at(1).id);
  assert.equal(x.channelId, 1); assert.equal(x.text, 'Mobil listrik baru!'); assert.equal(x.handle, '@bydfan');
  assert.equal(x.publishedAt.slice(0, 7), '2026-12', 'X time from the post id'); assert.deepEqual(x.campaignIds, [1]); assert.equal(x.uploaded.job, job.id);
  const yt = store.getMention(at(2).id);
  assert.equal(yt.title, 'Review BYD Atto 1'); assert.equal(yt.metrics.views, 1200); assert.equal(yt.metrics.engagement, 57);
  const news = store.getMention(at(3).id);
  assert.equal(news.channelId, 3); assert.equal(news.author, 'Example News'); assert.equal(news.publishedAt, '2026-12-11T01:00:00.000Z'); assert.match(news.text, /^Penjualan mobil listrik/); assert.doesNotMatch(news.text, /x\(\)/);
  assert.match(at(4).message, /Instagram is not a channel in this workspace/);
  assert.match(at(5).message, /not a valid link/);
  assert.equal(at(6).status, 'duplicate', 'same link without tracking parameters');
  assert.equal(at(7).status, 'held');
  assert.match(at(8).message, /YouTube did not find this video/);
  assert.match(at(9).message, /not found \(404\)/);
  assert.match(at(10).message, /not a web page \(it is a PDF\)/);
  assert.match(at(11).message, /No article content/);
  assert.match(at(12).message, /private network/);
  assert.match(at(13).message, /X did not find this post/);
  assert.match(at(14).message, /not a link to a post/);
  assert.equal(added.length, 3, 'new posts are passed on (tagging, checks, webhooks)');
  assert.deepEqual(uploads.list()[0].counts, { added: 3, held: 1, duplicate: 1, error: 9, erased: 0, waiting: 0 });
  // Erase: the three posts leave the data; the post that was already held stays.
  const out = uploads.erase(job.id);
  assert.equal(out.removed, 3);
  assert.equal(store.getMention(at(1).id), null);
  assert.ok(store.getMention('seed1'));
  assert.equal(store.mentionsSince(0).length, 3, 'only the seeded posts are left');
  assert.equal(uploads.list()[0].counts.erased, 3);
});

test('uploads: file rows written out, channel names, dates, limits and missing keys', async () => {
  const { store, uploads } = harness({ secrets: {}, channels: [3, 7, 8] });
  const rows = uploads.rowsFromTable([
    ['Channel', 'Title', 'Text', 'Author', 'Date', 'Sentiment', 'URL'],
    ['Printed Media', 'Harga BYD', 'Isi berita cetak', 'Koran A', '2026-12-18 07:00', 'Negative', ''],
    ['Radio', '', 'Siaran', 'Radio B', '2026-12-18', '', ''],
    ['print', '', 'Tanpa tanggal', 'Koran C', 'kemarin', '', ''],
    ['', '', '', '', '', '', 'https://www.youtube.com/watch?v=abcdefghijk'],
    ['Online Media', '', '', '', '', '', 'https://www.youtube.com/watch?v=abcdefghijk'],
  ]);
  const job = await uploads.enqueue({ kind: 'file', name: 'f.csv', rows, campaignIds: [1] });
  await uploads.done();
  const r = uploads.get(job.id).rows, at = (n) => r.find((x) => x.n === n);
  assert.equal(at(2).status, 'added');
  const m = store.getMention(at(2).id);
  assert.equal(m.channelId, 8); assert.equal(m.sentiment, 'negative'); assert.equal(m.author, 'Koran A'); assert.equal(m.title, 'Harga BYD');
  assert.match(at(3).message, /Radio is not a channel in this workspace/);
  assert.match(at(4).message, /date "kemarin" is not understood/);
  assert.match(at(5).message, /YouTube did not find this video/, 'without a key the public page is read');
  assert.match(at(6).message, /is a YouTube link, not Online Media/);
  assert.throws(() => uploads.rowsFromTable([['url'], ...Array.from({ length: MAX_ROWS + 1 }, (_, i) => [`https://a.com/${i}`])]), (e) => e instanceof RowError && /limit is 500/.test(e.message));
  assert.throws(() => uploads.rowsFromLinks(Array.from({ length: MAX_ROWS + 1 }, (_, i) => `https://a.com/${i}`).join('\n')), /limit is 500/);
  assert.throws(() => uploads.rowsFromTable([['name', 'note'], ['a', 'b']]), /needs a "url" column/);
  assert.equal(uploads.rowsFromTable([['https://a.com/1'], ['https://a.com/2']]).length, 2, 'bare links without a header');
  assert.deepEqual(uploads.rowsFromTable([['url'], ['https://a.com/1'], [''], ['https://a.com/2']]).map((x) => x.n), [2, 4], 'row numbers as the file shows them');
  assert.deepEqual(uploads.rowsFromTable([['https://a.com/1'], [], ['https://a.com/2']]).map((x) => x.n), [1, 3]);
  await assert.rejects(uploads.enqueue({ kind: 'links', rows: [{ n: 1, url: 'https://a.com' }], campaignIds: [99] }), /Choose the campaign/);
  const forum = await uploads.enqueue({ kind: 'links', rows: [{ n: 1, url: 'https://news.example.com/x' }, { n: 2, url: 'https://www.youtube.com/watch?v=abcdefghijk' }], campaignIds: [1], web: 4 });
  await uploads.done();
  assert.match(uploads.get(forum.id).rows[0].message, /Forum is not a channel in this workspace/, 'web links as a channel the workspace lacks fail row by row');
  assert.match(uploads.get(forum.id).rows[1].message, /YouTube did not find/, 'the other rows still run');
});

test('uploads: the queue runs uploads in order; a queued upload can be cancelled', async () => {
  const { uploads } = harness();
  const a = await uploads.enqueue({ kind: 'links', name: 'a', rows: uploads.rowsFromLinks('https://news.example.com/one'), campaignIds: [1] });
  const b = await uploads.enqueue({ kind: 'links', name: 'b', rows: uploads.rowsFromLinks('https://news.example.com/two\nhttps://news.example.com/three'), campaignIds: [1] });
  const c = await uploads.enqueue({ kind: 'links', name: 'c', rows: uploads.rowsFromLinks('https://news.example.com/four'), campaignIds: [1] });
  uploads.cancel(c.id);
  await uploads.done();
  assert.equal(uploads.get(a.id).status, 'done'); assert.equal(uploads.get(b.id).counts.added, 2);
  assert.equal(uploads.get(c.id).status, 'cancelled');
  assert.match(uploads.get(c.id).rows[0].message, /Cancelled/);
  assert.equal(uploads.erase('nope'), null);
});

test('uploads: without keys, TikTok and YouTube links are read from their public pages', async () => {
  const store = openStore(':memory:');
  for (const [i, ch] of [7, 11].entries()) store.upsertMention({ id: `s${i}`, publishedAt: '2026-12-01T00:00:00Z', channelId: ch, channel: 'x', author: 'A', title: '', text: 't', url: null, sentiment: null, campaignIds: [1], metrics: {} });
  const page = (html) => new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
  const tt = (code, item) => page(`<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { statusCode: code, itemInfo: { itemStruct: item } } } })}</script></html>`);
  const fetchImpl = async (url) => {
    const u = new URL(url);
    if (u.pathname === '/@shop/video/7717896880977382662') return tt(0, { id: '7717896880977382662', desc: 'Robot pintar', createTime: 1796962907, author: { uniqueId: 'shop', nickname: 'Shop' }, stats: { diggCount: 2, commentCount: 1, shareCount: 0, playCount: 306 } });
    if (u.pathname.startsWith('/@shop/video/')) return tt(10204, {});
    if (u.pathname === '/watch') return page('<meta property="og:title" content="Review &amp; test"><link itemprop="name" content="Oto TV"><meta itemprop="datePublished" content="2026-09-21T08:02:43-07:00"><script>var x={"videoDetails":{"viewCount":"1200","shortDescription":"Line one\\nLine \\"two\\""}}</script>');
    throw new Error(url);
  };
  const uploads = createUploads({ store, config: {}, secrets: {}, fetchImpl, lookup: async () => [{ address: '93.184.216.34' }], campaigns: async () => [{ id: 1 }] });
  const job = await uploads.enqueue({ kind: 'links', rows: uploads.rowsFromLinks('https://www.tiktok.com/@shop/video/7717896880977382662?is_from_webapp=1\nhttps://www.tiktok.com/@shop/video/7000000000000000001\nhttps://youtu.be/OteB41cBrjg'), campaignIds: [1] });
  await uploads.done();
  const r = uploads.get(job.id).rows;
  const t = store.getMention(r[0].id);
  assert.equal(t.text, 'Robot pintar'); assert.equal(t.handle, '@shop'); assert.equal(t.metrics.views, 306); assert.equal(t.publishedAt, new Date(1796962907000).toISOString());
  assert.match(r[1].message, /TikTok did not find this post/);
  const y = store.getMention(r[2].id);
  assert.equal(y.title, 'Review & test'); assert.equal(y.author, 'Oto TV'); assert.equal(y.text, 'Line one\nLine "two"'); assert.equal(y.metrics.views, 1200); assert.equal(y.publishedAt, '2026-09-21T15:02:43.000Z');
  assert.deepEqual(uploads.channels().map((c) => [c.name, c.ready, c.costUsd]), [['YouTube', true, 0], ['TikTok', true, 0]], 'no key needed, nothing charged');
});

test('uploads: posts older than the sync keeps are refused, since the next sync would remove them', async () => {
  const store = openStore(':memory:');
  store.upsertMention({ id: 's0', publishedAt: '2026-12-01T00:00:00Z', channelId: 8, channel: 'x', author: 'A', title: '', text: 't', url: null, sentiment: null, campaignIds: [1], metrics: {} });
  const uploads = createUploads({ store, config: { tz: 'Asia/Jakarta' }, secrets: {}, keepDays: 95, now: () => Date.parse('2026-12-18T05:00:00Z'), campaigns: async () => [{ id: 1 }] });
  const job = await uploads.enqueue({ kind: 'file', rows: uploads.rowsFromTable([['channel', 'text', 'date'], ['Printed Media', 'old', '2026-09-10'], ['Printed Media', 'kept', '2026-09-20']]), campaignIds: [1] });
  await uploads.done();
  const r = uploads.get(job.id).rows;
  assert.match(r[0].message, /from 10 Sept? 2026, older than the 95 days of data this workspace keeps/);
  assert.equal(r[1].status, 'added');
});
