// Reading the posts of a report. Two readings exist: the brand's own posts under its themes and issues, and the posts
// of every brand compared under topics of the category. A reading is most of what a report costs, so it is kept for
// the period and shared: the second report of a week reads nothing again, and shows the same figures as the first.
import crypto from 'node:crypto';
import { HttpError } from '../http.mjs';
import { planFrom, postText, termMatcher } from './facts.mjs';
import { planMessages, readMessages, noiseMessages, confirmMessages, topicMessages, topicReadMessages, parseJson } from './copy.mjs';

const READ_BATCH = 40, READ_AT_ONCE = 8, READ_MAX = 25000;
const eng = (a, b) => b.metrics.engagement - a.metrics.engagement;
const COST = ['prompt_tokens', 'completion_tokens', 'cost'];
const merged = (u, x) => { for (const k of COST) u[k] += Number(x?.[k]) || 0; return u; };
// A few posts the AI keeps skipping do no harm; more than one in fifty means the reading did not work.
const tooMany = (unread, all) => unread > Math.max(5, all * 0.02) || (all > 0 && unread === all);
const pool = async (jobs) => { const queue = jobs.slice(); await Promise.all(Array.from({ length: READ_AT_ONCE }, async () => { while (queue.length) await queue.shift()(); })); };

export function createReader({ ai, config, store, log }) {
  // Every post of both periods is read once and filed under a theme and an issue, so the two periods compare like
  // with like. Reposts of the same text are read once. A story that fills the volume must be both read as that story
  // and carry one of its search terms. When a batch cannot be read, or there are too many posts, the terms decide.
  async function readPosts(plan, brand, posts, inPeriod, known = null, begun = null) {
    const hit = new Map(posts.map((m) => { const t = postText(m); return [m.id, plan.themes.findIndex((x) => x.match(t))]; }));
    const cur = posts.filter(inPeriod), flood = new Set(plan.themes.map((_, i) => i).filter((i) => cur.filter((m) => hit.get(m.id) === i).length >= cur.length * 0.2));
    const same = new Map();
    for (const m of posts) { if (known?.theme.has(m.id)) continue; const k = postText(m).replace(/https?:\S+|[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 400) || m.id; if (!same.has(k)) same.set(k, []); same.get(k).push(m); }
    const groups = [...same.values()]; if (groups.length > READ_MAX) return null;
    const theme = new Map(known?.theme), issue = new Map(known?.issue), usage = { prompt_tokens: 0, completion_tokens: 0, cost: 0 }; let model = config.fastModel, unread = 0;
    const add = (r) => { model = r.model; merged(usage, r.usage); };
    // A reading that stopped half way (no credit, no connection) goes on where it stopped: what was read is paid for.
    for (const g of groups) if (begun?.theme.has(g[0].id)) for (const m of g) { theme.set(m.id, begun.theme.get(g[0].id)); issue.set(m.id, begun.issue.get(g[0].id) ?? -1); }
    const todo = groups.filter((g) => !theme.has(g[0].id)), batches = []; for (let i = 0; i < todo.length; i += READ_BATCH) batches.push(todo.slice(i, i + READ_BATCH));
    const one = async (batch) => {
      let left = batch;
      for (let go = 0; go < 3 && left.length; go++) {
        try {
          const r = await ai.complete({ model: config.fastModel, quick: true, maxTokens: 30 * left.length + 400, messages: readMessages(plan, brand, left.map((g) => g[0])) });
          add(r);
          const got = new Map((parseJson(r.text)?.results || []).map((x) => [Number(x?.i), x]));
          const ok = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
          left = left.filter((g, i) => { const x = got.get(i); if (!x || !ok(x.t, plan.themes.length) || !ok(x.k, plan.issues.length)) return true; for (const m of g) { theme.set(m.id, flood.has(x.t - 1) && !plan.themes[x.t - 1].match(postText(m)) ? -1 : x.t - 1); issue.set(m.id, x.k - 1); } return false; });
        } catch (e) { log.warn?.(`[report] reading posts: ${e.message}`); if (e.status && e.status < 500 && e.status !== 429) break; }
      }
      unread += left.length;
    };
    await pool(batches.map((b) => () => one(b)));
    const first = { theme: [...theme], issue: [...issue] };
    // The few that could not be read go where their search terms put them, now and in later reports.
    for (const g of groups) for (const m of g) if (!theme.has(m.id)) theme.set(m.id, hit.get(m.id));
    // The second reading, one subject at a time: every issue, every theme small enough for strays to matter, posts of
    // the big story that carry only one of its terms, and posts left out although they carry a subject's term.
    const CONFIRM_BATCH = 20, SMALL = 250, jobs = []; let missed = 0;
    const confirm = (map, i, subject, list, said) => {
      for (let a = 0; a < list.length; a += CONFIRM_BATCH) { const batch = list.slice(a, a + CONFIRM_BATCH); jobs.push(async () => {
        for (let go = 0; go < 2; go++) {
          try {
            const r = await ai.complete({ model: config.fastModel, quick: said === 'y', maxTokens: said === 'y' ? 900 : 6000, messages: confirmMessages(subject, brand, batch.map((g) => g[0])) }); add(r);
            const got = parseJson(r.text)?.results; if (!Array.isArray(got)) continue;
            for (const x of got) if (x?.a === said && batch[x.i]) for (const m of batch[x.i]) map.set(m.id, said === 'y' ? i : -1);
            return;
          } catch (e) { log.warn?.(`[report] second reading of "${subject.name}": ${e.message}`); }
        }
        missed++;
      }); }
    };
    const filed = (map, i) => groups.filter((g) => map.get(g[0].id) === i), text = (g) => postText(g[0]);
    plan.issues.forEach((x, i) => { confirm(issue, i, x, filed(issue, i), 'n'); confirm(issue, i, x, filed(issue, -1).filter((g) => x.match(text(g))), 'y'); });
    const left = filed(theme, -1);
    plan.themes.forEach((x, i) => {
      const l = filed(theme, i);
      if (flood.has(i)) { const each = x.terms.map((t) => termMatcher([t])); confirm(theme, i, x, l.filter((g) => each.filter((f) => f(text(g))).length < 2), 'n'); }
      else if (posts.filter((m) => inPeriod(m) && theme.get(m.id) === i).length <= SMALL) confirm(theme, i, x, l, 'n');
      confirm(theme, i, x, left.filter((g) => hit.get(g[0].id) === i), 'y');
    });
    await pool(jobs);
    if (unread) log.warn?.(`[report] ${unread} of ${groups.length} texts could not be read; search terms used for them`);
    // The report says every post was read, so a reading that mostly failed must not pass for one.
    return { theme, issue, model, usage, first, failed: tooMany(unread, groups.length) || missed > Math.max(1, jobs.length * 0.05) };
  }

  async function nameClash({ plan, others, period: P, read, record }) {
    // Competitors' most engaged posts, and any the plan points at, are checked for a shared name (Wuling is also a
    // place in a game), so their engagement is not taken at face value.
    const CHECK_TOP = 150;
    return (await Promise.all(others.map(async (r) => {
      const hint = plan.noise.find((n) => n.brand === r.name), now = r.posts.filter((m) => m.ts >= P.start).sort(eng);
      const found = [...new Set([...now.slice(0, CHECK_TOP), ...(hint ? now.filter((m) => hint.match(postText(m))).slice(0, 300) : [])])], ids = new Set();
      // Twice: what the first quick look calls unrelated is looked at again before it counts as unrelated.
      const look = async (list, quick) => {
        const out = [];
        for (let i = 0; i < list.length; i += 40) {
          const batch = list.slice(i, i + 40);
          try {
            const r2 = await ai.complete({ model: config.fastModel, quick, maxTokens: quick ? 30 * batch.length + 300 : 6000, messages: noiseMessages(r.name, hint?.about || '', batch) });
            if (read) merged(read.usage, r2.usage); else await record('reading posts', r2);
            for (const x of parseJson(r2.text)?.results || []) if (x?.a === 'x' && batch[x.i]) out.push(batch[x.i]);
          } catch (e) { log.warn?.(`[report] checking ${r.name}: ${e.message}`); }
        }
        return out;
      };
      for (const m of await look(await look(found, true), false)) ids.add(m.id);
      const lost = found.filter((m) => ids.has(m.id)).reduce((n, m) => n + m.metrics.engagement, 0), total = now.reduce((n, m) => n + m.metrics.engagement, 0);
      // A handful of strays changes nothing and is not worth a note.
      return lost >= total * 0.02 && ids.size ? { brand: r.name, about: hint?.about || '', terms: hint?.terms || [], match: () => false, ids } : null;
    }))).filter(Boolean);
  }
  const load = (slot, key) => { try { const d = JSON.parse(store.kvGet(slot) || 'null'); return d?.key === key ? d : null; } catch { return null; } };
  // The last few readings are kept side by side, so a 30-day report made in between does not make the next 7-day
  // report read the week again and file a few posts differently. The plain slot is where one reading used to be kept.
  const KEEP = 4, slotOf = (slot, key) => `${slot}:${crypto.createHash('sha256').update(key).digest('hex').slice(0, 12)}`;
  const recall = (slot, key) => load(slotOf(slot, key), key) || load(slot, key);
  const keep = (slot, key, data) => {
    const at = slotOf(slot, key); let held = []; try { held = JSON.parse(store.kvGet(`${slot}Kept`) || '[]'); } catch { /* start a new list */ }
    held = [at, ...held.filter((x) => x !== at)]; for (const x of held.splice(KEEP)) store.kvSet(x, null);
    store.kvSet(at, JSON.stringify({ key, at: Date.now(), ...data })); store.kvSet(`${slot}Kept`, JSON.stringify(held));
    if (load(slot, key)) store.kvSet(slot, null);
  };
  const FAILED = 'The AI could not read all the posts, so nothing was saved. Check that the AI account has credit, then try again.';

  // The brand's own posts: themes, issues, and competitors' posts that only share a name.
  async function brandReading({ brand, posts, others, period: P, key, label, ask, record }) {
    const cur = posts.filter((m) => m.ts >= P.start), prev = posts.filter((m) => m.ts < P.start), inPeriod = (m) => m.ts >= P.start;
    const kept = recall('deckReading', key);
    const begun = kept ? null : load('deckBegun', key);
    const json = kept ? kept.plan : begun ? begun.plan : (await ask(planMessages({ brand, rivals: others.map((r) => r.name), posts: cur, prev, period: label, rivalTop: others.map((r) => ({ name: r.name, list: r.posts.filter(inPeriod).sort(eng).slice(0, 8) })) }), 14000, 'themes')).json;
    const plan = planFrom(json, { rivalNames: others.map((r) => r.name) });
    if (!plan.themes.length) throw new HttpError(502, 'The AI did not return usable themes; try again');
    const known = kept ? { theme: new Map(kept.theme), issue: new Map(kept.issue) } : null;
    // Posts that came in after the reading was made are read now; the rest keep their place.
    const fresh = known ? posts.filter((m) => !known.theme.has(m.id)).length : posts.length;
    if (fresh) {
      plan.read = await readPosts(plan, brand, posts, inPeriod, known, begun && { theme: new Map(begun.theme), issue: new Map(begun.issue) });
      if (!kept && plan.read?.failed) { store.kvSet('deckBegun', JSON.stringify({ key, plan: json, ...plan.read.first })); await record('reading posts', plan.read); throw new HttpError(502, FAILED); }
      if (kept) { if (plan.read) await record('reading posts', plan.read); } else { plan.noise = await nameClash({ plan, others, period: P, read: plan.read, record }); if (plan.read) await record('reading posts', plan.read); }
      if (plan.read?.failed) throw new HttpError(502, FAILED);
    } else plan.read = known;
    if (kept) plan.noise = kept.noise.map((n) => ({ ...n, match: () => false, ids: new Set(n.ids) }));
    if (begun) store.kvSet('deckBegun', '');
    if (fresh) keep('deckReading', key, { plan: json, theme: plan.read ? [...plan.read.theme] : [], issue: plan.read ? [...plan.read.issue] : [], noise: plan.noise.map((n) => ({ brand: n.brand, about: n.about, terms: n.terms, ids: [...n.ids] })) });
    return plan;
  }

  // Every brand's posts under topics of the category. topic: post id → number, -1 for none, -2 when the post only
  // shares a brand's name; that is asked twice.
  async function categoryReading({ brands, period: P, key, label, ask, record }) {
    const by = new Map(), brandOf = new Map(); for (const b of brands) for (const m of b.posts) { by.set(m.id, m); if (!brandOf.has(m.id)) brandOf.set(m.id, b.name); }
    const posts = [...by.values()], kept = recall('deckTopics', key);
    const json = kept ? kept.plan : (await ask(topicMessages({ brands: brands.map((b) => ({ name: b.name, posts: b.posts })), start: P.start, period: label }), 12000, 'topics')).json;
    const topics = planFrom({ themes: json?.topics }).themes.slice(0, 9);
    if (topics.length < 3) throw new HttpError(502, 'The AI did not return usable topics; try again');
    const topic = new Map(kept?.topic), usage = { prompt_tokens: 0, completion_tokens: 0, cost: 0 }; let model = config.fastModel;
    const same = new Map();
    for (const m of posts) { if (topic.has(m.id)) continue; const k = postText(m).replace(/https?:\S+|[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 400) || m.id; if (!same.has(k)) same.set(k, []); same.get(k).push(m); }
    const groups = [...same.values()].slice(0, READ_MAX), clash = []; let unread = 0;
    const one = async (batch) => {
      let left = batch;
      for (let go = 0; go < 3 && left.length; go++) {
        try {
          const r = await ai.complete({ model: config.fastModel, quick: true, maxTokens: 20 * left.length + 400, messages: topicReadMessages(topics, brands.map((b) => b.name), left.map((g) => g[0])) }); model = r.model; merged(usage, r.usage);
          const got = new Map((parseJson(r.text)?.results || []).map((x) => [Number(x?.i), x?.t]));
          left = left.filter((g, i) => { const t = got.get(i); if (t === 'x') { clash.push(g); for (const m of g) topic.set(m.id, -1); return false; } if (!Number.isInteger(t) || t < 0 || t > topics.length) return true; for (const m of g) topic.set(m.id, t - 1); return false; });
        } catch (e) { log.warn?.(`[report] reading topics: ${e.message}`); if (e.status && e.status < 500 && e.status !== 429) break; }
      }
      unread += left.length;
    };
    const jobs = []; for (let i = 0; i < groups.length; i += READ_BATCH) jobs.push(() => one(groups.slice(i, i + READ_BATCH)));
    await pool(jobs);
    const again = []; for (const b of brands) { const l = clash.filter((g) => brandOf.get(g[0].id) === b.name); for (let i = 0; i < l.length; i += READ_BATCH) again.push(async () => { const batch = l.slice(i, i + READ_BATCH); try { const r = await ai.complete({ model: config.fastModel, quick: false, maxTokens: 6000, messages: noiseMessages(b.name, '', batch.map((g) => g[0])) }); merged(usage, r.usage); for (const x of parseJson(r.text)?.results || []) if (x?.a === 'x' && batch[x.i]) for (const m of batch[x.i]) topic.set(m.id, -2); } catch (e) { log.warn?.(`[report] checking names: ${e.message}`); } }); }
    await pool(again);
    if (groups.length) await record('reading posts', { model, usage });
    if (tooMany(unread, groups.length)) { for (const g of clash) for (const m of g) topic.delete(m.id); keep('deckTopics', key, { plan: json, topic: [...topic] }); throw new HttpError(502, FAILED); } // what was read is kept for the next try
    for (const g of groups) for (const m of g) if (!topic.has(m.id)) topic.set(m.id, -1); // the odd post the AI skips stays without a topic
    if (groups.length) keep('deckTopics', key, { plan: json, topic: [...topic] });
    return { topics, topic };
  }
  return { brandReading, categoryReading };
}
