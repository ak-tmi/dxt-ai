// Social Media: what each channel gave, which posts and people drove it, when people respond, and what to post next.
import { createKit, num, up, dayNamer, shortName, CW, M } from './kit.mjs';
import { int, pc, signed, signedPc, perPost, compact, fitSize, clampLines } from './text.mjs';
import { SOCIAL, stats, change, pct, shortDate } from './facts.mjs';
import { zonedParts } from '../analytics.mjs';
import { wordsFrom } from './words.mjs';
import { whole, each } from './copy.mjs';
import { accounts, groupBy, topPosts, dates, seeBase, seeOwn, seeBurst, seeThemes, seeBrands, seeNoise, seePost, seeStats, DEFS } from './parts.mjs';

const hourOf = (m, tz) => zonedParts(m.publishedAt, tz).hour % 24;
export function facts(ctx) {
  const base = ctx.base((m) => SOCIAL.has(m.channelId)), cur = ctx.posts.filter((m) => SOCIAL.has(m.channelId) && m.ts >= ctx.P.start), prev = ctx.posts.filter((m) => SOCIAL.has(m.channelId) && m.ts < ctx.P.start);
  const burst = base.burst ? ctx.themePosts(base.burst.name) : new Set(), calm = cur.filter((m) => !burst.has(m.id));
  const days = dates(base).map((date) => { const l = cur.filter((m) => m.date === date), top = topPosts(l, 1, 120)[0], engagement = stats(l).engagement; return { date, posts: l.length, engagement, top: top && top.engagement ? top : null, rest: engagement - (top?.engagement || 0) }; });
  // Three-hour blocks, without the burst, which would only show when a giveaway ran.
  const total = stats(calm), blocks = Array.from({ length: 8 }, (_, i) => { const l = calm.filter((m) => Math.floor(hourOf(m, ctx.tz) / 3) === i), s = stats(l), top = topPosts(l, 1)[0]; return { name: `${String(i * 3).padStart(2, '0')}–${String(i * 3 + 3).padStart(2, '0')}`, posts: l.length, engagement: s.engagement, sharePosts: pct(l.length, calm.length), shareEngagement: pct(s.engagement, total.engagement), biggestPost: top?.engagement || 0 }; });
  const channels = base.channels.map((c) => { const p = stats(prev.filter((m) => m.channelId === c.id)); return { ...c, prevEngagement: p.engagement, engagementChange: change(c.engagement, p.engagement), best: topPosts(cur.filter((m) => m.channelId === c.id), 1)[0] || null }; });
  const people = accounts(cur).filter((a) => a.engagement > 0).slice(0, 8).map((a) => ({ ...a, group: ctx.groupOf({ channelId: cur.find((m) => m.author === a.author && m.channel === a.channel).channelId, author: a.author, handle: a.handle }) }));
  return { v: 1, brand: base.brand, tz: base.tz, read: base.read, period: base.period, own: base.own, burst: base.burst, themes: base.themes, other: base.other, channels, versus: base.versus, sums: base.sums, sovWithoutBurst: base.sovWithoutBurst, noise: base.noise, days, blocks, people, posters: groupBy(cur, (m) => `${m.channelId}:${m.author}`).size, content: base.content.slice(0, 8),
    replies: cur.filter((m) => m.type === 'reply' || m.type === 'comment-as-post').length, engagementWithoutTopPrev: base.engagementWithoutTopPrev };
}
const WHO = { owned: 'Brand or dealer', media: 'Media', org: 'Organisation', people: 'Person' };
export const words = wordsFrom({
  fields: { cover: [110, 'the verdict on the period on social media'], 'summary.headline': [95], 'summary.worked': [230, 'what earned attention'], 'summary.weak': [230, 'what did not'], 'summary.next': [230, 'the one change that would matter most'], 'days.headline': [95], 'days.note': [260, 'how much each day depends on a single post'],
    'posts.headline': [95], 'themes.headline': [95], 'themes.note': [260], 'people.headline': [95], 'people.note': [260, 'who to work with, and who is not a partner but matters'], 'time.headline': [95], 'time.note': [260, 'when posts were answered, and how far one post decides it'],
    'tone.headline': [95], 'tone.positive': [240, 'what people liked'], 'tone.negative': [240, 'what people disliked'], 'versus.headline': [95], 'versus.note': [280] },
  lists: { 'posts.cards': { key: 'id', of: (f) => f.content.slice(0, 6).map((p) => p.id), fields: { title: [44, 'what the post was', true], why: [95, 'what it shows about what earns attention'] } } },
  rules: ['This report covers social media only. Speak to the people who plan and run the channels.', 'One post can decide a day, a channel or a time block: when "biggestPost" is a large part of a figure, say so instead of calling it a pattern.', 'A name that contains the brand can be a fan or a dealer: only call an account official when its name, handle and text say so.'],
  sheet: (f) => ({ ...seeBase(f), scope: 'social media only', ...seeOwn(f), burst: seeBurst(f), biggestPostOfPeriodBefore: f.engagementWithoutTopPrev ? seePost(f.engagementWithoutTopPrev.post) : undefined, postersThisPeriod: f.posters, themes: seeThemes(f),
    channels: f.channels.map((c) => ({ name: c.name, ...seeStats(c), mentionsBefore: c.prevMentions, engagementBefore: c.prevEngagement, shareOfEngagementPercent: whole(c.shareEngagement), engagementPerMention: each(c.perPost), bestPost: c.best && seePost(c.best) })), days: f.days.map((d) => ({ date: d.date, mentions: d.posts, engagement: d.engagement, biggestPost: d.top && seePost(d.top) })),
    timeBlocks: f.blocks.map((b) => ({ hours: b.name, mentions: b.posts, shareOfMentionsPercent: whole(b.sharePosts), engagement: b.engagement, shareOfEngagementPercent: whole(b.shareEngagement), biggestPost: b.biggestPost })), accounts: f.people.map((a) => ({ name: a.author, handle: a.handle, channel: a.channel, kind: WHO[a.group], posts: a.posts, engagement: a.engagement, engagementPerPost: each(a.perPost), about: a.top.text })), brands: seeBrands(f), competitorDataNotes: seeNoise(f), topContent: f.content.map((p) => ({ ...seePost(p), theme: p.theme })) }),
  plain: (f) => {
    const ch = f.channels.slice().sort((a, b) => b.engagement - a.engagement)[0], th = f.themes.slice().sort((a, b) => b.engagement - a.engagement)[0], d = f.days.slice().sort((a, b) => b.engagement - a.engagement)[0], b = f.blocks.slice().sort((x, y) => y.engagement - x.engagement)[0], p = f.people[0], own = f.versus.find((v) => v.own), c = f.own.cur;
    return { cover: ch ? `${ch.name} earned the most engagement: ${int(ch.engagement)}` : 'Social media', summary: { headline: `${int(c.mentions)} social mentions earned ${int(c.engagement)} engagements`, worked: th ? `${th.name} earned ${int(th.engagement)} engagements, ${pc(th.shareEngagement)} of the total.` : '', weak: f.burst ? `${f.burst.name} filled ${pc(f.burst.shareMentions)} of the mentions and earned ${pc(f.burst.shareEngagement)} of the engagement.` : `${int(c.negative)} mentions were negative.`, next: ch ? `${ch.name} earned ${perPost(ch.perPost)} engagements per mention.` : '' },
      days: { headline: d ? `${shortDate(d.date)} earned the most engagement` : 'Engagement by day', note: d?.top ? `One post by ${d.top.author} earned ${int(d.top.engagement)} of the ${int(d.engagement)} engagements that day.` : '' }, posts: { headline: 'The posts that earned the most engagement', cards: f.content.slice(0, 6).map((x) => ({ id: x.id, title: x.theme || x.author, why: `${int(x.engagement)} engagements on ${x.channel}.` })) },
      themes: { headline: th ? `${th.name} earned the most engagement` : 'Themes', note: th ? `${perPost(th.perPost)} engagements per mention, from ${int(th.mentions)} mentions.` : '' }, people: { headline: p ? `${p.author} earned the most engagement` : 'Accounts', note: p ? `${int(p.engagement)} engagements from ${int(p.posts)} ${p.posts === 1 ? 'post' : 'posts'}.` : '' },
      time: { headline: b ? `Posts from ${b.name} earned the most engagement` : 'Timing', note: b ? `${pc(b.shareEngagement)} of engagement from ${pc(b.sharePosts)} of mentions. The largest single post earned ${int(b.biggestPost)} of it.` : '' }, tone: { headline: `Net sentiment on social media was ${signed(c.net)}`, positive: `${int(c.positive)} mentions were positive.`, negative: `${int(c.negative)} mentions were negative.` },
      versus: { headline: `${f.brand} held ${pc(own.sov)} of social mentions and ${pc(own.soe)} of the engagement`, note: `Share of voice was ${pc(own.sovPrev)} in the period before.` } };
  },
});
export const pictures = (f, c) => c.posts.cards.map((k, i) => [`post${i}`, k.id]);

