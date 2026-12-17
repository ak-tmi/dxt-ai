// Live lookup: reads the public figures and comments of one post from the platform, where the platform can be read.
// Each source needs a key of its own, entered with `npm run setup`; without one the app uses what DXT360 holds: its
// latest figures, and the replies and comments it collected itself. Everything read here is untrusted text: only known fields are kept, as text.
//   YouTube             YouTube Data API (free daily quota)               YOUTUBE_API_KEY
//   TikTok, Instagram   TikHub, about $0.002 a page                       TIKHUB_API_KEY
//   Facebook            Apify's comment reader, priced per comment        APIFY_API_KEY
// X has no source here: DXT360 itself collects the replies that match a campaign.
// Field names and paging follow the code OrbitalHQ runs in production for the same endpoints.
export const SOURCES = {
  7: { platform: 'YouTube', key: 'YOUTUBE_API_KEY', max: 100, perCall: 0, calls: 1, perStat: 0 },
  11: { platform: 'TikTok', key: 'TIKHUB_API_KEY', max: 100, perCall: 0.002, calls: 2, perStat: 0.002 },
  6: { platform: 'Instagram', key: 'TIKHUB_API_KEY', max: 60, perCall: 0.002, calls: 4, perStat: 0.002 },
  2: { platform: 'Facebook', key: 'APIFY_API_KEY', max: 50, perComment: 0.0025, calls: 1, perStat: 0.005 },
};
export const estimate = (channelId) => { const s = SOURCES[channelId]; return s ? (s.perComment ? s.perComment * s.max : s.perCall * s.calls) : 0; };

// Only an address or id that is clearly a post on that platform is ever sent out.
export function postRef(m) {
  const u = String(m?.url || '');
  let x;
  if (m.channelId === 7) { x = [m.media?.video?.id, (/[?&]v=([\w-]{11})/.exec(u) || /youtu\.be\/([\w-]{11})/.exec(u) || /\/shorts\/([\w-]{11})/.exec(u) || [])[1]].find((v) => /^[\w-]{11}$/.test(v || '')); return x || null; }
  if (m.channelId === 11) return (/tiktok\.com\/@[\w.-]+\/(?:video|photo)\/(\d{8,25})/.exec(u) || [])[1] || null;
  if (m.channelId === 6) return (/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|tv)\/([\w-]{5,40})/.exec(u) || [])[1] || null;
  if (m.channelId === 2) return /^https:\/\/(www\.|m\.)?facebook\.com\/[^\s]+$/.test(u) ? u : null;
  return null;
}

export class LookupError extends Error {}

const text = (v, max = 4000) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);
const int = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
const when = (v) => { const ms = typeof v === 'number' || /^\d+$/.test(String(v ?? '')) ? Number(v) * (Number(v) > 1e12 ? 1 : 1000) : Date.parse(v); return Number.isFinite(ms) && ms > 0 ? ms : null; };
const at = (h) => { const s = text(h, 120).replace(/^@/, ''); return s ? `@${s}` : null; };

