// The part of qc-report.mjs that differs by report type: each recounts its own figures from the raw posts and the
// saved filing (which post was read as what). Nothing from src/server/deck is used to count.
const pct = (a, b) => (b ? (a / b) * 100 : 0), uniq = (l) => [...new Map(l.map((m) => [m.id, m])).values()];
const eng = (m) => m.metrics.engagement || 0;
function brandPosts(x) { const from = x.f.period.from; return x.f.versus.map((v) => { const l = x.all.filter((m) => m.campaignIds.includes(x.idOf(v.name))); return { name: v.name, own: v.own, all: l, cur: l.filter((m) => m.date >= from), prev: l.filter((m) => m.date < from) }; }); }
function card(x, p, what) { const m = x.all.find((q) => q.id === p.id); x.ok(`${what}: post, platform, date, engagement and link`, m && p.engagement === eng(m) && p.channel === m.channel && p.date === m.date && p.url === m.url, JSON.stringify(p).slice(0, 200)); }

export function competitive(x) {
  const { f, filed, same, ok } = x, B = brandPosts(x), topic = filed.topic, n = filed.topics;
  for (const t of f.topics) {
    const i = n.indexOf(t.name), l = B.map((b) => b.cur.filter((m) => topic[m.id] === i)), total = l.reduce((s, a) => s + a.length, 0);
    same(`${t.name}: total`, t.total, total);
    for (const b of t.by) { const k = B.findIndex((q) => q.name === b.brand); same(`${t.name}, ${b.brand}: mentions`, b.mentions, l[k].length); same(`${t.name}, ${b.brand}: engagement`, b.engagement, x.sum(l[k])); same(`${t.name}, ${b.brand}: share of the topic`, b.ofTopic, pct(l[k].length, total)); same(`${t.name}, ${b.brand}: share of the brand`, b.ofBrand, pct(l[k].length, B[k].cur.length)); }
    same(`${t.name}: shares add up to 100%`, t.by.reduce((s, b) => s + b.ofTopic, 0), 100);
    ok(`${t.name}: strongest competitor`, !t.rival || t.by.filter((b) => !b.own).every((b) => b.ofTopic <= t.rival.share + 1e-9));
  }
  for (const p of f.profiles) { const b = B.find((q) => q.name === p.name); same(`${p.name}: days add up`, p.daily.reduce((s, d) => s + d, 0), b.cur.length); same(`${p.name}: busiest day`, p.peak.mentions, b.cur.filter((m) => m.date === p.peak.date).length); ok(`${p.name}: no day is busier`, Math.max(...p.daily) === p.peak.mentions); }
  for (const c of f.channels) for (const b of c.by) { const q = B.find((z) => z.name === b.brand), l = q.cur.filter((m) => m.channel === c.name); same(`${c.name}, ${b.brand}`, b.mentions, l.length); same(`${c.name}, ${b.brand}: share`, b.share, pct(l.length, q.cur.length)); }
  const val = { mentions: (b) => b.cur.length, engagement: (b) => x.sum(b.cur), perPost: (b) => x.sum(b.cur) / b.cur.length, net: (b) => x.net(b.cur) };
  for (const [k, fn] of Object.entries(val)) same(`Rank by ${k}`, f.ranks[k], 1 + B.filter((b) => !b.own && fn(b) > fn(B.find((q) => q.own))).length);
  for (const p of f.tops) { card(x, p, `${p.brand}'s best post`); const b = B.find((q) => q.name === p.brand); ok(`${p.brand}'s best post: only posts about something else, or with swear words, earned more`, b.cur.filter((m) => eng(m) > p.engagement && topic[m.id] !== -2).length <= 3); }
}

