// The pages of a report: which ones a template has, which ones this report shows and in what order, and pages added to
// one report. The layouts (campaign.mjs and the rest) always draw the whole template; compose() then applies what is
// particular to one report, so no change to a report can ever touch the template.
import { applyLook, lookTheme, plainFrame } from './look.mjs';
import { createKit, num, M, CW } from './kit.mjs';
import { textHeight, wrapLines, fitSize, clampLines, int, pc, signed, perPost } from './text.mjs';
import { makeTheme } from './theme.mjs';
import { shortDate } from './facts.mjs';

// Template pages in their own order: [id, name, what it shows]. Ids match page(..., id) in the layouts; a test keeps
// the two in step. {brand} is the client's name. A page with nothing to show is left out of a report.
const END = [['actions', 'What to do next', 'Four steps for your team'], ['about', 'About the numbers', 'How everything was counted']];
const COVER = ['cover', 'Cover', 'Title, main finding and picture'];
export const PAGES = {
  campaign: [COVER, ['summary', 'The period in short', 'Four key figures and the story in brief'], ['volume', 'What moved the volume', 'Mentions by day'], ['themes', 'What people talked about', 'Themes by mentions and engagement'], ['content', 'Content that landed', 'The four most engaging posts'], ['channels', 'Where it happened', 'Every channel side by side'], ['versus', 'Against competitors', 'Share of voice and engagement'], ['tone', 'How people feel', 'Tone by theme'], ['voices', 'Who carried the message', 'Your accounts, people, partners and media'], ['issues', 'What could hurt', 'Issues and how to respond'], ...END],
  competitive: [COVER, ['summary', 'The period in short', 'Where you lead and where you trail'], ['score', 'The scoreboard', 'Every brand on the same measures'], ['moves', 'Competitor by competitor', 'What each one did'], ['topics', 'What each brand is known for', 'Topics by brand'], ['win', 'Topics to win', 'Where you can gain'], ['content', 'What worked for competitors', 'Their most engaging posts'], ['channels', 'Where they show up', 'Channels by brand'], ['tone', 'How people feel about each brand', 'Liked and disliked'], ...END],
  industry: [COVER, ['summary', 'The category in short', 'What is rising and cooling'], ['topics', 'What the category talks about', 'Topics by size'], ['movers', 'What moved', 'The biggest rises and falls'], ['spotlight', 'Topics to know', 'Three topics up close'], ['who', 'Who shapes each topic', 'Media, brands or people'], ['tone', 'How people feel', 'Tone by topic'], ['room', 'Where {brand} stands', 'Your share of each topic'], ['language', 'Languages of the conversation', 'Mentions by language'], ...END],
  social: [COVER, ['summary', 'The period in short', 'The four leading channels and the story in brief'], ['days', 'Engagement day by day', 'Daily engagement and its top post'], ['posts', 'Posts that worked', 'Six top posts'], ['themes', 'What people respond to', 'Themes by engagement'], ['people', 'Who drives it', 'Accounts behind the engagement'], ['time', 'When people respond', 'Engagement by time of day'], ['tone', 'How people feel, by channel', 'Tone on each network'], ['versus', 'Against competitors on social media', 'Share of voice and engagement'], ...END],
  mainstream: [COVER, ['summary', 'The period in short', 'Key figures and the story in brief'], ['days', 'Coverage day by day', 'Articles by day'], ['angles', 'What the coverage was about', 'Articles by subject'], ['stories', 'Stories that travelled', 'Stories by number of outlets'], ['outlets', 'Who covered you', 'Busiest and largest outlets'], ['language', 'Languages of the coverage', 'Articles by language'], ['issues', 'Coverage to manage', 'Issues and how to respond'], ['versus', 'Against competitors in the news', 'Share of news voice'], ...END],
  spokesperson: [COVER, ['summary', 'The period in short', 'Key figures and the story in brief'], ['quoted', 'Most quoted in the news', 'Names by number of articles'], ['spokes', 'Who speaks for {brand}', 'Your spokespeople and what they said'], ['others', 'Who else was heard', 'Partners, officials and experts'], ['figures', 'Names people mention', 'Public figures in the conversation'], ['brands', 'Against competitors', 'Articles with a voice, by brand'], ['gaps', 'Where nobody spoke', 'Subjects without your voice'], ...END],
  brand: [COVER, ['summary', 'The period in short', 'What to repeat, improve or stop'], ['messages', 'Did the message land', 'Your messages and what people say'], ['themes', 'Message by message', 'A verdict on each message'], ['formats', 'Which format works', 'Video, picture and text'], ['matrix', 'Format by channel', 'What works where'], ['best', '{brand}’s best posts', 'Your top four posts'], ['traits', 'What top posts have in common', 'Top posts against the rest'], ['low', '{brand} posts that fell flat', 'Posts to learn from'], ...END],
};
export const templatePages = (kind, brand) => (PAGES[kind] || []).map(([id, label, about]) => ({ id, label: label.replace('{brand}', brand || 'your brand'), about }));

