// Facts behind a client report deck. Pure functions, no I/O: every figure a slide shows comes from here.
// The AI only proposes themes and issues as search terms; the counting is done here, over every post of the
// period, so the figures can be recounted and always add up.
import { zonedParts, rangeStart } from '../analytics.mjs';

export const SOCIAL = new Set([1, 2, 6, 7, 11, 12]);
const DAY = 86400;

// A report covers full days only, up to yesterday, so a half-finished today never looks like a drop.
export const DECK_DAYS = { today: 1, '7d': 7, '30d': 30 };
export function deckPeriod(range, tz, nowMs = Date.now()) {
  const days = DECK_DAYS[range] || 7;
  const end = rangeStart('today', tz, nowMs);
  return { days, start: end - days * DAY, end, prevStart: end - 2 * days * DAY };
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymd = (date) => { const [y, m, d] = date.split('-').map(Number); return { y, m, d }; };
export function periodLabel(startTs, endTs, tz) {
  const a = ymd(zonedParts(startTs * 1000, tz).date), b = ymd(zonedParts((endTs - 1) * 1000, tz).date);
  if (a.y === b.y && a.m === b.m && a.d === b.d) return `${a.d} ${MONTHS[a.m - 1]} ${a.y}`;
  if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${MONTHS[a.m - 1]} ${a.y}`;
  return `${a.d} ${MONTHS[a.m - 1]}${a.y === b.y ? '' : ` ${a.y}`} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
}
export const shortDate = (date) => { const { m, d } = ymd(date); return `${d} ${MONTHS[m - 1]}`; };

// ---- search terms
// Latin terms match whole words ("sale" does not match "wholesale"); a trailing * allows any ending. Terms in
// scripts without spaces (Thai, Chinese, Japanese) match anywhere in the text.
const NO_SPACES = /[\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF]/;
export function termMatcher(terms) {
  const parts = [];
  for (const raw of Array.isArray(terms) ? terms : []) {
    let t = String(raw || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60);
    const open = t.endsWith('*');
    t = t.replace(/^\*+|\*+$/g, '').trim();
    if (t.length < (NO_SPACES.test(t) ? 2 : 3)) continue;
    const body = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
    parts.push(NO_SPACES.test(t) ? body : `(?<![\\p{L}\\p{N}])${body}${open ? '' : '(?![\\p{L}\\p{N}])'}`);
    if (parts.length >= 40) break;
  }
  if (!parts.length) return () => false;
  const re = new RegExp(parts.join('|'), 'u');
  return (text) => re.test(text);
}
export const postText = (m) => `${m.title || ''}\n${m.full || m.text || ''}`.normalize('NFC').toLowerCase();

// ---- counting
export function stats(list) {
  const s = { mentions: list.length, engagement: 0, positive: 0, neutral: 0, negative: 0, unscored: 0 };
  for (const m of list) {
    s.engagement += m.metrics?.engagement || 0;
    s[['positive', 'neutral', 'negative'].includes(m.sentiment) ? m.sentiment : 'unscored']++;
  }
  s.net = s.mentions ? ((s.positive - s.negative) / s.mentions) * 100 : 0;
  return s;
}
export const change = (a, b) => (b > 0 ? ((a - b) / b) * 100 : null);
export const byEngagement = (a, b) => (b.metrics.engagement - a.metrics.engagement) || (b.metrics.reach - a.metrics.reach) || (a.id < b.id ? -1 : 1);
// Shown in a client's report: phone numbers are left out, and a post with swear words is not picked as an example.
export const RUDE = /\b(fuck\w*|shit\w*|bitch\w*|cunt|asshole|motherf\w*|anjing|anjir|bangsat|kontol|memek|ngentot|jancok|tolol|goblok|babi|caralho|porra|puta)\b|เหี้ย|ควย|สัส/i;
const noPhone = (t) => t.replace(/(?:\+\d{1,3}[ -]?\(?\d|(?<![\d.,])0[1-9]|(?<![\d.,])(?:62|66|60|84)[89])(?:[ -]?\d){6,11}(?![\d.,%])/g, '[phone]');
export const brief = (m, n = 300) => ({
  id: m.id, channel: m.channel, channelId: m.channelId, author: m.author, handle: m.handle, url: m.url, date: m.date,
  engagement: m.metrics.engagement, views: m.metrics.views, reach: m.metrics.reach, sentiment: m.sentiment, lang: m.lang || null,
  text: noPhone(`${m.title ? `${m.title}. ` : ''}${m.text}`.replace(/\s+/g, ' ').trim()).slice(0, n), image: m.image || null,
});
// Same post caught twice, or the same text reposted: show it once in a list of examples.
export function distinct(list, n) {
  const seen = new Set(), out = [];
  for (const m of list) {
    if (RUDE.test(`${m.title || ''} ${m.text || ''}`)) continue;
    const k = `${m.author}|${(m.title || m.text || '').replace(/https?:\S+/g, '').replace(/\s+/g, ' ').slice(0, 70).toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k); out.push(m);
    if (out.length >= n) break;
  }
  return out;
}

/**
 * posts     own brand's posts of both periods, each with ts, date (local) and full (complete text)
 * rivals    [{ id, name, posts }] competitors, same periods
 * plan      { themes, issues, noise } from planFrom(): names and matchers
 * typeOf    (channelId, author, handle) → { type }
 */
export function campaignFacts({ brand, posts, rivals, period, tz, plan, typeOf, isOwned }) {
  const inCur = (m) => m.ts >= period.start && m.ts < period.end, inPrev = (m) => m.ts >= period.prevStart && m.ts < period.start;
  const cur = posts.filter(inCur), prev = posts.filter(inPrev);
  const a = stats(cur), b = stats(prev);

  // Themes: each post belongs to the first theme it matches, the rest is "Everything else", so themes add up.
  const themeOf = new Map();
  for (const m of [...cur, ...prev]) { const t = postText(m); const i = plan.themes.findIndex((x) => x.match(t)); themeOf.set(m.id, plan.read?.theme.get(m.id) ?? i); }
  const themes = plan.themes.map((t, i) => {
    const list = cur.filter((m) => themeOf.get(m.id) === i), before = prev.filter((m) => themeOf.get(m.id) === i);
    const s = stats(list);
    return { name: t.name, about: t.about, terms: t.terms, ...s, shareMentions: pct(s.mentions, a.mentions), shareEngagement: pct(s.engagement, a.engagement),
      perPost: s.mentions ? s.engagement / s.mentions : 0, prevMentions: before.length, prevEngagement: stats(before).engagement, top: distinct(list.slice().sort(byEngagement), 5).map((m) => brief(m)) };
  }).filter((t) => t.mentions > 0).sort((x, y) => y.mentions - x.mentions);
  const restList = cur.filter((m) => themeOf.get(m.id) < 0), rest = stats(restList);
  const other = { name: 'Everything else', ...rest, shareMentions: pct(rest.mentions, a.mentions), shareEngagement: pct(rest.engagement, a.engagement), perPost: rest.mentions ? rest.engagement / rest.mentions : 0, prevMentions: prev.filter((m) => themeOf.get(m.id) < 0).length };

  // A burst: one theme that fills at least a fifth of the volume while earning under a quarter of its share of the
  // engagement (a giveaway, a hashtag raid, a template campaign). Figures are then also given without it.
  const burstTheme = a.engagement > 0 && themes.find((t) => t.shareMentions >= 20 && t.shareEngagement < t.shareMentions / 4) || null;
  const bi = burstTheme ? plan.themes.findIndex((t) => t.name === burstTheme.name) : -1;
  const without = (list) => list.filter((m) => themeOf.get(m.id) !== bi);
  const burst = burstTheme ? { name: burstTheme.name, mentions: burstTheme.mentions, engagement: burstTheme.engagement, shareMentions: burstTheme.shareMentions, shareEngagement: burstTheme.shareEngagement,
    withoutCur: stats(without(cur)), withoutPrev: stats(without(prev)) } : null;

  // Day by day, the lead story apart from the rest.
  const lead = burstTheme || themes[0] || null, li = lead ? plan.themes.findIndex((t) => t.name === lead.name) : -1;
  const keys = Array.from({ length: period.days }, (_, i) => zonedParts((period.start + i * DAY + 3600) * 1000, tz).date);
  const daily = keys.map((date) => { const l = cur.filter((m) => m.date === date); const inLead = l.filter((m) => themeOf.get(m.id) === li).length; const s = stats(l); return { date, total: l.length, lead: inLead, rest: l.length - inLead, engagement: s.engagement, net: s.net }; });

  // Channels.
  const chans = new Map();
  for (const m of cur) { if (!chans.has(m.channelId)) chans.set(m.channelId, { id: m.channelId, name: m.channel, list: [] }); chans.get(m.channelId).list.push(m); }
  const channels = [...chans.values()].map(({ id, name, list }) => {
    const s = stats(list), p = prev.filter((m) => m.channelId === id).length, w = stats(without(list));
    return { id, name, social: SOCIAL.has(id), ...s, shareMentions: pct(s.mentions, a.mentions), shareEngagement: pct(s.engagement, a.engagement), perPost: s.mentions ? s.engagement / s.mentions : 0, prevMentions: p, change: change(s.mentions, p),
      withoutBurst: burst ? w.mentions : null };
  }).sort((x, y) => y.mentions - x.mentions);

  // Competitors: share of voice is a brand's mentions over the mentions of every brand compared. A post naming two
  // brands counts once for each.
  const brands = [{ name: brand, own: true, list: posts }, ...rivals.map((r) => ({ name: r.name, own: false, list: r.posts }))].map((r) => ({ name: r.name, own: r.own, cur: stats(r.list.filter(inCur)), prev: stats(r.list.filter(inPrev)), list: r.list }));
  const tot = (k, f) => brands.reduce((s, r) => s + r[k][f], 0);
  const sums = { curM: tot('cur', 'mentions'), prevM: tot('prev', 'mentions'), curE: tot('cur', 'engagement'), prevE: tot('prev', 'engagement') };
  const versus = brands.map(({ list, ...r }) => ({ ...r, sov: pct(r.cur.mentions, sums.curM), sovPrev: pct(r.prev.mentions, sums.prevM), soe: pct(r.cur.engagement, sums.curE), soePrev: pct(r.prev.engagement, sums.prevE),
    perPost: r.cur.mentions ? r.cur.engagement / r.cur.mentions : 0, change: change(r.cur.mentions, r.prev.mentions), top: r.own ? [] : distinct(list.filter(inCur).sort(byEngagement), 4).map((m) => brief(m, 200)) }))
    .sort((x, y) => (y.own - x.own) || (y.cur.mentions - x.cur.mentions));
  const sovWithoutBurst = burst ? pct(burst.withoutCur.mentions, sums.curM - burst.mentions) : null;
  const noise = plan.noise.map((n) => { const r = rivals.find((x) => x.name === n.brand); if (!r) return null; const l = r.posts.filter((m) => inCur(m) && (n.ids ? n.ids.has(m.id) : n.match(postText(m)))); const s = stats(l); return s.mentions ? { brand: n.brand, about: n.about, terms: n.terms, mentions: s.mentions, engagement: s.engagement } : null; }).filter(Boolean);

  // Who carried it.
  const groups = { owned: [], media: [], people: [], org: [] };
  for (const m of cur) groups[isOwned(m) ? 'owned' : { media: 'media', org: 'org' }[typeOf(m.channelId, m.author, m.handle).type] || 'people'].push(m);
  const voices = Object.entries(groups).map(([id, list]) => {
    const by = new Map();
    for (const m of list) { const k = `${m.channelId}:${m.author}`; const v = by.get(k) || { author: m.author, handle: m.handle, channel: m.channel, posts: 0, engagement: 0, top: m }; v.posts++; v.engagement += m.metrics.engagement; if (byEngagement(m, v.top) < 0) v.top = m; by.set(k, v); }
    const s = stats(list), all = [...by.values()];
    const order = id === 'media' ? (x, y) => y.posts - x.posts || y.engagement - x.engagement : (x, y) => y.engagement - x.engagement || y.posts - x.posts;
    return { id, accounts: all.length, ...s, shareMentions: pct(s.mentions, a.mentions), shareEngagement: pct(s.engagement, a.engagement), top: all.sort(order).slice(0, 5).map((v) => ({ author: v.author, handle: v.handle, channel: v.channel, posts: v.posts, engagement: v.engagement, url: v.top.url })) };
  });

  // Issues to watch: every post on the subject, whatever its tone, with the negative ones counted apart.
  const issues = plan.issues.map((x, n) => {
    const on = (m) => (plan.read?.issue.has(m.id) ? plan.read.issue.get(m.id) === n : x.match(postText(m)));
    const l = cur.filter(on), s = stats(l);
    return { name: x.name, about: x.about, terms: x.terms, ...s, shareMentions: pct(s.mentions, a.mentions), prevMentions: prev.filter(on).length,
      daily: keys.map((d) => l.filter((m) => m.date === d).length), channels: top3(l), markets: langs(l), top: distinct(l.filter((m) => m.sentiment === 'negative').sort(byEngagement).concat(l.slice().sort(byEngagement)), 5).map((m) => brief(m)) };
  }).filter((x) => x.mentions >= 3).sort((x, y) => y.negative - x.negative || y.mentions - x.mentions);

  const ranked = cur.slice().sort(byEngagement), rankedPrev = prev.slice().sort(byEngagement);
  const topPrev = distinct(rankedPrev, 5).map((m) => brief(m));
  return {
    v: 1, brand, tz, read: plan.read ? plan.read.theme.size : 0, lead: lead?.name || null,
    period: { days: period.days, from: keys[0], to: keys[keys.length - 1], label: periodLabel(period.start, period.end, tz), prevLabel: periodLabel(period.prevStart, period.start, tz) },
    own: { cur: a, prev: b, mentionsChange: change(a.mentions, b.mentions), engagementChange: change(a.engagement, b.engagement), netChange: a.net - b.net, perPost: a.mentions ? a.engagement / a.mentions : 0 },
    burst, themes, other, daily, channels, versus, sums, sovWithoutBurst, noise, voices, issues,
    content: distinct(ranked, 12).map((m) => ({ ...brief(m), theme: themeOf.get(m.id) >= 0 ? plan.themes[themeOf.get(m.id)].name : null, owned: isOwned(m) })),
    topPrev, engagementWithoutTopPrev: topPrev[0] ? { post: topPrev[0], change: change(a.engagement, b.engagement - topPrev[0].engagement) } : null,
  };
}
export const pct = (n, d) => (d ? (n / d) * 100 : 0);
export const top3 = (l) => { const m = new Map(); for (const x of l) m.set(x.channel, (m.get(x.channel) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, count]) => ({ name, count })); };
const langs = (l) => { const m = new Map(); for (const x of l) if (x.lang) m.set(x.lang, (m.get(x.lang) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([lang, count]) => ({ lang, count })); };

// The AI's plan, cleaned: names and search terms only. Anything malformed is dropped.
export function planFrom(j, { rivalNames = [] } = {}) {
  const s = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const terms = (x) => (Array.isArray(x) ? x : []).map((t) => s(t, 60)).filter(Boolean).slice(0, 40);
  const seen = new Set();
  const list = (x, max) => (Array.isArray(x) ? x : []).map((t) => ({ name: s(t?.name, 40), about: s(t?.about, 160), terms: terms(t?.terms) })).filter((t) => t.name && t.terms.length && !seen.has(t.name.toLowerCase()) && seen.add(t.name.toLowerCase())).slice(0, max).map((t) => ({ ...t, match: termMatcher(t.terms) }));
  const themes = list(j?.themes, 8);
  seen.clear();
  const issues = list(j?.issues, 4);
  const noise = (Array.isArray(j?.noise) ? j.noise : []).map((n) => ({ brand: s(n?.brand, 60), about: s(n?.about, 110), terms: terms(n?.terms) })).filter((n) => rivalNames.includes(n.brand) && n.about && n.terms.length).slice(0, 4).map((n) => ({ ...n, match: termMatcher(n.terms) }));
  return { themes, issues, noise };
}