export function createCommentLookup({ secrets, config, fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  async function ask(platform, url, init = {}, { tries = 2, timeoutMs = 45_000 } = {}) {
    for (let i = 1; ; i++) {
      let res, body;
      try { res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }); body = await res.json().catch(() => null); }
      catch (e) { if (i < tries) { await sleep(800 * i); continue; } throw new LookupError(e?.name === 'TimeoutError' ? `${platform} took too long to answer` : `${platform} could not be reached`); }
      if (res.ok) return body;
      if (res.status === 401) throw new LookupError(`The key for ${platform} comments was refused`);
      if (res.status === 402) throw new LookupError(`The account behind ${platform} comments has no credit left`);
      if (res.status === 403) {
        const why = JSON.stringify(body?.error || '');
        if (/commentsDisabled/.test(why)) return { disabled: true };
        throw new LookupError(/quota/i.test(why) ? `The daily limit for ${platform} comments is used up` : `${platform} refused the request`);
      }
      if (res.status === 404) throw new LookupError(`${platform} did not find this post (it may have been removed or made private)`);
      if (i >= tries) throw new LookupError(`${platform} comments are not available right now (${res.status})`);
      await sleep(800 * i);
    }
  }

  const readers = {
    async 7(id, max) {
      const q = new URLSearchParams({ part: 'snippet', videoId: id, maxResults: String(Math.min(100, max)), order: 'relevance', textFormat: 'plainText', key: secrets.YOUTUBE_API_KEY });
      const b = await ask('YouTube', `${config.youtubeApiBaseUrl}/commentThreads?${q}`);
      if (b?.disabled) return { list: [], calls: 1, note: 'Comments are switched off on this video.' };
      return { calls: 1, list: (b?.items || []).map((it) => { const s = it?.snippet?.topLevelComment?.snippet || {}; return { id: it?.id, author: s.authorDisplayName, handle: s.authorDisplayName, text: s.textDisplay, likes: s.likeCount, replies: it?.snippet?.totalReplyCount, publishedAt: when(s.publishedAt) }; }) };
    },
    async 11(id, max) {
      const list = []; let cursor = 0, calls = 0;
      while (list.length < max && calls < SOURCES[11].calls) {
        const b = await ask('TikTok', `${config.socialApiBaseUrl}/api/v1/tiktok/app/v3/fetch_video_comments?${new URLSearchParams({ aweme_id: id, count: '50', cursor: String(cursor) })}`, bearer()); calls++;
        const d = b?.data || {}, page = Array.isArray(d.comments) ? d.comments : [];
        for (const c of page) list.push({ id: c?.cid, author: c?.user?.nickname || c?.user?.unique_id, handle: c?.user?.unique_id, text: c?.text, likes: c?.digg_count, replies: c?.reply_comment_total, publishedAt: when(c?.create_time) });
        cursor = Number(d.cursor);
        if (!page.length || !(d.has_more === 1 || d.has_more === true) || !(cursor > 0)) break;
      }
      return { list, calls };
    },
    async 6(code, max) {
      const list = []; let token = '', calls = 0;
      while (list.length < max && calls < SOURCES[6].calls) {
        const q = new URLSearchParams({ code_or_url: code, sort_by: 'recent' }); if (token) q.set('pagination_token', token);
        const b = await ask('Instagram', `${config.socialApiBaseUrl}/api/v1/instagram/v2/fetch_post_comments?${q}`, bearer()); calls++;
        const d1 = b?.data || {}, d2 = d1.data || d1, page = Array.isArray(d2.items) ? d2.items : Array.isArray(d2.comments) ? d2.comments : [];
        for (const c of page) list.push({ id: c?.id ?? c?.pk, author: c?.user?.full_name || c?.user?.username, handle: c?.user?.username, text: c?.text, likes: c?.comment_like_count ?? c?.like_count, replies: c?.child_comment_count, publishedAt: when(c?.created_at_utc ?? c?.created_at) });
        token = String(d1.pagination_token || '');
        if (!page.length || !token) break;
      }
      return { list, calls };
    },
    async 2(url, max) {
      // The key goes in a header, not in the address, so it cannot end up in a log of addresses.
      const b = await ask('Facebook', `${config.facebookCommentsUrl}?timeout=150`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secrets.APIFY_API_KEY}` },
        body: JSON.stringify({ startUrls: [{ url }], resultsLimit: max, includeNestedComments: false, viewOption: 'RANKED_UNFILTERED' }) }, { tries: 1, timeoutMs: 170_000 });
      const rows = (Array.isArray(b) ? b : []).filter((c) => c && !c.error);
      return { calls: 1, list: rows.map((c) => ({ id: c.commentId || c.id, author: c.profileName, handle: null, text: c.text ?? c.message, likes: c.likesCount, replies: 0, publishedAt: when(c.date) })) };
    },
  };
  // Likes, comments, shares and views of one post now. A figure the platform does not give is left out, not zeroed.
  const statReaders = {
    async 7(id) {
      const b = await ask('YouTube', `${config.youtubeApiBaseUrl}/videos?${new URLSearchParams({ part: 'statistics', id, key: secrets.YOUTUBE_API_KEY })}`);
      const s = b?.items?.[0]?.statistics;
      return s && { likes: s.likeCount, comments: s.commentCount, views: s.viewCount };
    },
    async 11(id) {
      const b = await ask('TikTok', `${config.socialApiBaseUrl}/api/v1/tiktok/web/fetch_post_detail?${new URLSearchParams({ itemId: id })}`, bearer());
      const d = b?.data || {}, it = d.itemInfo?.itemStruct || d.aweme_detail || {}, s = it.stats || it.statsV2 || it.statistics;
      return s && { likes: s.diggCount ?? s.digg_count, comments: s.commentCount ?? s.comment_count, shares: s.shareCount ?? s.share_count, views: s.playCount ?? s.play_count };
    },
    async 6(code) {
      const b = await ask('Instagram', `${config.socialApiBaseUrl}/api/v1/instagram/v2/fetch_post_info?${new URLSearchParams({ code_or_url: code })}`, bearer());
      const d = b?.data?.data || b?.data || {}, s = d.metrics;
      return s && { likes: s.like_count, comments: s.comment_count, views: s.play_count ?? s.view_count ?? s.ig_play_count };
    },
    async 2(url) {
      const b = await ask('Facebook', `${config.facebookPostsUrl}?timeout=150`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secrets.APIFY_API_KEY}` }, body: JSON.stringify({ startUrls: [{ url }], resultsLimit: 1 }) }, { tries: 1, timeoutMs: 170_000 });
      const p = (Array.isArray(b) ? b : []).find((x) => x && !x.error);
      return p && { likes: p.likes ?? p.likers?.count ?? p.topReactionsCount, comments: p.comments ?? p.total_comment_count, shares: p.shares ?? p.share_count_reduced, views: p.viewsCount };
    },
  };
  const bearer = () => ({ headers: { Authorization: `Bearer ${secrets.TIKHUB_API_KEY}` } });

  return {
    // Can this post's comments be read live? `ready` needs both a post the platform can be asked about and its key.
    support(m) { const s = SOURCES[m.channelId]; return { platform: s?.platform || null, supported: Boolean(s && postRef(m)), ready: Boolean(s && secrets[s.key] && postRef(m)) }; },
    platforms: () => Object.values(SOURCES).map((s) => ({ platform: s.platform, ready: Boolean(secrets[s.key]), maxPerPost: s.max, maxCostUsd: s.perComment ? s.perComment * s.max : s.perCall * s.calls })),
    statCost: (m) => SOURCES[m.channelId]?.perStat ?? 0,
    // The figures now, or null when the platform gave none. Only whole numbers of 0 or more are believed.
    async stats(m) {
      const got = await statReaders[m.channelId](postRef(m)), out = {};
      for (const [k, v] of Object.entries(got || {})) { const n = Number(v); if (v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 0) out[k] = Math.floor(n); }
      return Object.values(out).some((n) => n > 0) ? out : null;
    },
    async fetch(m) {
      const s = SOURCES[m.channelId], out = await readers[m.channelId](postRef(m), s.max);
      const seen = new Set(), list = [];
      for (const c of out.list) {
        const id = text(c.id, 120), body = text(c.text);
        if (!id || !body || seen.has(id) || list.length >= s.max) continue;
        seen.add(id);
        list.push({ id, author: text(c.author, 120) || null, handle: at(c.handle), text: body, likes: int(c.likes), replies: int(c.replies), publishedAt: c.publishedAt });
      }
      return { list, note: out.note || null, costUsd: s.perComment ? s.perComment * out.list.length : s.perCall * out.calls };
    },
  };
}