export const MAX_OWN = 4;
const line = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// An outline sent by the page: template pages by id, and the client's own pages with a name and what they should show.
// Returns null when it is the template's own order, so an untouched report follows the template.
export function cleanOutline(kind, input) {
  if (!Array.isArray(input)) return null;
  const known = PAGES[kind].map(([id]) => id), seen = new Set(), out = [];
  for (const x of input.slice(0, 40)) {
    if (x && typeof x === 'object' && x.own) { const label = line(x.label, 40), ask = line(x.ask, 400); if (label && ask && out.filter((y) => y.own).length < MAX_OWN) out.push({ own: true, label, ask }); continue; }
    const id = typeof x === 'string' ? x : x?.id;
    if (known.includes(id) && id !== 'cover' && !seen.has(id)) { seen.add(id); out.push({ id }); }
  }
  if (!out.length) return null;
  const list = [{ id: 'cover' }, ...out];
  return list.length === known.length && list.every((x, i) => x.id === known[i]) ? null : list;
}

// ---- charts and tables a page added to a report can show. All are drawn from the report's own figures.
const share = (rows, a, b, names) => ({ rows: rows.slice(0, 9), a, b, names });
export function visuals(f, unit = 'Mentions') {
  const v = [], u = unit.toLowerCase(), add = (id, about, draw) => v.push({ id, about, draw });
  const bars = ({ rows, a, b, names }, name) => (k, x, y, w, h) => {
    k.legend(x, y, [['grey', names[0]], ['primary', names[1]]]);
    k.chart(x, y + 0.35, w, h - 0.35, { kind: 'bars', name, cats: rows.map((r) => r.name), labels: true, format: 'pct', labelWidth: 2.2, series: [[names[0], 'grey', a], [names[1], 'primary', b]].map(([n, color, get]) => ({ name: n, color, label: 'ink', values: rows.map(get) })), alt: rows.map((r) => `${r.name}: ${names[0]} ${pc(a(r))}, ${names[1]} ${pc(b(r))}`).join('; ') });
  };
  const days = (get, name) => (k, x, y, w, h) => { const d = f.daily || f.days; k.chart(x, y, w, h, { kind: 'columns', stacked: true, name, cats: d.map((r) => (d.length <= 10 ? `${shortDate(r.date)}\n${int(get(r))}` : String(Number(r.date.slice(8))))), labels: false, series: [{ name, color: 'primary', label: 'white', values: d.map(get) }], alt: d.map((r) => `${shortDate(r.date)} ${int(get(r))}`).join(', ') }); };
  const rowsTable = (name, cols, head, rows) => (k, x, y, w, h) => { const t = cols.reduce((a, b) => a + b, 0); k.table(x, y, w, { name, rowH: Math.min(0.5, h / (rows.length + 1)), cols: cols.map((c) => (c / t) * w), size: 12, head, rows }); };
  const daily = Array.isArray(f.daily) ? f.daily : Array.isArray(f.days) && f.days[0]?.date ? f.days : null;
  if (daily) { add('by_day', `${u} per day`, days((d) => d.total ?? d.posts, `${unit} by day`)); if (daily.some((d) => d.engagement)) add('engagement_by_day', 'engagement per day', days((d) => d.engagement, 'Engagement by day')); }
  if (f.themes?.[0]?.shareMentions !== undefined) {
    const rows = [...f.themes.slice(0, 8), ...(f.other ? [f.other] : [])];
    add('themes', `themes by share of ${u} and of engagement`, bars(share(rows, (t) => t.shareMentions, (t) => t.shareEngagement, [`Share of ${u}`, 'Share of engagement']), 'Themes'));
    add('themes_tone', 'positive, neutral and negative share of each theme', (k, x, y, w, h) => { k.legend(x, y, [['pos', 'Positive'], ['neutral', 'Neutral'], ['neg', 'Negative']]); k.chart(x, y + 0.35, w, h - 0.35, { kind: 'bars', stacked: true, name: 'Tone by theme', cats: rows.map((t) => t.name), labels: true, format: 'pct', labelWidth: 2.2, series: [['Positive', 'pos', 'white', 'positive'], ['Neutral', 'neutral', 'ink', 'neutral'], ['Negative', 'neg', 'white', 'negative']].map(([name, color, label, g]) => ({ name, color, label, values: rows.map((t) => (t.mentions ? (t[g] / t.mentions) * 100 : 0)) })), alt: rows.map((t) => `${t.name}: ${t.positive} positive, ${t.neutral} neutral, ${t.negative} negative`).join('; ') }); });
  }
  if (f.topics?.[0]?.share !== undefined) add('topics', 'topics of the category by share of mentions and of engagement', bars(share(f.topics, (t) => t.share, (t) => t.shareEngagement, ['Share of mentions', 'Share of engagement']), 'Topics'));
  if (f.formats?.[0]?.sharePosts !== undefined) add('formats', 'video, picture and text by share of posts and of engagement', bars(share(f.formats, (t) => t.sharePosts, (t) => t.shareEngagement, ['Share of posts', 'Share of engagement']), 'Formats'));
  if (f.channels?.[0]?.shareMentions !== undefined) {
    add('channels', `channels by share of ${u} and of engagement`, bars(share(f.channels, (t) => t.shareMentions, (t) => t.shareEngagement, [`Share of ${u}`, 'Share of engagement']), 'Channels'));
    add('channels_table', `table of channels: ${u}, the period before, engagement, engagement per mention`, rowsTable('Channels', [2, 1.2, 1.1, 1.3, 1.5], ['Channel', num(unit), num('Before'), num('Engagement'), num('Per mention')], f.channels.slice(0, 8).map((c) => [{ text: c.name, bold: true, clamp: true }, num(int(c.mentions)), num(int(c.prevMentions)), num(c.social || c.engagement ? int(c.engagement) : 'n/a'), num(c.social || c.engagement ? perPost(c.perPost) : 'n/a')])));
  }
  if (f.versus?.length > 1) {
    const b = f.versus.slice(0, 7);
    add('brands', `brands by share of voice (${u}) and share of engagement`, (k, x, y, w, h) => { k.legend(x, y, [['grey', `Share of voice (${u})`], ['primary', 'Share of engagement']]); k.chart(x, y + 0.35, w, h - 0.35, { kind: 'columns', name: 'Brands', cats: b.map((r) => r.name), boldCat: b.findIndex((r) => r.own), labels: true, format: 'pct', series: [{ name: 'Share of voice', color: 'grey', label: 'ink', values: b.map((r) => r.sov) }, { name: 'Share of engagement', color: 'primary', label: 'ink', values: b.map((r) => r.soe) }], alt: b.map((r) => `${r.name}: ${pc(r.sov)} of ${u}, ${pc(r.soe)} of engagement`).join('; ') }); });
    add('brands_table', `table of brands: ${u}, engagement, net sentiment`, rowsTable('Brands', [1.8, 1.2, 1.3, 1.3, 1.1], ['Brand', num(unit), num('Engagement'), num('Net sentiment'), num('Before')], b.map((r) => [{ text: r.name, bold: r.own, color: r.own ? 'primary' : 'ink', clamp: true }, num(int(r.cur.mentions)), num(int(r.cur.engagement)), num(signed(r.cur.net)), num(signed(r.prev.net), { color: 'muted' })])));
  }
  if (f.own?.cur?.mentions && f.own.prev?.mentions) {
    const of = (s, g) => (s[g] / s.mentions) * 100;
    add('sentiment', 'positive, neutral and negative share now and in the period before', bars(share(['positive', 'neutral', 'negative'].map((g) => ({ name: g[0].toUpperCase() + g.slice(1), g })), (r) => of(f.own.prev, r.g), (r) => of(f.own.cur, r.g), [f.period.prevLabel, f.period.label]), 'Sentiment'));
  }
  if (f.languages?.[0]?.share !== undefined) add('languages', `languages by share of ${u}, now and before`, bars(share(f.languages, (l) => l.prevShare, (l) => l.share, [f.period.prevLabel, f.period.label]), 'Languages'));
  if (f.issues?.length) add('issues', `table of issues: ${u}, negative, the period before`, rowsTable('Issues', [3.4, 1.2, 1.2, 1.2], ['Issue', num(unit), num('Negative'), num('Before')], f.issues.slice(0, 6).map((i) => [{ text: i.name, bold: true, clamp: true }, num(int(i.mentions)), num(int(i.negative)), num(int(i.prevMentions))])));
  if (f.people?.[0]?.perPost !== undefined) add('accounts', 'table of the accounts that earned the most engagement', rowsTable('Accounts', [2.6, 1.5, 0.9, 1.4], ['Account', 'Channel', num('Posts'), num('Engagement')], f.people.slice(0, 8).map((a) => [{ text: a.author, bold: true, clamp: true }, { text: a.channel.replace(' (Twitter)', ''), clamp: true }, num(int(a.posts)), num(int(a.engagement))])));
  if (f.most?.length) add('outlets', 'table of the outlets with the most articles', rowsTable('Outlets', [3.2, 1.2, 1.2], ['Outlet', num('Articles'), num('Net sentiment')], f.most.slice(0, 8).map((a) => [{ text: a.author, bold: true, clamp: true }, num(int(a.posts)), num(signed(a.net))])));
  if (f.quoted?.length) add('quoted', 'table of the people quoted in the most articles', rowsTable('Most quoted', [2.4, 3, 1.1, 1.1], ['Name', 'Role', num('Articles'), num('Outlets')], f.quoted.slice(0, 8).map((p) => [{ text: p.name, bold: true, clamp: true }, { text: p.role || '', clamp: true }, num(int(p.quoted)), num(int(p.outlets))])));
  return v;
}
// Posts the report holds, by id, for pages that show posts.
export function postsIn(f) {
  const m = new Map();
  (function walk(x) { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (x.id && x.url && x.author && typeof x.text === 'string' && x.engagement !== undefined && !m.has(x.id)) m.set(x.id, x); Object.values(x).forEach(walk); } })(f);
  return m;
}