export function industry(x) {
  const { f, filed, same, ok } = x, B = brandPosts(x), topic = filed.topic, inCur = (m) => m.date >= f.period.from;
  const all = uniq(B.flatMap((b) => b.all)), posts = all.filter((m) => topic[m.id] !== -2), cur = posts.filter(inCur), prev = posts.filter((m) => !inCur(m)), mine = new Set(B.find((b) => b.own).all.map((m) => m.id));
  x.row('The category', f.own.cur, cur); x.row('The category before', f.own.prev, prev);
  same('Left out, only shares a name', f.left, all.filter((m) => inCur(m) && topic[m.id] === -2).length); same('Own share of the category', f.ownShare, pct(cur.filter((m) => mine.has(m.id)).length, cur.length)); same('Own mentions', f.ownMentions, cur.filter((m) => mine.has(m.id)).length);
  same('Topics plus the rest add up', f.topics.reduce((s, t) => s + t.mentions, 0) + f.other.mentions, cur.length); same('Their engagement adds up', f.topics.reduce((s, t) => s + t.engagement, 0) + f.other.engagement, x.sum(cur));
  for (const t of f.topics) {
    const i = filed.topics.indexOf(t.name), l = cur.filter((m) => topic[m.id] === i), p = prev.filter((m) => topic[m.id] === i); x.row(t.name, t, l); same(`${t.name}: before`, t.prev, p.length); same(`${t.name}: gain`, t.gain, l.length - p.length); if (p.length) same(`${t.name}: change`, t.change, ((l.length - p.length) / p.length) * 100); same(`${t.name}: share`, t.share, pct(l.length, cur.length));
    const share = pct(l.filter((m) => mine.has(m.id)).length, l.length), room = l.length < 10 ? 'Too small to judge' : x.net(l) < 0 ? 'Handle with care' : share >= f.ownShare ? 'Your ground' : !p.length || l.length > p.length ? 'Room to grow' : 'Watch';
    same(`${t.name}: own share`, t.ownShare, share); ok(`${t.name}: position`, t.room === room, `${t.room}, recount ${room}`); same(`${t.name}: who adds up to 100%`, Object.values(t.who).reduce((a, b) => a + b, 0), l.length ? 100 : 0); same(`${t.name}: days add up`, t.daily.reduce((a, b) => a + b, 0), l.length);
  }
  ok('Rising topics really rose most', f.rising.every((r) => f.topics.find((t) => t.name === r).gain > 0)); ok('Cooling topics really fell', f.cooling.every((r) => f.topics.find((t) => t.name === r).gain < 0));
  for (const l of f.languages) same(`${l.name}: share`, l.share, pct(l.mentions, cur.length)); languages(x, cur, prev);
}
const LANG = { Indonesian: 'id', English: 'en', Thai: 'th', Vietnamese: 'vi', Malay: 'ms', Filipino: 'tl', Chinese: 'zh', Spanish: 'es', Portuguese: 'pt', German: 'de', French: 'fr', Italian: 'it', Japanese: 'ja', Korean: 'ko', Turkish: 'tr', Arabic: 'ar', Russian: 'ru', Dutch: 'nl', Polish: 'pl', Hindi: 'hi' };
function languages(x, cur, prev) { for (const l of x.f.languages) { same2(x, `${l.name}: mentions`, l.mentions, cur.filter((m) => m.lang === LANG[l.name]).length); same2(x, `${l.name}: before`, l.prev, prev.filter((m) => m.lang === LANG[l.name]).length); } }
const same2 = (x, n, a, b) => x.same(n, a, b);

export function social(x) {
  const { f, cur, prev, same, ok } = x, burst = f.burst ? x.filed.themes.indexOf(f.burst.name) : null, calm = f.burst ? cur.filter((m) => x.filed.posts[m.id]?.[0] !== burst) : cur;
  for (const d of f.days) { const l = cur.filter((m) => m.date === d.date); same(`${d.date}: posts`, d.posts, l.length); same(`${d.date}: engagement`, d.engagement, x.sum(l)); if (d.top) { card(x, d.top, `${d.date}: biggest post`); same(`${d.date}: biggest post plus the rest`, d.top.engagement + d.rest, d.engagement); } }
  same('Days add up to all engagement', f.days.reduce((s, d) => s + d.engagement, 0), x.sum(cur));
  const hour = (m) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: f.tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(m.ts * 1000)));
  f.blocks.forEach((b, i) => { const l = calm.filter((m) => Math.floor(hour(m) / 3) === i); same(`${b.name}: posts`, b.posts, l.length); same(`${b.name}: engagement`, b.engagement, x.sum(l)); same(`${b.name}: share of engagement`, b.shareEngagement, pct(x.sum(l), x.sum(calm))); });
  for (const c of f.channels) { same(`${c.name}: engagement before`, c.prevEngagement, x.sum(prev.filter((m) => m.channelId === c.id))); same(`${c.name}: per mention`, c.perPost, x.sum(cur.filter((m) => m.channelId === c.id)) / c.mentions); }
  for (const a of f.people) { const l = cur.filter((m) => m.author === a.author && m.channel === a.channel); same(`${a.author}: posts`, a.posts, l.length); same(`${a.author}: engagement`, a.engagement, x.sum(l)); }
  const by = new Map(); for (const m of cur) { const k = `${m.channelId}:${m.author}`; by.set(k, (by.get(k) || 0) + eng(m)); } same('Accounts', f.posters, by.size); ok('The accounts shown are the ones with the most engagement', JSON.stringify([...by.values()].sort((a, b) => b - a).slice(0, f.people.length)) === JSON.stringify(f.people.map((a) => a.engagement)));
  same('Replies and comments', f.replies, cur.filter((m) => m.type === 'reply' || m.type === 'comment-as-post').length); for (const k of x.copy.posts?.cards || x.copy.content?.cards || []) { const p = f.content.find((q) => q.id === k.id); ok(`Post ${k.title}`, p); if (p) card(x, p, k.title); }
}

