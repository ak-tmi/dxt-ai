// Upload / inject content: posts added by hand, from a list of links or a CSV / Excel file of up to 500 rows.
// Each link is read from its platform, the same way the live lookup reads figures (YouTube Data API, TikHub for TikTok and Instagram, Apify for Facebook, the public page for Lemon8, X's and
// TikTok's public embed service, and the page itself for news, forum and blog links). A file row with its own text
// is stored as written; a row with only a link is read like a link. Only channels this workspace already holds are
// accepted. Uploads wait in a queue and run one at a time; each row ends as added, already held, or an error that
// says why. An upload can be erased: its posts leave the data again.
// Page and platform content is untrusted: only known fields are kept, as plain text, and links must be http(s).
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { CHANNELS } from './normalize.mjs';
import { htmlToText } from './lemon8.mjs';
import { isPrivateAddress } from './webhooks.mjs';

export const MAX_ROWS = 500;
const KEEP_JOBS = 30, PARALLEL = 3, MAX_HTML = 3 * 1024 * 1024;
const UA = 'DXT360-AI/0.1 (media monitoring; reads public pages)';
// What reading one post costs on the paid sources, charged to the live lookup allowance (as engagement updates are).
const COST = { 11: 0.002, 6: 0.002, 2: 0.005 };
const SOCIAL = new Set([1, 2, 6, 7, 11, 12]);
const SENT = new Set(['positive', 'neutral', 'negative']);

export class RowError extends Error {}
const clean = (v, max = 20000) => htmlToText(String(v ?? '')).slice(0, max);
const int = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
const https = (u) => (typeof u === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
const iso = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); const ms = Number.isFinite(n) && /^\d+(\.\d+)?$/.test(String(v).trim()) ? n * (n > 1e12 ? 1 : 1000) : Date.parse(String(v).trim()); return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null; };

// ---- links
const HOSTS = [
  [/(^|\.)(x|twitter)\.com$/, 1], [/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/, 2], [/(^|\.)instagram\.com$/, 6],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 7], [/(^|\.)tiktok\.com$/, 11], [/(^|\.)lemon8-app\.com$/, 12],
];
// The channel a link belongs to; links that are not from a social platform are web pages (`web` picks which channel).
export function channelOfUrl(url, web = 3) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase();
  for (const [re, ch] of HOSTS) if (re.test(host)) return ch;
  return web;
}
// The same post linked two ways is one post: tracking parameters, fragments and a trailing slash are dropped.
export function canonicalUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname.includes('.')) return null;
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^(utm_\w+|fbclid|gclid|igshid|igsh|si|ref_src|ref_url|s|t|_r|is_from_webapp|sender_device|mibextid|rdid|share_url)$/i.test(k) && !(k === 't' && /youtu/.test(u.hostname))) u.searchParams.delete(k);
  u.hostname = u.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, (h) => (/(youtube|facebook|twitter|tiktok|instagram)/.test(u.hostname) ? '' : h));
  let s = u.toString();
  if (s.endsWith('/') && u.pathname !== '/') s = s.slice(0, -1);
  return s;
}
const idFor = (key) => `up-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 20)}`;
const ytId = (u) => (/[?&]v=([\w-]{11})/.exec(u) || /youtu\.be\/([\w-]{11})/.exec(u) || /\/(?:shorts|live|embed)\/([\w-]{11})/.exec(u) || [])[1] || null;
const tweetId = (u) => (/(?:x|twitter)\.com\/(?:[\w]+|i\/web)\/status(?:es)?\/(\d{5,25})/.exec(u) || [])[1] || null;
const tiktokId = (u) => (/tiktok\.com\/@[\w.-]+\/(?:video|photo)\/(\d{8,25})/.exec(u) || [])[1] || null;
const igCode = (u) => (/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]{5,40})/.exec(u) || [])[1] || null;
const lemon8Ref = (u) => /lemon8-app\.com\/(@[\w.-]{1,60})\/(\d{15,22})/.exec(u);
// X and TikTok ids carry their time: X since 2010 (snowflake), TikTok in the top 32 bits.
const tweetTime = (id) => { try { return new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString(); } catch { return null; } };
const tiktokTime = (id) => { try { const s = Number(BigInt(id) >> 32n); return s > 1.4e9 ? new Date(s * 1000).toISOString() : null; } catch { return null; } };

