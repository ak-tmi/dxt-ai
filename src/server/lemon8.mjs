// Lemon8 source. Lemon8 has no public API, so this reads its public web pages:
//   /topic/<keyword>      the hashtag page for a keyword (leans recent)
//   /discover/<keyword>   posts the site relates to a keyword (leans evergreen)
//   /@user/<post id>      one post: full text, publish time, counts, pictures
// It is a polite reader, not a crawler: at most 12 list pages and 15 post pages per run, six seconds between
// requests, a 45-minute cool-down after any refusal, an honest User-Agent, and it stops for the run the moment the site refuses a request or shows
// something that is not a normal page (it never tries to get round a block). robots.txt allowed all paths when
// this was written (27 Nov 2026). Posts older than the app keeps mentions for are skipped.
// Page content is untrusted: only known fields are read, text is stripped of markup, links must be https.
import { CHANNELS } from './normalize.mjs';

export const LEMON8 = 12;
const UA = 'DXT360-Orbital/0.1 (media monitoring; reads public pages)';
// Lemon8 answers "slow down" (HTTP 429) after a few dozen quick requests, so a run is small and slow, and a refusal
// is followed by a cool-down during which nothing is asked.
const MAX_HTML = 6 * 1024 * 1024, MAX_LIST_PAGES_PER_RUN = 12, MAX_POSTS_PER_RUN = 15, PAUSE_MS = 6000, COOL_DOWN_MS = 45 * 60_000, KEEP_DAYS = 95;
const https = (u) => (typeof u === 'string' && /^https:\/\/[\w.-]+\//.test(u) ? u : null);
const int = (x) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };

// The page's data: the site renders it into the page as URL-encoded JSON.
export function pageData(html) {
  const s = String(html || '');
  let best = '';
  for (const m of s.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) if (m[1].length > best.length && m[1].includes('loaderData')) best = m[1];
  if (!best) return null;
  try {
    const raw = decodeURIComponent(best.trim());
    const d = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    const ld = d?.state?.loaderData;
    if (!ld || typeof ld !== 'object') return null;
    const key = Object.keys(ld).find((k) => k !== 'root');
    return key && ld[key] && typeof ld[key] === 'object' ? ld[key] : null;
  } catch { return null; }
}
// Post ids are time-ordered: the top 32 bits are the publish time in seconds.
export const postTime = (id) => { try { return Number(BigInt(id) >> 32n); } catch { return 0; } };

// Posts listed on a hashtag or keyword page.
export function listPosts(data) {
  const out = new Map();
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 6) return;
    if (Array.isArray(o)) { for (const x of o) walk(x, depth + 1); return; }
    if (typeof o.groupId === 'string' && /^\d{15,22}$/.test(o.groupId) && typeof o.author?.linkName === 'string' && /^[\w.-]{1,60}$/.test(o.author.linkName)) out.set(o.groupId, { id: o.groupId, linkName: o.author.linkName });
    for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v, depth + 1);
  };
  walk(data, 0);
  return [...out.values()];
}
export function htmlToText(h) {
  return String(h || '').replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/\s*(p|div|h\d|li)\s*>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d{1,7});/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch { return ''; } }).replace(/&amp;/g, '&')
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
// One post page → a mention in the app's shape.
export function toMention(data, { campaignIds = [], region = '', baseUrl = 'https://www.lemon8-app.com' } = {}) {
  const key = Object.keys(data || {}).find((k) => k.startsWith('$ArticleDetail+'));
  const a = key ? data[key] : null;
  if (!a || !/^\d{15,22}$/.test(String(a.groupId || '')) || !/^[\w.-]{1,60}$/.test(String(a.author?.linkName || ''))) return null;
  const text = htmlToText(a.content) || htmlToText(a.shortContent), title = htmlToText(a.title).slice(0, 300);
  if (!text && !title) return null;
  const ts = int(a.publishTime) || postTime(a.groupId);
  const images = (Array.isArray(a.imageList) ? a.imageList : []).map((i) => https(i?.url)).filter(Boolean).slice(0, 4);
  const likes = int(a.diggCount), comments = int(a.commentCount), saves = int(a.favoriteCount), followers = int(a.author.followerCount);
  return {
    id: `l8-${a.groupId}`, channelId: LEMON8, channel: CHANNELS[LEMON8],
    author: htmlToText(a.author.nickName).slice(0, 120) || a.author.linkName, handle: `@${a.author.linkName}`,
    authorUrl: `${baseUrl}/@${a.author.linkName}`, avatar: https(a.author.avatar),
    title, text: text.slice(0, 20000),
    url: `${baseUrl}/@${a.author.linkName}/${a.groupId}${/^[a-z]{2}$/.test(region) ? `?region=${region}` : ''}`,
    image: images[0] || null, media: { images, video: null },
    publishedAt: ts ? new Date(ts * 1000).toISOString() : null,
    lang: /^[a-z]{2}$/.test(String(a.articleRegion || '')) ? a.articleRegion : null,
    sentiment: null, type: String(a.articleClass || 'post').toLowerCase().slice(0, 20),
    campaignIds: [...new Set(campaignIds)],
    // Saves count as engagement with likes and comments; reach is the author's followers, views are post reads.
    metrics: { engagement: likes + comments + saves, reach: followers, followers, views: int(a.readCount), likes, comments, shares: 0, adValue: 0, prValue: 0, pageViews: 0 },
    spokespersons: [],
  };
}
const matches = (m, kw) => `${m.title} ${m.text}`.toLowerCase().includes(String(kw).toLowerCase());

