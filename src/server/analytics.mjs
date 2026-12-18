// Aggregations over a list of normalized mentions. Pure functions: easy to test, no I/O.
import { CHANNELS, CHANNEL_ORDER } from './normalize.mjs';

const SOCIAL = new Set([1, 2, 6, 7, 11, 12]);

// Calendar parts of a timestamp in the app's time zone (default Asia/Jakarta, WIB).
// Formatters are costly to build (each holds ICU data), so keep one per time zone; building one per call
// over tens of thousands of mentions exhausted the heap.
const FMT = new Map();
const fmtFor = (tz) => { let f = FMT.get(tz); if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }); FMT.set(tz, f); } return f; };
// Time-zone offsets are whole quarter-hours, so the calendar parts of a 15-minute slot are worked out once and
// reused; minutes and seconds inside the slot are added arithmetically. Exact, and ~50x faster over 100k mentions.
const SLOT = 900_000, zones = new Map();
// The local date and hour of a moment, for putting posts in days and hours: { date, hour, minute, at }, shared, not
// to be changed. null when the time cannot be read.
export function zonedSlot(iso, tz) {
  const ms = typeof iso === 'number' ? iso : Date.parse(iso); if (!Number.isFinite(ms)) return null;
  let slots = zones.get(tz); if (!slots) zones.set(tz, slots = new Map());
  const at = Math.floor(ms / SLOT); let b = slots.get(at);
  if (!b) {
    const p = Object.fromEntries(fmtFor(tz).formatToParts(new Date(at * SLOT)).map((x) => [x.type, x.value]));
    b = { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), at: at * SLOT };
    if (slots.size > 50_000) slots.clear();
    slots.set(at, b);
  }
  return b;
}
export function zonedParts(iso, tz) {
  const ms = typeof iso === 'number' ? iso : Date.parse(iso), b = zonedSlot(ms, tz);
  if (!b) throw new RangeError('Invalid time value');
  const into = Math.floor((ms - b.at) / 1000), pad = (n) => String(n).padStart(2, '0');
  return { date: b.date, hour: b.hour, time: `${pad(b.hour)}:${pad(b.minute + Math.floor(into / 60))}:${pad(into % 60)}` };
}

// Unix seconds for the start of "today" (or N days back) in the time zone.
function tzOffsetMs(tz, atMs) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(atMs)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(atMs / 1000) * 1000;
}

export const RANGES = { today: 0, '7d': 6, '30d': 29, '60d': 59, '90d': 89 };

export function rangeStart(range, tz, nowMs = Date.now()) {
  const days = RANGES[range];
  if (days === undefined) throw new Error('bad range');
  const { date } = zonedParts(new Date(nowMs).toISOString(), tz);
  const utcMidnight = Date.parse(`${date}T00:00:00Z`) - days * 864e5;
  return Math.floor((utcMidnight - tzOffsetMs(tz, utcMidnight)) / 1000);
}

const tally = (items, key) => {
  const m = new Map();
  for (const it of items) { const k = key(it); if (k !== null && k !== undefined) m.set(k, (m.get(k) || 0) + 1); }
  return m;
};

// The first and the last publish time in a list.
export function timeSpan(items) {
  let earliest = null, latest = null;
  for (const { publishedAt: t } of items) if (t) { if (!earliest || t < earliest) earliest = t; if (!latest || t > latest) latest = t; }
  return { earliest, latest };
}

