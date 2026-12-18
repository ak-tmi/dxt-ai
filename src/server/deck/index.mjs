// Client report decks: gather posts, count, write, lay out, and hand out the page, the PowerPoint file and the
// Google Slides file. A report keeps its facts, words, brand look and pictures, so it opens the same for good even
// after post pictures expire or posts change.
import { HttpError } from '../http.mjs';
import { zonedParts } from '../analytics.mjs';
import { campaignFacts, deckPeriod, periodLabel } from './facts.mjs';
import { copyMessages, checkCopy, reviewMessages, peopleMessages, parseJson, factSheet, LIMITS } from './copy.mjs';
import { ACTION_LIMITS } from './words.mjs';
import { createReader } from './reading.mjs';
import { NEWS, topPosts } from './parts.mjs';
import { campaignSlides } from './campaign.mjs';
import * as competitive from './competitive.mjs';
import * as industry from './industry.mjs';
import * as social from './social.mjs';
import * as mainstream from './mainstream.mjs';
import * as figures from './figures.mjs';
import * as content from './content.mjs';
import { makeTheme, imageInfo, isHex } from './theme.mjs';
import { flatten } from './shapes.mjs';
import { buildPptx } from './pptx.mjs';
import { readTemplate } from './template.mjs';
import { bindLook, applyLook, lookTheme, plainFrame, fullPictures, withTones, TONES, mainColor } from './look.mjs';
import { createKit } from './kit.mjs';
import { linkPrompt, parseLinks, linkQuery } from '../readout.mjs';
import { compose, postsIn } from './pages.mjs';
import { createReportEditor, stateOf, withState, standingRequest } from './edit.mjs';

const MAX_IMAGE = 6 * 1024 * 1024, MAX_TEMPLATES = 20, MAX_LOGO = 300 * 1024;
export const MAX_TEMPLATE_FILE = 60 * 1024 * 1024;
// Pictures are only fetched from the networks' own image hosts and DXT360's picture store.
const IMAGE_HOSTS = [/^pbs\.twimg\.com$/, /(^|\.)myhuaweicloud\.com$/, /(^|\.)fbcdn\.net$/, /(^|\.)cdninstagram\.com$/, /^i\.ytimg\.com$/, /(^|\.)tiktokcdn(-[a-z]+)?\.com$/, /(^|\.)ibyteimg\.com$/];

// The report types. needs: which readings a type builds on; facts(ctx) counts; words asks and checks; slides draws.
const KINDS = {
  campaign: { title: 'brand performance report', needs: ['brand'], facts: (ctx) => ctx.base(), words: { copyMessages, reviewMessages, check: checkCopy, sheet: factSheet, limits: { ...LIMITS, 'content.cards.*.title': 46, 'content.cards.*.why': 120, 'issues.items.*.what': 150, 'issues.items.*.stance': 150, ...ACTION_LIMITS } }, pictures: (f, c) => c.content.cards.slice(0, 4).map((k, i) => [`post${i}`, k.id]), slides: campaignSlides },
  competitive: { title: 'competitive analysis', needs: ['brand', 'category'], ...competitive },
  industry: { title: 'industry trends', needs: ['category'], ...industry },
  social: { title: 'social media report', needs: ['brand'], ...social },
  mainstream: { title: 'media coverage report', needs: ['brand'], ...mainstream },
  spokesperson: { title: 'spokespeople and public figures', needs: ['brand', 'people'], ...figures },
  brand: { title: 'brand and content effectiveness', needs: ['brand'], ...content },
};
// The pages of a saved report body, with everything that is particular to this one report applied.
// Cover pictures are only offered to the agent when a request is about one.
export const aboutPicture = (t) => /cover|picture|photo|image|sampul|gambar|foto|muka depan|ปก|รูป/i.test(t);
export const drawReport = (b, assets) => compose(b, assets, KINDS[b.kind || 'campaign'].slides);
export const wordsOf = (kind) => KINDS[kind || 'campaign'].words;