export function createLemon8({ store, config, log, campaigns = async () => [], classify = null, onNew = null, fetchImpl = globalThis.fetch, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), pauseMs = PAUSE_MS }) {
  let running = null, timer = null, lastReread = 0, last = null, lastError = null, nextAt = 0;
  const base = new URL(config.lemon8BaseUrl);
  const json = (k, d) => { try { const x = JSON.parse(store.kvGet(k) ?? 'null'); return x ?? d; } catch { return d; } };
  const settings = () => ({
    enabled: store.kvGet('lemon8Enabled') === null ? config.lemon8Enabled : store.kvGet('lemon8Enabled') === '1',
    regions: (() => { const r = json('lemon8Regions', null); return Array.isArray(r) && r.length ? r.filter((x) => /^[a-z]{2}$/.test(x)).slice(0, 4) : config.lemon8Regions; })(),
    keywords: json('lemon8Keywords', {}),
  });
  // Keywords per campaign: what was set in Setup, otherwise the campaign's own name.
  async function plan() {
    const s = settings(), list = await campaigns();
    return { s, list: list.map((c) => { const set = Array.isArray(s.keywords[c.id]) ? s.keywords[c.id] : null; return { id: c.id, name: c.name, keywords: (set ?? [c.name]).map((k) => String(k).trim()).filter((k) => k.length >= 2 && k.length <= 60).slice(0, 5), custom: Boolean(set) }; }) };
  }

  class Refused extends Error {}
  async function page(pathname, region) {
    const url = new URL(pathname, base);
    if (region) url.searchParams.set('region', region);
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(25_000) });
    if (new URL(res.url || url).host !== base.host) throw new Refused('Lemon8 sent the request somewhere else');
    if (res.status === 404) return null;
    if (res.status === 403 || res.status === 429 || res.status >= 500) throw new Refused(`Lemon8 refused the request (HTTP ${res.status})`);
    if (!res.ok) return null;
    const chunks = []; let n = 0;
    for await (const c of res.body) { n += c.length; if (n > MAX_HTML) break; chunks.push(c); }
    const data = pageData(Buffer.concat(chunks).toString('utf8'));
    // A normal page always carries its data. Anything else (a check page, a changed site) ends the run.
    if (!data) throw new Refused('Lemon8 returned a page this reader does not understand (the site may have changed or be checking for automated visits)');
    return data;
  }

  // Each run starts where the last one stopped in the list of (campaign, keyword, region, page type), so every
  // campaign gets its turn even though a run only asks for a few pages.
  async function collect() {
    const { s, list } = await plan();
    const r = { at: now(), listPages: 0, seen: 0, tooOld: 0, known: 0, fetched: 0, added: 0, offTopic: 0, requests: 0 };
    const wait = Number(store.kvGet('lemon8BlockedUntil')) || 0;
    if (wait > now()) { lastError = `Lemon8 asked this reader to slow down; it will try again after ${new Date(wait).toISOString().slice(11, 16)} UTC`; last = { ...r, ms: 0 }; return r; }
    const minTs = Math.floor(now() / 1000) - KEEP_DAYS * 86400;
    const jobs = [];
    for (const c of list) for (const kw of c.keywords) for (const region of s.regions) for (const kind of ['topic', 'discover']) jobs.push({ c, kw, region, kind });
    const start = jobs.length ? (Number(store.kvGet('lemon8Cursor')) || 0) % jobs.length : 0;
    const turn = jobs.slice(start).concat(jobs.slice(0, start)).slice(0, MAX_LIST_PAGES_PER_RUN);
    const want = new Map(); // post id → { linkName, region, campaignIds, keywords }
    const fresh = [];
    let stopped = null, asked = 0;
    try {
      for (const { c, kw, region, kind } of turn) {
        // Hashtag addresses are lower case with no spaces ("AION Y" → /topic/aiony); keyword pages take the words as typed.
        const slug = kind === 'topic' ? kw.toLowerCase().replace(/[\s#]+/g, '') : kw.toLowerCase();
        if (r.requests) await sleep(pauseMs);
        const data = await page(`/${kind}/${encodeURIComponent(slug)}`, region); r.requests++; asked++;
        if (!data) continue;
        r.listPages++;
        for (const p of listPosts(data)) { const w = want.get(p.id) || { ...p, region, campaignIds: new Set(), keywords: new Set() }; w.campaignIds.add(c.id); w.keywords.add(kw); want.set(p.id, w); }
      }
      r.seen = want.size;
      for (const w of [...want.values()].sort((a, b) => postTime(b.id) - postTime(a.id))) {
        if (postTime(w.id) < minTs) { r.tooOld++; continue; }
        const have = store.getMention(`l8-${w.id}`);
        if (have) { r.known++; const ids = new Set([...(have.campaignIds || []), ...w.campaignIds]); if (ids.size !== (have.campaignIds || []).length) store.upsertMention({ ...have, campaignIds: [...ids] }, { __src: 'lemon8', id: w.id }); continue; }
        if (r.fetched >= MAX_POSTS_PER_RUN) continue;
        await sleep(pauseMs);
        const data = await page(`/@${w.linkName}/${w.id}`, w.region); r.requests++; r.fetched++;
        const m = data && toMention(data, { campaignIds: [], region: w.region, baseUrl: base.origin });
        if (!m || !m.publishedAt || Date.parse(m.publishedAt) / 1000 < minTs) { r.tooOld += m ? 1 : 0; continue; }
        // Keep the post only for campaigns whose keyword it really contains.
        const ids = list.filter((c) => w.campaignIds.has(c.id) && c.keywords.some((k) => w.keywords.has(k) && matches(m, k))).map((c) => c.id);
        if (!ids.length) { r.offTopic++; continue; }
        fresh.push({ ...m, campaignIds: ids });
      }
    } catch (e) { stopped = e; }
    if (jobs.length) store.kvSet('lemon8Cursor', String((start + asked) % jobs.length));
    // What was read before a refusal is still kept.
    try {
      // Lemon8 gives no sentiment; when AI tagging has budget the same model scores it, otherwise it stays unscored.
      if (fresh.length && classify) { try { const sent = await classify(fresh); fresh.forEach((m, i) => { if (['positive', 'neutral', 'negative'].includes(sent?.[i])) m.sentiment = sent[i]; }); } catch (e) { log?.warn?.('Lemon8 sentiment was not scored:', e.message); } }
      for (const m of fresh) store.upsertMention(m, { __src: 'lemon8', id: m.id });
      r.added = fresh.length;
      if (fresh.length) await onNew?.(fresh);
    } catch (e) { stopped ??= e; }
    if (stopped instanceof Refused) store.kvSet('lemon8BlockedUntil', String(now() + COOL_DOWN_MS));
    lastError = !stopped ? null : stopped instanceof Refused ? `${stopped.message}; this reader waits ${Math.round(COOL_DOWN_MS / 60_000)} minutes before asking again` : `Lemon8 could not be read (${stopped.name === 'TimeoutError' ? 'timed out' : stopped.message})`;
    if (stopped) log?.warn?.('lemon8 run stopped:', lastError);
    r.ms = now() - r.at;
    last = r;
    store.kvSet('lemon8Last', JSON.stringify({ ...r, error: lastError }));
    return r;
  }
  function run() {
    if (running) return running;
    // A run never rejects: it is started from a timer, where a rejection nobody waits for would end the process
    // (as happened when the network dropped while the campaign list was being read).
    running = collect().catch((e) => {
      lastError = `Lemon8 run could not start (${e?.cause?.code || e?.message || 'unknown error'})`;
      log?.warn?.('lemon8 run failed:', lastError);
      return { at: now(), listPages: 0, seen: 0, tooOld: 0, known: 0, fetched: 0, added: 0, offTopic: 0, requests: 0 };
    }).finally(() => { running = null; });
    return running;
  }
  function schedule() {
    clearInterval(timer); timer = null; nextAt = 0;
    if (!settings().enabled) return;
    const every = config.lemon8IntervalMin * 60_000;
    nextAt = now() + every;
    timer = setInterval(() => { nextAt = now() + every; run(); }, every);
    timer.unref?.();
  }

  // One stored post read again from its own page (for an engagement update). Null when the page is gone.
  async function reread(m) {
    const wait = Number(store.kvGet('lemon8BlockedUntil')) || 0;
    if (wait > now()) throw new Error(`Lemon8 asked this reader to slow down; try again after ${new Date(wait).toISOString().slice(11, 16)} UTC`);
    const p = /^https:\/\/[\w.-]+\/(@[\w.-]{1,60}\/\d{15,22})(?:\?region=([a-z]{2}))?$/.exec(m.url || '');
    if (!p) return null;
    await running;
    await sleep(Math.max(0, lastReread + pauseMs - now())); // the same pause between requests as a run
    lastReread = now();
    try {
      const data = await page(`/${p[1]}`, p[2]), fresh = data && toMention(data, { campaignIds: m.campaignIds, region: p[2] || '', baseUrl: base.origin });
      return fresh && fresh.id === m.id ? { ...fresh, sentiment: m.sentiment } : null;
    } catch (e) {
      if (e instanceof Refused) store.kvSet('lemon8BlockedUntil', String(now() + COOL_DOWN_MS));
      throw e;
    }
  }

  return {
    run, schedule, reread,
    done: () => running || Promise.resolve(),
    stop() { clearInterval(timer); timer = null; },
    async status() {
      const { s, list } = await plan();
      const saved = last ? { ...last, error: lastError } : json('lemon8Last', null);
      const wait = Number(store.kvGet('lemon8BlockedUntil')) || 0;
      return { available: true, enabled: s.enabled, coolDownUntil: wait > now() ? new Date(wait).toISOString() : null, perRun: { listPages: MAX_LIST_PAGES_PER_RUN, posts: MAX_POSTS_PER_RUN, pauseSeconds: Math.round(pauseMs / 1000) }, regions: s.regions, campaigns: list, running: Boolean(running), intervalMin: config.lemon8IntervalMin,
        nextRunAt: s.enabled && nextAt ? new Date(nextAt).toISOString() : null, stored: store.countChannel ? store.countChannel(LEMON8) : null,
        // The newest posts held, so they can be seen without opening a 90-day period.
        posts: (store.channelItems ? store.channelItems(LEMON8, 30) : []).map((m) => ({ id: m.id, title: m.title, author: m.author, handle: m.handle, url: m.url, publishedAt: m.publishedAt, lang: m.lang || null, sentiment: m.sentiment, campaignIds: m.campaignIds, engagement: m.metrics?.engagement || 0, views: m.metrics?.views || 0 })),
        last: saved ? { at: new Date(saved.at).toISOString(), listPages: saved.listPages, seen: saved.seen, tooOld: saved.tooOld, known: saved.known, fetched: saved.fetched, added: saved.added, offTopic: saved.offTopic, requests: saved.requests, seconds: Math.round((saved.ms || 0) / 1000), error: saved.error || null } : null };
    },
    set({ enabled, regions, keywords }) {
      if (typeof enabled === 'boolean') store.kvSet('lemon8Enabled', enabled ? '1' : '0');
      if (Array.isArray(regions)) store.kvSet('lemon8Regions', JSON.stringify(regions.map((x) => String(x).toLowerCase()).filter((x) => /^[a-z]{2}$/.test(x)).slice(0, 4)));
      if (keywords && typeof keywords === 'object') {
        const cur = settings().keywords;
        for (const [id, words] of Object.entries(keywords)) {
          if (!/^\d{1,12}$/.test(id)) continue;
          if (words === null) delete cur[id];
          else if (Array.isArray(words)) cur[id] = [...new Set(words.map((w) => String(w ?? '').replace(/[\u0000-\u001f/\\?#]/g, ' ').trim()).filter((w) => w.length >= 2 && w.length <= 60))].slice(0, 5);
        }
        store.kvSet('lemon8Keywords', JSON.stringify(cur));
      }
      schedule();
    },
  };
}
