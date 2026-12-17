// Report templates: what is read from a PowerPoint file, what is refused, and the Google Slides link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTemplate } from '../src/server/deck/template.mjs';
import { openZip, parseXml } from '../src/server/deck/ooxml.mjs';
import { createDecks } from '../src/server/deck/index.mjs';
import { contrast } from '../src/server/deck/theme.mjs';
import { covers, room, withTones } from '../src/server/deck/look.mjs';
import { openStore } from '../src/server/store.mjs';
import { samplePptx, usual, shape, title, picture } from './sample-pptx.mjs';

const decks = (fetchImpl = async () => { throw new Error('no network'); }) => { const store = openStore(':memory:'); return { store, d: createDecks({ store, ai: {}, config: { tz: 'Asia/Jakarta', model: 'm', fastModel: 'f' }, log: { warn() {} }, fetchImpl }) }; };
const PAGES = (extra = '') => ['One', 'Two', 'Three'].map((t) => ({ els: title(`${t} headline`) + extra }));
const COVER = { bg: '2A0A3C', els: title('Old report title', [0.8, 2.6, 8, 1.4], { color: 'FFFFFF', size: 44 }) };

test('template: background, artwork, colour, font and title place are read; the old words are not', () => {
  const t = readTemplate(usual(), { name: 'Acme_house style.pptx', source: 'file' }), l = t.look;
  assert.equal(t.name, 'Acme house style'); assert.equal(t.slides, 4); assert.equal(l.primary, '7A1FA2'); assert.equal(l.font, 'Georgia'); assert.equal(l.page.bg.color, 'FFFFFF'); assert.equal(l.cover.bg.color, '2A0A3C');
  assert.deepEqual([l.page.els.length, l.page.els[0].fill.color, l.page.els[0].y], [1, '7A1FA2', 7.1]); assert.equal(l.page.title.x, 0.6); assert.equal(l.cover.title.color, 'FFFFFF');
  assert.doesNotMatch(JSON.stringify(t), /Old|headline/);
});

test('template: another slide shape is scaled to a widescreen page', () => {
  const t = readTemplate(samplePptx({ size: [10, 7.5], master: shape([0, 7, 10, 0.5], '7A1FA2'), slides: [COVER, ...PAGES()] }), {}), bar = t.look.page.els[0];
  assert.ok(Math.abs(bar.w - 13.333) < 0.01, 'the bar still runs from edge to edge'); assert.ok(t.left.some((x) => /slide shape/.test(x)));
});

test('template: artwork repeated on the slides is kept, a watermark and empty labels are not', () => {
  const t = readTemplate(samplePptx({ slides: [COVER, ...PAGES(shape([12.4, 0.2, 0.7, 0.7], '00897B') + shape([0.6, 0.15, 2, 0.3], '7A1FA2', { text: 'Section label', size: 9, color: 'FFFFFF' }) + shape([1, 3, 11, 1.2], null, { text: 'CONFIDENTIAL', size: 80, color: 'DDDDDD' }))] }), {});
  assert.deepEqual(t.look.page.els.map((e) => [e.t, e.x]), [['deco', 12.4]]); assert.ok(t.left.includes('a watermark across the page'));
});

test('template: a first page that is no cover, or one picture with its title in it, gives a plain cover', () => {
  const page = readTemplate(samplePptx({ slides: PAGES(shape([1, 2, 4, 2], '00897B')) }), {}); assert.equal(page.look.cover.art, false); assert.equal(page.look.cover.els.length, 0); assert.ok(page.left.some((x) => /not a cover/.test(x)));
  const pic = readTemplate(samplePptx({ slides: [{ els: picture([0, 0, 13.333, 7.5]) }, ...PAGES()] }), {}); assert.equal(pic.look.cover.art, false); assert.deepEqual(Object.keys(pic.assets), []);
});

test('template: files that are no design are refused with the reason', () => {
  const no = (buf, re, status) => assert.throws(() => readTemplate(buf, {}), (e) => re.test(e.message) && e.status === status, String(re));
  no(Buffer.from('not a zip at all'), /could not be read/, 400); no(Buffer.alloc(0), /could not be read/, 400);
  no(samplePptx({ slides: [1, 2, 3].map(() => ({ els: picture([0, 0, 13.333, 7.5]) })) }), /pages of this file are pictures/, 422);
  no(usual().subarray(0, 900), /could not be read/, 400);
});

test('template files: entities, deep nesting and parts that unpack too large are refused', () => {
  assert.throws(() => parseXml(Buffer.from('<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>')), /could not be read/);
  assert.throws(() => parseXml(Buffer.from('<a>'.repeat(300))), /could not be read/);
  const z = openZip(samplePptx({ slides: [COVER], extra: [['big.xml', 'a'.repeat(13 * 1024 * 1024)], ['../../evil.xml', '<x/>']] }));
  assert.equal(z.read('big.xml'), null); assert.equal(z.read('nope'), null); assert.ok(z.read('ppt/presentation.xml'));
  assert.equal(parseXml(Buffer.from('<a:t x="1 &amp; 2">a &lt; b &#65;</a:t>')).t, 'a < b A');
});

