// Counting shared by the report types. Pure functions, no I/O.
import { stats, change, brief, distinct, byEngagement, pct, top3 } from './facts.mjs';
import { whole, each } from './copy.mjs';

export const NEWS = new Set([3, 8, 9, 10]);
const LANG = { id: 'Indonesian', en: 'English', th: 'Thai', vi: 'Vietnamese', ms: 'Malay', tl: 'Filipino', zh: 'Chinese', es: 'Spanish', pt: 'Portuguese', ja: 'Japanese', ko: 'Korean', de: 'German', fr: 'French', it: 'Italian', tr: 'Turkish', ar: 'Arabic', ru: 'Russian', nl: 'Dutch', pl: 'Polish', hi: 'Hindi' };
export const langName = (l) => LANG[l] || null;
export const groupBy = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); if (k === null || k === undefined) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
export const split = (ctx) => ({ cur: ctx.posts.filter((m) => m.ts >= ctx.P.start), prev: ctx.posts.filter((m) => m.ts < ctx.P.start) });
export const dates = (base) => base.daily.map((d) => d.date);
export const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

// Languages of a list of posts, this period against the one before. A language is not a country.
export function languages(cur, prev) {
  const a = groupBy(cur, (m) => langName(m.lang)), b = groupBy(prev, (m) => langName(m.lang));
  return [...a].map(([name, l]) => ({ name, ...stats(l), share: pct(l.length, cur.length), prev: (b.get(name) || []).length, prevShare: pct((b.get(name) || []).length, prev.length) })).sort((x, y) => y.mentions - x.mentions).slice(0, 8);
}
// Articles that carry the same story: headlines that share at least half their words.
const words = (t) => new Set((String(t).toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) || []).flatMap((w) => (/[\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF]/.test(w) ? [...w].map((_, i, a) => a.slice(i, i + 3).join('')).filter((x) => x.length === 3) : w.length > 2 ? [w] : [])));
export function stories(list) {
  const out = [];
  for (const m of list.slice().sort((x, y) => x.ts - y.ts || (x.id < y.id ? -1 : 1))) {
    if (!m.title) continue; const w = words(m.title); if (w.size < 3) continue;
    const hit = out.find((s) => { let n = 0; for (const x of w) if (s.w.has(x)) n++; return n / (w.size + s.w.size - n) >= 0.5; });
    if (hit) hit.list.push(m); else out.push({ w, list: [m] });
  }
  return out.map(({ list: l }) => { const big = l.slice().sort((x, y) => y.metrics.reach - x.metrics.reach)[0]; return { ...brief(big, 400), title: big.title, articles: l.length, outlets: new Set(l.map((m) => m.author.toLowerCase())).size, first: l[0].date, audience: big.metrics.reach, positive: l.filter((m) => m.sentiment === 'positive').length, negative: l.filter((m) => m.sentiment === 'negative').length }; })
    .sort((x, y) => y.outlets - x.outlets || y.articles - x.articles || y.audience - x.audience);
}
// News sites come in capitals (DETIK.COM); an address reads better as it is typed.
export const outletName = (m) => (NEWS.has(m.channelId) && /^[^\s]+\.[a-z.]+$/i.test(m.author) ? m.author.toLowerCase().replace(/^www\./, '') : m.author);
// Accounts behind a list of posts, with what they earned.
export function accounts(list, order = (x, y) => y.engagement - x.engagement || y.posts - x.posts) {
  return [...groupBy(list, (m) => `${m.channelId}:${m.author}`).values()].map((l) => { const top = l.slice().sort(byEngagement)[0]; const s = stats(l); return { author: outletName(top), handle: top.handle, channel: top.channel, posts: l.length, engagement: s.engagement, perPost: s.engagement / l.length, net: s.net, followers: Math.max(...l.map((m) => m.metrics.followers || 0)), audience: Math.max(...l.map((m) => m.metrics.reach || 0)), url: top.url, top: brief(top, 160) }; }).sort(order);
}
export const topPosts = (list, n, len = 220) => distinct(list.slice().sort(byEngagement), n).map((m) => brief(m, len));

