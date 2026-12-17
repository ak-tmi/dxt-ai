// Layout of the Campaign Performance report: twelve pages, drawn with the shared page kit.
import { textHeight, fitSize, clampLines, int, pc, signed, signedPc, perPost } from './text.mjs';
import { shortDate } from './facts.mjs';
import { createKit, num, up, pts, shortName, weekday, W, M, CW } from './kit.mjs';

export function campaignSlides({ facts: f, copy: c, theme, assets = {} }) {
  const b = f.burst, own = f.versus.find((v) => v.own);
  const foot = `${theme.name}  ·  Brand performance report  ·  ${f.period.label}`;

  const kit = createKit({ theme, assets, foot }), { text, rect, chart, table, legend, page, aside } = kit;

  // ---- 1 cover
  kit.cover({ title: 'Brand performance report', verdict: c.cover, period: f.period });

  // ---- 2 summary
  page('The period in short', c.summary.headline, 'summary');
  const big1 = f.engagementWithoutTopPrev, heavy = big1 && big1.post.engagement > f.own.prev.engagement * 0.2;
  const bn = b ? shortName(b.name) : '';
  const tiles = [
    { label: 'Mentions', value: int(f.own.cur.mentions), runs: f.own.mentionsChange === null ? [{ text: 'No earlier period to compare' }] : [up(f.own.mentionsChange, true, Boolean(b)), { text: ` from ${int(f.own.prev.mentions)}` }],
      sub: b ? `${int(b.withoutCur.mentions)} without ${bn} (${signedPc(((b.withoutCur.mentions - b.withoutPrev.mentions) / Math.max(1, b.withoutPrev.mentions)) * 100)})` : `${perPost(f.own.perPost)} engagements per mention` },
    { label: 'Engagement', value: int(f.own.cur.engagement), runs: f.own.engagementChange === null ? [{ text: 'No earlier period to compare' }] : [up(f.own.engagementChange), { text: ` from ${int(f.own.prev.engagement)}` }],
      sub: heavy ? `${signedPc(big1.change)} leaving out one ${big1.post.channel} post of ${int(big1.post.engagement)} in the earlier period` : 'Likes, comments and shares' },
    { label: 'Share of voice', value: pc(own.sov), runs: [pts(own.sov - own.sovPrev, Boolean(b)), { text: ` from ${pc(own.sovPrev)}` }], sub: b ? `${pc(f.sovWithoutBurst)} without ${bn}` : `Among ${f.versus.length} brands` },
    { label: 'Net sentiment', value: signed(f.own.cur.net), runs: [pts(f.own.netChange, Boolean(b)), { text: ` from ${signed(f.own.prev.net)}` }], sub: b ? `${signed(b.withoutCur.net)} without ${bn} (${signed(b.withoutCur.net - b.withoutPrev.net)} points)` : 'Positive minus negative, per 100 mentions' },
  ];
  kit.tiles4(tiles);
  kit.points([['What happened', c.summary.happened], ['What worked', c.summary.worked], ['What to watch', c.summary.watch]]);

  // ---- 3 volume
  page('What moved the volume', c.volume.headline, 'volume');
  const dayName = (d) => (f.daily.length <= 10 ? `${weekday(d.date)} ${Number(d.date.slice(8))}` : String(Number(d.date.slice(8))));
  const leadName = f.lead || 'Lead story';
  legend(M, 1.95, b ? [['grey', leadName], ['primary', 'Everything else']] : [['primary', leadName], ['grey', 'Everything else']]);
  chart(M, 2.3, 8.35, 4.4, { kind: 'columns', stacked: true, name: 'Mentions by day', cats: f.daily.map((d) => (f.daily.length <= 10 ? `${dayName(d)}\n${int(d.total)}` : dayName(d))), labels: f.daily.length <= 10,
    series: b ? [{ name: 'Everything else', color: 'primary', label: 'white', values: f.daily.map((d) => d.rest) }, { name: leadName, color: 'grey', label: 'ink', values: f.daily.map((d) => d.lead) }]
      : [{ name: 'Everything else', color: 'grey', label: 'ink', values: f.daily.map((d) => d.rest) }, { name: leadName, color: 'primary', label: 'white', values: f.daily.map((d) => d.lead) }], alt: `Mentions per day: ${f.daily.map((d) => `${shortDate(d.date)} ${int(d.total)}`).join(', ')}` });
  aside(9.45, 1.95, 3.28, b ? { big: int(b.withoutCur.mentions), label: `mentions without ${bn}, ${signedPc(((b.withoutCur.mentions - b.withoutPrev.mentions) / Math.max(1, b.withoutPrev.mentions)) * 100)} on ${f.period.prevLabel}`, note: c.volume.note }
    : { big: f.own.mentionsChange === null ? int(f.own.cur.mentions) : signedPc(f.own.mentionsChange), label: `mentions against ${f.period.prevLabel}`, note: c.volume.note });

  // ---- 4 themes
  page('What people talked about', c.themes.headline, 'themes');
  const rows = [...f.themes.slice(0, 8), f.other];
  legend(M, 1.95, [['grey', 'Share of mentions'], ['primary', 'Share of engagement']]);
  chart(M, 2.3, 8.35, 4.45, { kind: 'bars', name: 'Themes by share of mentions and engagement', cats: rows.map((t) => t.name), labels: true, format: 'pct', labelWidth: 2.5,
    series: [{ name: 'Share of mentions', color: 'grey', label: 'ink', values: rows.map((t) => t.shareMentions) }, { name: 'Share of engagement', color: 'primary', label: 'ink', values: rows.map((t) => t.shareEngagement) }], alt: rows.map((t) => `${t.name}: ${pc(t.shareMentions)} of mentions, ${pc(t.shareEngagement)} of engagement`).join('; ') });
  const best = f.themes.slice().sort((x, y) => y.shareEngagement - x.shareEngagement)[0];
  aside(9.45, 1.95, 3.28, best ? { big: pc(best.shareEngagement), label: `of engagement came from ${lower(best.name)}, with ${pc(best.shareMentions)} of mentions`, note: c.themes.note } : { note: c.themes.note });

  // ---- 5 content
  page('Content that landed', c.content.headline, 'content');
  kit.postCards(c.content.cards, f.content);

  // ---- 6 channels
  page('Where it happened', c.channels.headline, 'channels');
  const chs = f.channels.slice(0, 8), bestPer = Math.max(...chs.filter((x) => x.social && x.mentions >= 5).map((x) => x.perPost), 0);
  table(M, 1.98, 8.35, { name: 'Channels', rowH: Math.min(0.52, 4.5 / (chs.length + 1)), cols: [1.9, 1.05, 1.15, 1.2, 1.25, 1.8], size: 12,
    head: ['Channel', num('Mentions'), num('Change'), num('Engagement'), num('Share of engagement'), num('Engagement per mention')],
    rows: chs.map((x) => [{ text: x.name, bold: true }, num(int(x.mentions)), num(x.change === null ? 'new' : x.prevMentions < 20 ? `from ${x.prevMentions}` : signedPc(x.change)), num(x.social || x.engagement ? int(x.engagement) : 'n/a'), num(x.social || x.engagement ? pc(x.shareEngagement) : 'n/a'), num(x.social || x.engagement ? perPost(x.perPost) : 'n/a', x.perPost === bestPer && bestPer > 0 ? { bold: true, color: 'primary' } : {})]) });
  const star = chs.find((x) => x.perPost === bestPer && bestPer > 0);
  aside(9.45, 1.95, 3.28, star ? { big: perPost(star.perPost), label: `engagements per mention on ${star.name}, against ${perPost(f.own.perPost)} across all channels`, note: c.channels.note } : { note: c.channels.note });

  // ---- 7 competitors
  page('Against competitors', c.versus.headline, 'versus');
  const vs = f.versus.slice(0, 7);
  legend(M, 1.95, [['grey', 'Share of voice (mentions)'], ['primary', 'Share of engagement']]);
  chart(M, 2.3, 6.9, f.noise.length ? 4.0 : 4.4, { kind: 'columns', name: 'Share of voice and engagement by brand', cats: vs.map((v) => v.name), boldCat: vs.findIndex((v) => v.own), labels: true, format: 'pct',
    series: [{ name: 'Share of voice', color: 'grey', label: 'ink', values: vs.map((v) => v.sov) }, { name: 'Share of engagement', color: 'primary', label: 'ink', values: vs.map((v) => v.soe) }], alt: vs.map((v) => `${v.name}: ${pc(v.sov)} of mentions, ${pc(v.soe)} of engagement`).join('; ') });
  table(7.95, 1.98, 4.78, { name: 'Brands', rowH: 0.4, cols: [1.3, 1.1, 1.18, 1.2], size: 12, head: ['Brand', num('Mentions'), num('Net sentiment'), num('Before')],
    rows: vs.map((v) => [{ text: v.name, bold: v.own, color: v.own ? 'primary' : 'ink', clamp: true }, num(int(v.cur.mentions)), num(signed(v.cur.net), { bold: v.own }), num(signed(v.prev.net), { color: 'muted' })]) });
  const ny = 1.98 + 0.4 * (vs.length + 1) + 0.3;
  text(7.95, ny, 4.78, 6.7 - ny, c.versus.note, { size: fitSize(c.versus.note, [14, 13, 12], 4.78, 6.7 - ny), color: 'muted', name: 'Reading' });
  if (f.noise.length) { const n = `${f.noise.map((x) => `${x.brand} includes at least ${int(x.mentions)} mentions (${int(x.engagement)} engagements) that only share its name${x.about ? ` (${lowerFirst(x.about.replace(/\.$/, ''))})` : ''}`).join('. ')}.`; text(M, 6.38, 6.9, 0.36, clampLines(n, 10, 6.9, 2), { size: 10, color: 'muted', name: 'Data note' }); }

  // ---- 8 tone
  page('How people feel', c.tone.headline, 'tone');
  kit.toneBars([...f.themes.slice(0, 8), f.other]);
  kit.panels([['What people liked', c.tone.positive, 'pos', `${int(f.own.cur.positive)} positive mentions`], ['What people did not like', c.tone.negative, 'neg', `${int(f.own.cur.negative)} negative mentions`]]);

  // ---- 9 voices
  page('Who carried the message', c.voices.headline, 'voices');
  const label = { owned: `${theme.name} accounts and dealers`, people: 'People and creators', media: 'News and media', org: 'Clubs, partners and others' };
  const vo = ['owned', 'people', 'org', 'media'].map((id) => f.voices.find((v) => v.id === id)).filter((v) => v && v.mentions);
  const vw = (CW - (vo.length - 1) * 0.2) / vo.length;
  vo.forEach((v, i) => {
    const x = M + i * (vw + 0.2), y = 1.98, w = vw - 0.4, news = v.id === 'media';
    rect(x, y, vw, 3.75, 'soft');
    text(x + 0.2, y + 0.18, w, 0.28, label[v.id], { size: 13, bold: true });
    text(x + 0.2, y + 0.5, w, 0.62, pc(news && v.shareEngagement < 1 ? v.shareMentions : v.shareEngagement), { size: 34, bold: true, color: v.id === 'owned' ? 'primary' : 'ink' });
    const l = news && v.shareEngagement < 1 ? `of mentions, from ${int(v.accounts)} outlets and pages` : `of engagement, from ${pc(v.shareMentions)} of mentions`;
    text(x + 0.2, y + 1.13, w, 0.42, l, { size: 11, color: 'muted' });
    v.top.slice(0, 4).forEach((a, j) => {
      const ay = y + 1.68 + j * 0.49;
      text(x + 0.2, ay, w, 0.22, clampLines(a.author, 12, w, 1, true), { size: 12, bold: true });
      text(x + 0.2, ay + 0.21, w, 0.2, a.engagement ? `${a.channel.replace(' (Twitter)', '')} · ${int(a.engagement)} engagements` : `${a.channel} · ${int(a.posts)} ${a.posts === 1 ? 'post' : 'posts'}`, { size: 10, color: 'muted' });
    });
  });
  text(M, 5.95, CW, 0.75, c.voices.note, { size: fitSize(c.voices.note, [14, 13, 12], CW, 0.75), name: 'Reading' });

  // ---- 10 issues
  page('What could hurt', c.issues.headline, 'issues');
  const iss = f.issues.slice(0, 4);
  kit.issueRows(f.issues, c.issues.items, f.daily.map((d) => d.date));

  // ---- 11 actions
  page('What to do next', c.actions.headline, 'actions');
  kit.actions(c.actions.items);

  // ---- 12 about
  page('About the numbers', 'How to read this report', 'about');
  const defs = [
    ['Period', `${f.period.label}, full days in ${f.tz.replace('_', ' ')} time, compared with ${f.period.prevLabel}.`],
    ['Mentions', `Posts, articles and comments collected for ${f.brand}, after excluded accounts and posts marked as noise. ${int(f.own.cur.mentions)} in this period.`],
    ['Engagement', 'Likes, comments and shares at the time of collection. News sites, print, TV and radio have no engagement figures. Older posts have had longer to gather engagement.'],
    ['Share of voice', `A brand's mentions as a share of all mentions of the ${f.versus.length} brands compared. A post naming two brands counts for both.`],
    ['Net sentiment', 'Positive minus negative mentions, per 100 mentions. Tone is scored by software and can misread jokes and sarcasm.'],
  ];
  text(M, 1.98, 5.6, 4.75, defs.flatMap(([h, t]) => [{ text: h, bold: true, size: 12, after: 1 }, { text: t, size: 11, color: 'muted', after: 9 }]), { name: 'Definitions' });
  const read = f.read > 0;
  const how = read ? 'Every mention was read by software and filed under the one theme it is mainly about, and under an issue when it reports on it; small groups were read twice. Posts in the theme that fills the volume also had to carry one of its search terms.' : 'Themes and issues are counted by the search terms below over every mention; a mention belongs to the first theme it matches.';
  const list = [...f.themes.slice(0, 8), ...(read ? [] : iss)].map((t) => ({ runs: [{ text: `${t.name}: `, bold: true }, { text: read ? t.about : t.terms.join(', '), color: 'muted' }], size: read ? 10.5 : 9.5, after: read ? 5 : 4 }));
  const ls = read ? 10.5 : 9.5;
  const top = textHeight([{ text: 'H', size: 12, bold: true, after: 1 }, { text: how, size: 11 }], 5.88) + 0.06;
  text(6.85, 1.98, 5.88, top, [{ text: 'How themes were counted', bold: true, size: 12, after: 1 }, { text: how, size: 11, color: 'muted' }]);
  const per = Math.max(1, Math.floor(((4.4 - top) / Math.max(1, list.length)) / ((ls / 72) * 1.35)));
  for (const p of list) { const nameW = p.runs[0].text; const full = nameW + p.runs[1].text; const cut = clampLines(full, ls, 5.6, Math.min(per, 3)); p.runs[1].text = cut.slice(nameW.length); }
  text(6.85, 1.98 + top + 0.14, 5.88, 4.58 - top, list, { size: ls, name: 'Themes' });

  return kit.finish();
}

const lowerFirst = (s) => (/^[A-Z][a-z]+ /.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const lower = (s) => s; // theme names are often proper names, so they keep their capitals