// A page added to one report: { id, label, headline, points: [{ head, text }], steps, visual, posts: [{ id, title, why }], table: { head, rows } }.
function drawOwn(kit, o, f, unit) {
  const { page, text, rect, table } = kit, pts = (o.points || []).slice(0, 4);
  page(o.label, o.headline, o.id);
  if (o.posts?.length) { kit.postCards(o.posts, [...postsIn(f).values()], `${o.id}-`); return; }
  const v = o.visual && visuals(f, unit).find((x) => x.id === o.visual);
  if (v) {
    const side = pts.length > 0;
    v.draw(kit, M, 1.95, side ? 7.3 : CW, 4.75);
    if (side) kit.points(pts.slice(0, 3).map((p) => [p.head, p.text]), 8.35);
    return;
  }
  if (o.table?.rows?.length) {
    const n = o.table.head.length, size = 12, note = pts[0], room = note ? 3.7 : 4.65, len = o.table.head.map((h, i) => Math.max(...[h, ...o.table.rows.map((r) => r[i])].map((t) => Math.min(60, String(t).length)), 6)), sum = len.reduce((a, b) => a + b, 0);
    const cols = len.map((l) => Math.max(CW * 0.09, (l / sum) * CW)), total = cols.reduce((a, b) => a + b, 0), w = cols.map((c) => (c / total) * CW);
    const lines = Math.max(...o.table.rows.flatMap((r) => r.map((t, i) => wrapLines(t, size, w[i] - 0.24, i === 0))), 1), rowH = Math.min(Math.max(0.4, lines * (size / 72) * 1.2 + 0.14), room / (o.table.rows.length + 1));
    table(M, 1.98, CW, { name: o.label, rowH, cols: w, size, head: o.table.head.slice(0, n), rows: o.table.rows.map((r) => r.map((t, i) => ({ text: t, bold: i === 0 }))) });
    if (note) text(M, 5.85, CW, 0.85, `${note.head ? `${note.head}: ` : ''}${note.text}`, { size: fitSize(`${note.head}: ${note.text}`, [14, 13, 12], CW, 0.85), name: 'Reading' });
    return;
  }
  const n = Math.max(1, pts.length), gap = 0.24, w = (CW - (n - 1) * gap) / n, iw = w - 0.5, top = o.steps ? 0.95 : 0.25;
  const hs = Math.min(...pts.map((p) => fitSize(p.head, [20, 18, 16, 15], iw, 0.95, true)), 20), hh = Math.max(...pts.map((p) => textHeight([{ text: p.head, size: hs, bold: true }], iw)), 0.3), body = 4.7 - top - hh - 0.45;
  const ts = Math.min(...pts.map((p) => fitSize(p.text, [17, 16, 15, 14, 13, 12], iw, body)), 17), tall = Math.min(4.7, Math.max(2.6, top + hh + 0.5 + Math.max(...pts.map((p) => textHeight([{ text: p.text, size: ts }], iw)))));
  pts.forEach((p, i) => {
    const x = M + i * (w + gap), y = 1.98;
    rect(x, y, w, tall, 'soft');
    if (o.steps) text(x + 0.25, y + 0.2, iw, 0.62, String(i + 1), { size: 34, bold: true, color: 'primary' });
    text(x + 0.25, y + top, iw, hh + 0.04, p.head, { size: hs, bold: true, color: o.steps ? 'ink' : 'primary' });
    text(x + 0.25, y + top + hh + 0.18, iw, tall - top - hh - 0.3, p.text, { size: ts });
  });
}