// ---- what the writer sees
export const seePost = (p) => ({ id: p.id, channel: p.channel, author: p.author, handle: p.handle || undefined, date: p.date, engagement: p.engagement, tone: p.sentiment, text: p.text.slice(0, 200) });
export const seeStats = (s) => ({ mentions: s.mentions, engagement: s.engagement, positive: s.positive, neutral: s.neutral, negative: s.negative, netSentiment: whole(s.net) });
export const seeBase = (f) => ({ brand: f.brand, period: f.period.label, previousPeriod: f.period.prevLabel });
export const seeOwn = (f) => ({ thisPeriod: { ...seeStats(f.own.cur), engagementPerMention: each(f.own.perPost) }, periodBefore: seeStats(f.own.prev), change: { mentionsPercent: Math.round(f.own.mentionsChange ?? 0), engagementPercent: Math.round(f.own.engagementChange ?? 0), netSentimentPoints: whole(f.own.netChange) } });
export const seeBurst = (f) => (f.burst ? { what: f.burst.name, note: 'one story that filled the volume but earned little engagement; judge the period on the figures without it, and say so in the same sentence', mentions: f.burst.mentions, engagement: f.burst.engagement, shareOfMentionsPercent: whole(f.burst.shareMentions), shareOfEngagementPercent: whole(f.burst.shareEngagement), withoutIt: { ...seeStats(f.burst.withoutCur), periodBefore: seeStats(f.burst.withoutPrev), mentionsChangePercent: Math.round(change(f.burst.withoutCur.mentions, f.burst.withoutPrev.mentions) ?? 0), shareOfVoicePercent: whole(f.sovWithoutBurst) } } : undefined);
export const seeThemes = (f, n = 3) => f.themes.map((t) => ({ name: t.name, about: t.about, mentions: t.mentions, mentionsBefore: t.prevMentions, engagement: t.engagement, shareOfMentionsPercent: whole(t.shareMentions), shareOfEngagementPercent: whole(t.shareEngagement), engagementPerMention: each(t.perPost), positive: t.positive, neutral: t.neutral, negative: t.negative, netSentiment: whole(t.net), posts: t.top.slice(0, n).map(seePost) }));
export const seeBrands = (f) => f.versus.map((b) => ({ name: b.name, own: b.own, ...seeStats(b.cur), mentionsBefore: b.prev.mentions, mentionsChangePercent: b.change === null ? null : Math.round(b.change), shareOfVoicePercent: whole(b.sov), shareOfVoiceBeforePercent: whole(b.sovPrev), shareOfEngagementPercent: whole(b.soe), engagementPerMention: each(b.perPost), netSentimentBefore: whole(b.prev.net), posts: b.top.slice(0, 3).map(seePost) }));
export const seeIssues = (f) => f.issues.map((i) => ({ name: i.name, about: i.about, mentions: i.mentions, negative: i.negative, mentionsBefore: i.prevMentions, perDay: i.daily, posts: i.top.slice(0, 4).map(seePost) }));
export const seeNoise = (f) => f.noise.map((n) => `${n.brand}: at least ${n.mentions} mentions (${n.engagement} engagement) only share the name and are about something else`);

// ---- definitions used on the last page of every report
export const DEFS = (f, unit = 'mentions') => ({
  period: ['Period', `${f.period.label}, full days in ${f.tz.replace('_', ' ')} time, compared with ${f.period.prevLabel}.`],
  mentions: ['Mentions', `Posts, articles and comments collected for ${f.brand}, after excluded accounts and posts marked as noise. ${f.own.cur.mentions.toLocaleString('en-US')} in this report.`],
  engagement: ['Engagement', 'Likes, comments and shares at the time of collection. News sites, print, TV and radio have no engagement figures. Older posts have had longer to gather engagement.'],
  sov: ['Share of voice', `A brand's ${unit} as a share of all ${unit} of the ${f.versus.length} brands compared. A post naming two brands counts for both.`],
  net: ['Net sentiment', 'Positive minus negative, per 100 mentions. Tone is scored by software and can misread jokes and sarcasm.'],
  language: ['Language', 'The language a post is written in. A language is not a country: English and Spanish posts come from many markets.'],
});
export const top3channels = top3;