export function createDecks({ store, ai, config, log = console, fetchImpl = globalThis.fetch }) {
  const reader = createReader({ ai, config, store, log });
  async function picture(url) {
    let u; try { u = new URL(url); } catch { return null; }
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15_000);
    try {
      for (let hop = 0; hop < 3; hop++) {
        if (u.protocol !== 'https:' || !IMAGE_HOSTS.some((re) => re.test(u.hostname))) return null;
        const res = await fetchImpl(u, { redirect: 'manual', signal: ctl.signal, headers: { Accept: 'image/jpeg,image/png' } });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = new URL(res.headers.get('location'), u); continue; }
        if (res.status !== 200 || Number(res.headers.get('content-length') || 0) > MAX_IMAGE) return null;
        const chunks = []; let size = 0;
        for await (const c of res.body) { size += c.length; if (size > MAX_IMAGE) return null; chunks.push(c); }
        const body = Buffer.concat(chunks), info = imageInfo(body);
        return info && info.w > 60 && info.h > 60 ? { ...info, body } : null;
      }
      return null;
    } catch { return null; } finally { clearTimeout(timer); }
  }
  const pictureUrls = (m) => [...new Set([m.image, ...(m.media?.images || [])].filter((x) => typeof x === 'string' && !/\.(mp4|m3u8)(\?|$)/i.test(x)))].slice(0, 3);
  const postPicture = async (m) => { for (const u of pictureUrls(m)) { const p = await picture(u); if (p) return p; } return null; };

  // ---- the brand look
  function brandLook(ownName) {
    const s = (() => { try { return JSON.parse(store.kvGet('reportBrand') || 'null'); } catch { return null; } })();
    const body = s?.logo ? Buffer.from(s.logo, 'base64') : null, info = body && imageInfo(body);
    return { saved: Boolean(s), name: s?.name || ownName || 'Your brand', color: s?.color || null, logo: info ? { ...info, body } : null };
  }
  function saveBrand({ name, color, logo }) {
    const cur = (() => { try { return JSON.parse(store.kvGet('reportBrand') || '{}') || {}; } catch { return {}; } })();
    const next = { ...cur };
    if (name !== undefined) { const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40); if (!n) throw new HttpError(400, 'Give the brand a name'); next.name = n; }
    if (color !== undefined) { const c = String(color || '').replace('#', '').toUpperCase(); if (!isHex(c)) throw new HttpError(400, 'The colour must be a hex code such as #E4002B'); next.color = c; }
    if (logo !== undefined) {
      if (logo === null) next.logo = null; else {
        const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(logo)); const body = m && Buffer.from(m[2], 'base64');
        if (!body || !imageInfo(body)) throw new HttpError(400, 'The logo must be a PNG or JPG picture');
        if (body.length > MAX_LOGO) throw new HttpError(400, 'The logo is too large; keep it under 300 KB');
        next.logo = m[2];
      }
    }
    store.kvSet('reportBrand', JSON.stringify(next));
  }
  // The brand's own account picture, as a starting point for the logo: an account named exactly like the brand
  // first, then the largest account that carries its name.
  async function suggestLogo(name, posts) {
    const n = name.trim().toLowerCase(), by = new Map();
    for (const m of posts) if (m.avatar && /^https:/.test(m.avatar) && m.author.toLowerCase().includes(n)) { const a = by.get(m.avatar) || { url: m.avatar, exact: m.author.trim().toLowerCase() === n, followers: 0 }; a.followers = Math.max(a.followers, m.metrics.followers || 0); by.set(m.avatar, a); }
    for (const a of [...by.values()].sort((x, y) => y.exact - x.exact || y.followers - x.followers).slice(0, 6)) { const p = await picture(a.url.replace(/_(normal|bigger|mini)(\.\w+)$/, '_400x400$2')); if (p) return p; }
    return null;
  }

  // ---- report templates: looks read from uploaded PowerPoint files, next to the brand's own look ("standard")
  const STANDARD = 'standard', template = (id) => { const t = store.listTemplates().find((x) => x.id === id); if (!t) throw new HttpError(404, 'That template is no longer there'); return t; };
  const templateDefault = () => { const id = store.kvGet('reportTemplate'); return id && store.listTemplates().some((t) => t.id === id) ? id : STANDARD; };
  function setTemplateDefault(id) { if (id !== STANDARD) template(id); store.kvSet('reportTemplate', id); }
  const templates = () => ({ default: templateDefault(), max: MAX_TEMPLATES, templates: [{ id: STANDARD, name: 'Brand look', standard: true }, ...store.listTemplates().map(({ look, hash, ...t }) => ({ ...t, unread: fullPictures(look).filter((k) => !look.tones?.[k]), font: look.font, head: look.head, colors: look.colors, shown: t.color || mainColor(look) }))] });
  function addTemplate(buf, { name, source = 'file', url = null, user = null }) {
    const list = store.listTemplates(); if (list.length >= MAX_TEMPLATES) throw new HttpError(400, `Up to ${MAX_TEMPLATES} templates can be kept. Remove one first.`);
    const t = readTemplate(buf, { name }), old = list.find((x) => x.hash === t.hash); if (old) throw new HttpError(409, `This file is already there as “${old.name}”`);
    let label = t.name; for (let n = 2; [...list.map((x) => x.name), 'Brand look'].some((x) => x.toLowerCase() === label.toLowerCase()); n++) label = `${t.name.slice(0, 55)} ${n}`;
    return store.addTemplate({ name: label, source, url, hash: t.hash, look: withTones(t.look, {}), notes: t.left, user, assets: t.assets });
  }
  // A Google Slides file is fetched as PowerPoint, which works for files anyone with the link can view.
  async function fetchSlides(link) {
    let u; try { u = new URL(/^https?:/.test(link) ? link : `https://${link}`); } catch { throw new HttpError(400, 'That is not a link'); }
    if (u.hostname !== 'docs.google.com' || !u.pathname.startsWith('/presentation/')) throw new HttpError(400, 'Paste the link of a Google Slides file: it starts with docs.google.com/presentation');
    if (/\/d\/e\//.test(u.pathname)) throw new HttpError(400, 'This is the link of a published slide show. Open the file itself in Google Slides and copy the link from the address bar.');
    const id = /\/d\/([\w-]{20,80})/.exec(u.pathname)?.[1]; if (!id) throw new HttpError(400, 'This link names no Google Slides file. Copy it again from the address bar.');
    const CLOSED = 'Google asks for a sign-in to open this file. In Google Slides choose Share, General access, Anyone with the link, then try again. Or download it as PowerPoint and upload that.';
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60_000);
    try {
      let at = new URL(`https://docs.google.com/presentation/d/${id}/export/pptx`);
      for (let hop = 0; hop < 5; hop++) {
        if (at.hostname === 'accounts.google.com') throw new HttpError(403, CLOSED);
        if (at.protocol !== 'https:' || !(at.hostname === 'docs.google.com' || at.hostname.endsWith('.googleusercontent.com'))) throw new HttpError(502, 'Google sent the file from an unexpected address, so it was not opened');
        const res = await fetchImpl(at, { redirect: 'manual', signal: ctl.signal });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { at = new URL(res.headers.get('location'), at); continue; }
        if ([401, 403].includes(res.status)) throw new HttpError(403, CLOSED);
        if (res.status === 404) throw new HttpError(404, 'Google found no file behind this link');
        if (res.status !== 200) throw new HttpError(502, `Google did not send the file (${res.status}). Try again in a minute, or download it as PowerPoint and upload that.`);
        if (/text\/html/.test(res.headers.get('content-type') || '')) throw new HttpError(403, CLOSED);
        const chunks = []; let size = 0; for await (const c of res.body) { size += c.length; if (size > MAX_TEMPLATE_FILE) throw new HttpError(413, 'This file is over 60 MB. Remove some pictures from it first.'); chunks.push(c); }
        const said = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('content-disposition') || '')?.[1]; let name = 'Google Slides template'; try { if (said) name = decodeURIComponent(said); } catch { /* keep the plain name */ }
        return { buf: Buffer.concat(chunks), name, url: `https://docs.google.com/presentation/d/${id}/edit` };
      }
      throw new HttpError(502, 'Google did not send the file. Try again in a minute.');
    } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, ctl.signal.aborted ? 'Google took too long to send the file. Try again, or download it as PowerPoint and upload that.' : 'Google could not be reached'); } finally { clearTimeout(timer); }
  }
  // The colours of the pictures behind whole pages, read by the browser; the server has no picture decoder.
  function setTones(id, tones) {
    const t = template(id), want = fullPictures(t.look), clean = { ...(t.look.tones || {}) };
    for (const k of want) if (typeof tones?.[k] === 'string') { if (!TONES.test(tones[k])) throw new HttpError(400, 'The colours of a picture could not be read'); clean[k] = tones[k]; }
    store.setTemplateLook(id, withTones(t.look, clean));
  }
  function changeTemplate(id, { name, color }) {
    const t = template(id); let n = t.name, c = t.color;
    if (name !== undefined) { n = String(name || '').replace(/[\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); if (!n) throw new HttpError(400, 'Give the template a name'); if ([...store.listTemplates().filter((x) => x.id !== id).map((x) => x.name), 'Brand look'].some((x) => x.toLowerCase() === n.toLowerCase())) throw new HttpError(409, 'Another template has that name'); }
    if (color !== undefined) { c = color === null ? null : String(color).replace('#', '').toUpperCase(); if (c !== null && !isHex(c)) throw new HttpError(400, 'The colour must be a hex code such as #E4002B'); }
    store.updateTemplate(id, { name: n, color: c });
  }
  // A template as a report keeps it: its look, with its pictures under names of their own.
  function takeTemplate(id) { if (!id || id === STANDARD) return null; const t = template(id), b = bindLook(id, t.look, store.reportAssets(`tpl:${id}`)); return { look: { id, name: t.name, color: t.color, look: b.look }, assets: b.assets }; }
  // Two pages with stand-in words, to show what a template does to a report.
  function templatePreview(id, { title = 'Brand performance report', period = null } = {}) {
    const brand = brandLook(), own = brand.name, t = id === STANDARD ? null : template(id), assets = { ...(brand.logo ? { logo: brand.logo } : {}), ...(t ? store.reportAssets(`tpl:${id}`) : {}) };
    const theme = t ? lookTheme({ name: own, look: t.look, color: t.color }) : makeTheme({ name: own, color: brand.color }), kit = createKit({ theme, assets, foot: `${own}  ·  ${title}  ·  Sample` });
    kit.cover({ title, verdict: 'The main finding of the period stands here, in one sentence', period: { label: period || '1–7 March 2027', prevLabel: 'the week before' } });
    kit.page('The period in short', 'The headline says what happened and what it means for the brand', 'summary');
    kit.tiles4([['Mentions', '1,250', 12], ['Engagement', '48,300', 8], ['Net sentiment', '+31', 4], ['Share of voice', '27%', -3]].map(([label, value, n]) => ({ label, value, runs: [{ text: `${n > 0 ? '▲' : '▼'} ${Math.abs(n)}%`, bold: true, color: n > 0 ? 'pos' : 'neg' }, { text: ' on the week before' }], sub: 'Sample figure' })));
    kit.points([['What happened', 'Sample text shows how paragraphs read in this template: size, colour and font.'], ['What worked', 'Charts, tables and tiles take the main colour of the template.'], ['What to watch', 'Every report keeps its words and figures when its template changes.']]);
    const d = kit.finish(), out = t ? applyLook(d.slides, { look: t.look, theme, logo: brand.logo, color: t.color }) : { slides: d.slides, frame: plainFrame(brand.logo) };
    return { id, slides: out.slides, frame: out.frame, theme, ownCover: Boolean(t?.look.cover.art && t.look.cover.title), assets: Object.fromEntries(Object.entries(assets).map(([k, a]) => [k, { w: a.w, h: a.h }])) };
  }
  const templateAsset = (id, key) => (key === 'logo' ? brandLook().logo : id === STANDARD ? null : store.reportAsset(`tpl:${template(id).id}`, key));
  const looksFor = () => { const taken = {}; return { list: templates().templates.map((t) => ({ id: t.id, name: t.name })), take(id) { const t = takeTemplate(id); if (!t) return null; Object.assign(taken, t.assets); return t.look; }, taken }; };
  // Changes the template of a saved report at once, without the AI.
  function retemplate(rep, id) {
    const body = JSON.parse(rep.body), before = { title: rep.title, state: stateOf(body) }; if ((body.look?.id || STANDARD) === id) throw new HttpError(400, 'The report already uses this template');
    const t = takeTemplate(id), name = t?.look.name || 'Brand look'; if (t) body.look = t.look; else delete body.look; delete body.color;
    return { name, before, body: JSON.stringify(body), assets: t?.assets || {} };
  }

  const word = (s) => new RegExp(`(?<![\\p{L}\\p{N}])${s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u');
  const ownedBy = (name) => { const re = word(name); return (m) => re.test(m.author.toLowerCase()) || m.handle?.replace('@', '').toLowerCase().startsWith(name.toLowerCase()); };
  const period = (range) => deckPeriod(range, config.tz);
  const withText = (m) => ({ ...m, ts: Math.floor(Date.parse(m.publishedAt) / 1000), date: zonedParts(m.publishedAt, config.tz).date, full: m.textLen > (m.text || '').length ? store.fullText(m.id) ?? m.text : m.text });

  // Pictures the brand itself posted lately, to choose the cover from.
  const coverChoices = (brand, posts, n = 12) => posts.filter((m) => ownedBy(brand)(m) && pictureUrls(m).length).sort((a, b) => b.metrics.engagement - a.metrics.engagement).slice(0, n).map((m) => ({ id: m.id, image: pictureUrls(m)[0], author: m.author, engagement: m.metrics.engagement, date: m.publishedAt, about: m.title || m.text || '' }));

  // Everything a report type may count from: the posts, the readings it asked for, and the shared counting.
  function context({ brand, posts, others, P, typeOf, plan = { themes: [], issues: [], noise: [] }, category = null, people = [] }) {
    const isOwned = ownedBy(brand), themeAt = new Map(), names = plan.themes.map((t) => t.name);
    const at = (m) => { if (!themeAt.has(m.id)) themeAt.set(m.id, plan.read?.theme.get(m.id) ?? plan.themes.findIndex((t) => t.match(`${m.title || ''}\n${m.full || m.text || ''}`.normalize('NFC').toLowerCase()))); return themeAt.get(m.id); };
    const groupOf = (m) => (isOwned(m) ? 'owned' : { media: 'media', org: 'org' }[typeOf(m.channelId, m.author, m.handle).type] || 'people');
    const base = (keep = () => true) => campaignFacts({ brand, posts: posts.filter(keep), rivals: others.map((r) => ({ ...r, posts: r.posts.filter(keep) })), period: P, tz: config.tz, plan, typeOf, isOwned });
    return { brand, posts, rivals: others, P, tz: config.tz, typeOf, isOwned, ownedBy, groupOf, category, people, base, themeName: (m) => names[at(m)] || null, themePosts: (name) => { const i = names.indexOf(name); return new Set(posts.filter((m) => at(m) === i).map((m) => m.id)); } };
  }
  // The names DXT360 found in the news, sorted into people. Counting them is done in figures.mjs.
  async function sortPeople({ brand, posts, others, ask }) {
    const by = new Map(); for (const b of [{ name: brand, posts }, ...others]) for (const m of b.posts) if (NEWS.has(m.channelId)) for (const raw of new Set(m.spokespersons || [])) { const text = String(raw).replace(/\s+/g, ' ').trim(); if (text.length < 3) continue; const x = by.get(text) || { text, count: 0, brands: new Set() }; x.count++; x.brands.add(b.name); by.set(text, x); }
    const names = [...by.values()].sort((a, b) => b.count - a.count || (a.text < b.text ? -1 : 1)).slice(0, 600).map((x) => ({ ...x, brands: [...x.brands] }));
    const { json } = await ask(peopleMessages({ brand, rivals: others.map((r) => r.name), names, posts: topPosts(posts, 50) }), 14000, 'people');
    const people = figures.peopleFrom(json, [brand, ...others.map((r) => r.name)]);
    if (!people.length) throw new HttpError(502, 'The AI did not return usable names; try again');
    return people;
  }

  async function generate({ kind: id = 'campaign', own, rivals, range, languageName, brandNote, typeOf, coverId, outline = null, standing = [], template: tpl = null, record }) {
    const kind = KINDS[id]; if (!kind) throw new HttpError(400, 'Pick a report template');
    const P = period(range), look = brandLook(own.name), brand = own.name, dress = takeTemplate(tpl || templateDefault());
    const posts = own.posts.map(withText), others = rivals.map((r) => ({ name: r.name, posts: r.posts.map(withText) }));
    const cur = posts.filter((m) => m.ts >= P.start);
    if (!cur.length) throw new HttpError(400, `No mentions of ${brand} in this period, so there is nothing to report on`);
    if (kind.needs.includes('category') && !others.length) throw new HttpError(400, 'This report compares brands. Mark at least one campaign as a competitor first: Setup, Campaigns');
    const ask = async (messages, maxTokens, label) => {
      for (let go = 0; ; go++) {
        const out = await ai.complete({ model: config.model, maxTokens, messages, timeoutMs: 300_000 }); await record(label, out);
        const json = out.cut ? null : parseJson(out.text);
        if (json) return { ...out, json };
        if (go) throw new HttpError(502, 'The AI did not finish the report, so nothing was saved. Try again in a minute.');
      }
    };
    // Readings are shared by every report of the same brands, period and language (see reading.mjs).
    const key = JSON.stringify([brand, range, P.start, P.end, languageName, others.map((r) => r.name)]), label = periodLabel(P.start, P.end, config.tz);
    const plan = kind.needs.includes('brand') ? await reader.brandReading({ brand, posts, others, period: P, key, label, ask, record }) : undefined;
    const category = kind.needs.includes('category') ? await reader.categoryReading({ brands: [{ name: brand, posts }, ...others], period: P, key, label, ask, record }) : null;
    const people = kind.needs.includes('people') ? await sortPeople({ brand, posts, others, ask }) : [];
    const facts = kind.facts(context({ brand, posts, others, P, typeOf, plan, category, people }));
    if (!facts.own.cur.mentions) throw new HttpError(400, `${brand} has no posts of this kind in this period, so there is nothing to report on`);

    const second = await ask(kind.words.copyMessages(facts, { languageName, brandNote }), 20000, 'copy');
    let json = second.json, { copy, problems } = kind.words.check(json, facts), notes = [];
    const third = await ask(kind.words.reviewMessages(facts, json, problems, { languageName }), 20000, 'review');
    const fixes = third.json?.fixes;
    if (fixes && typeof fixes === 'object') {
      const next = merge(json, fixes), checked = kind.words.check(next, facts);
      if (checked.problems.length <= problems.length) { json = next; ({ copy, problems } = checked); notes = (Array.isArray(third.json.notes) ? third.json.notes : []).map(String).slice(0, 30); }
    }
    if (problems.length) log.warn?.(`[report] ${problems.length} lines replaced by plain ones: ${problems.map((p) => `${p.path} (${p.problem})`).join('; ')}`);

    // The summary's key phrases link to My Data, filtered to the posts behind them, for the report's period.
    let links = [];
    try {
      const said = Object.values(copy.summary || {}).filter((x) => typeof x === 'string' && x);
      if (said.length) {
        const eng = (m) => m.metrics?.engagement || 0, line = (m) => `[${m.sentiment}] ${`${m.title ? `${m.title} — ` : ''}${m.text || ''}`.replace(/\s+/g, ' ').slice(0, 200)}`;
        const pick = [...new Set([...[...cur].sort((a, b) => eng(b) - eng(a)).slice(0, 40), ...cur.filter((m) => m.sentiment === 'negative').sort((a, b) => eng(b) - eng(a)).slice(0, 15)])];
        const out = await ask(linkPrompt({ texts: said, posts: pick.map(line) }), 2000, 'links');
        const base = (config.publicUrl || `http://localhost:${config.port}`).replace(/\/+$/, '');
        links = parseLinks(out.json?.links, said.join(' ')).map((l) => ({ text: l.text, href: `${base}/my-data?${new URLSearchParams({ ...linkQuery(l), range })}` }));
      }
    } catch (e) { log.warn?.('[report] summary links were not added', e.message); }

    // Pictures: the cover, and the posts shown on a page. A page that can use any of several posts lists them all.
    const assets = {}, pictures = {}; if (look.logo) assets.logo = look.logo;
    const byId = new Map([...others.flatMap((r) => r.posts), ...posts].map((m) => [m.id, m]));
    const covers = [coverId, ...coverChoices(brand, posts).map((x) => x.id)].filter((x) => byId.has(x)).slice(0, 4);
    const first = async (slot, ids) => { for (const x of ids) { const m = byId.get(x), p = m && await postPicture(m); if (p) { assets[slot] = p; pictures[slot] = x; return; } } };
    await Promise.all([first('cover', covers), ...kind.pictures(facts, copy).map(([slot, ...ids]) => first(slot, ids))]);
    // Which post was filed where, kept so every figure can be recounted later.
    const filed = { themes: (plan?.themes || []).map((t) => t.name), issues: (plan?.issues || []).map((t) => t.name), posts: Object.fromEntries((plan?.read ? posts : []).map((m) => [m.id, [plan.read.theme.get(m.id) ?? null, plan.read.issue.get(m.id) ?? null]])), noise: (plan?.noise || []).map((n) => ({ brand: n.brand, ids: [...n.ids] })),
      ...(category ? { topics: category.topics.map((t) => t.name), topic: Object.fromEntries(category.topic) } : {}), ...(people.length ? { people } : {}) };
    assets.filed = { type: 'json', w: 0, h: 0, body: Buffer.from(JSON.stringify(filed)) };
    let body = { v: 1, kind: id, facts, copy, links, theme: makeTheme({ name: look.name, color: look.color }), pictures, notes: problems, review: notes, ...(dress ? { look: dress.look } : {}) }, missing = []; if (dress) Object.assign(assets, dress.assets);
    if (outline) { const out = await ownPages({ body, assets, outline, title: kind.title, languageName, record }); body = out.body; missing = out.missing; }
    const kept = await standingChanges({ body, assets, rules: standing, title: `${look.name} ${kind.title}, ${facts.period.label}`, covers: coverChoices(brand, posts, 20), languageName, record }); body = kept.body;
    return { body, assets, missing, standing: kept.done, renamed: kept.title, total: facts.own.cur.mentions, title: kind.title, model: second.model };
  }

  // ---- changes to one report
  const editor = createReportEditor({ ai, config, draw: drawReport, wordsOf });
  // The outline picked on the New report page. The client's own pages are written by the report agent, so they follow the
  // same rules; one that could not be written is named, and the report is kept.
  async function ownPages({ body, assets, outline, title, languageName, record }) {
    const ids = outline.filter((x) => !x.own).map((x) => x.id), mine = outline.filter((x) => x.own), b = { ...body, outline: ids };
    if (!mine.length) return { body: b, missing: [] };
    const prompt = `Add ${mine.length === 1 ? 'one page' : `${mine.length} pages`} to this report, in this order, with exactly these section names. Change nothing else.\n${mine.map((m, i) => `${i + 1}. "${m.label}": ${m.ask}`).join('\n')}`;
    let out; try { out = await editor.edit({ body: b, title, assets, prompt, languageName, record }); } catch (e) { log.warn?.('[report] own pages failed', e.message); return { body: b, missing: mine.map((m) => m.label) }; }
    const left = [...(out.body.own || [])], used = new Set(), missing = [];
    const at = mine.map((m, i) => { const same = left.find((o) => !used.has(o.id) && o.label.toLowerCase() === m.label.toLowerCase()) || (left.length === mine.length && !used.has(left[i].id) ? left[i] : null); if (!same) { missing.push(m.label); return null; } used.add(same.id); return same.id; });
    let k = 0; const order = outline.map((x) => (x.own ? at[k++] : x.id)).filter(Boolean);
    return { body: { ...b, own: left.filter((o) => used.has(o.id)), outline: order, ...(out.body.given ? { given: out.body.given } : {}) }, missing };
  }
  // Changes the client made permanent, made one by one in a report that was just written. One that fails is named and the
  // report is kept without it.
  async function standingChanges({ body, assets, rules, title, covers, languageName, record }) {
    const done = []; let renamed = null;
    for (const rule of rules) {
      let cost = 0; const rec = async (l, o) => { const c = await record(`standing change, ${l}`, o); cost += c || 0; return c; };
      try {
        const out = await change({ body, title: renamed || title, assets, prompt: standingRequest(rule.text), covers: aboutPicture(rule.text) ? covers : [], languageName, record: rec });
        if (out.changes.length) { body = out.body; Object.assign(assets, out.assets); renamed = out.title || renamed; }
        done.push({ id: rule.id, text: rule.text, changes: out.changes, refused: out.refused, reply: out.reply, costUsd: cost });
      } catch (e) { log.warn?.('[report] standing change failed', e.message); done.push({ id: rule.id, text: rule.text, changes: [], refused: [], failed: true, costUsd: cost }); }
    }
    return { body, done, title: renamed };
  }
  // One request to the report agent. The pictures it needs are fetched here and kept with the report.
  async function edit({ rep, ...request }) {
    const body = JSON.parse(rep.body), before = { title: rep.title, state: stateOf(body) }, out = await change({ body, title: rep.title, assets: store.reportAssets(rep.id), looks: looksFor(), ...request });
    return { ...out, before, body: JSON.stringify(out.body) };
  }
  async function change({ body, title, assets, prompt, page, history, covers = [], looks, languageName, record, step, signal }) {
    const now = body.coverPost || body.pictures?.cover;
    covers = covers.filter((c) => c.id !== now);
    const out = await editor.edit({ body, title, assets, prompt, page, history, covers: covers.map((c) => ({ ...c, date: String(c.date) })), ...(looks ? { looks } : {}), languageName, record, step, signal });
    const added = out.body.look && looks ? { ...looks.taken } : {}, b = out.body, had = new Set((body.own || []).flatMap((o) => (o.posts || []).map((p) => p.id)));
    if (out.wanted) {
      // Links to pictures expire. When the one chosen no longer loads, the next that does takes its place, and the reply says so.
      const first = covers.find((c) => c.id === out.wanted), i = out.changes.findIndex((c) => c.startsWith('Changed the cover picture')); let pic = null, used = null;
      for (const c of [first, ...covers.filter((x) => x !== first).slice(0, 8)]) { pic = await picture(c.image); if (pic) { used = c; break; } }
      if (!pic) { out.changes.splice(i, 1); out.refused.push('The cover picture: none of your recent post pictures could be loaded'); out.reply = out.changes.length ? `${out.reply} The cover picture could not be loaded, so it stays as it was.` : 'The cover picture could not be loaded, so it stays as it was.'; }
      else { b.coverKey = `cover-${Date.now().toString(36)}`; b.coverPost = used.id; added[b.coverKey] = pic; if (used !== first) { out.changes[i] = `Changed the cover picture to the one from ${used.author}, ${String(used.date).slice(0, 10)}`; out.reply += ` The picture chosen first could not be loaded, so the cover shows the one from ${used.author}, ${String(used.date).slice(0, 10)}.`; } }
    }
    if ((b.own || []).some((o) => (o.posts || []).some((p) => !had.has(p.id)))) { const all = postsIn(b.facts); await Promise.all(b.own.flatMap((o) => (o.posts || []).map(async (p, i) => { const slot = `${o.id}-${i}`, from = Object.keys(body.pictures || {}).find((s) => body.pictures[s] === p.id && assets[s]); const pic = from ? assets[from] : all.get(p.id)?.image && await picture(all.get(p.id).image); if (pic) added[slot] = pic; }))); }
    return { ...out, assets: added, body: b };
  }
  // Puts a report back to how it was before a revision.
  const restore = (rep, before) => JSON.stringify(withState(JSON.parse(rep.body), before.state));

  // The section names as they stood before a change: the page numbers the client was looking at.
  const pageNames = (rep, before) => drawReport(withState(JSON.parse(rep.body), before.state), store.reportAssets(rep.id, false)).slides.map((s) => s.label);

  // ---- reading a saved report
  function open(rep) {
    let b; try { b = JSON.parse(rep.body); } catch { throw new HttpError(500, 'This report could not be read'); }
    const assets = store.reportAssets(rep.id);
    return { ...b, assets, ...drawReport(b, assets) };
  }
  function view(rep) {
    const d = open(rep);
    return { slides: flatten(d.slides), leftOut: d.drawable.filter((p) => !p.shown).map((p) => p.label), theme: d.theme, frame: d.frame, assets: Object.fromEntries(Object.entries(d.assets).filter(([, a]) => a.type !== 'json').map(([k, a]) => [k, { w: a.w, h: a.h }])), overflow: d.overflow, period: d.facts.period, replaced: d.notes?.length || 0, template: d.look ? { id: d.look.id, name: d.look.name } : { id: STANDARD, name: 'Brand look' } };
  }
  // The first page alone, for the list of reports.
  function cover(rep) {
    const b = JSON.parse(rep.body), assets = store.reportAssets(rep.id, false), d = drawReport(b, assets);
    return { slide: flatten(d.slides.slice(0, 1))[0], pages: d.slides.length, theme: d.theme, frame: d.frame, assets: Object.fromEntries(Object.entries(assets).filter(([, a]) => a.type !== 'json').map(([k, a]) => [k, { w: a.w, h: a.h }])) };
  }
  const file = (rep, forSlides) => { const d = open(rep); return buildPptx({ slides: d.slides, theme: d.theme, frame: d.frame, assets: d.assets, title: rep.title, forSlides }); };
  // The words of every page shown, in order, as plain text.
  const HEADS = { happened: 'What happened', worked: 'What worked', watch: 'What to watch', positive: 'What people liked', negative: 'What people did not like' };
  function asText(rep) {
    const d = open(rep), { copy: c, facts: f } = d;
    const item = (x, i, id) => (id === 'actions' ? `${i + 1}. ${x.do}. ${x.why} Watch: ${x.measure}` : `- ${Object.entries(x).filter(([k, v]) => k !== 'id' && typeof v === 'string' && v).map(([, v]) => v).join(': ')}`);
    const page = (s) => { const sec = s.own ? d.own.find((o) => o.id === s.id) : c[s.id]; if (!sec) return [];
      return [sec.headline, ...Object.entries(sec).filter(([k, v]) => !['headline', 'id', 'label', 'visual'].includes(k) && typeof v === 'string' && v).map(([k, v]) => (HEADS[k] ? `${HEADS[k]}: ${v}` : v)), ...Object.values(sec).filter(Array.isArray).flatMap((l) => l.map((x, i) => item(x, i, s.id))), ...(sec.table ? [sec.table.head, ...sec.table.rows].map((r) => r.join(' | ')) : []), '']; };
    return [...(d.coverTitle ? [d.coverTitle] : []), c.cover, `${f.brand}, ${f.period.label}`, '', ...d.slides.slice(1).flatMap(page)].join('\n').trim();
  }
  return { templates, addTemplate, fetchSlides, changeTemplate, setTones, setTemplateDefault, templatePreview, templateAsset, retemplate, removeTemplate: (id) => store.deleteTemplate(template(id).id), generate, edit, restore, pageNames, cover, view, file, asText, brandLook, saveBrand, suggestLogo, coverChoices, period };
}

// Corrections over the first version; a list of named or numbered items is replaced whole when complete, else merged.
function merge(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return b.length >= a.length ? b.map((x, i) => merge(a[i], x)) : a.map((x) => { const k = x?.id ?? x?.name ?? x?.do; const hit = b.find((y) => k !== undefined && (y?.id ?? y?.name ?? y?.do) === k); return hit ? merge(x, hit) : x; });
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = k in a ? merge(a[k], v) : v; return o; }
  return b ?? a;
}
