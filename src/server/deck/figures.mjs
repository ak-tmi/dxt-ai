// Spokesperson & Figure: who speaks for the brand, who speaks about it, where nobody spoke, and who to put forward.
import { createKit, num, shortName, CW, M } from './kit.mjs';
import { int, pc, signed, fitSize, clampLines } from './text.mjs';
import { stats, pct, termMatcher, postText, top3 } from './facts.mjs';
import { wordsFrom } from './words.mjs';
import { whole } from './copy.mjs';
import { NEWS, outletName, groupBy, topPosts, seeBase, seePost, DEFS } from './parts.mjs';

const GROUPS = { brand: 'Speaks for the brand', partner: 'Partner', government: 'Government', expert: 'Expert', business: 'Other company', rival: 'Competitor', celebrity: 'Public figure' };
// The AI's list of people, cleaned: known groups, real spellings. Names come from DXT360's own field and the posts.
export function peopleFrom(j, brands) {
  const s = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n), seen = new Set();
  return (Array.isArray(j?.people) ? j.people : []).map((p) => ({ name: s(p?.name, 48), role: s(p?.role, 70), group: GROUPS[p?.group] ? p.group : 'business', speaksFor: brands.includes(p?.speaksFor) ? p.speaksFor : null, names: [...new Set([p?.name, ...(Array.isArray(p?.names) ? p.names : [])].map((x) => s(x, 50)).filter((x) => x.length > 2))].slice(0, 7) }))
    .filter((p) => p.name && !/\(\d{1,2}\)/.test(p.name) && !seen.has(p.name.toLowerCase()) && seen.add(p.name.toLowerCase())).slice(0, 45);
}
export function facts(ctx) {
  const base = ctx.base(), news = (m) => NEWS.has(m.channelId), inCur = (m) => m.ts >= ctx.P.start;
  const around = (m, p) => { const t = `${m.title ? `${m.title}. ` : ''}${m.full || m.text}`.replace(/\s+/g, ' '), low = t.toLowerCase(), at = Math.min(...p.names.map((n) => low.indexOf(n.toLowerCase())).filter((i) => i >= 0)); return Number.isFinite(at) ? t.slice(Math.max(0, at - 220), at + 380) : t.slice(0, 400); };
  const measure = (posts) => ctx.people.map((p) => {
    const on = termMatcher(p.names), quotes = (m) => news(m) && (m.spokespersons || []).some((x) => on(String(x).normalize('NFC').toLowerCase())), l = posts.filter((m) => on(postText(m)) || quotes(m)), now = l.filter(inCur), q = now.filter(quotes), s = stats(now);
    return { ...p, quoted: q.length, quotedBefore: l.filter((m) => !inCur(m) && quotes(m)).length, outlets: groupBy(q, (m) => m.author.trim().toLowerCase()).size, quoteTone: stats(q), named: now.length, namedBefore: l.length - now.length, ...s, mentions: now.length, channels: top3(now), said: q.sort((a, b) => b.metrics.reach - a.metrics.reach).slice(0, 4).map((m) => ({ outlet: outletName(m).trim(), date: m.date, url: m.url, text: around(m, p) })), top: topPosts(now, 2), ids: q.map((m) => m.id) };
  });
  const own = measure(ctx.posts), artNow = ctx.posts.filter((m) => news(m) && inCur(m)), quotedIds = new Set(own.flatMap((p) => p.ids)), ownIds = new Set(own.filter((p) => p.speaksFor === ctx.brand).flatMap((p) => p.ids));
  const artPrev = ctx.posts.filter((m) => news(m) && !inCur(m)), prevOwn = new Set(); for (const p of ctx.people.filter((x) => x.speaksFor === ctx.brand)) { const on = termMatcher(p.names); for (const m of artPrev) if ((m.spokespersons || []).some((x) => on(String(x).normalize('NFC').toLowerCase()))) prevOwn.add(m.id); }
  // Every brand on the same footing: articles about the brand that quote somebody who speaks for it.
  const brands = [{ name: ctx.brand, own: true, posts: ctx.posts }, ...ctx.rivals.map((r) => ({ ...r, own: false }))].map((b) => {
    const art = b.posts.filter((m) => news(m) && inCur(m)), by = ctx.people.filter((p) => p.speaksFor === b.name).map((p) => { const on = termMatcher(p.names), l = art.filter((m) => (m.spokespersons || []).some((x) => on(String(x).normalize('NFC').toLowerCase()))); return { name: p.name, role: p.role, quoted: l.length, ids: l.map((m) => m.id) }; }).filter((p) => p.quoted).sort((x, y) => y.quoted - x.quoted);
    const with_ = new Set(by.flatMap((p) => p.ids)).size; return { name: b.name, own: b.own, articles: art.length, withVoice: with_, share: pct(with_, art.length), people: by.slice(0, 3).map(({ ids, ...p }) => p) };
  });
  const gaps = base.themes.map((t) => { const set = ctx.themePosts(t.name), l = artNow.filter((m) => set.has(m.id)); return { name: t.name, articles: l.length, withOwn: l.filter((m) => ownIds.has(m.id)).length, withOther: l.filter((m) => quotedIds.has(m.id) && !ownIds.has(m.id)).length, net: stats(l).net }; }).filter((t) => t.articles >= 10).sort((a, b) => b.articles - a.articles).slice(0, 8);
  const clean = ({ ids, ...p }) => p, quoted = own.filter((p) => p.quoted).sort((a, b) => b.quoted - a.quoted || b.outlets - a.outlets);
  return { v: 1, brand: base.brand, tz: base.tz, read: ctx.people.length, period: base.period, own: base.own, versus: base.versus, articles: artNow.length, withQuote: quotedIds.size, withOwn: ownIds.size, withOwnBefore: prevOwn.size, articlesBefore: artPrev.length,
    quoted: quoted.slice(0, 10).map(clean), spokes: quoted.filter((p) => p.speaksFor === ctx.brand).slice(0, 4).map(clean), spokesCount: quoted.filter((p) => p.speaksFor === ctx.brand).length, quotedCount: quoted.length, others: ['government', 'expert', 'partner', 'business', 'celebrity'].map((id) => ({ id, people: quoted.filter((p) => p.group === id).slice(0, 4).map(clean), articles: new Set(quoted.filter((p) => p.group === id).flatMap((p) => p.ids)).size })).filter((g) => g.people.length).sort((a, b) => b.articles - a.articles).slice(0, 4),
    figures: own.filter((p) => p.speaksFor === null && p.named >= 3).sort((a, b) => b.engagement - a.engagement || b.named - a.named).slice(0, 8).map(clean), brands, gaps };
}
const OTHERS = { government: 'Government and police', expert: 'Analysts and experts', partner: 'Partners', business: 'Other companies', celebrity: 'Artists and athletes' };
const seePerson = (p) => ({ name: p.name, role: p.role, kind: GROUPS[p.group], articlesQuoting: p.quoted, before: p.quotedBefore, outlets: p.outlets, netSentimentOfThoseArticles: whole(p.quoteTone.net), said: p.said.map((x) => ({ outlet: x.outlet, date: x.date, text: x.text })) });
export const words = wordsFrom({
  fields: { cover: [110, 'the verdict on who speaks for and about the brand'], 'summary.headline': [95], 'summary.voice': [230, 'how visible the brand\'s own people were'], 'summary.others': [230, 'who else shaped the story'], 'summary.gap': [230, 'where a voice was missing'], 'quoted.headline': [95], 'quoted.note': [260], 'spokes.headline': [95], 'others.headline': [95], 'others.note': [230],
    'figures.headline': [95], 'figures.note': [230, 'which names bring attention, and whether that helps'], 'brands.headline': [95], 'brands.note': [260], 'gaps.headline': [95, 'the subject that needs a spokesperson'], 'gaps.note': [260] },
  lists: { 'spokes.items': { key: 'name', of: (f) => f.spokes.map((p) => p.name), fields: { said: [210, 'what the person was reported to say'], next: [85, 'how to use this person next'] } } },
  rules: ['This report is about people in their public role. Never comment on their private life, health, looks or beliefs, and never guess a motive.', 'Report what a person is quoted as saying as their words in the media, in your own phrasing. Do not put words in quotation marks.', 'An article about several subjects can quote someone on another subject: say so when the quote is not about the brand.', 'Sentiment belongs to the articles or posts, not to the person.'],
  sheet: (f) => ({ ...seeBase(f), newsArticles: f.articles, articlesQuotingAnIdentifiedPerson: f.withQuote, shareQuotingPercent: whole(pct(f.withQuote, f.articles)), articlesQuotingOurPeople: f.withOwn, shareQuotingOurPeoplePercent: whole(pct(f.withOwn, f.articles)), before: { newsArticles: f.articlesBefore, articlesQuotingOurPeople: f.withOwnBefore, sharePercent: whole(pct(f.withOwnBefore, f.articlesBefore)) }, peopleQuoted: f.quotedCount, ourPeopleQuoted: f.spokesCount,
    ourSpokespeople: f.spokes.map(seePerson), mostQuoted: f.quoted.map((p) => ({ ...seePerson(p), said: p.said.slice(0, 1).map((x) => x.text.slice(0, 260)) })), otherVoices: f.others.map((g) => ({ group: OTHERS[g.id], articles: g.articles, people: g.people.map((p) => ({ name: p.name, role: p.role, articles: p.quoted, said: p.said.slice(0, 1).map((x) => x.text) })) })),
    namedInPosts: f.figures.map((p) => ({ name: p.name, role: p.role, mentions: p.named, before: p.namedBefore, engagement: p.engagement, netSentimentOfThosePosts: whole(p.net), channels: p.channels.map((c) => `${c.name} ${c.count}`), posts: p.top.map(seePost) })), brands: f.brands.map((b) => ({ name: b.name, newsArticles: b.articles, quotingItsOwnPeople: b.withVoice, sharePercent: whole(b.share), people: b.people })), subjects: f.gaps.map((g) => ({ name: g.name, articles: g.articles, quotingOurPeople: g.withOwn, quotingOthersOnly: g.withOther, netSentiment: whole(g.net) })) }),
  plain: (f) => {
    const a = f.quoted[0], s = f.spokes[0], g = f.gaps.slice().sort((x, y) => x.withOwn / x.articles - y.withOwn / y.articles || y.articles - x.articles)[0], o = f.others[0], fg = f.figures[0], b = f.brands.slice().sort((x, y) => y.share - x.share)[0], own = f.brands.find((x) => x.own);
    return { cover: `${int(f.withOwn)} of ${int(f.articles)} articles quote someone who speaks for ${f.brand}`, summary: { headline: `${f.brand}’s own people are quoted in ${pc(pct(f.withOwn, f.articles))} of its news articles`, voice: s ? `${s.name} is quoted most often for ${f.brand}: ${int(s.quoted)} articles, against ${int(s.quotedBefore)} in the period before.` : `No ${f.brand} spokesperson was quoted.`, others: o ? `${OTHERS[o.id]} are quoted in ${int(o.articles)} articles.` : '', gap: g ? `${g.name}: ${int(g.withOwn)} of ${int(g.articles)} articles quote someone from ${f.brand}.` : '' },
      quoted: { headline: a ? `${a.name} is the most quoted person` : 'Nobody was quoted', note: a ? `${int(a.quoted)} articles in ${int(a.outlets)} outlets.` : '' }, spokes: { headline: s ? `${s.name} speaks for ${f.brand} most often` : `No ${f.brand} spokesperson was quoted`, items: f.spokes.map((p) => ({ name: p.name, said: `Quoted in ${int(p.quoted)} articles in ${int(p.outlets)} outlets.`, next: `${int(p.quotedBefore)} articles in the period before.` })) }, others: { headline: o ? `${OTHERS[o.id]} are the other voices heard most` : 'Other voices', note: '' },
      figures: { headline: fg ? `Posts naming ${fg.name} earned the most engagement` : 'Public figures', note: fg ? `${int(fg.engagement)} engagements from ${int(fg.named)} mentions.` : '' }, brands: { headline: b ? `${b.name} is quoted in ${pc(b.share)} of its own coverage` : 'Against competitors', note: `${f.brand}: ${int(own.withVoice)} of ${int(own.articles)} articles.` }, gaps: { headline: g ? `${g.name} had the fewest ${f.brand} voices` : 'Subjects without a voice', note: g ? `${int(g.withOwn)} of ${int(g.articles)} articles quote someone from ${f.brand}.` : '' } };
  },
});
export const pictures = () => [];

