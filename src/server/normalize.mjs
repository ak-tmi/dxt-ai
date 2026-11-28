// Turn a raw DXT360 item into the lean mention shape the UI uses.
// Field names follow the DXT360 API as mapped in OrbitalHQ (server/dxt360.ts).
import crypto from 'node:crypto';

export const CHANNELS = {
  1: 'X (Twitter)', 2: 'Facebook', 3: 'Online Media', 4: 'Forum', 5: 'Blogs', 6: 'Instagram',
  7: 'YouTube', 8: 'Printed Media', 9: 'Radio', 10: 'TV', 11: 'TikTok',
  12: 'Lemon8', // not from the DXT360 API: read by this app's own Lemon8 reader (lemon8.mjs)
};
export const CHANNEL_ORDER = [1, 2, 6, 11, 12, 7, 3, 5, 4, 8, 10, 9];
// Bump when the mapping changes: the sync then re-reads the stored period so old mentions pick it up.
export const NORM_VERSION = '4';

// A picture for the author. X and Instagram send one (author_avatar_s), YouTube sends channel_avatar_s.
// Facebook sends none, so the page picture is looked up by page name; news, forums, blogs, print, TV and
// radio have no author picture, so the publisher's site icon stands in. Both go through /api/avatar.
// Post media for the detail panel: up to 4 images, and a playable video where the source allows one.
// Only https URLs and strictly validated ids are kept; players load in the browser only when the user presses play.
const toHttps = (v) => (typeof v === 'string' && /^https?:\/\/[^\s]+$/i.test(v) ? v.replace(/^http:/i, 'https:') : null);
export function mediaFor(item, channelId, url) {
  const https = (v) => typeof v === 'string' && /^https:\/\//i.test(v);
  // Some sites give http:// image links, which a secure page blocks; most also serve them over https.
  const images = [...new Set([item.image_url_std_res_s, item.picture_url_s, item.image_url_s, item.picture_s, item.image_url_low_res_s, item.image_url_thumbnail_s].map(toHttps).filter(Boolean))].slice(0, 4);
  const u = String(url || item.link_s || item.permalink_s || '');
  let video = null;
  if (channelId === 7) {
    const id = [item.video_id_s, (/[?&]v=([\w-]{11})/.exec(u) || /youtu\.be\/([\w-]{11})/.exec(u) || /\/shorts\/([\w-]{11})/.exec(u) || [])[1]].find((x) => /^[\w-]{11}$/.test(x || ''));
    if (id) video = { kind: 'youtube', id, poster: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
  } else if (channelId === 1 && https(item.video_url_s) && /^https:\/\/video\.twimg\.com\//.test(item.video_url_s)) {
    video = { kind: 'file', src: item.video_url_s, poster: images[0] || null };
  } else if (channelId === 11) {
    const id = (/tiktok\.com\/@[\w.-]+\/video\/(\d{8,25})/.exec(u) || [])[1];
    if (id) video = { kind: 'tiktok', id, poster: images[0] || null };
  } else if (channelId === 6) {
    const m = /instagram\.com\/(p|reel|tv)\/([\w-]{5,40})/.exec(u);
    if (m && (m[1] !== 'p' || /video/i.test(String(item.media_type_s || '')))) video = { kind: 'instagram', type: m[1], code: m[2], poster: images[0] || null };
  } else if (channelId === 2 && /^https:\/\/(www\.|m\.)?facebook\.com\//.test(u) && (/\/(reel|videos|watch)\b/.test(u) || /video/i.test(`${item.post_type_s || ''} ${item.status_type_s || ''}`))) {
    video = { kind: 'facebook', href: u.replace(/^https:\/\/m\./, 'https://www.'), reel: /\/reel\//.test(u), poster: images[0] || null };
  }
  return images.length || video ? { images, video } : null;
}

const FB_SKIP = new Set(['profile.php', 'people', 'pages', 'groups', 'watch', 'reel', 'story.php', 'permalink.php', 'photo.php', 'share']);
export function avatarFor(item, channelId, url) {
  const direct = [item.author_avatar_s, item.author_image_s, item.channel_avatar_s, item.profile_image_url_s]
    .find((v) => typeof v === 'string' && /^https:\/\//i.test(v));
  if (direct) return direct;
  if (channelId === 2) {
    const id = String(item.author_id_s || '').split('_')[0];
    if (/^\d{5,20}$/.test(id)) return `/api/avatar?fb=${id}`;
    const m = /^https?:\/\/(?:www\.|m\.)?facebook\.com\/([A-Za-z0-9.\-]{2,80})\/?/.exec(item.author_link_s || '');
    if (m && !FB_SKIP.has(m[1].toLowerCase())) return `/api/avatar?fb=${encodeURIComponent(m[1])}`;
    return null;
  }
  if ([3, 4, 5, 8, 9, 10].includes(channelId) && url) {
    try { const h = new URL(url).hostname.replace(/^www\./, '').toLowerCase(); if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) return `/api/avatar?site=${h}`; } catch { /* no icon */ }
  }
  return null;
}

function channelFrom(item) {
  let id = Number(item.channel_id_i) || 0;
  const url = item.permalink_s || item.link_s || item.url || '';
  if (id !== 2 && /tiktok\.com/.test(url)) id = 11;
  else if (id !== 2 && /instagram\.com/.test(url)) id = 6;
  else if (!id && /(twitter|x)\.com\//.test(url)) id = 1;
  else if (!id && /youtu(\.be|be\.com)/.test(url)) id = 7;
  return CHANNELS[id] ? id : 3;
}

// DXT360 sends sentiment_value_i. Assumed: below 0 negative, 0 neutral, above 0 positive.
// `npm run setup` prints the values it sees so this can be checked against real data.
export function sentimentOf(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return n < 0 ? 'negative' : n > 0 ? 'positive' : 'neutral';
}

const num = (...vals) => { for (const v of vals) { const n = Number(v); if (Number.isFinite(n) && n > 0) return n; } return 0; };
const str = (...vals) => { for (const v of vals) if (typeof v === 'string' && v.trim()) return v.trim(); return null; };

export function normalizeItem(item, campaignId) {
  const channelId = channelFrom(item);
  let text, author, handle = null, title = null, url, followers = 0;
  switch (channelId) {
    case 1:
      text = str(item.content_t, item.summary_t, item.omni_search_t);
      author = str(item.author_name_s); handle = item.author_id_s ? `@${item.author_id_s}` : null;
      url = str(item.link_s); followers = num(item.num_followers_l); break;
    case 2:
      text = str(item.message_t, item.omni_search_t, item.name_t, item.caption_t, item.description_t);
      author = str(item.author_name_s, item.container_object_fullname_s, item.omni_author_t);
      handle = item.author_username_s ? `@${item.author_username_s}` : null;
      url = str(item.permalink_s, item.link_s); followers = num(item.container_object_num_likes_l); break;
    case 6:
      text = str(item.caption_text_t, item.omni_search_t);
      author = str(item.fullname_s, item.username_s); handle = item.username_s ? `@${item.username_s}` : null;
      url = str(item.link_s); followers = num(item.num_reach_l); break;
    case 11:
      text = str(item.message_t, item.extracted_text_t, item.omni_search_t);
      author = str(item.author_name_s, item.username_s); handle = item.username_s ? `@${item.username_s}` : null;
      url = str(item.link_s); followers = num(item.author_follower_count_l); break;
    case 7:
      text = str(item.omni_search_t, item.content_t, item.summary_t); title = str(item.title_t, item.title_s);
      author = str(item.channel_title_s, item.channel_profile_t, item.author_name_s); url = str(item.link_s, item.url); break;
    case 4: case 5:
      text = str(item.content_t, item.omni_search_t, item.summary_t); title = str(item.title_t, item.title_s);
      author = str(item.thread_starter_s, item.author_name_s, item.username_s); url = str(item.link_s, item.url); break;
    default:
      text = str(item.content_t, item.summary_t, item.omni_search_t); title = str(item.title_t, item.title_s);
      author = str(item.media_name_s, item.omni_author_t, item.author_name_s); url = str(item.link_s, item.url);
  }
  if (!text && !title) return null;
  const ts = Number(item.published_ts_l);
  const publishedAt = Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString()
    : (item.created_at_dt && !Number.isNaN(Date.parse(item.created_at_dt)) ? new Date(item.created_at_dt).toISOString() : null);
  const id = String(item.uuid_s || item.id || item.object_id_s
    || crypto.createHash('sha256').update(`${channelId}|${author}|${publishedAt}|${(text || title).slice(0, 200)}`).digest('hex').slice(0, 24));
  const likes = num(item.num_likes_l), comments = num(item.num_comments_l, item.num_replies_l);
  const shares = num(item.num_shares_l, item.num_share_l, item.num_rts_l);
  return {
    id,
    channelId,
    channel: CHANNELS[channelId],
    author: author || 'Unknown',
    handle,
    authorUrl: str(item.author_link_s),
    avatar: avatarFor(item, channelId, url && /^https?:\/\//i.test(url) ? url : null),
    title,
    text: text || '',
    url: url && /^https?:\/\//i.test(url) ? url : null,
    image: toHttps(str(item.image_url_s, item.picture_url_s, item.picture_s, item.image_url_std_res_s)),
    media: mediaFor(item, channelId, url),
    publishedAt,
    lang: str(item.lang_code_s),
    sentiment: sentimentOf(item.sentiment_value_i),
    type: str(item.type_s, item.post_type_s, item.media_type_s),
    // DXT360 lists every campaign a mention matched in campaign_id_ls.
    campaignIds: Array.isArray(item.campaign_id_ls) ? [...new Set(item.campaign_id_ls.map(Number).filter(Number.isFinite))]
      : Number.isFinite(campaignId) ? [campaignId] : [],
    metrics: {
      engagement: num(item.num_eng_l, likes + comments + shares),
      reach: num(item.potential_reach_l, item.num_reach_l, followers),
      followers,
      views: num(item.num_views_l),
      likes, comments, shares,
      adValue: num(item.ad_value_l),
      prValue: num(item.pr_value_l),
      pageViews: num(item.monthly_page_views_l),
    },
    spokespersons: Array.isArray(item.spokesperson_ss) ? item.spokesperson_ss.slice(0, 10) : [],
  };
}

// Merge items fetched per campaign: one mention can match several campaigns.
export function mergeByCampaign(lists) {
  const map = new Map();
  for (const m of lists.flat()) {
    if (!m) continue;
    const prev = map.get(m.id);
    if (prev) prev.campaignIds = [...new Set([...prev.campaignIds, ...m.campaignIds])];
    else map.set(m.id, m);
  }
  return [...map.values()].sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
}