export function slides({ facts: f, copy: c, theme, assets }) {
  const kit = createKit({ theme, assets, foot: `${theme.name}  ·  Social media report  ·  ${f.period.label}` }), { page, text, chart, table, legend, aside } = kit, name = dayNamer(f.days);
  kit.cover({ title: 'Social media report', verdict: c.cover, period: f.period });

  page('The period in short', c.summary.headline, 'summary');
  const chs = f.channels.slice().sort((a, b) => b.engagement - a.engagement || b.mentions - a.mentions).slice(0, 4);
  kit.strip(chs.map((x) => ({ label: x.name, value: int(x.engagement), runs: x.engagementChange === null || x.prevEngagement < 100 ? [{ text: `engagements, from ${int(x.prevEngagement)}` }] : [up(x.engagementChange), { text: ` from ${int(x.prevEngagement)}` }], sub: `Engagements. ${int(x.mentions)} mentions, ${perPost(x.perPost)} each` })));
  kit.columns([['What worked', c.summary.worked], ['What did not', c.summary.weak], ['What to change', c.summary.next]]);

  page('Engagement day by day', c.days.headline, 'days');
  legend(M, 1.95, [['primary', 'The day’s biggest post'], ['grey', 'All other posts']]);
  chart(M, 2.3, 8.35, 4.4, { kind: 'columns', stacked: true, name: 'Engagement by day', labels: f.days.length <= 10, cats: f.days.map((d) => (f.days.length <= 10 ? `${name(d.date)}\n${int(d.engagement)}` : name(d.date))), series: [{ name: 'The day’s biggest post', color: 'primary', label: 'white', values: f.days.map((d) => d.top?.engagement || 0) }, { name: 'All other posts', color: 'grey', label: 'ink', values: f.days.map((d) => d.rest) }], alt: `Engagement per day: ${f.days.map((d) => `${shortDate(d.date)} ${int(d.engagement)}`).join(', ')}` });
  const bd = f.days.slice().sort((a, b) => (b.top?.engagement || 0) - (a.top?.engagement || 0))[0];
  aside(9.45, 1.95, 3.28, bd?.top ? { big: pc(pct(bd.top.engagement, f.own.cur.engagement)), label: `of all engagement came from one post, on ${shortDate(bd.date)}`, note: c.days.note } : { note: c.days.note });

  page('Posts that worked', c.posts.headline, 'posts'); kit.postGrid(c.posts.cards, f.content);

  page('What people respond to', c.themes.headline, 'themes');
  const th = [...f.themes.slice(0, 8), f.other].filter((t) => t.mentions);
  legend(M, 1.95, [['grey', 'Share of social mentions'], ['primary', 'Share of social engagement']]);
  chart(M, 2.3, 8.35, 4.45, { kind: 'bars', name: 'Themes on social media', cats: th.map((t) => t.name), labels: true, format: 'pct', labelWidth: 2.5, series: [{ name: 'Share of mentions', color: 'grey', label: 'ink', values: th.map((t) => t.shareMentions) }, { name: 'Share of engagement', color: 'primary', label: 'ink', values: th.map((t) => t.shareEngagement) }], alt: th.map((t) => `${t.name}: ${pc(t.shareMentions)} of mentions, ${pc(t.shareEngagement)} of engagement`).join('; ') });
  const bt = f.themes.filter((t) => t.mentions >= 5).sort((a, b) => b.perPost - a.perPost)[0];
  aside(9.45, 1.95, 3.28, bt ? { big: perPost(bt.perPost), label: `engagements per mention on ${bt.name}, against ${perPost(f.own.perPost)} across all social mentions`, note: c.themes.note } : { note: c.themes.note });

  page('Who drives it', c.people.headline, 'people');
  table(M, 1.98, 8.75, { name: 'Accounts', rowH: Math.min(0.5, 4.5 / (f.people.length + 1)), cols: [2.9, 1.1, 1.4, 0.75, 1.2, 1.4], size: 12, head: ['Account', 'Channel', 'Who', num('Posts'), num('Engagement'), num('Per post')], rows: f.people.map((a) => [{ text: a.author, bold: true, clamp: true, href: a.url }, { text: a.channel.replace(' (Twitter)', ''), clamp: true }, { text: WHO[a.group], color: a.group === 'owned' ? 'primary' : 'muted' }, num(int(a.posts)), num(int(a.engagement), { bold: true }), num(perPost(a.perPost))]) });
  const ps = f.people.slice(0, 5).reduce((n, a) => n + a.engagement, 0);
  aside(9.75, 1.95, 2.98, { big: pc(pct(ps, f.own.cur.engagement)), label: `of engagement came from the top ${Math.min(5, f.people.length)} of ${int(f.posters)} accounts`, note: c.people.note });

  page('When people respond', c.time.headline, 'time');
  legend(M, 1.95, [['grey', 'Share of mentions'], ['primary', 'Share of engagement']]);
  chart(M, 2.3, 8.35, 4.0, { kind: 'columns', name: 'Mentions and engagement by time of day', labels: true, format: 'pct', cats: f.blocks.map((b) => b.name), series: [{ name: 'Share of mentions', color: 'grey', label: 'ink', values: f.blocks.map((b) => b.sharePosts) }, { name: 'Share of engagement', color: 'primary', label: 'ink', values: f.blocks.map((b) => b.shareEngagement) }], alt: f.blocks.map((b) => `${b.name}: ${pc(b.sharePosts)} of mentions, ${pc(b.shareEngagement)} of engagement`).join('; ') });
  text(M, 6.4, 8.35, 0.3, `Hour of posting, ${f.tz.replace('_', ' ')} time${f.burst ? `, without ${shortName(f.burst.name)}` : ''}. Posts from other time zones are included.`, { size: 11, color: 'muted' });
  const bb = f.blocks.slice().sort((a, b) => b.shareEngagement - a.shareEngagement)[0];
  aside(9.45, 1.95, 3.28, { big: bb.name, label: `o’clock: ${pc(bb.shareEngagement)} of engagement from ${pc(bb.sharePosts)} of mentions`, note: c.time.note });

  page('How people feel, by channel', c.tone.headline, 'tone');
  kit.toneBars(f.channels.filter((x) => x.mentions).slice(0, 7));
  kit.panels([['What people liked', c.tone.positive, 'pos', `${int(f.own.cur.positive)} positive mentions`], ['What people did not like', c.tone.negative, 'neg', `${int(f.own.cur.negative)} negative mentions`]]);

  page('Against competitors on social media', c.versus.headline, 'versus'); kit.versusBlock(f, c.versus.note);

  if (c.actions.items.length) { page('What to do next', c.actions.headline, 'actions'); kit.actions(c.actions.items); }
  const D = DEFS(f, 'social mentions');
  kit.about([D.period, ['Social mentions', `Posts, replies and comments on X, Facebook, Instagram, YouTube, TikTok and Lemon8 collected for ${f.brand}: ${int(f.own.cur.mentions)}, of which ${int(f.replies)} are replies or comments.`], ['Engagement', 'Likes, comments and shares at the time of collection. Older posts have had longer to gather engagement. Some channels do not give all of these.'], D.sov, D.net], { title: 'How themes were counted', how: 'Every mention was read by software and filed under the one theme it is mainly about. These are the same themes as in the brand performance report.', list: f.themes.slice(0, 8) });
  return kit.finish();
}