test('templates: kept, named apart, renamed, coloured, made the default and removed', () => {
  const { d, store } = decks(), file = usual(), a = d.addTemplate(file, { name: 'House.pptx', source: 'file', user: 'demo' });
  assert.throws(() => d.addTemplate(file, { name: 'Other.pptx', source: 'file' }), (e) => e.status === 409 && /already there as “House”/.test(e.message));
  const b = d.addTemplate(usual({ accent: '00897B' }), { name: 'House.pptx', source: 'file' }), c = d.addTemplate(usual({ accent: 'F9A825' }), { name: 'brand look.pptx', source: 'file' });
  assert.deepEqual(d.templates().templates.map((t) => t.name), ['Brand look', 'House', 'House 2', 'brand look 2']); assert.equal(d.templates().templates[1].by, 'demo'); assert.ok(!JSON.stringify(d.templates()).includes('"look"'));
  assert.throws(() => d.changeTemplate(b, { name: 'house', source: 'file' }), /has that name/); assert.throws(() => d.changeTemplate(b, { name: '  ', source: 'file' }), /Give the template a name/); assert.throws(() => d.changeTemplate(b, { color: 'red' }), /hex code/);
  d.changeTemplate(b, { name: 'Green', color: '#1b5e20' }); assert.equal(d.templates().templates[2].shown, '1B5E20'); d.changeTemplate(b, { color: null }); assert.equal(d.templates().templates[2].shown, '00897B');
  d.setTemplateDefault(c); assert.equal(d.templates().default, c); d.removeTemplate(c); assert.equal(d.templates().default, 'standard', 'a removed default falls back'); assert.throws(() => d.setTemplateDefault(c), /no longer there/); assert.equal(Object.keys(store.reportAssets(`tpl:${c}`)).length, 0);
  for (let i = d.templates().templates.length - 1; i < 20; i++) d.addTemplate(usual({ accent: `7A1F${(16 + i).toString(16).toUpperCase()}` }), { name: `T${i}.pptx`, source: 'file' });
  assert.throws(() => d.addTemplate(usual({ accent: '101010' }), { name: 'x.pptx', source: 'file' }), /Up to 20/); assert.ok(a);
});

test('template preview: words can be read on dark and light designs, also where a picture stands behind them', () => {
  const { d } = decks(), solid = (hex) => `${hex}FF`.repeat(576), onPage = (id) => { const p = d.templatePreview(id), t = p.slides[1].els.find((e) => e.t === 'text' && /headline says/.test(JSON.stringify(e))); return { p, t }; };
  const dark = d.addTemplate(usual({ bg: '101418', ink: 'F5F5F5' }), { name: 'dark.pptx', source: 'file' }), x = onPage(dark);
  const ink = x.p.theme.colors.ink; assert.ok(contrast(ink, '101418') >= 7, `text ${ink} on a dark page`);
  for (const s of x.p.slides) for (const e of s.els) assert.ok(e.x >= -0.01 && e.y >= -0.01 && e.x + (e.w || 0) <= 13.35 && e.y + (e.h || 0) <= 7.52, JSON.stringify(e).slice(0, 90));
  const pic = d.addTemplate(samplePptx({ slides: [{ els: picture([0, 0, 13.333, 7.5]) + title('Old', [0.8, 2.6, 8, 1.4], { color: 'FFFFFF', size: 44 }) }, ...PAGES()] }), { name: 'pic.pptx', source: 'file' });
  const unread = d.templates().templates.at(-1).unread; assert.equal(unread.length, 1, 'the browser is asked for the colours of the picture');
  assert.throws(() => d.setTones(pic, { [unread[0]]: 'zz' }), /could not be read/);
  for (const [tone, at] of [['FFFFFF', 'FFFFFF'], ['0A0A0A', '0A0A0A']]) { d.setTones(pic, { [unread[0]]: solid(tone) }); const c = d.templatePreview(pic).slides[0].els.find((e) => e.t === 'text' && /Brand performance/.test(JSON.stringify(e))), raw = c.paras[0].color || c.paras[0].runs?.[0].color || c.color, hex = (d.templatePreview(pic).theme.colors[raw] || raw).replace("#", ""); assert.ok(contrast(hex, at) >= 4.5, `${hex} on ${at}`); }
  assert.equal(d.templates().templates.at(-1).unread.length, 0);
});