function base(channelId, f) {
  const m = {
    channelId, channel: CHANNELS[channelId], author: f.author || null, handle: f.handle || null, authorUrl: https(f.authorUrl), avatar: https(f.avatar),
    title: f.title || null, text: f.text || '', url: f.url || null, image: https(f.image), media: { images: https(f.image) ? [f.image] : [], video: f.video || null },
    publishedAt: f.publishedAt || null, lang: null, sentiment: SENT.has(f.sentiment) ? f.sentiment : null, type: f.type || null,
    metrics: { engagement: 0, reach: int(f.reach), followers: int(f.followers), views: int(f.views), likes: int(f.likes), comments: int(f.comments), shares: int(f.shares), adValue: 0, prValue: 0, pageViews: 0 },
    spokespersons: [],
  };
  m.metrics.engagement = int(f.engagement) || m.metrics.likes + m.metrics.comments + m.metrics.shares;
  return m;
}

export function createUploads({ store, config, secrets = {}, lemon8 = null, log, onNew = () => {}, campaigns = async () => [], fetchImpl = globalThis.fetch, lookup = (h) => dns.lookup(h, { all: true }), now = () => Date.now(), keepDays = 95 }) {
  // ---- which channels this workspace holds (posts of that channel are stored), counted once a minute at most
  let chanAt = 0, chanSet = new Set();
  function channels() {
    if (now() - chanAt > 60_000) { const s = new Set(); for (const m of store.mentionsSince(0)) s.add(m.channelId); chanSet = s; chanAt = now(); }
    return chanSet;
  }
  const notHere = (ch) => new RowError(`${CHANNELS[ch] || 'This channel'} is not a channel in this workspace`);

  // ---- the live lookup allowance (shared with engagement updates and comments)
  const spent = () => Number(store.kvGet('commentSpentUsd')) || 0;
  const cap = () => { const v = store.kvGet('commentCapUsd'); return v === null ? config.commentBudgetUsd : Number(v); };
  function charge(ch) {
    const c = COST[ch] || 0;
    if (!c) return;
    if (spent() + c > cap()) throw new RowError('The live lookup allowance is used up; raise it in Setup → Live lookup and follows, then upload this row again');
    store.kvSet('commentSpentUsd', String(spent() + c));
  }

  // ---- fetching, with the address checked before every request and every redirect (no private networks)
  async function safe(url) {
    const u = new URL(url), host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host).catch(() => []);
    if (!addrs.length) throw new RowError('The site could not be found (check the address)');
    if (addrs.some((a) => isPrivateAddress(a.address))) throw new RowError('That address is on a private network');
  }
  async function get(url, { accept = 'text/html,application/xhtml+xml', headers = {}, timeoutMs = 20_000, json = false } = {}) {
    let cur = url;
    for (let hop = 0; hop < 5; hop++) {
      await safe(cur);
      let res;
      try { res = await fetchImpl(cur, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'id,en;q=0.8', ...headers }, signal: AbortSignal.timeout(timeoutMs) }); }
      catch (e) { throw new RowError(e?.name === 'TimeoutError' ? 'The site took too long to answer' : 'The site could not be reached'); }
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { cur = new URL(res.headers.get('location'), cur).toString(); if (!/^https?:/.test(cur)) throw new RowError('The link redirects somewhere that cannot be read'); continue; }
      if (json) return { res, body: await res.json().catch(() => null), url: cur };
      const type = res.headers.get('content-type') || '';
      if (res.ok && !/html|xml/i.test(type)) throw new RowError(`This link is not a web page (it is ${/pdf/i.test(type) ? 'a PDF' : /image/i.test(type) ? 'an image' : /video/i.test(type) ? 'a video file' : 'a file'})`);
      const reader = res.body?.getReader?.();
      let html = '';
      if (reader) { const dec = new TextDecoder(); let size = 0; for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; html += dec.decode(value, { stream: true }); if (size > MAX_HTML) { reader.cancel().catch(() => {}); break; } } }
      else html = (await res.text()).slice(0, MAX_HTML);
      return { res, html, url: cur };
    }
    throw new RowError('The link redirects too many times');
  }
  const pageError = (status, what = 'page') => new RowError(status === 404 || status === 410 ? `The ${what} was not found (${status}); it may have been removed`
    : status === 401 || status === 403 ? `The site refused to show this ${what} (${status}); it may need a sign-in` : status === 429 ? 'The site asked to slow down (429); upload this row again later' : `The site answered with an error (${status})`);
  async function platform(name, url, init = {}, timeoutMs = 45_000) {
    let res, body;
    try { res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }); body = await res.json().catch(() => null); }
    catch (e) { throw new RowError(e?.name === 'TimeoutError' ? `${name} took too long to answer` : `${name} could not be reached`); }
    if (res.status === 401 || res.status === 403) throw new RowError(`The key for reading ${name} posts was refused`);
    if (res.status === 402) throw new RowError(`The account for reading ${name} posts has no credit left`);
    if (res.status === 404) throw new RowError(`${name} did not find this post; it may have been removed or made private`);
    if (!res.ok) throw new RowError(`${name} could not read this post right now (${res.status})`);
    return body;
  }
  const need = (key, name) => { if (!secrets[key]) throw new RowError(`Reading ${name} links needs its key (${key}); add it with npm run setup`); };
  // Short links (vt.tiktok.com, fb.watch, t.co…) lead to the post; the address they lead to is read, not the page.
  async function resolve(url) {
    for (let hop = 0; hop < 5; hop++) {
      await safe(url);
      let res;
      try { res = await fetchImpl(url, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) }); }
      catch { throw new RowError('The short link could not be opened'); }
      res.body?.cancel?.().catch(() => {});
      const loc = res.headers.get('location');
      if (!(res.status >= 300 && res.status < 400 && loc)) return url;
      url = new URL(loc, url).toString();
    }
    return url;
  }

  // ---- one reader per channel: a link → the post's fields
  const readers = {
    async 1(url) {
      const id = tweetId(url);
      if (!id) throw new RowError('This X link is not a link to a post (it should contain /status/ and a number)');
      const { res, body } = await get(`https://publish.twitter.com/oembed?${new URLSearchParams({ url: `https://twitter.com/i/status/${id}`, omit_script: '1', dnt: 'true' })}`, { accept: 'application/json', json: true });
      if (res.status === 404 || res.status === 403) throw new RowError('X did not find this post; it may have been deleted, or the account is private or suspended');
      if (!res.ok || !body?.html) throw new RowError(`X could not read this post right now (${res.status})`);
      const p = /<p[^>]*>([\s\S]*?)<\/p>/.exec(body.html)?.[1] || '';
      const handle = /(?:twitter|x)\.com\/([\w]{1,30})/.exec(body.author_url || '')?.[1];
      return { author: clean(body.author_name, 120), handle: handle ? `@${handle}` : null, authorUrl: body.author_url, text: clean(p.replace(/<a [^>]*>(pic\.twitter\.com\/\w+)<\/a>/g, '')), url: handle ? `https://x.com/${handle}/status/${id}` : url, publishedAt: tweetTime(id), type: 'tweet' };
    },
    async 2(url) {
      need('APIFY_API_KEY', 'Facebook');
      if (/fb\.watch|\/share\//.test(url)) url = await resolve(url);
      if (!/facebook\.com\/.+/.test(url)) throw new RowError('This Facebook link is not a link to a post');
      charge(2);
      const b = await platform('Facebook', `${config.facebookPostsUrl}?timeout=150`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secrets.APIFY_API_KEY}` }, body: JSON.stringify({ startUrls: [{ url }], resultsLimit: 1 }) }, 170_000);
      const p = (Array.isArray(b) ? b : []).find((x) => x && !x.error && (x.text || x.postId || x.url));
      if (!p) throw new RowError('Facebook did not return this post; it may be private, removed, or not a single post');
      const img = p.media?.find?.((x) => x?.thumbnail || x?.photo_image?.uri);
      return { author: clean(p.user?.name || p.pageName, 120), authorUrl: p.user?.profileUrl, avatar: p.user?.profilePic, text: clean(p.text), url: https(p.url) || url, publishedAt: iso(p.time || p.timestamp), image: img?.thumbnail || img?.photo_image?.uri,
        likes: p.likes, comments: p.comments, shares: p.shares, views: p.viewsCount, type: 'post' };
    },
    async 6(url) {
      need('TIKHUB_API_KEY', 'Instagram');
      const code = igCode(url);
      if (!code) throw new RowError('This Instagram link is not a link to a post or reel');
      charge(6);
      const b = await platform('Instagram', `${config.socialApiBaseUrl}/api/v1/instagram/v2/fetch_post_info?${new URLSearchParams({ code_or_url: code })}`, { headers: { Authorization: `Bearer ${secrets.TIKHUB_API_KEY}` } });
      const d = b?.data?.data || b?.data || {}, user = d.user || d.owner || {}, s = d.metrics || {};
      const text = d.caption?.text ?? d.caption ?? d.edge_media_to_caption?.edges?.[0]?.node?.text;
      if (!d || (!text && !user.username)) throw new RowError('Instagram did not find this post; it may have been removed or the account is private');
      return { author: clean(user.full_name || user.username, 120), handle: user.username ? `@${user.username}` : null, authorUrl: user.username ? `https://www.instagram.com/${user.username}/` : null, avatar: user.profile_pic_url,
        text: clean(typeof text === 'string' ? text : ''), url: `https://www.instagram.com/p/${code}/`, publishedAt: iso(d.taken_at ?? d.taken_at_timestamp),
        image: d.thumbnail_url || d.image_versions?.items?.[0]?.url || d.image_versions2?.candidates?.[0]?.url || d.display_url,
        likes: s.like_count ?? d.like_count, comments: s.comment_count ?? d.comment_count, views: s.play_count ?? s.view_count ?? d.play_count, followers: user.follower_count, type: d.media_type === 2 || d.is_video ? 'reel' : 'post' };
    },
    async 7(url) {
      const id = ytId(url);
      if (!id) throw new RowError('This YouTube link is not a link to a video');
      if (!secrets.YOUTUBE_API_KEY) return youtubePage(id);
      const b = await platform('YouTube', `${config.youtubeApiBaseUrl}/videos?${new URLSearchParams({ part: 'snippet,statistics', id, key: secrets.YOUTUBE_API_KEY })}`);
      const v = b?.items?.[0];
      if (!v) throw new RowError('YouTube did not find this video; it may have been removed or made private');
      const s = v.snippet || {}, t = v.statistics || {};
      return { author: clean(s.channelTitle, 120), authorUrl: s.channelId ? `https://www.youtube.com/channel/${s.channelId}` : null, title: clean(s.title, 300), text: clean(s.description),
        url: `https://www.youtube.com/watch?v=${id}`, publishedAt: iso(s.publishedAt), image: s.thumbnails?.high?.url || s.thumbnails?.default?.url, video: { kind: 'youtube', id },
        likes: t.likeCount, comments: t.commentCount, views: t.viewCount, type: 'video' };
    },
    async 11(url) {
      if (/(vt|vm)\.tiktok\.com|tiktok\.com\/t\//.test(url)) url = await resolve(url);
      const id = tiktokId(url);
      if (!id) throw new RowError('This TikTok link is not a link to a video or photo post');
      // TikHub gives the figures; without its key the free embed service gives the text and author.
      if (secrets.TIKHUB_API_KEY) {
        charge(11);
        const b = await platform('TikTok', `${config.socialApiBaseUrl}/api/v1/tiktok/web/fetch_post_detail?${new URLSearchParams({ itemId: id })}`, { headers: { Authorization: `Bearer ${secrets.TIKHUB_API_KEY}` } });
        const it = b?.data?.itemInfo?.itemStruct;
        if (it?.id) {
          const s = it.stats || {}, a = it.author || {};
          return { author: clean(a.nickname || a.uniqueId, 120), handle: a.uniqueId ? `@${a.uniqueId}` : null, authorUrl: a.uniqueId ? `https://www.tiktok.com/@${a.uniqueId}` : null, avatar: a.avatarThumb,
            text: clean(it.desc), url: a.uniqueId ? `https://www.tiktok.com/@${a.uniqueId}/video/${id}` : url, publishedAt: iso(it.createTime) || tiktokTime(id), image: it.video?.cover,
            likes: s.diggCount, comments: s.commentCount, shares: s.shareCount, views: s.playCount, followers: it.authorStats?.followerCount, type: 'video' };
        }
      }
      return tiktokPage(url, id);
    },
    async 12(url, ctx) {
      if (!lemon8) throw new RowError('The Lemon8 reader is not available');
      const p = lemon8Ref(url);
      if (!p) throw new RowError('This Lemon8 link is not a link to a post');
      const region = /[?&]region=([a-z]{2})/.exec(url)?.[1];
      const fresh = await lemon8.reread({ id: `l8-${p[2]}`, url: `https://www.lemon8-app.com/${p[1]}/${p[2]}${region ? `?region=${region}` : ''}`, campaignIds: ctx.campaignIds, sentiment: null }).catch((e) => { throw new RowError(e.message); });
      if (!fresh) throw new RowError('Lemon8 did not find this post; it may have been removed');
      return { whole: fresh };
    },
  };
  // Without a key, the public pages: TikTok's video page carries the post's data as JSON, YouTube's watch page its
  // title, channel, date and description.
  async function tiktokPage(url, id) {
    const { res, html } = await get(url.replace(/\?.*$/, ''));
    if (!res.ok) throw res.status === 404 ? new RowError('TikTok did not find this post; it may have been removed or the account is private') : pageError(res.status, 'TikTok page');
    let s;
    try { s = JSON.parse(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1] || 'null')?.__DEFAULT_SCOPE__?.['webapp.video-detail']; } catch { s = null; }
    const it = s?.itemInfo?.itemStruct;
    if (!s) throw new RowError('TikTok did not show this post (the page could not be read; try again later)');
    if (s.statusCode !== 0 || !it?.id) throw new RowError('TikTok did not find this post; it may have been removed or the account is private');
    const st = it.stats || {}, a = it.author || {};
    return { author: clean(a.nickname || a.uniqueId, 120), handle: a.uniqueId ? `@${a.uniqueId}` : null, authorUrl: a.uniqueId ? `https://www.tiktok.com/@${a.uniqueId}` : null, avatar: a.avatarThumb,
      text: clean(it.desc), url: a.uniqueId ? `https://www.tiktok.com/@${a.uniqueId}/video/${id}` : url, publishedAt: iso(it.createTime) || tiktokTime(id), image: it.video?.cover,
      likes: st.diggCount, comments: st.commentCount, shares: st.shareCount, views: st.playCount, followers: it.authorStats?.followerCount, type: 'video' };
  }
  async function youtubePage(id) {
    const { res, html } = await get(`https://www.youtube.com/watch?v=${id}`);
    if (!res.ok) throw pageError(res.status, 'YouTube page');
    const meta = (re) => re.exec(html)?.[1];
    const title = meta(/<meta property="og:title" content="([^"]*)"/), when = meta(/<meta itemprop="(?:datePublished|uploadDate)" content="([^"]*)"/);
    if (!title || !when) throw new RowError('YouTube did not find this video; it may have been removed or made private');
    let desc = '';
    try { desc = JSON.parse(`"${meta(/"shortDescription":"((?:[^"\\]|\\.)*)"/) || ''}"`); } catch { desc = meta(/<meta name="description" content="([^"]*)"/) || ''; }
    return { author: clean(meta(/<link itemprop="name" content="([^"]*)"/), 120), authorUrl: meta(/<link itemprop="url" href="(https:\/\/www\.youtube\.com\/(?:@|channel\/)[^"]+)"/), title: clean(title, 300), text: clean(desc),
      url: `https://www.youtube.com/watch?v=${id}`, publishedAt: iso(when), image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, video: { kind: 'youtube', id }, views: meta(/"viewCount":"(\d+)"/), type: 'video' };
  }

  // News, forum, blog and other web pages: the article's own metadata (Open Graph, JSON-LD) and its paragraphs.
  async function readWeb(url) {
    const { res, html, url: final } = await get(url);
    if (!res.ok) throw pageError(res.status);
    const metas = new Map();
    for (const t of html.matchAll(/<meta\b[^>]*>/gi)) {
      const k = /\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(t[0])?.[1]?.toLowerCase(), v = /\bcontent\s*=\s*("([^"]*)"|'([^']*)')/i.exec(t[0]);
      if (k && v && !metas.has(k)) metas.set(k, v[2] ?? v[3]);
    }
    let ld = null;
    for (const s of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const walk = (o) => { if (!o || typeof o !== 'object' || ld) return; if (Array.isArray(o)) return o.forEach(walk); const t = [].concat(o['@type'] || []).join(' '); if (/Article|Posting|NewsArticle|Report/i.test(t) && (o.headline || o.articleBody)) ld = o; else if (o['@graph']) walk(o['@graph']); };
        walk(JSON.parse(s[1].trim()));
      } catch { /* a broken block is skipped */ }
    }
    const meta = (...ks) => ks.map((k) => metas.get(k)).find((x) => x);
    const title = clean(ld?.headline || meta('og:title', 'twitter:title') || /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1], 300);
    const area = /<article\b[\s\S]*?<\/article>/i.exec(html)?.[0] || html;
    const paras = [...area.replace(/<(script|style|noscript|figure|aside|nav|footer|header)\b[\s\S]*?<\/\1>/gi, '').matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((p) => clean(p[1], 4000)).filter((p) => p.length >= 40);
    const text = clean(typeof ld?.articleBody === 'string' ? ld.articleBody : '') || paras.join('\n\n').slice(0, 20000) || clean(meta('og:description', 'description', 'twitter:description'), 2000);
    if (!title && !text) throw new RowError('No article content was found on this page');
    const author = [].concat(ld?.author || []).map((a) => (typeof a === 'string' ? a : a?.name)).find(Boolean);
    const site = clean(meta('og:site_name') || ld?.publisher?.name || '', 120) || new URL(final).hostname.replace(/^www\./, '');
    const image = [].concat(ld?.image || []).map((i) => (typeof i === 'string' ? i : i?.url)).find((x) => https(x)) || meta('og:image', 'twitter:image');
    const when = iso(ld?.datePublished || meta('article:published_time', 'og:published_time', 'datepublished', 'pubdate', 'publishdate', 'date', 'dc.date', 'parsely-pub-date', 'sailthru.date') || /<time[^>]*datetime=["']([^"']+)/i.exec(html)?.[1]);
    return { author: site, handle: clean(author || '', 120) || null, title, text, url: canonicalUrl(meta('og:url')) && new URL(meta('og:url')).hostname === new URL(final).hostname ? canonicalUrl(meta('og:url')) : canonicalUrl(final), publishedAt: when, image: https(image) ? new URL(image, final).toString() : null, type: 'article' };
  }

  // ---- rows → posts
  // A row: { n, url?, channel?, title?, text?, author?, date?, sentiment? }; `ctx` carries the campaign and the web channel.
  // The sync removes posts older than its keep window at the end of every run, so an older post would vanish.
  const tooOld = (publishedAt) => {
    const t = Date.parse(publishedAt);
    if (!(t < now() - keepDays * 86400e3)) return;
    const d = new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: config?.tz || 'Asia/Jakarta' });
    throw new RowError(`This post is from ${d}, older than the ${keepDays} days of data this workspace keeps, so it would be removed at the next sync`);
  };

  async function addRow(row, ctx, seen) {
    const here = channels();
    let ch = row.channel ? channelByName(row.channel) : null;
    if (row.channel && !ch) throw new RowError(`"${String(row.channel).slice(0, 40)}" is not a channel name (use one of: ${[...here].map((c) => CHANNELS[c]).join(', ')})`);
    const url = row.url ? canonicalUrl(row.url) : null;
    if (row.url && !url) throw new RowError('This is not a valid link (it should start with http:// or https://)');
    if (!ch) ch = url ? channelOfUrl(url, ctx.web) : null;
    if (!ch) throw new RowError('The row has no link and no channel');
    if (!here.has(ch)) throw notHere(ch);
    if (url && SOCIAL.has(channelOfUrl(url, 0)) && channelOfUrl(url, 0) !== ch) throw new RowError(`The link is a ${CHANNELS[channelOfUrl(url, 0)]} link, not ${CHANNELS[ch]}`);
    const key = url || `${ch}|${row.author || ''}|${row.date || ''}|${String(row.text || '').slice(0, 500)}`;
    if (seen.has(key)) return { status: 'duplicate', message: 'Same post as an earlier row in this upload' };
    seen.add(key);
    const held = url && urlIndex().get(url);
    if (held) return { status: 'held', id: held, message: 'Already in your data' };
    let f, notes = [];
    if (row.text) {
      // Written in the row: stored as it is. Printed media, TV and radio come this way.
      f = { title: clean(row.title, 300) || null, text: clean(row.text), author: clean(row.author, 120) || (url ? new URL(url).hostname.replace(/^www\./, '') : null), url, publishedAt: iso(row.date), sentiment: String(row.sentiment || '').toLowerCase(), reach: row.reach, engagement: row.engagement };
      if (row.date && !f.publishedAt) throw new RowError(`The date "${String(row.date).slice(0, 40)}" is not understood (use 2026-12-18 or 2026-12-18 09:30)`);
    } else {
      if (!url) throw new RowError('The row has no link and no text');
      if (!readers[ch] && !(ch === 3 || ch === 4 || ch === 5 || ch === 8 || ch === 9 || ch === 10)) throw new RowError(`${CHANNELS[ch]} links cannot be read`);
      f = readers[ch] ? await readers[ch](url, ctx) : await readWeb(url);
      if (f.whole) {
        const m = { ...f.whole, campaignIds: ctx.campaignIds, uploaded: ctx.stamp };
        tooOld(m.publishedAt);
        if (store.getMention(m.id)) return { status: 'held', id: m.id, message: 'Already in your data' };
        store.upsertMention(m);
        return { status: 'added', id: m.id, mention: m };
      }
      if (!f.text && !f.title) throw new RowError(`${CHANNELS[ch]} returned this post without any text`);
      if (row.title) f.title = clean(row.title, 300);
      if (row.date) f.publishedAt = iso(row.date) || f.publishedAt;
      if (row.sentiment) f.sentiment = String(row.sentiment).toLowerCase();
    }
    if (!f.publishedAt) { f.publishedAt = new Date(now()).toISOString(); notes.push('no publish date was found, so it is dated now'); }
    tooOld(f.publishedAt);
    const m = { id: idFor(url || key), ...base(ch, f), campaignIds: ctx.campaignIds, uploaded: ctx.stamp };
    if (store.getMention(m.id)) return { status: 'held', id: m.id, message: 'Already in your data' };
    store.upsertMention(m);
    urlIndex().set(url || m.id, m.id);
    return { status: 'added', id: m.id, mention: m, message: notes.join('; ') || null };
  }
  const channelByName = (v) => {
    const s = String(v).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (/^\d+$/.test(s) && CHANNELS[s]) return Number(s);
    const alias = { x: 1, twitter: 1, xtwitter: 1, fb: 2, ig: 6, yt: 7, news: 3, online: 3, onlinenews: 3, blog: 5, print: 8, printed: 8, newspaper: 8, tv: 10, television: 10 };
    if (alias[s]) return alias[s];
    const hit = Object.entries(CHANNELS).find(([, n]) => n.toLowerCase().replace(/[^a-z0-9]/g, '') === s);
    return hit ? Number(hit[0]) : null;
  };
  // Links already held, so the same post is not added twice (built on first use, kept up to date by uploads).
  let urls = null;
  function urlIndex() {
    if (!urls) { urls = new Map(); for (const m of store.mentionsSince(0)) { const u = m.url && canonicalUrl(m.url); if (u && !urls.has(u)) urls.set(u, m.id); } }
    return urls;
  }

  // ---- the queue
  const jobs = load();
  let running = null;
  function load() { try { const j = JSON.parse(store.kvGet('uploadJobs') || '[]'); for (const x of j) if (x.status === 'queued' || x.status === 'running') { x.status = 'stopped'; x.note = 'The app was restarted before this upload finished'; } return j; } catch { return []; } }
  const save = () => store.kvSet('uploadJobs', JSON.stringify(jobs.slice(0, KEEP_JOBS)));
  const summary = (j) => { const c = { added: 0, held: 0, duplicate: 0, error: 0, erased: 0, waiting: 0 }; for (const r of j.rows) c[r.status in c ? r.status : 'waiting']++; return c; };
  const view = (j, rows = false) => ({ id: j.id, kind: j.kind, name: j.name, by: j.by, createdAt: j.createdAt, finishedAt: j.finishedAt || null, status: j.status, note: j.note || null, campaignIds: j.campaignIds, total: j.rows.length, counts: summary(j), erasedAt: j.erasedAt || null,
    ...(rows ? { rows: j.rows.map((r) => ({ n: r.n, url: r.url || null, label: r.label, status: r.status, message: r.message || null, id: r.id || null })) } : {}) });

  async function work() {
    // The oldest upload waiting goes first (the list is newest first).
    for (let j = jobs.findLast((x) => x.status === 'queued'); j; j = jobs.findLast((x) => x.status === 'queued')) {
      j.status = 'running'; save();
      const ctx = { campaignIds: j.campaignIds, web: j.web, stamp: { job: j.id, at: new Date(now()).toISOString(), by: j.by || null } }, seen = new Set(), added = [];
      const pending = j.rows.filter((r) => r.status === 'waiting');
      // Lemon8 asks for a pause between pages, so its rows go one at a time; the rest three at a time.
      const next = async () => {
        for (let r = pending.shift(); r; r = pending.shift()) {
          if (j.status === 'cancelled') { r.status = 'error'; r.message = 'Cancelled before it was read'; continue; }
          try { const out = await addRow(r.src, ctx, seen); Object.assign(r, { status: out.status, id: out.id || null, message: out.message || null }); if (out.mention) added.push(out.mention); }
          catch (e) { r.status = 'error'; r.message = e instanceof RowError ? e.message : 'Could not be read (unexpected error)'; if (!(e instanceof RowError)) log?.warn?.('upload row failed:', e.message); }
          save();
        }
      };
      await Promise.all(Array.from({ length: j.rows.some((r) => /lemon8/.test(r.url || '')) ? 1 : PARALLEL }, next));
      if (j.status !== 'cancelled') j.status = 'done';
      j.finishedAt = new Date(now()).toISOString(); save();
      if (added.length) { try { await onNew(added); } catch (e) { log?.warn?.('after upload:', e.message); } }
    }
    running = null;
  }
  const kick = () => { if (!running) running = work(); return running; };

  // Rows from a link list or a table. Throws RowError with a message for problems with the upload as a whole.
  function rowsFromTable(table) {
    if (!table.some((r) => r.some((x) => String(x).trim() !== ''))) throw new RowError('The file is empty');
    const head = table[0].map((h) => String(h).trim().toLowerCase().replace(/[^a-z_ ]/g, '').replace(/\s+/g, '_'));
    const col = (...names) => head.findIndex((h) => names.includes(h));
    const c = { url: col('url', 'link', 'links', 'post_url', 'address'), channel: col('channel', 'source', 'media_type'), title: col('title', 'headline'), text: col('text', 'content', 'body', 'message', 'caption'),
      author: col('author', 'account', 'media', 'publisher', 'name'), date: col('date', 'published_at', 'publishedat', 'published', 'time', 'datetime'), sentiment: col('sentiment'), reach: col('reach'), engagement: col('engagement') };
    let body = table.slice(1), cols = c, first = 2;
    const filled = (r) => r.some((x) => String(x ?? '').trim() !== '');
    // A file of bare links with no header row is read as links.
    if (c.url < 0 && c.text < 0) {
      if (table.filter(filled).every((r) => /^https?:\/\//i.test(String(r[0]).trim()))) { body = table; cols = { url: 0 }; first = 1; }
      else throw new RowError('The file needs a "url" column (links to read) or a "text" column (posts written out). Download the template to see the columns.');
    }
    // `n` is the row number as the file shows it; empty rows are skipped but keep their place.
    const out = body.map((r, i) => (filled(r) ? { r, n: i + first } : null)).filter(Boolean);
    if (out.length > MAX_ROWS) throw new RowError(`This file has ${out.length.toLocaleString('en')} rows; the limit is ${MAX_ROWS} per upload. Split it into smaller files.`);
    if (!out.length) throw new RowError('The file has a header row but no rows under it');
    return out.map(({ r, n }) => { const o = { n }; for (const [k, ix] of Object.entries(cols)) if (ix >= 0 && String(r[ix] ?? '').trim()) o[k] = String(r[ix]).trim(); return o; });
  }
  function rowsFromLinks(text) {
    const lines = String(text || '').split(/[\r\n]+/).map((x) => x.trim()).filter(Boolean);
    if (!lines.length) throw new RowError('Paste at least one link');
    if (lines.length > MAX_ROWS) throw new RowError(`That is ${lines.length.toLocaleString('en')} links; the limit is ${MAX_ROWS} per upload`);
    return lines.map((l, i) => ({ n: i + 1, url: l }));
  }

  return {
    // Instagram and Facebook can only be read with their keys; TikTok and YouTube fall back to their public pages.
    channels: () => [...channels()].sort((a, b) => a - b).map((id) => { const needs = { 6: 'TIKHUB_API_KEY', 2: 'APIFY_API_KEY' }[id] || null, paid = id === 11 ? Boolean(secrets.TIKHUB_API_KEY) : Boolean(COST[id]);
      return { id, name: CHANNELS[id], readsLinks: Boolean(readers[id]) || [3, 4, 5, 8, 9, 10].includes(id), costUsd: paid && (!needs || secrets[needs]) ? COST[id] : 0, needs, ready: !needs || Boolean(secrets[needs]) }; }),
    list: () => jobs.map((j) => view(j)),
    get: (id) => { const j = jobs.find((x) => x.id === id); return j ? view(j, true) : null; },
    rowsFromTable, rowsFromLinks,
    // Queue an upload. `rows` come from rowsFromTable / rowsFromLinks; `web` is the channel for plain web links.
    async enqueue({ kind, name, rows, campaignIds, web = 3, by = null }) {
      const known = new Set((await campaigns()).map((c) => c.id));
      const ids = [...new Set((campaignIds || []).map(Number))].filter((id) => known.has(id));
      if (!ids.length) throw new RowError('Choose the campaign the posts belong to');
      if (![3, 4, 5, 8, 9, 10].includes(Number(web))) throw new RowError('Web links can be added as Online Media, Forum, Blogs, Printed Media, TV or Radio');
      const j = { id: crypto.randomUUID().slice(0, 12), kind, name: String(name || (kind === 'links' ? 'Pasted links' : 'File')).slice(0, 120), by, web: Number(web), campaignIds: ids, createdAt: new Date(now()).toISOString(), status: 'queued',
        rows: rows.map((src) => ({ n: src.n, url: src.url || null, label: (src.url || src.title || src.text || '').slice(0, 140), status: 'waiting', src })) };
      jobs.unshift(j);
      while (jobs.length > KEEP_JOBS) { const i = jobs.findLastIndex((x) => x.status !== 'queued' && x.status !== 'running'); if (i < 0) break; jobs.splice(i, 1); }
      save(); kick();
      return view(j, true);
    },
    // A queued upload stops at once; a running one after the rows being read now (the rest are marked cancelled).
    cancel(id) {
      const j = jobs.find((x) => x.id === id);
      if (j?.status === 'queued') { j.status = 'cancelled'; j.finishedAt = new Date(now()).toISOString(); for (const r of j.rows) if (r.status === 'waiting') Object.assign(r, { status: 'error', message: 'Cancelled before it was read' }); save(); }
      else if (j?.status === 'running') { j.status = 'cancelled'; save(); }
      return j ? view(j) : null;
    },
    // Erase: the posts this upload added leave the data (posts that were already held are not touched).
    erase(id) {
      const j = jobs.find((x) => x.id === id);
      if (!j) return null;
      if (j.status === 'queued' || j.status === 'running') throw new RowError('Cancel the upload and wait for it to stop before erasing it');
      const ids = j.rows.filter((r) => r.status === 'added' && r.id).map((r) => r.id);
      const removed = store.removeMentions(ids);
      if (urls) for (const [u, mid] of urls) if (ids.includes(mid)) urls.delete(u);
      chanAt = 0;
      for (const r of j.rows) if (r.status === 'added') { r.status = 'erased'; }
      j.erasedAt = new Date(now()).toISOString(); save();
      return { removed, upload: view(j) };
    },
    done: () => running || Promise.resolve(),
  };
}