export function slides({ facts: f, copy: c, theme, assets }) {
  const kit = createKit({ theme, assets, foot: `${theme.name}  ·  Spokespeople and public figures  ·  ${f.period.label}` }), { page, text, rect, chart, table, legend, aside } = kit;
  kit.cover({ title: 'Spokespeople and public figures', verdict: c.cover, period: f.period });

  page('The period in short', c.summary.headline, 'summary');
  const sh = pct(f.withOwn, f.articles), shB = pct(f.withOwnBefore, f.articlesBefore);
  kit.tiles4([{ label: `Articles quoting ${theme.name}`, value: int(f.withOwn), runs: [{ text: `from ${int(f.withOwnBefore)} in the period before` }], sub: `${pc(sh)} of ${int(f.articles)} news articles, from ${pc(shB)}` }, { label: `${theme.name} people quoted`, value: int(f.spokesCount), runs: [{ text: `of ${int(f.quotedCount)} people quoted in all` }], sub: 'Company and dealer spokespeople' },
    { label: 'Articles with a named voice', value: pc(pct(f.withQuote, f.articles)), runs: [{ text: `${int(f.withQuote)} of ${int(f.articles)} articles` }], sub: 'Quoting anyone in a public role' }, { label: 'Most quoted', value: int(f.quoted[0]?.quoted || 0), runs: [{ text: clampLines(f.quoted[0]?.name || '–', 12, 2.3, 1, true), bold: true, color: 'ink' }], sub: f.quoted[0] ? clampLines(f.quoted[0].role, 11, 2.3, 3) : '' }]);
  kit.points([['Your own voice', c.summary.voice], ['Other voices', c.summary.others], ['Where nobody spoke', c.summary.gap]]);

  page('Most quoted in the news', c.quoted.headline, 'quoted');
  const q = f.quoted.slice(0, 9);
  if (q.length) { legend(M, 1.95, [['grey', f.period.prevLabel], ['primary', f.period.label]]);
    chart(M, 2.3, 8.35, 4.45, { kind: 'bars', name: 'Articles quoting each person', cats: q.map((p) => `${clampLines(p.name, 12, 2.9, 1)}\n${clampLines(p.speaksFor === f.brand ? `${theme.name}` : GROUPS[p.group], 12, 2.9, 1)}`), labels: true, labelWidth: 3, series: [{ name: 'Before', color: 'grey', label: 'ink', values: q.map((p) => p.quotedBefore) }, { name: 'This period', color: 'primary', label: 'ink', values: q.map((p) => p.quoted) }], alt: q.map((p) => `${p.name}: ${int(p.quoted)}, before ${int(p.quotedBefore)}`).join('; ') }); }
  aside(9.45, 1.95, 3.28, q[0] ? { big: int(q.filter((p) => p.speaksFor === f.brand).length), label: `of the ${q.length} most quoted people ${q.filter((p) => p.speaksFor === f.brand).length === 1 ? 'speaks' : 'speak'} for ${theme.name}`, note: c.quoted.note } : { note: c.quoted.note });

  page(`Who speaks for ${theme.name}`, c.spokes.headline, 'spokes');
  const sp = f.spokes.slice(0, 4), sw = (CW - 3 * 0.24) / 4;
  if (!sp.length) text(M, 2.1, 9, 0.6, `No one who speaks for ${theme.name} was quoted in this period.`, { size: 16, color: 'muted' });
  sp.forEach((p, i) => {
    const x = M + i * (sw + 0.24), w = sw - 0.44, k = c.spokes.items.find((z) => z.name === p.name) || {}; rect(x, 1.98, sw, 4.72, 'soft');
    text(x + 0.22, 2.16, w, 0.5, p.name, { size: fitSize(p.name, [16, 15, 14, 13], w, 0.5, true), bold: true }); text(x + 0.22, 2.7, w, 0.42, clampLines(p.role, 11, w, 2), { size: 11, color: 'muted' });
    text(x + 0.22, 3.2, w, 0.6, int(p.quoted), { size: 34, bold: true, color: 'primary' }); text(x + 0.22, 3.82, w, 0.42, `${p.quoted === 1 ? 'article' : 'articles'} in ${int(p.outlets)} ${p.outlets === 1 ? 'outlet' : 'outlets'}, from ${int(p.quotedBefore)} in the period before`, { size: 11, color: 'muted' });
    text(x + 0.22, 4.36, w, 1.3, k.said, { size: fitSize(k.said || '', [12.5, 12, 11.5, 11, 10.5], w, 1.3) });
    text(x + 0.22, 5.74, w, 0.62, { runs: [{ text: 'Next: ', bold: true }, { text: k.next || '' }] }, { size: fitSize(`Next: ${k.next || ''}`, [11.5, 11, 10.5, 10], w, 0.62) });
    if (p.said[0]?.url) text(x + 0.22, 6.4, w, 0.2, { runs: [{ text: `Read it in ${clampLines(p.said[0].outlet, 10, w - 0.8, 1)}`, href: p.said[0].url, bold: true, color: 'primary' }] }, { size: 10 });
  });

  page('Who else was heard', c.others.headline, 'others');
  const og = f.others, ow = og.length ? (CW - (og.length - 1) * 0.2) / og.length : CW;
  og.forEach((g, i) => {
    const x = M + i * (ow + 0.2), w = ow - 0.4; rect(x, 1.98, ow, 3.75, 'soft'); text(x + 0.2, 2.14, w, 0.28, OTHERS[g.id], { size: 13, bold: true }); text(x + 0.2, 2.46, w, 0.6, int(g.articles), { size: 34, bold: true }); text(x + 0.2, 3.08, w, 0.24, g.articles === 1 ? 'article quotes them' : 'articles quote them', { size: 11, color: 'muted' });
    g.people.slice(0, 4).forEach((p, j) => { const y = 3.5 + j * 0.54; text(x + 0.2, y, w, 0.22, clampLines(p.name, 12, w, 1, true), { size: 12, bold: true }); text(x + 0.2, y + 0.21, w, 0.2, `${int(p.quoted)} · ${clampLines(p.role, 10, w - 0.35, 1)}`, { size: 10, color: 'muted' }); });
  });
  text(M, 5.95, CW, 0.75, c.others.note, { size: fitSize(c.others.note, [14, 13, 12], CW, 0.75), name: 'Reading' });

  if (f.figures.length) {
    page('Names people mention', c.figures.headline, 'figures');
    table(M, 1.98, 8.75, { name: 'People named in posts', rowH: Math.min(0.5, 4.5 / (f.figures.length + 1)), cols: [2.3, 2.55, 0.95, 1.15, 0.9, 0.9], size: 12, head: ['Person', 'Known as', num('Mentions'), num('Engagement'), num('Net'), num('Before')], rows: f.figures.map((p) => [{ text: p.name, bold: true, clamp: true }, { text: p.role, clamp: true, color: 'muted' }, num(int(p.named)), num(int(p.engagement), { bold: true }), num(signed(p.net)), num(int(p.namedBefore), { color: 'muted' })]) });
    const g = f.figures[0]; aside(9.75, 1.95, 2.98, { big: int(g.engagement), label: `engagements on ${int(g.named)} mentions that name ${g.name}`, note: c.figures.note });
  }

  page('Against competitors', c.brands.headline, 'brands');
  const br = f.brands.slice(0, 6), rh = Math.min(0.9, 4.6 / br.length);
  chart(M, 1.98, 5.6, rh * br.length, { kind: 'bars', name: 'Share of news articles that quote the brand’s own people', cats: br.map((b) => b.name), labels: true, format: 'pct', labelWidth: 1.2, series: [{ name: 'Share of its articles', color: 'primary', label: 'ink', values: br.map((b) => b.share) }], alt: br.map((b) => `${b.name}: ${pc(b.share)}`).join('; ') });
  br.forEach((b, i) => { const y = 1.98 + i * rh; text(6.4, y + rh / 2 - 0.22, 3.0, 0.22, `${int(b.withVoice)} of ${int(b.articles)} articles`, { size: 11, bold: true }); text(6.4, y + rh / 2, 2.95, 0.2, clampLines(b.people[0] ? `Most: ${b.people[0].name} (${b.people[0].quoted})` : 'Nobody quoted', 10, 2.95, 1), { size: 10, color: 'muted' }); });
  text(9.65, 1.98, 3.08, 4.7, c.brands.note, { size: fitSize(c.brands.note, [14, 13, 12], 3.08, 4.7), color: 'muted', name: 'Reading' });

  if (f.gaps.length) {
    page('Where nobody spoke', c.gaps.headline, 'gaps');
    legend(M, 1.95, [['primary', `Quotes ${theme.name}`], ['grey', 'Quotes others only'], ['line', 'Quotes nobody identified']]);
    const rest = (g) => g.articles - g.withOwn - g.withOther;
    chart(M, 2.3, 8.35, 4.45, { kind: 'bars', stacked: true, name: 'Articles by subject and by who is quoted', cats: f.gaps.map((g) => `${g.name}\n${int(g.articles)} articles`), labels: true, format: 'pct', labelWidth: 2.5, series: [[`Quotes ${theme.name}`, 'primary', 'white', (g) => g.withOwn], ['Quotes others only', 'grey', 'ink', (g) => g.withOther], ['Quotes nobody identified', 'line', 'ink', rest]].map(([name, color, label, v]) => ({ name, color, label, values: f.gaps.map((g) => pct(v(g), g.articles)) })), alt: f.gaps.map((g) => `${g.name}: ${int(g.withOwn)} of ${int(g.articles)} quote ${theme.name}`).join('; ') });
    const lo = f.gaps.slice().sort((x, y) => x.withOwn / x.articles - y.withOwn / y.articles || y.articles - x.articles)[0]; aside(9.45, 1.95, 3.28, { big: `${int(lo.withOwn)} of ${int(lo.articles)}`, label: `articles on ${lo.name} quote someone who speaks for ${theme.name}`, note: c.gaps.note });
  }

  if (c.actions.items.length) { page('What to do next', c.actions.headline, 'actions'); kit.actions(c.actions.items); }
  const D = DEFS(f);
  kit.about([D.period, ['Articles', `Items on news sites, in print, on TV and on radio that name ${f.brand}: ${int(f.articles)}. An article can quote several people, so people add up to more than articles.`], ['Quoted', 'DXT360 lists the people each article quotes. Counts are articles, not sentences.'], ['Net', 'Net sentiment: positive minus negative, per 100. It describes the articles or posts that name a person, not the person.'], D.engagement], { title: 'How people were identified', how: 'The names DXT360 found were sorted into people by software: different spellings and titles of one person were joined, and each was counted again by name. Organisations, unnamed sources and private people, such as victims, witnesses, customers and prize winners, are left out. A name spelled in an unusual way can be missed.', list: [] });
  return kit.finish();
}
