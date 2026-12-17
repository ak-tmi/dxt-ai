// Brand & Content Effectiveness: which messages, formats and posts earned attention, and what to repeat or stop.
import { createKit, num, shortName, up, CW, M } from './kit.mjs';
import { int, pc, signed, signedPc, perPost, fitSize, clampLines } from './text.mjs';
import { SOCIAL, stats, change, pct, brief, distinct, byEngagement, shortDate } from './facts.mjs';
import { wordsFrom } from './words.mjs';
import { whole, each } from './copy.mjs';
import { seeBase, seeOwn, seeBurst, seePost, DEFS } from './parts.mjs';

const formatOf = (m) => (m.media?.video || m.type === 'video' ? 'Video' : m.media?.images?.length || m.image || m.type === 'gallery' ? 'Picture' : 'Text only');
const FORMATS = ['Video', 'Picture', 'Text only'];
const TRAITS = [['Has a video', (m) => formatOf(m) === 'Video'], ['Has a picture', (m) => formatOf(m) === 'Picture'], ['Uses a hashtag', (m) => /#[\p{L}\p{N}]/u.test(m.full || m.text || '')], ['Asks a question', (m) => /[?？]/.test((m.full || m.text || '').replace(/https?:\S+/g, ''))], ['Over 200 characters', (m) => (m.full || m.text || '').length > 200], ['Links elsewhere', (m) => /https?:\/\//.test((m.full || m.text || '').replace(/https?:\/\/t\.co\S+/g, ''))]];
export function facts(ctx) {
  const reply = (m) => m.type === 'reply' || m.type === 'comment-as-post', social = (m) => SOCIAL.has(m.channelId), base = ctx.base(social), inCur = (m) => m.ts >= ctx.P.start;
  const burst = base.burst ? ctx.themePosts(base.burst.name) : new Set();
  // Content means posts: replies and comments are left out, and so is a story that only fills the volume.
  const cur = ctx.posts.filter((m) => social(m) && inCur(m) && !reply(m)), calm = cur.filter((m) => !burst.has(m.id)), mine = cur.filter(ctx.isOwned), minePrev = ctx.posts.filter((m) => social(m) && !inCur(m) && !reply(m) && ctx.isOwned(m)), others = calm.filter((m) => !ctx.isOwned(m));
  const S = (l) => { const s = stats(l); return { ...s, perPost: l.length ? s.engagement / l.length : 0, seen: pct(l.filter((m) => m.metrics.engagement > 0).length, l.length) }; };
  const all = S(calm), formats = FORMATS.map((name) => { const l = calm.filter((m) => formatOf(m) === name), s = S(l); return { name, ...s, sharePosts: pct(l.length, calm.length), shareEngagement: pct(s.engagement, all.engagement), biggest: Math.max(0, ...l.map((m) => m.metrics.engagement)) }; }).filter((x) => x.mentions);
  const chans = [...new Set(calm.map((m) => m.channel))].map((n) => [n, calm.filter((m) => m.channel === n)]).sort((a, b) => b[1].length - a[1].length).slice(0, 5);
  const matrix = chans.map(([name, l]) => ({ name, by: formats.map((x) => { const k = l.filter((m) => formatOf(m) === x.name); return { format: x.name, posts: k.length, perPost: k.length ? stats(k).engagement / k.length : null }; }) }));
  const themes = base.themes.map((t) => { const set = ctx.themePosts(t.name), l = cur.filter((m) => set.has(m.id)), s = S(l), own = mine.filter((m) => set.has(m.id)).length, pub = stats(others.filter((m) => set.has(m.id))).engagement; return { name: t.name, about: t.about, ...s, own, shareOwn: pct(own, mine.length), public: pub, sharePublic: pct(pub, stats(others).engagement), biggest: Math.max(0, ...l.map((m) => m.metrics.engagement)), burst: t.name === base.burst?.name, top: distinct(l.slice().sort(byEngagement), 3).map((m) => brief(m, 180)) }; }).filter((t) => t.mentions).sort((a, b) => b.engagement - a.engagement).slice(0, 8);
  const ranked = calm.slice().sort(byEngagement), n = Math.max(1, Math.round(ranked.length * 0.1)), head = ranked.slice(0, n), tail = ranked.slice(n);
  const best = distinct(mine.slice().sort(byEngagement), 8), low = distinct(mine.slice().sort((a, b) => -byEngagement(a, b)), 12).filter((m) => !best.slice(0, 4).includes(m)).slice(0, 6), tag = (m) => ({ ...brief(m, 260), format: formatOf(m), theme: ctx.themeName(m) });
  const rest = { own: mine.filter((m) => !ctx.themeName(m)).length, public: pct(stats(others.filter((m) => !ctx.themeName(m))).engagement, stats(others).engagement) };
  return { v: 1, rest: { name: 'Everything else', shareOwn: pct(rest.own, mine.length), sharePublic: rest.public }, brand: base.brand, tz: base.tz, read: base.read, period: base.period, own: base.own, versus: base.versus, sovWithoutBurst: base.sovWithoutBurst, burst: base.burst, all, posts: cur.length, mine: { ...S(mine), before: S(minePrev), accounts: new Set(mine.map((m) => `${m.channelId}:${m.author}`)).size }, others: S(others), shareMine: pct(stats(mine).engagement, all.engagement), sharePostsMine: pct(mine.length, calm.length), formats, matrix, themes,
    traits: TRAITS.map(([name, f]) => ({ name, top: pct(head.filter(f).length, head.length), rest: pct(tail.filter(f).length, tail.length) })), topCount: head.length, restCount: tail.length, best: best.slice(0, 4).map(tag), low: low.map(tag) };
}
const VERDICT = ['Repeat', 'Improve', 'Test', 'Stop'];
export const words = wordsFrom({
  fields: { cover: [110, 'the verdict on the content'], 'summary.headline': [95], 'summary.repeat': [230, 'what to repeat'], 'summary.improve': [230, 'what to improve'], 'summary.stop': [230, 'what to stop or spend less on'], 'messages.headline': [95, 'whether people picked up what the brand pushed'], 'messages.note': [260], 'themes.headline': [95], 'formats.headline': [95], 'formats.note': [260], 'matrix.headline': [95], 'matrix.note': [260],
    'best.headline': [95], 'traits.headline': [95], 'traits.note': [260, 'a difference seen side by side is not proof that it caused the result'], 'low.headline': [95], 'low.note': [260] },
  lists: { 'themes.items': { key: 'name', of: (f) => f.themes.map((t) => t.name), enums: { verdict: VERDICT }, fields: { why: [80, 'the reason in one line'] } }, 'best.cards': { key: 'id', of: (f) => f.best.map((p) => p.id), fields: { title: [46, 'what the post was', true], why: [120, 'what to repeat from it'] } } },
  rules: ['This report is about content on social media: posts, not replies. Speak to the people who make the content.', 'One post can carry a theme, a format or a channel: when "biggestPost" is a large part of the engagement, say so instead of calling the format strong.', 'verdict: "Repeat" when it earned well on more than one post, "Test" when the sample is small, "Improve" when many posts earned little, "Stop" when it filled space and earned almost nothing.', 'Differences between top posts and the rest are observations, not causes.', 'The brand\'s accounts include dealers: accounts whose name carries the brand.'],
  sheet: (f) => ({ ...seeBase(f), scope: 'posts on social media, without replies and comments', burst: seeBurst(f), postsInAll: f.posts, withoutTheBurst: { posts: f.all.mentions, engagement: f.all.engagement, engagementPerPost: each(f.all.perPost), postsWithAnyEngagementPercent: whole(f.all.seen) }, brandAccounts: { accounts: f.mine.accounts, posts: f.mine.mentions, engagement: f.mine.engagement, engagementPerPost: each(f.mine.perPost), shareOfPostsPercent: whole(f.sharePostsMine), shareOfEngagementPercent: whole(f.shareMine), before: { posts: f.mine.before.mentions, engagement: f.mine.before.engagement, engagementPerPost: each(f.mine.before.perPost) } }, everyoneElse: { posts: f.others.mentions, engagement: f.others.engagement, engagementPerPost: each(f.others.perPost) },
    themes: f.themes.map((t) => ({ name: t.name, about: t.about, posts: t.mentions, engagement: t.engagement, engagementPerPost: each(t.perPost), postsWithAnyEngagementPercent: whole(t.seen), biggestPost: t.biggest, netSentiment: whole(t.net), brandPosts: t.own, shareOfBrandPostsPercent: whole(t.shareOwn), shareOfPublicEngagementPercent: whole(t.sharePublic), fillsTheVolumeOnly: t.burst || undefined, posts_: undefined, examples: t.top.map(seePost) })), formats: f.formats.map((x) => ({ name: x.name, posts: x.mentions, engagement: x.engagement, engagementPerPost: each(x.perPost), shareOfPostsPercent: whole(x.sharePosts), shareOfEngagementPercent: whole(x.shareEngagement), postsWithAnyEngagementPercent: whole(x.seen), biggestPost: x.biggest })),
    formatByChannel: f.matrix.map((m) => ({ channel: m.name, formats: m.by.map((b) => ({ format: b.format, posts: b.posts, engagementPerPost: b.perPost === null ? null : each(b.perPost) })) })), topTenthAgainstTheRest: { topPosts: f.topCount, otherPosts: f.restCount, traits: f.traits.map((t) => ({ trait: t.name, topPercent: whole(t.top), restPercent: whole(t.rest) })) }, topContent: f.best.map((p) => ({ ...seePost(p), format: p.format, theme: p.theme })), brandPostsWithLeastEngagement: f.low.map((p) => ({ ...seePost(p), format: p.format, theme: p.theme })) }),
  plain: (f) => {
    const t = f.themes[0], x = f.formats.slice().sort((a, b) => b.perPost - a.perPost)[0], b = f.best[0], said = f.themes.slice().sort((a, z) => z.own - a.own)[0], tr = f.traits.slice().sort((a, z) => (z.top - z.rest) - (a.top - a.rest))[0], w = f.themes.filter((z) => z.mentions >= 5).sort((a, z) => a.perPost - z.perPost)[0];
    return { cover: `${f.brand} accounts made ${pc(f.sharePostsMine)} of the posts and earned ${pc(f.shareMine)} of the engagement`, summary: { headline: `${f.brand}’s own posts earned ${perPost(f.mine.perPost)} engagements each, others ${perPost(f.others.perPost)}`, repeat: t ? `${t.name} earned the most: ${int(t.engagement)} engagements from ${int(t.mentions)} posts.` : '', improve: `${pc(f.all.seen)} of posts earned any engagement.`, stop: w ? `${w.name} earned ${perPost(w.perPost)} engagements per post, from ${int(w.mentions)} posts.` : '' }, messages: { headline: said?.own ? `${said.name} is what ${f.brand} posted about most` : `${f.brand} posted little in this period`, note: said?.own ? `${pc(said.shareOwn)} of its posts, and ${pc(said.sharePublic)} of the engagement on other people’s posts.` : '' },
      themes: { headline: t ? `${t.name} earned the most engagement` : 'Messages', items: f.themes.map((z) => ({ name: z.name, verdict: z.burst ? 'Stop' : z.mentions < 10 ? 'Test' : z.perPost >= f.all.perPost ? 'Repeat' : 'Improve', why: `${int(z.engagement)} engagements from ${int(z.mentions)} posts.` })) }, formats: { headline: x ? `${x.name} earned the most per post: ${perPost(x.perPost)}` : 'Formats', note: x ? `From ${int(x.mentions)} posts; the biggest one earned ${int(x.biggest)}.` : '' }, matrix: { headline: 'What each format earned on each channel', note: '' },
      best: { headline: b ? `The best ${f.brand} post earned ${int(b.engagement)} engagements` : 'Own posts', cards: f.best.map((p) => ({ id: p.id, title: p.theme || p.author, why: `${p.format} on ${p.channel}.` })) }, traits: { headline: tr ? `Top posts differ most in one thing: ${tr.name.toLowerCase()}` : 'Top posts', note: tr ? `${pc(tr.top)} of the top posts, ${pc(tr.rest)} of the rest.` : '' }, low: { headline: `The ${f.brand} posts that earned least`, note: '' } };
  },
});
export const pictures = (f, c) => c.best.cards.map((k, i) => [`post${i}`, k.id]);

export function slides({ facts: f, copy: c, theme, assets }) {
  const kit = createKit({ theme, assets, foot: `${theme.name}  ·  Brand and content effectiveness  ·  ${f.period.label}` }), { page, text, rect, chart, table, legend, aside } = kit, b = theme.name;
  kit.cover({ title: 'Brand and content effectiveness', verdict: c.cover, period: f.period });

  page('The period in short', c.summary.headline, 'summary');
  const pb = f.mine.before, ch = change(f.mine.engagement, pb.engagement), from = (n) => ({ text: ` from ${n}` });
  kit.tiles4([{ label: `Posts by ${b}`, value: int(f.mine.mentions), runs: [{ text: `from ${int(pb.mentions)} in the period before` }], sub: `${int(f.mine.accounts)} ${f.mine.accounts === 1 ? 'account' : 'accounts'}, dealers included` }, { label: 'Engagement they earned', value: int(f.mine.engagement), runs: ch === null ? [{ text: 'No earlier posts to compare' }] : [up(ch), from(int(pb.engagement))], sub: `${pc(f.shareMine)} of engagement, from ${pc(f.sharePostsMine)} of posts` },
    { label: 'Engagement per post', value: perPost(f.mine.perPost), runs: [{ text: `${b}; ${perPost(f.others.perPost)} for everyone else` }], sub: `${perPost(pb.perPost)} in the period before` }, { label: 'Posts that got a response', value: pc(f.mine.seen), runs: [{ text: `of ${b} posts; ${pc(f.others.seen)} of others` }], sub: 'At least one like, comment or share' }]);
  kit.points([['Repeat', c.summary.repeat], ['Improve', c.summary.improve], ['Stop or spend less', c.summary.stop]]);

  page('Did the message land', c.messages.headline, 'messages');
  const th = f.themes.filter((t) => t.own || t.public).sort((x, y) => y.shareOwn - x.shareOwn || y.sharePublic - x.sharePublic), sd = th[0]; th.push(f.rest);
  legend(M, 1.95, [['grey', `Share of ${b} posts`], ['primary', 'Share of engagement on other people’s posts']]);
  chart(M, 2.3, 8.35, 4.45, { kind: 'bars', name: 'What the brand posted against what people engaged with', cats: th.map((t) => t.name), labels: true, format: 'pct', labelWidth: 2.5, series: [{ name: `Share of ${b} posts`, color: 'grey', label: 'ink', values: th.map((t) => t.shareOwn) }, { name: 'Share of public engagement', color: 'primary', label: 'ink', values: th.map((t) => t.sharePublic) }], alt: th.map((t) => `${t.name}: ${pc(t.shareOwn)} of ${b} posts, ${pc(t.sharePublic)} of public engagement`).join('; ') });
  aside(9.45, 1.95, 3.28, sd ? { big: pc(sd.shareOwn), label: `of ${int(f.mine.mentions)} ${b} posts were about ${sd.name}; it drew ${pc(sd.sharePublic)} of the engagement on other people’s posts`, note: c.messages.note } : { note: c.messages.note });

  page('Message by message', c.themes.headline, 'themes');
  const tone = { Repeat: 'pos', Stop: 'neg', Improve: 'ink', Test: 'muted' };
  table(M, 1.98, CW, { name: 'Messages', rowH: Math.min(0.5, 4.4 / (f.themes.length + 1)), cols: [2.65, 0.8, 1.15, 1.0, 1.35, 1.25, 3.933], size: 12, head: ['Message', num('Posts'), num('Engagement'), num('Per post'), num('Got a response'), 'Verdict', 'Why'], rows: f.themes.map((t) => { const k = c.themes.items.find((z) => z.name === t.name) || {}; return [{ text: t.name, bold: true, clamp: true }, num(int(t.mentions)), num(int(t.engagement)), num(perPost(t.perPost), { bold: true }), num(pc(t.seen)), { text: k.verdict, bold: true, color: tone[k.verdict] || 'ink' }, { text: k.why || '', clamp: true }]; }) });
  text(M, 6.42, CW, 0.26, 'Posts by the brand and by everyone else, without replies and comments. Got a response: share of posts with at least one like, comment or share.', { size: 11, color: 'muted' });

  page('Which format works', c.formats.headline, 'formats');
  legend(M, 1.95, [['grey', 'Share of posts'], ['primary', 'Share of engagement']]);
  chart(M, 2.3, 5.1, 4.4, { kind: 'columns', name: 'Formats', labels: true, format: 'pct', cats: f.formats.map((x) => x.name), series: [{ name: 'Share of posts', color: 'grey', label: 'ink', values: f.formats.map((x) => x.sharePosts) }, { name: 'Share of engagement', color: 'primary', label: 'ink', values: f.formats.map((x) => x.shareEngagement) }], alt: f.formats.map((x) => `${x.name}: ${pc(x.sharePosts)} of posts, ${pc(x.shareEngagement)} of engagement`).join('; ') });
  f.formats.forEach((x, i) => { const y = 1.98 + i * 1.6; rect(6.05, y, 3.05, 1.48, 'soft'); text(6.25, y + 0.14, 2.65, 0.24, x.name, { size: 12, bold: true, color: 'muted' }); text(6.25, y + 0.4, 2.65, 0.5, perPost(x.perPost), { size: 28, bold: true }); text(6.25, y + 0.94, 2.65, 0.42, `per post, from ${int(x.mentions)} posts. The biggest one earned ${int(x.biggest)}`, { size: 11, color: 'muted' }); });
  text(9.45, 1.98, 3.28, 4.7, c.formats.note, { size: fitSize(c.formats.note, [15, 14, 13, 12], 3.28, 4.7), name: 'Reading' });

  page('Format by channel', c.matrix.headline, 'matrix');
  kit.heat(M, 1.98, { name: 'Engagement per post by channel and format', w: 8.35, labelWidth: 2.2, rowH: Math.min(0.72, 4.15 / (f.matrix.length + 1)), byRow: true, corner: 'Channel', rows: f.matrix.map((m) => m.name), cols: f.formats.map((x) => x.name), values: f.matrix.map((m) => m.by.map((z) => (z.posts >= 5 ? z.perPost : null))), fmt: perPost, size: 14 });
  text(M, 6.3, 8.35, 0.42, 'Engagement per post; the darkest cell is the best format on that channel. A dash means fewer than five posts, too few to judge. Channels differ in size and in what they count, so compare formats within a channel.', { size: 11, color: 'muted' });
  text(9.45, 1.98, 3.28, 4.7, c.matrix.note, { size: fitSize(c.matrix.note, [15, 14, 13, 12], 3.28, 4.7), name: 'Reading' });

  if (f.best.length) { page(`${b}’s best posts`, c.best.headline, 'best'); kit.postCards(c.best.cards, f.best); }

  page('What top posts have in common', c.traits.headline, 'traits');
  const tr = f.traits;
  legend(M, 1.95, [['primary', `Top 10% of posts (${int(f.topCount)})`], ['grey', `The other ${int(f.restCount)}`]]);
  chart(M, 2.3, 8.35, 4.4, { kind: 'bars', name: 'Traits of the top posts against the rest', cats: tr.map((t) => t.name), labels: true, format: 'pct', labelWidth: 2.1, series: [{ name: 'Top 10% of posts', color: 'primary', label: 'ink', values: tr.map((t) => t.top) }, { name: 'The rest', color: 'grey', label: 'ink', values: tr.map((t) => t.rest) }], alt: tr.map((t) => `${t.name}: ${pc(t.top)} of top posts, ${pc(t.rest)} of the rest`).join('; ') });
  const d = tr.slice().sort((x, y) => Math.abs(y.top - y.rest) - Math.abs(x.top - x.rest))[0];
  aside(9.45, 1.95, 3.28, { big: pc(d.top), label: `of top posts: “${d.name.toLowerCase()}”, against ${pc(d.rest)} of the rest`, note: c.traits.note });

  if (f.low.length) {
    page(`${b} posts that fell flat`, c.low.headline, 'low');
    table(M, 1.98, 8.75, { name: 'Own posts with the least engagement', rowH: 0.64, cols: [1.15, 3.75, 1.05, 1.5, 1.3], size: 11, head: ['Channel', 'Post', 'Format', 'Message', num('Engagement')], rows: f.low.map((p) => [{ text: `${p.channel.replace(' (Twitter)', '')}, ${shortDate(p.date)}`, color: 'muted' }, { text: p.text.replace(/https?:\S+/g, '').trim() || 'No text', clamp: true, href: p.url }, { text: p.format }, { text: p.theme || 'Other', clamp: true, color: 'muted' }, num(int(p.engagement), { bold: true })]) });
    text(9.75, 1.98, 2.98, 4.7, c.low.note, { size: fitSize(c.low.note, [15, 14, 13, 12], 2.98, 4.7), name: 'Reading' });
  }

  if (c.actions.items.length) { page('What to do next', c.actions.headline, 'actions'); kit.actions(c.actions.items); }
  const D = DEFS(f);
  kit.about([D.period, ['Posts', `Original posts on social media that name ${f.brand}: ${int(f.posts)}. Replies and comments are left out${f.burst ? `, and so is ${shortName(f.burst.name)} (${int(f.burst.mentions)} mentions) wherever posts are compared, except in the table of messages` : ''}.`], [`${b} posts`, 'Posts by accounts whose name carries the brand, dealers included. The rest is everyone else.'], D.engagement, ['Format', 'Video when the post carries one, picture when it has an image, text only for the rest.'], D.net], { title: 'How messages were counted', how: 'Every post was read by software and filed under the one theme it is mainly about. These are the same themes as in the brand performance report.', list: f.themes });
  return kit.finish();
}
