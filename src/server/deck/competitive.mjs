// Competitive Analysis: where the brand leads, where a rival gains, and which moves to answer.
import { createKit, num, pts, up, CW, M } from './kit.mjs';
import { int, pc, signed, perPost, fitSize, textHeight, clampLines } from './text.mjs';
import { stats, pct, shortDate } from './facts.mjs';
import { wordsFrom } from './words.mjs';
import { whole } from './copy.mjs';
import { dates, groupBy, topPosts, ordinal, seeBase, seeBrands, seeNoise, seePost, DEFS } from './parts.mjs';

export function facts(ctx) {
  const base = ctx.base(), { topics, topic } = ctx.category, days = dates(base);
  const brands = [{ name: ctx.brand, own: true, posts: ctx.posts }, ...ctx.rivals.map((r) => ({ ...r, own: false }))].map((b) => ({ ...b, cur: b.posts.filter((m) => m.ts >= ctx.P.start) }));
  const byTopic = (b) => topics.map((_, i) => b.cur.filter((m) => topic.get(m.id) === i));
  const profiles = base.versus.map((v) => {
    const b = brands.find((x) => x.name === v.name), lists = byTopic(b), daily = days.map((d) => b.cur.filter((m) => m.date === d).length), at = daily.indexOf(Math.max(...daily));
    const rank = lists.map((l, i) => ({ name: topics[i].name, mentions: l.length, engagement: stats(l).engagement, share: pct(l.length, b.cur.length) })).sort((x, y) => y.mentions - x.mentions);
    return { name: v.name, own: v.own, daily, peak: { date: days[at], mentions: daily[at], posts: topPosts(b.cur.filter((m) => m.date === days[at]), 3) }, topics: rank.filter((t) => t.mentions).slice(0, 4), clash: b.cur.filter((m) => topic.get(m.id) === -2).length,
      loved: topPosts(b.cur.filter((m) => m.sentiment === 'positive' && topic.get(m.id) !== -2), 3), disliked: topPosts(b.cur.filter((m) => m.sentiment === 'negative' && topic.get(m.id) !== -2), 3) };
  });
  const table = topics.map((t, i) => {
    const by = brands.map((b) => { const l = b.cur.filter((m) => topic.get(m.id) === i), s = stats(l); return { brand: b.name, own: b.own, mentions: s.mentions, engagement: s.engagement, net: s.net, ofBrand: pct(s.mentions, b.cur.length) }; });
    const total = by.reduce((n, x) => n + x.mentions, 0); for (const x of by) x.ofTopic = pct(x.mentions, total);
    const rival = by.filter((x) => !x.own).sort((x, y) => y.mentions - x.mentions)[0] || null, own = by.find((x) => x.own);
    return { name: t.name, about: t.about, total, by, own: own.ofTopic, rival: rival && { name: rival.brand, share: rival.ofTopic } };
  }).filter((t) => t.total).sort((x, y) => y.total - x.total);
  const names = [...groupBy(brands.flatMap((b) => b.cur), (m) => m.channel)].sort((x, y) => y[1].length - x[1].length).slice(0, 6).map(([n]) => n);
  const channels = names.map((name) => ({ name, by: brands.map((b) => { const l = b.cur.filter((m) => m.channel === name), s = stats(l); return { brand: b.name, mentions: s.mentions, engagement: s.engagement, share: pct(l.length, b.cur.length), perPost: l.length ? s.engagement / l.length : 0 }; }) }));
  const rankOf = (f) => base.versus.slice().sort((x, y) => f(y) - f(x)).findIndex((v) => v.own) + 1;
  const tops = base.versus.filter((v) => !v.own).map((v) => { const b = brands.find((x) => x.name === v.name), p = topPosts(b.cur.filter((m) => topic.get(m.id) !== -2 && (m.metrics.engagement > 0 || m.channelId !== 3)), 1, 300)[0]; return p && p.engagement > 0 ? { ...p, brand: v.name } : null; }).filter(Boolean).slice(0, 4);
  return { v: 1, brand: base.brand, tz: base.tz, read: topic.size, period: base.period, days, own: base.own, burst: base.burst, versus: base.versus, sums: base.sums, sovWithoutBurst: base.sovWithoutBurst, noise: base.noise, profiles, topics: table, channels, tops,
    ranks: { mentions: rankOf((v) => v.cur.mentions), engagement: rankOf((v) => v.cur.engagement), perPost: rankOf((v) => v.perPost), net: rankOf((v) => v.cur.net) } };
}
const rivals = (f) => f.profiles.filter((p) => !p.own).slice(0, 4);
export const words = wordsFrom({
  fields: { cover: [110, 'the verdict on the brand against its rivals'], 'summary.headline': [95], 'summary.lead': [230, 'where the brand is ahead'], 'summary.behind': [230, 'where a rival is ahead or gaining'], 'summary.watch': [230, 'the rival move to keep an eye on'],
    'score.headline': [95], 'score.note': [260, 'what the table means for the brand'], 'moves.headline': [95, 'what rivals did'], 'topics.headline': [95, 'what each brand is known for'], 'win.headline': [95, 'the topic to win or defend'], 'win.note': [260],
    'content.headline': [95, 'what rivals\' best posts show'], 'channels.headline': [95], 'channels.note': [420, 'where each rival is strong, and what that means for the brand'], 'tone.headline': [95] },
  lists: { 'moves.items': { key: 'name', of: (f) => rivals(f).map((r) => r.name), fields: { did: [170, 'what it pushed or what people said about it, and what drove its peak'], means: [150, 'what it means for the client'] } },
    'content.cards': { key: 'id', of: (f) => f.tops.map((p) => p.id), fields: { title: [46, 'what the post was', true], why: [120, 'what it shows about what earns attention'] } },
    'tone.items': { key: 'name', of: (f) => f.versus.slice(0, 5).map((v) => v.name), fields: { liked: [85, 'what people liked'], disliked: [85, 'what people disliked'] } } },
  rules: ['Compare fairly, with competitorDataNotes in mind: say so when a rival\'s figure includes posts about something else.', 'The client wants to know which moves to answer and which to leave alone. Do not praise or mock a rival.', 'When the brand\'s lead comes from one burst, say what is left without it.'],
  sheet: (f) => ({ ...seeBase(f), rankOfBrand: { ...f.ranks, of: f.versus.length }, brands: seeBrands(f), burst: f.burst ? { what: f.burst.name, brand: f.brand, mentions: f.burst.mentions, shareOfVoiceWithoutItPercent: whole(f.sovWithoutBurst) } : undefined, competitorDataNotes: [...seeNoise(f), ...f.profiles.filter((p) => p.clash).map((p) => `${p.name}: ${p.clash} of its mentions are not about the brand`)],
    profiles: f.profiles.map((p) => ({ name: p.name, perDay: p.daily, peakDay: { date: p.peak.date, mentions: p.peak.mentions, posts: p.peak.posts.map(seePost) }, talkedAboutFor: p.topics.map((t) => ({ topic: t.name, mentions: t.mentions, engagement: t.engagement, shareOfItsMentionsPercent: whole(t.share) })), liked: p.loved.map(seePost), disliked: p.disliked.map(seePost) })),
    topics: f.topics.map((t) => ({ name: t.name, about: t.about, mentionsAllBrands: t.total, shareByBrandPercent: Object.fromEntries(t.by.map((b) => [b.brand, whole(b.ofTopic)])) })), channels: f.channels.map((c) => ({ name: c.name, byBrand: c.by.map((b) => ({ brand: b.brand, mentions: b.mentions, engagement: b.engagement, shareOfItsMentionsPercent: whole(b.share) })) })), topContent: f.tops.map((p) => ({ brand: p.brand, ...seePost(p) })) }),
  plain: (f) => {
    const own = f.versus.find((v) => v.own), next = f.versus.filter((v) => !v.own).sort((a, b) => b.sov - a.sov)[0], per = f.versus.slice().sort((a, b) => b.perPost - a.perPost)[0], net = f.versus.slice().sort((a, b) => b.cur.net - a.cur.net)[0], gain = f.versus.filter((v) => !v.own).sort((a, b) => (b.sov - b.sovPrev) - (a.sov - a.sovPrev))[0];
    const far = f.topics.filter((t) => t.rival).sort((a, b) => (a.own - a.rival.share) - (b.own - b.rival.share))[0], best = f.topics.slice().sort((a, b) => b.own - a.own)[0];
    return { cover: `${f.brand} holds ${pc(own.sov)} of the conversation among ${f.versus.length} brands`, summary: { headline: `${f.brand} ranks ${ordinal(f.ranks.mentions)} in mentions and ${ordinal(f.ranks.engagement)} in engagement`, lead: `${f.brand} has ${int(own.cur.mentions)} mentions, ${pc(own.sov)} of all brands together, against ${pc(own.sovPrev)} in the period before.`, behind: `${per.name} earned the most engagement per mention: ${perPost(per.perPost)}. ${net.name} has the best net sentiment: ${signed(net.cur.net)}.`, watch: gain ? (pc(gain.sovPrev) === pc(gain.sov) ? `${gain.name} held its share, ${pc(gain.sov)} of the conversation.` : `${gain.name} moved from ${pc(gain.sovPrev)} to ${pc(gain.sov)} of the conversation.`) : '' },
      score: { headline: next ? `${f.brand} at ${pc(own.sov)}, ${next.name} next at ${pc(next.sov)}` : 'The scoreboard', note: f.burst ? `Without ${f.burst.name}, ${f.brand} holds ${pc(f.sovWithoutBurst)} of the conversation.` : '' },
      moves: { headline: 'What each competitor was talked about for', items: rivals(f).map((r) => ({ name: r.name, did: r.topics[0] ? `${r.topics[0].name} is its largest topic, with ${int(r.topics[0].mentions)} mentions.` : 'Too few mentions to say.', means: `Its busiest day was ${shortDate(r.peak.date)}.` })) },
      topics: { headline: best ? `${f.brand} is strongest in ${best.name}` : 'What each brand is known for' }, win: { headline: far ? `${far.rival.name} is furthest ahead in ${far.name}` : 'Topics', note: far ? `${far.name}: ${far.rival.name} has ${pc(far.rival.share)} of the mentions, ${f.brand} ${pc(far.own)}.` : '' },
      content: { headline: 'The posts that earned competitors the most engagement', cards: f.tops.map((p) => ({ id: p.id, title: `${p.brand}: ${p.author}`.slice(0, 50), why: `${int(p.engagement)} engagements on ${p.channel}.` })) }, channels: { headline: 'Where each brand is talked about', note: '' },
      tone: { headline: `${net.name} has the best net sentiment, ${signed(net.cur.net)}`, items: f.versus.map((v) => ({ name: v.name, liked: `${int(v.cur.positive)} positive mentions.`, disliked: `${int(v.cur.negative)} negative mentions.` })) } };
  },
});
export const pictures = (f, c) => c.content.cards.map((k, i) => [`post${i}`, k.id]);

