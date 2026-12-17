// Mainstream Media: how much coverage, which stories travelled, who ran them, in what tone, and what to pitch next.
import { createKit, num, up, pts, dayNamer, CW, M } from './kit.mjs';
import { int, pc, signed, signedPc, compact, fitSize, clampLines } from './text.mjs';
import { pct, shortDate } from './facts.mjs';
import { wordsFrom } from './words.mjs';
import { whole } from './copy.mjs';
import { NEWS, outletName, accounts, stories, languages, dates, groupBy, seeBase, seeOwn, seeBrands, seeIssues, seeStats, DEFS } from './parts.mjs';

export function facts(ctx) {
  const news = (m) => NEWS.has(m.channelId), base = ctx.base(news), cur = ctx.posts.filter((m) => news(m) && m.ts >= ctx.P.start), prev = ctx.posts.filter((m) => news(m) && m.ts < ctx.P.start);
  const outlet = (l) => accounts(l.map((m) => ({ ...m, author: m.author.trim() })), (x, y) => y.posts - x.posts || y.audience - x.audience);
  const all = outlet(cur), tone = (a) => cur.filter((m) => outletName({ ...m, author: m.author.trim() }) === a.author && m.channel === a.channel), about = (a) => { const t = groupBy(tone(a), (m) => ctx.themeName(m)); return [...t].sort((x, y) => y[1].length - x[1].length)[0]?.[0] || null; };
  const slim = (a) => ({ author: a.author, channel: a.channel, posts: a.posts, net: a.net, audience: a.audience, about: about(a), url: a.url });
  const told = stories(cur), rivalStories = ctx.rivals.map((r) => ({ name: r.name, list: stories(r.posts.filter((m) => news(m) && m.ts >= ctx.P.start)).slice(0, 3) }));
  return { v: 1, brand: base.brand, tz: base.tz, read: base.read, lead: base.lead, period: base.period, own: base.own, themes: base.themes, other: base.other, daily: base.daily, channels: base.channels, versus: base.versus, sums: base.sums, noise: base.noise, issues: base.issues.slice(0, 4), outlets: groupBy(cur, (m) => m.author.trim().toLowerCase()).size, outletsBefore: groupBy(prev, (m) => m.author.trim().toLowerCase()).size,
    most: all.slice(0, 8).map(slim), largest: all.filter((a) => a.audience).sort((x, y) => y.audience - x.audience || y.posts - x.posts).slice(0, 8).map(slim), stories: told.slice(0, 8), storyCount: told.length, rivalStories, languages: languages(cur, prev).slice(0, 7), once: told.filter((s) => s.outlets === 1).length };
}
export const words = wordsFrom({
  fields: { cover: [110, 'the verdict on the coverage'], 'summary.headline': [95], 'summary.story': [230, 'the story the media told about the brand'], 'summary.good': [230, 'the coverage that helped'], 'summary.watch': [230, 'the coverage to manage'], 'days.headline': [95], 'days.note': [260, 'what drove the peak'], 'angles.headline': [95], 'angles.note': [260],
    'stories.headline': [95], 'outlets.headline': [95], 'outlets.note': [230, 'which outlets to keep, and which large ones to win'], 'language.headline': [95], 'language.note': [260], 'issues.headline': [95], 'versus.headline': [95], 'versus.note': [280, 'where competitors got stories the brand did not'] },
  lists: { 'stories.items': { key: 'id', of: (f) => f.stories.map((s) => s.id), fields: { title: [85, 'the story in one line, in the report language', true] } }, 'issues.items': { key: 'name', of: (f) => f.issues.map((i) => i.name), enums: { level: ['Respond', 'Prepare', 'Monitor'] }, fields: { what: [150, 'what is being reported'], stance: [150, 'recommended line or step'] } } },
  rules: ['This report covers news sites, print, TV and radio only. They have no engagement figures, so never speak of engagement.', 'Speak to a media relations team: angles, outlets, journalists, timing. Say "media report", not "it is confirmed".', 'Weigh an issue by its size next to all articles: "Respond" only when the story is spreading widely, "Prepare" to have a line ready, or "Monitor".', '"audience" is an estimate by the monitoring tool of how many people an outlet can reach, not how many read an article.', 'An article can mention the brand only in passing; do not call it coverage of the brand when the headline is about something else.'],
  sheet: (f) => { const o = seeOwn(f), bare = ({ engagement, engagementPerMention, engagementPercent, ...x }) => x; return { ...seeBase(f), scope: 'news sites, print, TV and radio', thisPeriod: bare(o.thisPeriod), periodBefore: bare(o.periodBefore), change: bare(o.change), outlets: f.outlets, outletsBefore: f.outletsBefore, differentStories: f.storyCount, storiesInOneOutletOnly: f.once, days: f.daily.map((d) => ({ date: d.date, articles: d.total, [`about ${f.lead}`]: d.lead })),
    angles: f.themes.map((t) => ({ name: t.name, about: t.about, articles: t.mentions, articlesBefore: t.prevMentions, shareOfArticlesPercent: whole(t.shareMentions), positive: t.positive, neutral: t.neutral, negative: t.negative, netSentiment: whole(t.net) })), stories: f.stories.map((s) => ({ id: s.id, headline: s.title, outlets: s.outlets, articles: s.articles, firstSeen: s.first, positive: s.positive, negative: s.negative, text: s.text.slice(0, 260) })),
    outletsWithMostArticles: f.most.map((a) => ({ name: a.author, articles: a.posts, netSentiment: whole(a.net), mostAbout: a.about })), outletsWithLargestAudience: f.largest.map((a) => ({ name: a.author, articles: a.posts, netSentiment: whole(a.net), mostAbout: a.about })), languages: f.languages.map((l) => ({ name: l.name, articles: l.mentions, before: l.prev, sharePercent: whole(l.share), netSentiment: whole(l.net) })),
    issues: seeIssues(f).map((i) => ({ ...i, posts: undefined, articles: i.posts.map((p) => ({ outlet: p.author, date: p.date, text: p.text })) })), brands: seeBrands(f).map(({ engagement, shareOfEngagementPercent, engagementPerMention, posts, ...b }) => ({ ...b, stories: f.rivalStories.find((r) => r.name === b.name)?.list.map((s) => `${s.title} (${s.outlets} outlets)`) })) }; },
  plain: (f) => {
    const c = f.own.cur, t = f.themes[0], d = f.daily.slice().sort((a, b) => b.total - a.total)[0], s = f.stories[0], o = f.most[0], l = f.languages[0], own = f.versus.find((v) => v.own), i = f.issues[0];
    return { cover: `${int(c.mentions)} articles in ${int(f.outlets)} outlets named ${f.brand}`, summary: { headline: `${int(c.mentions)} articles in ${int(f.outlets)} outlets, net sentiment ${signed(c.net)}`, story: t ? `${t.name} was the largest subject, with ${int(t.mentions)} articles.` : '', good: `${int(c.positive)} articles were positive in tone.`, watch: i ? `${i.name}: ${int(i.mentions)} articles.` : `${int(c.negative)} articles were negative in tone.` }, days: { headline: d ? `Coverage peaked on ${shortDate(d.date)}` : 'Coverage by day', note: d ? `${int(d.total)} articles that day.` : '' },
      angles: { headline: t ? `${t.name} led the coverage` : 'What the coverage was about', note: t ? `${int(t.mentions)} articles, against ${int(t.prevMentions)} in the period before.` : '' }, stories: { headline: s ? `The widest story ran in ${int(s.outlets)} outlets` : 'Stories', items: f.stories.map((x) => ({ id: x.id, title: clampLines(x.title, 12, 5.2, 1) })) }, outlets: { headline: o ? `${o.author} ran the most articles: ${int(o.posts)}` : 'Outlets', note: '' },
      language: { headline: l ? `${l.name} articles make up ${pc(l.share)} of the coverage` : 'Languages', note: '' }, issues: { headline: i ? `${i.name} is the coverage to manage` : 'No issue stood out in the news', items: f.issues.map((x) => ({ name: x.name, level: 'Monitor', what: x.about, stance: 'Follow the coverage daily.' })) }, versus: { headline: `${f.brand} held ${pc(own.sov)} of news mentions`, note: `It was ${pc(own.sovPrev)} in the period before.` } };
  },
});
export const pictures = () => [];