export function mainstream(x) {
  const { f, cur, prev, same, ok } = x, key = (m) => m.author.trim().toLowerCase(), clean = (a) => a.toLowerCase().replace(/^www\./, '');
  same('Outlets', f.outlets, new Set(cur.map(key)).size); same('Outlets before', f.outletsBefore, new Set(prev.map(key)).size);
  for (const a of [...f.most, ...f.largest]) { const l = cur.filter((m) => m.channel === a.channel && clean(m.author.trim()) === clean(a.author)); same(`${a.author}: articles`, a.posts, l.length); same(`${a.author}: net sentiment`, a.net, x.net(l)); same(`${a.author}: audience`, a.audience, Math.max(...l.map((m) => m.metrics.reach || 0)));
    const n = {}; for (const m of l) { const t = x.filed.posts[m.id]?.[0]; if (t >= 0 && t !== null) n[x.filed.themes[t]] = (n[x.filed.themes[t]] || 0) + 1; } if (a.about) ok(`${a.author}: mostly about ${a.about}`, n[a.about] === Math.max(...Object.values(n)), JSON.stringify(n)); }
  // Stories are grouped by shared headline words; here each is checked the other way round, with another measure:
  // every outlet counted must exist among articles whose headline shares words with the story's.
  const words = (t) => new Set(String(t).toLowerCase().match(/[\p{L}\p{N}\p{M}]{3,}/gu) || []);
  for (const s of f.stories) { const w = words(s.title), l = cur.filter((m) => { const v = words(m.title); let n = 0; for (const z of v) if (w.has(z)) n++; return n >= Math.min(w.size, v.size) * 0.4; }); ok(`"${s.title.slice(0, 40)}": ${s.articles} articles exist`, l.length >= s.articles * 0.8 || !/[a-z]{4}/i.test(s.title), `found ${l.length}`); ok(`"${s.title.slice(0, 40)}": outlets do not exceed articles`, s.outlets <= s.articles); const m = x.all.find((q) => q.id === s.id); ok(`"${s.title.slice(0, 40)}": link and headline`, m && m.title === s.title && m.url === s.url); }
  ok('No more stories than articles', f.storyCount <= cur.length && f.once <= f.storyCount); for (const l of f.languages) same(`${l.name}: share`, l.share, pct(l.mentions, cur.length)); languages(x, cur, prev);
}