test('template artwork: text keeps to what a shape really covers, and a page no colour reads on gets a sheet', () => {
  const tri = { geom: 'path', d: [['M', 0, 0], ['L', 1, 0], ['L', 0, 1], ['Z']], x: 2, y: 1, w: 4, h: 4 };
  assert.ok(covers(tri, 2.5, 1.5)); assert.ok(!covers(tri, 5.8, 4.8), 'the empty corner of a triangle is no artwork'); assert.ok(!covers({ geom: 'ellipse', x: 0, y: 0, w: 2, h: 2 }, 0.1, 0.1)); assert.ok(covers({ geom: 'rect', x: 0, y: 0, w: 2, h: 2 }, 0.1, 0.1));
  const page = (bg, els = []) => ({ bg, els, ground: 'FFFFFF', ink: '000000', title: { x: 0.8, y: 0.5, w: 11, h: 1, color: '000000', align: 'left', anchor: 'top', size: 30 } }), look = (p) => ({ page: p, cover: { bg: { color: 'FFFFFF' }, els: [] } });
  // White over black, top to bottom: neither white nor black can be read all the way down.
  const split = withTones(look({ ...page({ asset: 'a0' }), pictured: true }), { a0: 'FFFFFFFF'.repeat(32 * 9) + '000000FF'.repeat(32 * 9) }).page; assert.ok(split.veil, 'a sheet under the words'); assert.equal(split.ground, split.veil.color);
  // The same picture, all but see-through, changes nothing.
  const faint = withTones(look(page({ color: 'FFFFFF' }, [{ t: 'deco', geom: 'rect', x: 0, y: 0, w: 13.333, h: 7.5, fill: { asset: 'a0' } }])), { a0: '00000008'.repeat(576) }).page; assert.equal(faint.veil, null); assert.equal(faint.ground, 'FFFFFF');
  // A wide panel on the left moves the words beside it; a glow in a corner does not.
  const side = (fill) => room({ ...page({ color: 'FFFFFF' }, [{ t: 'deco', geom: 'rect', x: 0, y: 0.8, w: 3.77, h: 5.8, fill }]), title: null }).left; assert.ok(side({ color: '40BAD2', a: 1 }) >= 4); assert.ok(side({ color: 'FAFAFA', a: 0.3 }) < 1);
  // A title bar with a tab under it: the title stays in the part that is whole.
  const bar = room(page({ color: '212121' }, [{ t: 'deco', geom: 'path', d: [['M', 0, 0], ['L', 1, 0], ['L', 1, 0.8], ['L', 0.25, 0.8], ['L', 0.2, 1], ['L', 0.15, 0.8], ['L', 0, 0.8], ['Z']], x: 0, y: 0, w: 13.333, h: 2.3, fill: { color: '00C6BB', a: 1 } }])).bar; assert.ok(bar && bar.y + bar.h < 2.3 * 0.82, JSON.stringify(bar));
});

test('Google Slides link: only Google’s own addresses are opened, and a closed file is explained', async () => {
  const ID = 'a'.repeat(44), link = `https://docs.google.com/presentation/d/${ID}/edit#slide=1`, asked = [];
  const run = (answer, l = link) => decks(async (u) => { asked.push(String(u)); return answer(new URL(u)); }).d.fetchSlides(l), file = usual();
  const ok = await run((u) => (u.hostname === 'docs.google.com' ? new Response(null, { status: 307, headers: { location: 'https://doc-1.googleusercontent.com/x' } }) : new Response(file, { headers: { 'content-type': 'application/vnd.openxmlformats', 'content-disposition': "attachment; filename*=UTF-8''Our%20deck.pptx" } })));
  assert.equal(ok.name, 'Our deck.pptx'); assert.equal(ok.url, `https://docs.google.com/presentation/d/${ID}/edit`); assert.ok(ok.buf.equals(file)); assert.equal(asked[0], `https://docs.google.com/presentation/d/${ID}/export/pptx`);
  const no = (p, re) => assert.rejects(p, (e) => re.test(e.message)), to = (location) => () => new Response(null, { status: 302, headers: { location } });
  await no(run(to('https://accounts.google.com/signin')), /Anyone with the link/); await no(run(() => new Response('<html>', { headers: { 'content-type': 'text/html' } })), /Anyone with the link/); await no(run(() => new Response('', { status: 404 })), /no file/); await no(run(() => new Response('', { status: 429 })), /429/);
  asked.length = 0; for (const bad of ['http://127.0.0.1:5360/x', 'https://evil.example/x', 'http://docs.google.com/x', 'https://googleusercontent.com.evil.example/x']) await no(run(to(bad)), /unexpected address/); assert.ok(asked.every((u) => u.startsWith('https://docs.google.com/')), 'nothing else was opened');
  await no(run(to(`https://docs.google.com/presentation/d/${ID}/again`)), /did not send/);
  asked.length = 0; for (const [l, re] of [['https://evil.example/presentation/d/x', /Google Slides file/], ['https://docs.google.com/document/d/abc', /Google Slides file/], [`https://docs.google.com/presentation/d/e/${ID}/pub`, /published slide show/], ['https://docs.google.com/presentation/d/short/edit', /names no/], ['http://', /not a link/]]) await no(run(() => new Response(''), l), re); assert.equal(asked.length, 0);
});