export function overview(items, { tz, range, campaigns = [] }) {
  const n = items.length;
  const sent = { positive: 0, neutral: 0, negative: 0, unknown: 0 };
  const totals = { engagement: 0, views: 0, socialPosts: 0, socialEngagement: 0, untimed: 0 }; // social: X, Facebook, Instagram, YouTube, TikTok, Lemon8
  for (const it of items) {
    sent[it.sentiment || 'unknown']++;
    totals.engagement += it.metrics.engagement; totals.views += it.metrics.views;
    if (SOCIAL.has(it.channelId)) { totals.socialPosts++; totals.socialEngagement += it.metrics.engagement; }
    if (!it.publishedAt) totals.untimed++;
  }
  const byChannel = tally(items, (i) => i.channelId);
  const channels = CHANNEL_ORDER.filter((id) => byChannel.has(id)).map((id) => ({ id, name: CHANNELS[id], count: byChannel.get(id) }));
  const names = new Map(campaigns.map((c) => [c.id, c.name]));
  const byCampaign = new Map();
  for (const it of items) for (const c of it.campaignIds) byCampaign.set(c, (byCampaign.get(c) || 0) + 1);
  const campaignCounts = [...byCampaign].map(([id, count]) => ({ id, name: names.get(id) || `Campaign ${id}`, count })).sort((a, b) => b.count - a.count);

  // Trend: by hour for today, by day otherwise.
  const hourly = range === 'today';
  const buckets = new Map();
  for (const it of items) {
    if (!it.publishedAt) continue;
    const p = zonedSlot(it.publishedAt, tz);
    const k = hourly ? p.hour : p.date;
    const b = buckets.get(k) || { key: k, total: 0, positive: 0, neutral: 0, negative: 0 };
    b.total++; if (it.sentiment) b[it.sentiment]++;
    buckets.set(k, b);
  }
  let trend = [...buckets.values()].sort((a, b) => (a.key > b.key ? 1 : -1));
  if (hourly && trend.length) {
    const last = Math.max(...trend.map((b) => b.key));
    trend = Array.from({ length: last + 1 }, (_, h) => buckets.get(h) || { key: h, total: 0, positive: 0, neutral: 0, negative: 0 });
  }
  const peak = trend.reduce((a, b) => (b.total > (a?.total ?? -1) ? b : a), null);

  const bySource = new Map();
  for (const it of items) {
    const k = `${it.channelId}:${it.author}`;
    const s = bySource.get(k) || { author: it.author, channel: it.channel, channelId: it.channelId, count: 0, reach: 0, avatar: it.avatar };
    s.count++; s.reach = Math.max(s.reach, it.metrics.reach);
    bySource.set(k, s);
  }
  const sources = [...bySource.values()];

  return {
    total: n,
    authors: sources.length,
    sentiment: sent,
    channels,
    campaigns: campaignCounts,
    trend: { unit: hourly ? 'hour' : 'day', buckets: trend, peak },
    topSources: sources.sort((a, b) => b.count - a.count || b.reach - a.reach).slice(0, 8),
    widestReach: sources.slice().sort((a, b) => b.reach - a.reach)[0] || null,
    totals,
    ...timeSpan(items),
  };
}