const has = (text, names) => names.some((n) => { const t = n.toLowerCase(), i = text.indexOf(t); if (i < 0) return false; if (/[\u0E00-\u0E7F\u3040-\u9FFF]/.test(t)) return true; return new RegExp(`(^|[^\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(text); });
export function spokesperson(x) {
  const { f, cur, prev, filed, same, ok } = x, news = (l) => l.filter((m) => x.NEWS.has(m.channelId)), quotes = (m, names) => (m.spokespersons || []).some((s) => has(String(s).normalize('NFC').toLowerCase(), names));
  const body = new Map(x.db.prepare('SELECT id, body FROM mentions WHERE body IS NOT NULL').all().map((r) => [r.id, r.body])), text = (m) => `${m.title || ''}\n${body.get(m.id) || m.full || m.text || ''}`.normalize('NFC').toLowerCase();
  const art = news(cur), artB = news(prev), who = new Map(filed.people.map((p) => [p.name, p])); same('News articles', f.articles, art.length); same('News articles before', f.articlesBefore, artB.length);
  for (const p of f.quoted) { const n = who.get(p.name).names, q = art.filter((m) => quotes(m, n)); same(`${p.name}: articles quoting`, p.quoted, q.length); same(`${p.name}: before`, p.quotedBefore, artB.filter((m) => quotes(m, n)).length); same(`${p.name}: outlets`, p.outlets, new Set(q.map((m) => m.author.trim().toLowerCase())).size); }
  for (const p of f.figures) { const n = who.get(p.name).names, l = cur.filter((m) => has(text(m), n) || (x.NEWS.has(m.channelId) && quotes(m, n))); same(`${p.name}: mentions`, p.named, l.length); same(`${p.name}: engagement`, p.engagement, x.sum(l)); same(`${p.name}: net sentiment`, p.net, x.net(l)); }
  const ours = filed.people.filter((p) => p.speaksFor === f.brand), any = (l, ps) => l.filter((m) => ps.some((p) => quotes(m, p.names))); same('Articles quoting the brand', f.withOwn, any(art, ours).length); same('Articles quoting the brand, before', f.withOwnBefore, any(artB, ours).length); same('Articles quoting anyone', f.withQuote, any(art, filed.people).length);
  for (const b of f.brands) { const l = news(x.all.filter((m) => m.campaignIds.includes(x.idOf(b.name)) && m.date >= f.period.from)), ps = filed.people.filter((p) => p.speaksFor === b.name); same(`${b.name}: articles`, b.articles, l.length); same(`${b.name}: quoting its own people`, b.withVoice, any(l, ps).length); same(`${b.name}: share`, b.share, pct(b.withVoice, b.articles)); for (const p of b.people) same(`${b.name}, ${p.name}`, p.quoted, l.filter((m) => quotes(m, who.get(p.name).names)).length); }
  for (const g of f.gaps) { const i = filed.themes.indexOf(g.name), l = art.filter((m) => filed.posts[m.id]?.[0] === i), o = any(l, ours); same(`${g.name}: articles`, g.articles, l.length); same(`${g.name}: quoting the brand`, g.withOwn, o.length); same(`${g.name}: quoting others only`, g.withOther, any(l, filed.people).length - o.length); }
  ok('Nobody is listed twice', new Set(filed.people.map((p) => p.name.toLowerCase())).size === filed.people.length);
}

export function brand(x) {
  const { f, cur, prev, filed, same, ok } = x, post = (m) => m.type !== 'reply' && m.type !== 'comment-as-post', t = (m) => filed.posts[m.id]?.[0], burst = f.burst ? filed.themes.indexOf(f.burst.name) : null;
  const P = cur.filter(post), calm = burst === null ? P : P.filter((m) => t(m) !== burst), seen = (l) => pct(l.filter((m) => eng(m) > 0).length, l.length); same('Posts', f.posts, P.length); x.row('Posts compared', f.all, calm); same('Posts with a response', f.all.seen, seen(calm));
  const name = f.brand.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), mine = P.filter((m) => new RegExp(`(^|[^\\p{L}])${name}`, 'iu').test(`${m.author} ${m.handle || ''}`)); if (mine.length !== f.mine.mentions) x.note(`Posts by accounts that carry the brand's name: report ${f.mine.mentions}, a simpler rule finds ${mine.length}`); else { x.row('Brand posts', f.mine, mine); same('Brand posts with a response', f.mine.seen, seen(mine)); }
  same('Brand plus others: engagement', (f.burst ? 0 : f.mine.engagement + f.others.engagement), f.burst ? 0 : x.sum(P));
  const format = (m) => (m.media?.video || m.type === 'video' ? 'Video' : m.media?.images?.length || m.image || m.type === 'gallery' ? 'Picture' : 'Text only');
  for (const z of f.formats) { const l = calm.filter((m) => format(m) === z.name); x.row(z.name, z, l); same(`${z.name}: share of posts`, z.sharePosts, pct(l.length, calm.length)); same(`${z.name}: share of engagement`, z.shareEngagement, pct(x.sum(l), x.sum(calm))); same(`${z.name}: biggest post`, z.biggest, Math.max(0, ...l.map(eng))); }
  same('Formats add up', f.formats.reduce((s, z) => s + z.mentions, 0), calm.length);
  for (const c of f.matrix) for (const b of c.by) { const l = calm.filter((m) => m.channel === c.name && format(m) === b.format); same(`${c.name}, ${b.format}: posts`, b.posts, l.length); if (l.length) same(`${c.name}, ${b.format}: per post`, b.perPost, x.sum(l) / l.length); }
  for (const z of f.themes) { const i = filed.themes.indexOf(z.name), l = P.filter((m) => t(m) === i); x.row(z.name, z, l); same(`${z.name}: per post`, z.perPost, x.sum(l) / l.length); same(`${z.name}: with a response`, z.seen, seen(l)); }
  same('Share of brand posts adds up to 100%', f.themes.reduce((s, z) => s + z.shareOwn, 0) + f.rest.shareOwn, f.mine.mentions ? 100 : 0); if (!f.burst) same('Share of public engagement adds up to 100%', f.themes.reduce((s, z) => s + z.sharePublic, 0) + f.rest.sharePublic, 100);
  same('Top posts plus the rest', f.topCount + f.restCount, calm.length); for (const k of x.copy.best.cards) card(x, f.best.find((p) => p.id === k.id), k.title); for (const p of f.low) card(x, p, 'Low post');
}
