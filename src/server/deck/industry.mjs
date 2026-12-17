// Industry Trends: what the whole category talks about, what is rising, and where the brand has room.
import { createKit, num, up, pts, CW, M } from './kit.mjs';
import { int, pc, signed, signedPc, perPost, fitSize, clampLines, textHeight } from './text.mjs';
import { stats, change, pct, shortDate } from './facts.mjs';
import { wordsFrom } from './words.mjs';
import { whole, each } from './copy.mjs';
import { languages, topPosts, groupBy, seePost, seeStats, DEFS } from './parts.mjs';

export function facts(ctx) {
  const base = ctx.base(), { topics, topic } = ctx.category;
  // One post counts once here, however many brands it names; posts that only share a brand's name are left out.
  const by = new Map(); for (const m of [...ctx.posts, ...ctx.rivals.flatMap((r) => r.posts)]) by.set(m.id, m);
  const all = [...by.values()], posts = all.filter((m) => topic.get(m.id) !== -2), inCur = (m) => m.ts >= ctx.P.start, cur = posts.filter(inCur), prev = posts.filter((m) => !inCur(m));
  const mine = new Set(ctx.posts.map((m) => m.id)), a = stats(cur), b = stats(prev), ownShare = pct(cur.filter((m) => mine.has(m.id)).length, cur.length);
  const brandNames = [ctx.brand, ...ctx.rivals.map((r) => r.name)], isBrand = brandNames.map((n) => ctx.ownedBy(n));
  const group = (m) => (isBrand.some((f) => f(m)) ? 'brands' : { media: 'media', org: 'org' }[ctx.typeOf(m.channelId, m.author, m.handle).type] || 'people');
  const days = base.daily.map((d) => d.date);
  const list = topics.map((t, i) => {
    const l = cur.filter((m) => topic.get(m.id) === i), p = prev.filter((m) => topic.get(m.id) === i), s = stats(l), g = groupBy(l, group), n = (k) => (g.get(k) || []).length;
    const tags = new Map(); for (const m of l) for (const h of new Set((m.full || m.text || '').toLowerCase().match(/#[\p{L}\p{N}\p{M}_]+/gu) || [])) tags.set(h, (tags.get(h) || 0) + 1);
    const tag = [...tags].sort((x, y) => y[1] - x[1])[0], own = l.filter((m) => mine.has(m.id)).length, share = pct(own, l.length);
    const lead = ctx.rivals.map((r) => { const ids = new Set(r.posts.map((m) => m.id)); return { name: r.name, n: l.filter((m) => ids.has(m.id)).length }; }).sort((x, y) => y.n - x.n)[0];
    const ch = change(s.mentions, p.length);
    // The tag is a plain rule, so it can be checked: tone first, then growth against the brand's share of the topic.
    const room = s.mentions < 10 ? 'Too small to judge' : s.net < 0 ? 'Handle with care' : share >= ownShare ? 'Your ground' : ch === null || ch > 0 ? 'Room to grow' : 'Watch';
    return { name: t.name, about: t.about, ...s, share: pct(s.mentions, a.mentions), shareEngagement: pct(s.engagement, a.engagement), perPost: l.length ? s.engagement / l.length : 0, prev: p.length, sharePrev: pct(p.length, prev.length), change: ch, gain: l.length - p.length, daily: days.map((d) => l.filter((m) => m.date === d).length),
      who: { brands: pct(n('brands'), l.length), media: pct(n('media'), l.length), people: pct(n('people'), l.length), org: pct(n('org'), l.length) }, own, ownShare: share, rival: lead && lead.n ? { name: lead.name, mentions: lead.n, share: pct(lead.n, l.length) } : null, room,
      hashtag: tag && tag[1] >= l.length * 0.15 ? { name: tag[0], mentions: tag[1], share: pct(tag[1], l.length) } : null, top: topPosts(l, 4) };
  }).filter((t) => t.mentions || t.prev).sort((x, y) => y.mentions - x.mentions);
  const rest = stats(cur.filter((m) => !(topic.get(m.id) >= 0)));
  const rising = list.filter((t) => t.gain > 0 && t.mentions >= 10).sort((x, y) => y.gain - x.gain).slice(0, 3), cooling = list.filter((t) => t.gain < 0 && t.prev >= 10).sort((x, y) => x.gain - y.gain).slice(0, 3);
  const langs = languages(cur, prev).slice(0, 7).map((l) => { const n = list.map((t, i) => ({ name: t.name, n: 0 })); for (const m of cur) if (topic.get(m.id) >= 0) { const at = list.findIndex((t) => t.name === topics[topic.get(m.id)].name); if (at >= 0 && langOf(m) === l.name) n[at].n++; } const best = n.sort((x, y) => y.n - x.n)[0]; return { ...l, topic: best?.n ? best.name : null }; });
  return { v: 1, brand: base.brand, brands: brandNames, tz: base.tz, read: topic.size, period: base.period, days, left: all.filter((m) => inCur(m) && topic.get(m.id) === -2).length, own: { cur: a, prev: b, mentionsChange: change(a.mentions, b.mentions), engagementChange: change(a.engagement, b.engagement), netChange: a.net - b.net, perPost: a.mentions ? a.engagement / a.mentions : 0 },
    ownShare, ownMentions: cur.filter((m) => mine.has(m.id)).length, topics: list, other: { ...rest, share: pct(rest.mentions, a.mentions) }, rising: rising.map((t) => t.name), cooling: cooling.map((t) => t.name), languages: langs, versus: base.versus };
}
const langOf = (m) => languages([m], []).map((x) => x.name)[0] || null;
const movers = (f) => [...f.rising, ...f.cooling];
const spotlights = (f) => { const t = f.topics.filter((x) => f.rising.includes(x.name) && x.top[0]?.engagement > 0); return [...t, ...f.topics.filter((x) => !t.includes(x) && x.top[0]?.engagement > 0).sort((a, b) => b.engagement - a.engagement)].slice(0, 3); };
export const words = wordsFrom({
  fields: { cover: [110, 'the main shift in the category'], 'summary.headline': [95], 'summary.rising': [230, 'what is rising and what drives it'], 'summary.cooling': [230, 'what is losing attention'], 'summary.room': [230, 'where the client has room'],
    'topics.headline': [95], 'topics.note': [260], 'movers.headline': [95], 'spotlight.headline': [95], 'who.headline': [95, 'who shapes each topic'], 'who.note': [260], 'tone.headline': [95], 'tone.note': [300, 'what people welcome and what worries them'],
    'room.headline': [95, 'the topic the client should take, and the one to leave'], 'language.headline': [95], 'language.note': [260] },
  lists: { 'movers.items': { key: 'name', of: movers, fields: { why: [130, 'what is behind the rise or fall, from the posts'] } }, 'spotlight.items': { key: 'name', of: (f) => spotlights(f).map((t) => t.name), fields: { claim: [60, 'the point in one line', true], what: [230, 'what is being said and by whom'], use: [110, 'how the client could use it'] } },
    'room.items': { key: 'name', of: (f) => f.topics.slice(0, 8).map((t) => t.name), fields: { angle: [75, 'the angle for the client, or why to stay out'] } } },
  rules: ['This report is about the category, not about the client\'s own results. Speak about the topics; name brands only as examples.', 'When one hashtag makes up much of a topic ("hashtag"), say that the rise comes from it.', 'A language is not a country.', 'A period of days can show a burst, not a lasting trend: do not predict.'],
  sheet: (f) => ({ brand: f.brand, period: f.period.label, previousPeriod: f.period.prevLabel, category: `posts about ${f.brands.join(', ')}`, all: { ...seeStats(f.own.cur), mentionsBefore: f.own.prev.mentions, mentionsChangePercent: Math.round(f.own.mentionsChange ?? 0), engagementBefore: f.own.prev.engagement, engagementChangePercent: Math.round(f.own.engagementChange ?? 0), netSentimentBefore: whole(f.own.prev.net) }, clientShareOfMentionsPercent: whole(f.ownShare),
    rising: f.rising, cooling: f.cooling, topics: f.topics.map((t) => ({ name: t.name, about: t.about, ...seeStats(t), mentionsBefore: t.prev, gain: t.gain, changePercent: t.change === null ? null : Math.round(t.change), shareOfCategoryPercent: whole(t.share), shareBeforePercent: whole(t.sharePrev), engagementPerMention: each(t.perPost), fromPercent: { brandAccounts: whole(t.who.brands), media: whole(t.who.media), people: whole(t.who.people), otherOrganisations: whole(t.who.org) }, clientSharePercent: whole(t.ownShare), strongestCompetitor: t.rival ? `${t.rival.name} ${whole(t.rival.share)}%` : null, tag: t.room, hashtag: t.hashtag ? { name: t.hashtag.name, mentions: t.hashtag.mentions, sharePercent: whole(t.hashtag.share) } : undefined, posts: t.top.map(seePost) })),
    languages: f.languages.map((l) => ({ name: l.name, mentions: l.mentions, before: l.prev, sharePercent: whole(l.share), netSentiment: whole(l.net), mostAbout: l.topic })) }),
  plain: (f) => {
    const t = f.topics, t0 = t[0], up0 = t.find((x) => x.name === f.rising[0]), dn = t.find((x) => x.name === f.cooling[0]), rm = t.find((x) => x.room === 'Room to grow'), news = t.slice().sort((a, b) => b.who.media - a.who.media)[0], good = t.filter((x) => x.mentions >= 10).sort((a, b) => b.net - a.net)[0], l0 = f.languages[0];
    const g = (x) => `${int(x.mentions)} mentions against ${int(x.prev)} in the period before`;
    return { cover: up0 ? `${up0.name} gained the most in the category` : `${t0.name} led the category`, summary: { headline: `The category drew ${int(f.own.cur.mentions)} mentions and ${int(f.own.cur.engagement)} engagements`, rising: up0 ? `${up0.name}: ${g(up0)}.` : 'No topic grew clearly.', cooling: dn ? `${dn.name}: ${g(dn)}.` : 'No topic fell clearly.', room: rm ? `${rm.name}: ${f.brand} is in ${pc(rm.ownShare)} of the mentions, against ${pc(f.ownShare)} across the category.` : `${f.brand} is in ${pc(f.ownShare)} of all mentions.` },
      topics: { headline: `${t0.name} is the largest topic, with ${pc(t0.share)} of mentions`, note: `${t0.name}: ${g(t0)}.` }, movers: { headline: up0 ? `${up0.name} rose the most${dn ? `, ${dn.name} fell the most` : ''}` : 'What moved', items: movers(f).map((n) => ({ name: n, why: `${g(t.find((x) => x.name === n))}.` })) },
      spotlight: { headline: 'Three topics to know', items: spotlights(f).map((x) => ({ name: x.name, claim: `${int(x.engagement)} engagements`, what: `${int(x.mentions)} mentions: ${int(x.positive)} positive, ${int(x.negative)} negative.`, use: `${f.brand} is in ${pc(x.ownShare)} of them.` })) },
      who: { headline: `News media lead on ${news.name}`, note: `${pc(news.who.media)} of its mentions come from news and media.` }, tone: { headline: good ? `${good.name} has the best net sentiment, ${signed(good.net)}` : 'How people feel', note: '' }, room: { headline: rm ? `${rm.name} has room for ${f.brand}` : 'Where the brand stands in each topic', items: t.slice(0, 8).map((x) => ({ name: x.name, angle: x.about })) },
      language: { headline: l0 ? `${l0.name} posts make up ${pc(l0.share)} of the conversation` : 'Languages', note: l0?.topic ? `They are mostly about ${l0.topic}.` : '' } };
  },
});
export const pictures = (f) => spotlights(f).map((t, i) => [`post${i}`, ...t.top.map((p) => p.id)]);

export function slides({ facts: f, copy: c, theme, assets, pictures = {} }) {
  const kit = createKit({ theme, assets, foot: `${theme.name}  ·  Industry trends  ·  ${f.period.label}` }), { page, text, rect, image, chart, table, legend, aside } = kit;
  const T = (n) => f.topics.find((t) => t.name === n), tp = f.topics.slice(0, 9);
  kit.cover({ title: 'Industry trends', verdict: c.cover, period: f.period });

  page('The category in short', c.summary.headline, 'summary');
  const r0 = T(f.rising[0]);
  kit.tiles4([{ label: 'Mentions in the category', value: int(f.own.cur.mentions), runs: f.own.mentionsChange === null ? [{ text: 'No earlier period' }] : [up(f.own.mentionsChange, true, true), { text: ` from ${int(f.own.prev.mentions)}` }], sub: clampLines(`About ${f.brands.join(', ')}; one post counts once`, 11, 2.3, 3) },
    { label: 'Engagement', value: int(f.own.cur.engagement), runs: f.own.engagementChange === null ? [{ text: 'No earlier period' }] : [up(f.own.engagementChange, true, true), { text: ` from ${int(f.own.prev.engagement)}` }], sub: `${perPost(f.own.perPost)} per mention` },
    { label: 'Fastest-growing topic', value: r0 ? `+${int(r0.gain)}` : '–', runs: [{ text: r0 ? clampLines(r0.name, 12, 2.3, 1, true) : 'None', bold: true, color: 'ink' }], sub: r0 ? `${int(r0.mentions)} mentions, from ${int(r0.prev)} in the period before` : 'No topic grew clearly' },
    { label: `${theme.name}’s part`, value: pc(f.ownShare), runs: [{ text: `${int(f.ownMentions)} mentions name ${theme.name}` }], sub: 'Share of all mentions in the category' }]);
  kit.points([['What is rising', c.summary.rising], ['What is cooling', c.summary.cooling], [`Where ${theme.name} has room`, c.summary.room]]);

  page('What the category talks about', c.topics.headline, 'topics');
  legend(M, 1.95, [['grey', f.period.prevLabel], ['primary', f.period.label]]);
  chart(M, 2.3, 8.35, 4.45, { kind: 'bars', name: 'Topics, mentions now and before', cats: tp.map((t) => t.name), labels: true, labelWidth: 2.7, series: [{ name: 'Before', color: 'grey', label: 'ink', values: tp.map((t) => t.prev) }, { name: 'This period', color: 'primary', label: 'ink', values: tp.map((t) => t.mentions) }], alt: tp.map((t) => `${t.name}: ${int(t.mentions)}, before ${int(t.prev)}`).join('; ') });
  aside(9.45, 1.95, 3.28, { big: pc(f.topics[0].share), label: `of mentions are about ${f.topics[0].name}, against ${pc(f.topics[0].sharePrev)} in the period before`, note: c.topics.note });

  page('What moved', c.movers.headline, 'movers');
  [['Rising', f.rising, 'pos', M], ['Cooling', f.cooling, 'neg', M + CW / 2 + 0.15]].forEach(([h, names, color, x]) => {
    const w = CW / 2 - 0.15; text(x, 1.95, w, 0.3, h, { size: 15, bold: true });
    if (!names.length) text(x, 2.4, w, 0.3, 'No topic moved clearly this way.', { size: 13, color: 'muted' });
    names.forEach((n, i) => {
      const t = T(n), y = 2.36 + i * 1.46, k = c.movers.items.find((z) => z.name === n) || {}; rect(x, y, w, 1.36, 'soft');
      text(x + 0.2, y + 0.16, 1.6, 0.5, t.change === null ? 'New' : signedPc(t.change), { size: 26, bold: true, color }); text(x + 0.2, y + 0.72, 1.6, 0.42, `${int(t.mentions)} mentions, from ${int(t.prev)}`, { size: 10.5, color: 'muted' });
      text(x + 1.95, y + 0.16, w - 2.15, 0.26, clampLines(t.name, 14, w - 2.15, 1, true), { size: 14, bold: true }); text(x + 1.95, y + 0.47, w - 2.15, 0.8, k.why, { size: fitSize(k.why || '', [12.5, 12, 11.5, 11], w - 2.15, 0.8) });
    });
  });

  const sp = spotlights(f);
  if (sp.length) {
    page('Topics to know', c.spotlight.headline, 'spotlight');
    const w = (CW - (3 - 1) * 0.3) / 3;
    sp.forEach((t, i) => {
      const x = M + i * (w + 0.3), k = c.spotlight.items.find((z) => z.name === t.name) || {}, key = `post${i}`, p = t.top.find((q) => q.id === pictures[key]) || t.top[0];
      if (assets[key]) image(x, 1.98, w, 1.75, key, `Picture from a post on ${t.name}`, { focus: 0.35, href: p.url }); else { rect(x, 1.98, w, 1.75, 'soft'); text(x + 0.2, 2.14, w - 0.4, 1.45, clampLines(p.text, 13, w - 0.4, 6), { size: 13, color: 'muted' }); }
      text(x, 3.84, w, 0.24, { runs: [{ text: clampLines(t.name, 12, w - 1.2, 1, true), bold: true, color: 'primary' }, { text: `  ${int(t.mentions)} mentions`, color: 'muted' }] }, { size: 12 });
      const ts = fitSize(k.claim || '', [16, 15, 14, 13], w, 0.56, true), th = textHeight([{ text: k.claim || '', size: ts, bold: true }], w); text(x, 4.12, w, th + 0.04, k.claim, { size: ts, bold: true });
      const uh = 0.68, wh = 6.7 - uh - 4.22 - th - 0.08; text(x, 4.2 + th, w, wh, k.what, { size: fitSize(k.what || '', [13, 12.5, 12, 11.5, 11], w, wh) });
      text(x, 6.7 - uh, w, uh, { runs: [{ text: 'Use it: ', bold: true }, { text: k.use || '' }] }, { size: fitSize(`Use it: ${k.use || ''}`, [12, 11.5, 11], w, uh) });
    });
  }

  page('Who shapes each topic', c.who.headline, 'who');
  const G = [['Brand accounts', 'primary', 'white', 'brands'], ['People and creators', 'p3', 'ink', 'people'], ['News and media', 'grey', 'ink', 'media'], ['Clubs, partners and others', 'line', 'ink', 'org']];
  legend(M, 1.95, G.map(([n, col]) => [col, n]));
  chart(M, 2.3, 8.35, 4.45, { kind: 'bars', stacked: true, name: 'Who posts on each topic', cats: tp.map((t) => t.name), labels: true, format: 'pct', labelWidth: 2.7, series: G.map(([name, color, label, k]) => ({ name, color, label, values: tp.map((t) => t.who[k]) })), alt: tp.map((t) => `${t.name}: ${G.map(([n, , , k]) => `${n} ${pc(t.who[k])}`).join(', ')}`).join('; ') });
  const nw = tp.filter((t) => t.mentions >= 10).sort((a, b) => b.who.media - a.who.media)[0] || tp[0];
  aside(9.45, 1.95, 3.28, { big: pc(nw.who.media), label: `of mentions on ${nw.name} come from news and media`, note: c.who.note });

  page('How people feel', c.tone.headline, 'tone');
  kit.toneBars([...f.topics.slice(0, 8), { name: 'Everything else', ...f.other }]);
  const gd = tp.filter((t) => t.mentions >= 10), hi = gd.slice().sort((a, b) => b.net - a.net)[0], lo = gd.slice().sort((a, b) => a.net - b.net)[0];
  [[hi, 'Best received', 'pos'], [lo, 'Most criticised', 'neg']].forEach(([t, h, color], i) => { if (!t) return; const x = 8.35 + i * 2.28, w = 2.1; rect(x, 1.98, w, 1.75, 'soft'); text(x + 0.16, 2.1, w - 0.32, 0.24, h, { size: 11, bold: true, color }); text(x + 0.16, 2.36, w - 0.32, 0.55, signed(t.net), { size: 28, bold: true }); text(x + 0.16, 2.94, w - 0.32, 0.62, t.name, { size: fitSize(t.name, [12, 11], w - 0.32, 0.6), color: 'muted' }); });
  text(8.35, 4.0, 4.38, 2.7, c.tone.note, { size: fitSize(c.tone.note, [15, 14, 13, 12], 4.38, 2.7), name: 'Reading' });

  page(`Where ${theme.name} stands`, c.room.headline, 'room');
  const rm = f.topics.slice(0, 8), col = { 'Your ground': 'ink', 'Room to grow': 'primary', 'Handle with care': 'neg' };
  table(M, 1.98, CW, { name: 'Room in each topic', rowH: Math.min(0.5, 4.3 / (rm.length + 1)), cols: [2.75, 1.1, 1.05, 1.15, 1.45, 1.75, 2.883], size: 12, head: ['Topic', num('Mentions'), num('Change'), num('Net sentiment'), num(`${theme.name}’s share`), 'Position', 'Angle'],
    rows: rm.map((t) => [{ text: t.name, bold: true, clamp: true }, num(int(t.mentions)), num(t.change === null ? 'new' : t.prev < 20 ? `from ${t.prev}` : signedPc(t.change)), num(signed(t.net)), num(pc(t.ownShare), { bold: true }), { text: `   ${t.room}`, bold: true, color: col[t.room] || 'muted' }, { text: (c.room.items.find((k) => k.name === t.name) || {}).angle || '', clamp: true }]) });
  text(M, 6.33, CW, 0.38, `${theme.name} is in ${pc(f.ownShare)} of the category’s mentions. Your ground: at or above that share. Room to grow: below it, on a topic that is growing and not negative. Handle with care: more negative than positive.`, { size: 10.5, color: 'muted' });

  page('Languages of the conversation', c.language.headline, 'language');
  const lg = f.languages;
  table(M, 1.98, 8.35, { name: 'Languages', rowH: Math.min(0.54, 4.5 / (lg.length + 1)), cols: [1.6, 1.1, 1.1, 1.1, 1.15, 2.3], size: 12, head: ['Language', num('Mentions'), num('Share'), num('Before'), num('Net sentiment'), '   Most about'], rows: lg.map((l) => [{ text: l.name, bold: true }, num(int(l.mentions)), num(pc(l.share)), num(pc(l.prevShare), { color: 'muted' }), num(signed(l.net)), { text: `   ${l.topic || '–'}`, clamp: true }]) });
  if (lg[0]) aside(9.45, 1.95, 3.28, { big: pc(lg[0].share), label: `of mentions are in ${lg[0].name}, against ${pc(lg[0].prevShare)} in the period before`, note: c.language.note });

  if (c.actions.items.length) { page('What to do next', c.actions.headline, 'actions'); kit.actions(c.actions.items); }
  const D = DEFS(f);
  kit.about([D.period, ['Category', `Mentions of ${f.brands.join(', ')} together, each post counted once${f.left ? `. ${int(f.left)} posts that only share a brand's name are left out` : ''}. Other makers appear only where they are named with these brands.`], D.engagement, D.net, D.language], { title: 'How topics were counted', how: 'Every mention of both periods was read by software and filed under the one topic it is mainly about, so the change compares like with like.', list: f.topics });
  return kit.finish();
}