// Key Influencers: who drives the conversation. Everything is counted from the loaded mentions.
const REACH_TIERS = [['10M+', 1e7], ['1M–10M', 1e6], ['100k–1M', 1e5], ['10k–100k', 1e4], ['Under 10k', 1], ['No reach figure', 0]];
// `typeOf(channelId, author, handle)` → { type, source } tags each author as person, media or org (optional).
// `lists: false` leaves out the rankings and sends only the counts.
export function influencers(items, { typeOf = null, lists = true } = {}) {
  const by = new Map();
  for (const it of items) {
    const k = `${it.channelId}:${it.author}`;
    const a = by.get(k) || { author: it.author, handle: it.handle, avatar: it.avatar, channelId: it.channelId, channel: it.channel,
      mentions: 0, reach: 0, followers: 0, engagement: 0, positive: 0, neutral: 0, negative: 0, latest: null, campaigns: new Set(), social: SOCIAL.has(it.channelId), sample: it.id,
      ...(typeOf ? (() => { const t = typeOf(it.channelId, it.author, it.handle); return { type: t.type, typeSource: t.source }; })() : {}) };
    a.mentions++; a.reach = Math.max(a.reach, it.metrics.reach); a.followers = Math.max(a.followers, it.metrics.followers);
    a.engagement += it.metrics.engagement; if (it.sentiment) a[it.sentiment]++;
    for (const c of it.campaignIds) a.campaigns.add(c);
    if (!a.latest || (it.publishedAt || '') > a.latest) { a.latest = it.publishedAt; a.sample = it.id; }
    // The post to show for this author: the one with the most engagement, the newest when that ties (news
    // sources carry no engagement, so theirs is the newest). `topNeg` is the same among negative posts.
    const eng = it.metrics.engagement || 0, at = it.publishedAt || '';
    if (!a.top || eng > a.top.eng || (eng === a.top.eng && at > a.top.at)) a.top = { id: it.id, eng, at };
    if (it.sentiment === 'negative' && (!a.topNeg || eng > a.topNeg.eng || (eng === a.topNeg.eng && at > a.topNeg.at))) a.topNeg = { id: it.id, eng, at };
    by.set(k, a);
  }
  const all = [...by.values()].map(({ top, topNeg, ...a }) => ({ ...a, campaigns: [...a.campaigns], topPost: top ? { id: top.id, engagement: top.eng } : null, topNegPost: topNeg ? { id: topNeg.id, engagement: topNeg.eng } : null }));
  const million = all.filter((a) => a.reach >= 1e6);
  const tiers = REACH_TIERS.map(([name, min], i) => {
    const max = i ? REACH_TIERS[i - 1][1] : Infinity;
    const g = all.filter((a) => (min === 0 ? a.reach === 0 : a.reach >= min && a.reach < max));
    return { name, authors: g.length, mentions: g.reduce((x, a) => x + a.mentions, 0) };
  });
  const counts = { totalAuthors: all.length, million: { authors: million.length, mentions: million.reduce((x, a) => x + a.mentions, 0) }, repeatAuthors: all.filter((a) => a.mentions >= 2).length, critics: all.filter((a) => a.negative > 0).length, tiers };
  if (!lists) return counts;
  const byReach = all.slice().sort((a, b) => b.reach - a.reach || b.mentions - a.mentions);
  const byMentions = all.slice().sort((a, b) => b.mentions - a.mentions || b.reach - a.reach);
  const byEng = all.slice().sort((a, b) => b.engagement - a.engagement || b.reach - a.reach);
  // Leaderboard pool: the top 300 by each ranking, so any channel/sort combination can be shown client-side.
  const pool = new Map();
  for (const list of [byReach, byMentions, byEng]) for (const a of list.slice(0, 300)) pool.set(`${a.channelId}:${a.author}`, a);
  return {
    ...counts,
    advocates: all.filter((a) => a.positive > 0).sort((a, b) => b.positive - a.positive || b.reach - a.reach).slice(0, 5),
    criticsTop: all.filter((a) => a.negative > 0).sort((a, b) => b.reach - a.reach || b.negative - a.negative).slice(0, 5),
    repeaters: byMentions.filter((a) => a.mentions >= 2).slice(0, 8),
    social: byEng.filter((a) => a.social && a.engagement > 0).slice(0, 6),
    socialPosts: items.filter((i) => SOCIAL.has(i.channelId)).length,
    mostActive: byMentions[0] || null,
    widestReach: byReach[0] || null,
    topEngaged: byEng.find((a) => a.social) || null,
    pool: [...pool.values()],
  };
}

// Keyword search: comma/space separated terms combined with OR; "quoted phrases" match exactly.
export function matchQuery(q, scope = 'all') {
  const terms = [];
  String(q || '').replace(/"([^"]+)"|([^\s,]+)/g, (_, phrase, word) => { terms.push((phrase || word).toLowerCase()); return ''; });
  if (!terms.length) return () => true;
  return (m) => {
    const author = `${m.author} ${m.handle || ''}`, body = `${m.title || ''} ${m.text}`;
    const hay = (scope === 'authors' ? author : scope === 'mentions' ? body : `${body} ${author}`).toLowerCase();
    return terms.some((t) => hay.includes(t));
  };
}