export function slides({ facts: f, copy: c, theme, assets }) {
  const kit = createKit({ theme, assets, foot: `${theme.name}  ·  Media coverage report  ·  ${f.period.label}` }), { page, text, chart, table, legend, aside } = kit, own = f.versus.find((v) => v.own), cur = f.own.cur, name = dayNamer(f.daily);
  kit.cover({ title: 'Media coverage report', verdict: c.cover, period: f.period });

  page('The period in short', c.summary.headline, 'summary');
  kit.strip([{ label: 'Articles', value: int(cur.mentions), runs: f.own.mentionsChange === null ? [{ text: 'No earlier period' }] : [up(f.own.mentionsChange), { text: ` from ${int(f.own.prev.mentions)}` }], sub: `${int(f.storyCount)} different stories` }, { label: 'Outlets', value: int(f.outlets), runs: [{ text: `from ${int(f.outletsBefore)} in the period before` }], sub: 'News sites, print, TV and radio' },
    { label: 'Share of news voice', value: pc(own.sov), runs: [pts(own.sov - own.sovPrev), { text: ` from ${pc(own.sovPrev)}` }], sub: `Among ${f.versus.length} brands` }, { label: 'Net sentiment', value: signed(cur.net), runs: [pts(f.own.netChange), { text: ` from ${signed(f.own.prev.net)}` }], sub: `${int(cur.positive)} positive, ${int(cur.negative)} negative` }]);
  kit.columns([['The story they told', c.summary.story], ['What helped', c.summary.good], ['What to manage', c.summary.watch]]);

  page('Coverage day by day', c.days.headline, 'days');
  legend(M, 1.95, [['primary', f.lead || 'Lead story'], ['grey', 'All other coverage']]);
  chart(M, 2.3, 8.35, 4.4, { kind: 'columns', stacked: true, name: 'Articles by day', labels: f.daily.length <= 10, cats: f.daily.map((d) => (f.daily.length <= 10 ? `${name(d.date)}\n${int(d.total)}` : name(d.date))), series: [{ name: f.lead || 'Lead story', color: 'primary', label: 'white', values: f.daily.map((d) => d.lead) }, { name: 'All other coverage', color: 'grey', label: 'ink', values: f.daily.map((d) => d.rest) }], alt: `Articles per day: ${f.daily.map((d) => `${shortDate(d.date)} ${int(d.total)}`).join(', ')}` });
  const peak = f.daily.slice().sort((a, b) => b.total - a.total)[0];
  aside(9.45, 1.95, 3.28, { big: int(peak.total), label: `articles on ${shortDate(peak.date)}, the busiest day`, note: c.days.note });

  page('What the coverage was about', c.angles.headline, 'angles');
  const th = [...f.themes.slice(0, 8), f.other].filter((t) => t.mentions || t.prevMentions);
  legend(M, 1.95, [['grey', f.period.prevLabel], ['primary', f.period.label]]);
  chart(M, 2.3, 8.35, 4.45, { kind: 'bars', name: 'Articles by subject, now and before', cats: th.map((t) => t.name), labels: true, labelWidth: 2.5, series: [{ name: 'Before', color: 'grey', label: 'ink', values: th.map((t) => t.prevMentions) }, { name: 'This period', color: 'primary', label: 'ink', values: th.map((t) => t.mentions) }], alt: th.map((t) => `${t.name}: ${int(t.mentions)}, before ${int(t.prevMentions)}`).join('; ') });
  const g = f.themes.filter((t) => t.mentions >= 10).sort((a, b) => b.net - a.net)[0];
  aside(9.45, 1.95, 3.28, g ? { big: signed(g.net), label: `net sentiment on ${g.name}, the best of the subjects with 10 articles or more; all coverage: ${signed(cur.net)}`, note: c.angles.note } : { note: c.angles.note });

  page('Stories that travelled', c.stories.headline, 'stories');
  const st = f.stories.slice(0, 8);
  table(M, 1.98, CW, { name: 'Stories', rowH: Math.min(0.5, 4.3 / (st.length + 1)), cols: [6.4, 0.95, 0.95, 1.15, 1.35, 1.333], size: 12, head: ['Story', num('Outlets'), num('Articles'), num('First seen'), num('Tone'), num('Read')], rows: st.map((s) => [{ text: (c.stories.items.find((k) => k.id === s.id) || {}).title || s.title, bold: true, clamp: true }, num(int(s.outlets), { bold: true }), num(int(s.articles)), num(shortDate(s.first)), num(s.positive > s.negative ? 'Positive' : s.negative > s.positive ? 'Negative' : 'Neutral', { color: s.positive > s.negative ? 'pos' : s.negative > s.positive ? 'neg' : 'muted' }), num('Open article', { href: s.url, color: 'primary' })]) });
  text(M, 6.42, CW, 0.26, `Articles with near-identical headlines count as one story. ${int(f.once)} of ${int(f.storyCount)} stories ran in one outlet only. Tone is the more frequent one, positive or negative, among its articles.`, { size: 11, color: 'muted' });

  page('Who covered you', c.outlets.headline, 'outlets');
  const list = (x, h, l, last) => { text(x, 1.95, 5.9, 0.28, h, { size: 13, bold: true }); table(x, 2.24, 5.9, { name: h, rowH: 0.385, cols: [2.3, 0.8, 0.85, 1.95], size: 11, head: ['Outlet', num('Articles'), num(last), 'Mostly about'], rows: l.map((a) => [{ text: a.author, bold: true, clamp: true, href: a.url }, num(int(a.posts)), num(last === 'Net' ? signed(a.net) : compact(a.audience)), { text: a.about || '–', color: 'muted', clamp: true }]) }); };
  list(M, 'Most articles', f.most, 'Net'); list(M + CW - 5.9, 'Largest audience', f.largest, 'Audience');
  text(M, 5.85, CW, 0.85, c.outlets.note, { size: fitSize(c.outlets.note, [14, 13, 12], CW, 0.85), name: 'Reading' });

  page('Languages of the coverage', c.language.headline, 'language');
  const lg = f.languages;
  legend(M, 1.95, [['grey', f.period.prevLabel], ['primary', f.period.label]]);
  chart(M, 2.3, 8.35, 4.45, { kind: 'bars', name: 'Articles by language, now and before', cats: lg.map((l) => l.name), labels: true, labelWidth: 1.5, series: [{ name: 'Before', color: 'grey', label: 'ink', values: lg.map((l) => l.prev) }, { name: 'This period', color: 'primary', label: 'ink', values: lg.map((l) => l.mentions) }], alt: lg.map((l) => `${l.name}: ${int(l.mentions)}, before ${int(l.prev)}`).join('; ') });
  if (lg[0]) aside(9.45, 1.95, 3.28, { big: pc(lg[0].share), label: `of articles are in ${lg[0].name}`, note: c.language.note });

  page('Coverage to manage', c.issues.headline, 'issues'); kit.issueRows(f.issues, c.issues.items, dates(f));
  page('Against competitors in the news', c.versus.headline, 'versus'); kit.versusBlock(f, c.versus.note, { engagement: false, unit: 'Articles' });
  if (c.actions.items.length) { page('What to do next', c.actions.headline, 'actions'); kit.actions(c.actions.items); }
  const D = DEFS(f, 'articles');
  kit.about([D.period, ['Articles', `Items on news sites, in print, on TV and on radio that name ${f.brand}: ${int(cur.mentions)}. An article that names the brand in passing counts too.`], ['Audience', 'An estimate by DXT360 of how many people an outlet can reach. It says nothing about how many read an article.'], D.sov, D.net, D.language], { title: 'How subjects were counted', how: 'Every article was read by software and filed under the one subject it is mainly about, and under an issue when it reports on it. These are the same subjects as in the brand performance report.', list: f.themes.slice(0, 8) });
  return kit.finish();
}