// Lists of post cards, whose pictures were saved by position: a card that moves up must take its picture along.
const CARDS = { campaign: 'content', competitive: 'content', social: 'posts', brand: 'best' };
/**
 * The pages of one report. b is the saved report: facts, copy and theme, and what is particular to it:
 * outline (page ids in order), own (added pages), labels, coverTitle, coverKey, color, cut (items taken off a list).
 * Returns the pages in order plus `drawable`, every page that could be shown.
 */
function linkPara(p, links) {
  if (p.runs || !p.text) return p;
  const hits = [];
  for (const l of links) { const at = p.text.indexOf(l.text); if (at >= 0 && !hits.some((h) => at < h.end && at + l.text.length > h.at)) hits.push({ at, end: at + l.text.length, href: l.href }); }
  if (!hits.length) return p;
  hits.sort((a, b) => a.at - b.at);
  const runs = []; let i = 0;
  for (const h of hits) { if (h.at > i) runs.push({ text: p.text.slice(i, h.at) }); runs.push({ text: p.text.slice(h.at, h.end), href: h.href, color: 'primary' }); i = h.end; }
  if (i < p.text.length) runs.push({ text: p.text.slice(i) });
  const { text, ...rest } = p;
  return { ...rest, runs };
}

export function compose(b, assets, draw) {
  const kind = b.kind || 'campaign', theme = b.look ? lookTheme({ name: b.theme.name, look: b.look.look, color: b.color || b.look.color || null }) : b.color ? makeTheme({ name: b.theme.name, color: b.color }) : b.theme, alias = {};
  const facts = b.cut?.issues?.length && b.facts.issues ? { ...b.facts, issues: b.facts.issues.filter((i) => !b.cut.issues.includes(i.name)) } : b.facts;
  if (CARDS[kind] && b.pictures) (b.copy[CARDS[kind]]?.cards || []).forEach((k, i) => { const at = Object.keys(b.pictures).find((s) => /^post\d+$/.test(s) && b.pictures[s] === k.id) || null; if (at !== `post${i}`) alias[`post${i}`] = at; });
  if (b.coverKey && assets[b.coverKey]) alias.cover = b.coverKey;
  const mine = { ...assets }; for (const [k, at] of Object.entries(alias)) { if (at && assets[at]) mine[k] = assets[at]; else delete mine[k]; }
  const d = draw({ facts, copy: b.copy, theme, assets: mine, pictures: b.pictures || {} }), slides = d.slides, overflow = d.overflow;
  for (const s of slides) for (const e of s.els) if (e.t === 'image' && alias[e.asset]) e.asset = alias[e.asset];
  // Key phrases of the summary link to the posts behind them (a phrase the editor has since reworded is left plain).
  if (b.links?.length) for (const sl of slides.filter((x) => x.id === 'summary')) for (const e of sl.els) if (e.t === 'text') e.paras = e.paras.map((p) => linkPara(p, b.links));
  const unit = kind === 'mainstream' ? 'Articles' : 'Mentions', foot = slides.find((s) => s.foot)?.foot || '';
  if (b.own?.length) {
    const kit = createKit({ theme, assets, foot });
    for (const o of b.own) drawOwn(kit, o, facts, unit);
    const x = kit.finish(); x.slides.forEach((s) => { s.foot = foot; s.own = true; slides.push(s); }); overflow.push(...x.overflow);
  }
  const named = (s, name) => s.els.find((e) => e.name === name);
  if (b.coverTitle) {
    const s = slides[0], t = named(s, 'Title'), size = fitSize(b.coverTitle, [42, 38, 34, 30], t.w, t.h, true), need = textHeight([{ text: b.coverTitle, size, bold: true }], t.w);
    if (need > t.h + 0.03) overflow.push({ slide: 1, page: 'cover', text: b.coverTitle.slice(0, 60), need: Number(need.toFixed(2)), have: t.h });
    t.paras = [{ ...t.paras[0], text: b.coverTitle, size }]; s.title = b.coverTitle;
    for (const p of slides) if (p.foot) { const f = p.foot.split('  ·  '); f[1] = clampLines(b.coverTitle, 9, 5, 1); p.foot = f.join('  ·  '); }
  }
  for (const s of slides) if (b.labels?.[s.id] && s.id !== 'cover') { s.label = b.labels[s.id]; const e = named(s, 'Section'); if (e) e.paras = [{ ...e.paras[0], text: s.label }]; }
  const by = new Map(slides.map((s) => [s.id, s])), shown = (b.outline || slides.map((s) => s.id)).map((id) => by.get(id)).filter(Boolean);
  shown.forEach((s, i) => { s.no = i + 1; });
  const drawn = b.look ? applyLook(shown, { look: b.look.look, theme, logo: assets.logo || null, color: b.color || b.look.color || null }) : { slides: shown, frame: plainFrame(assets.logo || null) };
  return { slides: drawn.slides, frame: drawn.frame, overflow: overflow.filter((o) => shown.some((s) => s.id === o.page)).map((o) => ({ ...o, slide: by.get(o.page).no })), theme, drawable: slides.map((s) => ({ id: s.id, label: s.label, own: Boolean(s.own), shown: shown.includes(s) })) };
}