export function slides({ facts: f, copy: c, theme, assets }) {
  const kit = createKit({ theme, assets, foot: `${theme.name}  ·  Competitive analysis  ·  ${f.period.label}` }), { page, text, rect, chart, table, legend, aside } = kit;
  const vs = f.versus, own = vs.find((v) => v.own), n = vs.length, lead = (fn) => vs.filter((v) => !v.own).sort((a, b) => fn(b) - fn(a))[0];
  kit.cover({ title: 'Competitive analysis', verdict: c.cover, period: f.period });

  page('The period in short', c.summary.headline, 'summary');
  const t = (label, rank, value, runs, fn, fmt) => { const r = lead(fn); return { label: `${label}, ${ordinal(rank)} of ${n}`, value, runs, sub: r ? `${r.name} ${rank === 1 ? 'is next' : 'leads the rivals'} with ${fmt(fn(r))}` : '' }; };
  kit.strip([t('Share of voice', f.ranks.mentions, pc(own.sov), [pts(own.sov - own.sovPrev, Boolean(f.burst)), { text: ` from ${pc(own.sovPrev)}` }], (v) => v.sov, pc),
    t('Share of engagement', f.ranks.engagement, pc(own.soe), [pts(own.soe - own.soePrev), { text: ` from ${pc(own.soePrev)}` }], (v) => v.soe, pc),
    t('Per mention', f.ranks.perPost, perPost(own.perPost), [{ text: `engagements, from ${perPost(own.prev.mentions ? own.prev.engagement / own.prev.mentions : 0)}` }], (v) => v.perPost, perPost),
    t('Net sentiment', f.ranks.net, signed(own.cur.net), [pts(own.cur.net - own.prev.net), { text: ` from ${signed(own.prev.net)}` }], (v) => v.cur.net, (x) => signed(x))]);
  kit.columns([['Where you lead', c.summary.lead], ['Where a rival is ahead', c.summary.behind], ['The move to watch', c.summary.watch]]);

  page('The scoreboard', c.score.headline, 'score');
  const best = (fn, v) => (fn(v) === Math.max(...vs.map(fn)) ? { bold: true, color: 'primary' } : {});
  table(M, 1.98, 8.35, { name: 'Scoreboard', rowH: Math.min(0.62, 4.6 / (n + 1)), cols: [1.75, 1.05, 1.0, 1.1, 1.15, 1.15, 1.15], size: 12, head: ['Brand', num('Mentions'), num('Change'), num('Share of voice'), num('Engagement'), num('Per mention'), num('Net sentiment')],
    rows: vs.map((v) => [{ text: v.name, bold: v.own, color: v.own ? 'primary' : 'ink', clamp: true, ...(v.own ? { fill: 'soft' } : {}) }, num(int(v.cur.mentions), best((x) => x.cur.mentions, v)), num(v.change === null ? 'new' : `${signed(v.change)}%`), num(pc(v.sov), best((x) => x.sov, v)), num(int(v.cur.engagement), best((x) => x.cur.engagement, v)), num(perPost(v.perPost), best((x) => x.perPost, v)), num(signed(v.cur.net), best((x) => x.cur.net, v))].map((cell) => (v.own ? { ...cell, fill: 'soft' } : cell))) });
  aside(9.45, 1.95, 3.28, { big: f.burst ? pc(f.sovWithoutBurst) : pc(own.sov), label: f.burst ? `share of voice without “${f.burst.name}”, against ${pc(own.sov)} with it` : `share of voice, against ${pc(own.sovPrev)} in the period before`, note: c.score.note });

  page('Competitor by competitor', c.moves.headline, 'moves');
  const rs = rivals(f), rh = rs.length ? Math.min(1.5, 4.36 / rs.length) : 0;
  for (const [x, w, h] of [[M, 2.2, 'Brand'], [2.9, 2.1, 'Mentions per day'], [5.35, 3.6, 'What it was talked about for'], [9.3, 3.3, 'What it means for you']]) text(x, 1.9, w, 0.24, h, { size: 11, bold: true, color: 'muted' });
  rs.forEach((r, i) => {
    const y = 2.2 + i * (rh + 0.06), v = vs.find((x) => x.name === r.name), k = c.moves.items.find((x) => x.name === r.name) || {}; rect(M, y, CW, rh, 'soft');
    text(M + 0.2, y + 0.14, 1.95, 0.26, clampLines(r.name, 14, 1.95, 1, true), { size: 14, bold: true });
    text(M + 0.2, y + 0.43, 1.95, 0.22, { runs: [{ text: `${pc(v.sov)} of voice`, bold: true }] }, { size: 11 });
    if (rh > 0.85) text(M + 0.2, y + 0.65, 1.95, 0.22, { runs: [pts(v.sov - v.sovPrev, true), { text: ` from ${pc(v.sovPrev)}`, color: 'muted' }] }, { size: 11 });
    const mx = Math.max(...r.daily, 1), bw = Math.min(0.2, 2.0 / r.daily.length - 0.04), bh = rh - 0.62;
    text(2.9, y + 0.14, 2.2, 0.2, `Peak ${int(r.peak.mentions)} on ${shortDate(r.peak.date)}`, { size: 10, color: 'muted' });
    r.daily.forEach((m, d) => { const hh = Math.max(m ? 0.03 : 0.012, (m / mx) * bh); rect(2.9 + d * (bw + 0.05), y + 0.44 + bh - hh, bw, hh, m === mx ? 'primary' : m ? 'grey' : 'line', { name: `${f.days[d]}: ${m}` }); });
    text(5.35, y + 0.14, 3.6, rh - 0.24, k.did, { size: fitSize(k.did || '', [12, 11.5, 11, 10.5, 10], 3.6, rh - 0.24) });
    text(9.3, y + 0.14, 3.25, rh - 0.24, k.means, { size: fitSize(k.means || '', [12, 11.5, 11, 10.5, 10], 3.25, rh - 0.24) });
  });

  page('What each brand is known for', c.topics.headline, 'topics');
  const tp = f.topics.slice(0, 9), bs = vs.slice(0, 6);
  kit.heat(M, 1.98, { name: 'Topics by brand', w: CW, labelWidth: 3.1, rowH: Math.min(0.46, 4.3 / (tp.length + 1)), corner: 'Topic', rows: tp.map((x) => x.name), cols: bs.map((v) => v.name), values: tp.map((x) => bs.map((v) => x.by.find((b) => b.brand === v.name).ofBrand)) });
  text(M, 6.42, CW, 0.26, 'Share of each brand’s own mentions by topic. The darker the cell, the more the brand is talked about for it. Mentions outside these topics are not shown.', { size: 11, color: 'muted' });

  page('Topics to win', c.win.headline, 'win');
  const w = f.topics.slice(0, 8);
  legend(M, 1.95, [['primary', theme.name], ['grey', 'Strongest competitor on the topic']]);
  chart(M, 2.3, 8.35, 4.45, { kind: 'bars', name: 'Share of each topic, brand against its strongest competitor', cats: w.map((x) => (x.rival ? `${x.name} (${x.rival.name})` : x.name)), labels: true, format: 'pct', labelWidth: 3.1,
    series: [{ name: theme.name, color: 'primary', label: 'ink', values: w.map((x) => x.own) }, { name: 'Strongest competitor', color: 'grey', label: 'ink', values: w.map((x) => x.rival?.share || 0) }], alt: w.map((x) => `${x.name}: ${theme.name} ${pc(x.own)}${x.rival ? `, ${x.rival.name} ${pc(x.rival.share)}` : ''}`).join('; ') });
  const behind = w.filter((x) => x.rival && x.rival.share > x.own).length;
  aside(9.45, 1.95, 3.28, { big: `${w.length - behind} of ${w.length}`, label: `topics where ${theme.name} has more mentions than any single competitor`, note: c.win.note });

  if (f.tops.length) { page('What worked for competitors', c.content.headline, 'content'); kit.postCards(c.content.cards, f.tops); }

  page('Where they show up', c.channels.headline, 'channels');
  kit.heat(M, 1.98, { name: 'Channels by brand', w: 8.35, labelWidth: 1.9, rowH: Math.min(0.56, 4.3 / (bs.length + 1)), corner: 'Brand', rows: bs.map((v) => v.name), cols: f.channels.map((x) => x.name.replace(' (Twitter)', '').replace('Online Media', 'Online news')), values: bs.map((v) => f.channels.map((x) => x.by.find((b) => b.brand === v.name).share)), boldRow: bs.findIndex((v) => v.own) });
  text(M, 6.42, 8.35, 0.26, 'Share of each brand’s mentions by channel; the darker, the larger.', { size: 11, color: 'muted' });
  text(9.45, 1.98, 3.28, 4.7, c.channels.note, { size: fitSize(c.channels.note, [14, 13, 12], 3.28, 4.7), color: 'muted', name: 'Reading' });

  page('How people feel about each brand', c.tone.headline, 'tone');
  const tb = vs.slice(0, 5), top = 2.3, ph = 4.4, slot = ph / tb.length;
  legend(M, 1.95, [['pos', 'Positive'], ['neutral', 'Neutral'], ['neg', 'Negative']]);
  chart(M, top, 5.6, ph, { kind: 'bars', stacked: true, name: 'Tone by brand', cats: tb.map((v) => `${v.name}\n${signed(v.cur.net)} net`), labels: true, format: 'pct', labelWidth: 1.35, series: [['Positive', 'pos', 'white', 'positive'], ['Neutral', 'neutral', 'ink', 'neutral'], ['Negative', 'neg', 'white', 'negative']].map(([name, color, label, k]) => ({ name, color, label, values: tb.map((v) => pct(v.cur[k], v.cur.mentions)) })), alt: tb.map((v) => `${v.name}: ${int(v.cur.positive)} positive, ${int(v.cur.neutral)} neutral, ${int(v.cur.negative)} negative`).join('; ') });
  text(6.55, 1.95, 3, 0.26, 'What people liked', { size: 11, bold: true, color: 'pos' }); text(9.75, 1.95, 3, 0.26, 'What people did not like', { size: 11, bold: true, color: 'neg' });
  tb.forEach((v, i) => { const k = c.tone.items.find((x) => x.name === v.name) || {}, y = top + i * slot; for (const [x, s] of [[6.55, k.liked], [9.75, k.disliked]]) text(x, y, 2.98, slot - 0.08, s, { size: fitSize(s || '', [12, 11.5, 11, 10.5, 10], 2.98, slot - 0.08), valign: 'middle' }); });

  if (c.actions.items.length) { page('What to do next', c.actions.headline, 'actions'); kit.actions(c.actions.items); }
  const D = DEFS(f);
  kit.about([D.period, D.mentions, D.engagement, D.sov, D.net], { title: 'How topics were counted', how: `Every mention of the ${n} brands was read by software and filed under the one topic it is mainly about. A topic share compares brands within the topic. Posts that only share a brand's name stay in its totals and are noted where they matter.`, list: f.topics });
  return kit.finish();
}
