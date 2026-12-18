// After a post is collected: read its engagement figures again, gather its comments, and follow it for three days.
//
// Engagement. The sync stores a post's figures as they were when DXT360 first listed it, often minutes after it was
// published. DXT360 goes on updating them (about a day for X and YouTube, longer for Instagram and TikTok), so the
// post is read again from DXT360 at its own place in the list. DXT360 stops after a while (measured 17 Dec 2026: half
// the Facebook posts within 15 minutes of being collected, half the X posts within 1.5 hours; YouTube often never), so
// where a platform can be read live (comments.mjs) its own figures are used. `asOf` is when the figures were true.
// Comments. Replies, quotes and comments DXT360 collected as posts of their own, plus a live lookup on the platform
// where one is set up (comments.mjs), within a spend cap.
// Follow. One update at once, then one a day for three days, for social posts. Days missed while the app was off are
// not made up: one update is done when it is back, and the next keeps to the original time of day.
import { normalizeItem } from './normalize.mjs';
import { estimate } from './comments.mjs';
import { fmtCredits } from '../../public/credits.mjs';

export const SOCIAL = [1, 2, 6, 7, 11, 12];
const FOLLOW_DAYS = 3;
const MAX_FOLLOWS = 300;
const DAY = 864e5, RETRY = 30 * 60_000, MAX_PAGES = 4;
const tsOf = (m) => (m.publishedAt ? Math.floor(Date.parse(m.publishedAt) / 1000) : 0);

export function createEngage({ store, dxt, lookup, lemon8, config, log, visible, syncNow = async () => {}, isFull = () => false, now = () => Date.now(), tickMs = 60_000 }) {
  let timer = null, ticking = null, stopped = false;
  const background = new Set();
  const spent = () => Number(store.kvGet('commentSpentUsd')) || 0;
  const cap = () => { const v = store.kvGet('commentCapUsd'); return v === null ? config.commentBudgetUsd : Number(v); };

  // When DXT360 last updated the figures held for this post (milliseconds), from the kept API item.
  const asOf = (id) => { const t = Number(store.rawOf(id)?.updated_ts_l) * 1000 || 0; return Math.max(t, store.liveOf(id)?.at || 0) || null; };
  const affordable = (cost) => !(cost > 0) || spent() + cost <= cap();
  const spend = (usd) => { if (usd > 0) store.kvSet('commentSpentUsd', String(spent() + usd)); };

  // The platform's own figures, where it can be asked and the cap allows. Failing is not an error: DXT360's still count.
  async function readLive(list) {
    const got = new Set(), queue = list.filter((m) => lookup.support(m).ready && lookup.stats);
    const work = async () => {
      for (let m = queue.shift(); m; m = queue.shift()) {
        const cost = lookup.statCost(m);
        if (!affordable(cost)) continue;
        spend(cost); // set aside first, so several at once cannot pass the cap together
        try { const s = await lookup.stats(m); if (s) { store.putLive(m.id, s); got.add(m.id); } }
        catch (e) { log?.warn?.('live figures failed:', e.message); }
      }
    };
    await Promise.all(Array.from({ length: 4 }, work));
    return got;
  }

  // ---- engagement
  function save(before, after, raw) {
    // The figures held so far are the first entry of the history.
    if (!store.statsOf(before.id).length) { const t = asOf(before.id); store.addStats(before.id, before.metrics, t, Math.min(now() - 1, t ?? tsOf(before) * 1000)); }
    store.upsertMention(after, raw);
    const t = raw?.__src ? now() : asOf(after.id), mention = store.getMention(after.id); // live figures are in by now
    store.addStats(after.id, mention.metrics, t);
    const changed = JSON.stringify(before.metrics) !== JSON.stringify(mention.metrics);
    return { id: after.id, status: changed ? 'updated' : 'same', asOf: t, before: before.metrics, mention };
  }
  // Posts close together in time are served by the same page, so a selection costs far fewer requests than posts.
  async function fromDxt(list) {
    const out = new Map(), pending = new Map(list.filter((m) => tsOf(m)).sort((a, b) => tsOf(b) - tsOf(a)).map((m) => [m.id, m]));
    for (const m of list) if (!tsOf(m)) out.set(m.id, { id: m.id, status: 'gone' });
    while (pending.size) {
      const target = pending.values().next().value, want = tsOf(target);
      const campaignIds = [...new Set([...pending.values()].flatMap((m) => m.campaignIds || []))];
      try {
        let page = await dxt.seek({ campaignIds, ts: want });
        for (let n = 1; ; n++) {
          let oldest = Infinity;
          for (const raw of page.items) {
            const ts = Number(raw.published_ts_l); if (ts > 0) oldest = Math.min(oldest, ts);
            const m = normalizeItem(raw), had = m && pending.get(m.id);
            if (had) { out.set(m.id, save(had, m, raw)); pending.delete(m.id); }
          }
          // Many posts can share one second: look further only while the page still ends within it.
          if (!pending.has(target.id) || !page.items.length || oldest < want || !page.next || n >= MAX_PAGES) break;
          page = await dxt.latestPage({ campaignIds, limit: 100, cursor: page.next });
        }
        if (pending.delete(target.id)) out.set(target.id, { id: target.id, status: 'gone' });
      } catch (e) {
        log?.warn?.('engagement update failed:', e.message);
        pending.delete(target.id); out.set(target.id, { id: target.id, status: 'error', error: e.message });
        // The service itself is failing: asking again for every other post would only repeat it.
        for (const id of pending.keys()) out.set(id, { id, status: 'error', error: e.message });
        pending.clear();
      }
    }
    return out;
  }
  async function refresh(ids) {
    const all = visible(ids.map((id) => store.getMention(id)).filter(Boolean)), list = all.filter((m) => SOCIAL.includes(m.channelId)), other = new Set(all.filter((m) => !SOCIAL.includes(m.channelId)).map((m) => m.id));
    const live = await readLive(list);
    // Posts uploaded by hand are not in DXT360: only the platform's own figures can update them.
    const out = await fromDxt(list.filter((m) => m.channelId !== 12 && !m.uploaded));
    // DXT360 could not be read, but the platform could: its figures go in on their own.
    for (const m of list) if (live.has(m.id) && (m.uploaded || ['gone', 'error'].includes(out.get(m.id)?.status))) out.set(m.id, save(m, m, store.rawOf(m.id)));
    for (const m of list) if (m.uploaded && m.channelId !== 12 && !out.has(m.id)) out.set(m.id, { id: m.id, status: 'same', mention: m });
    for (const id of live) if (out.has(id)) out.get(id).live = true;
    // Lemon8 posts are not from DXT360: their own page is read again, at that reader's pace.
    for (const m of list.filter((x) => x.channelId === 12)) {
      try {
        const fresh = await lemon8?.reread(m);
        out.set(m.id, fresh ? save(m, fresh, { __src: 'lemon8', id: m.id }) : { id: m.id, status: 'gone' });
      } catch (e) { out.set(m.id, { id: m.id, status: 'error', error: e.message }); }
    }
    // News and other publishers have no likes or comments to read again.
    return ids.map((id) => out.get(id) || { id, status: other.has(id) ? 'not-social' : 'gone' });
  }

  // ---- comments
  function collected(m) {
    return visible(store.childrenOf(m.id).map((l) => { const c = store.getMention(l.id); return c && { ...c, kind: l.kind }; }).filter(Boolean))
      .map((c) => ({ id: c.id, source: 'dxt', kind: c.kind, author: c.author, handle: c.handle, text: c.text, likes: c.metrics.likes, replies: c.metrics.comments, publishedAt: c.publishedAt, sentiment: c.sentiment, url: c.url }));
  }
  function comments(m) {
    const own = collected(m), key = (c) => `${String(c.author || '').toLowerCase()}|${c.text.replace(/\s+/g, ' ').trim().toLowerCase()}`;
    const have = new Set(own.map(key));
    const live = store.commentsOf(m.id).map((c) => ({ ...c, source: 'live', kind: 'comment', publishedAt: c.publishedAt ? new Date(c.publishedAt).toISOString() : null })).filter((c) => !have.has(key(c)));
    const items = [...own, ...live].sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
    return { reported: m.metrics.comments, total: items.length, collected: own.length, live: live.length, items, run: store.commentRun(m.id), lookup: lookup.support(m) };
  }
  // Platform comments of a post that count towards the data quota: not those DXT360 collected too, which count as posts.
  const extraComments = (m) => comments(m).live;
  // Read the comments again. Returns how many are held now, how many are new, and why a live lookup was not made.
  async function retrieve(id) {
    const m = visible([store.getMention(id)].filter(Boolean))[0];
    if (!m) return { id, status: 'gone', total: 0, added: 0, note: null };
    if (!SOCIAL.includes(m.channelId)) return { id, status: 'not-social', total: 0, added: 0, note: null };
    const before = store.commentRun(id), s = lookup.support(m);
    let note = null, reason = null, error = null;
    if (!s.ready) reason = s.supported ? 'no-key' : 'no-source';
    else if (isFull()) { reason = 'quota'; error = 'Your data quota is full, so no new comments were read. Mark posts as noise or remove a campaign to free space.'; }
    else if (!affordable(estimate(m.channelId))) { reason = 'cap'; error = `The limit for live lookups (${fmtCredits(cap())}) is reached.`; }
    else {
      try {
        const r = await lookup.fetch(m);
        spend(r.costUsd); // the cost is counted before anything else can fail
        store.putComments(id, r.list); note = r.note;
      } catch (e) { error = e.message; reason = 'error'; log?.warn?.('comment lookup failed:', e.message); }
    }
    const total = comments(m).total, added = Math.max(0, total - (before?.found || 0)); // new since the last time they were read
    store.putCommentRun(id, { found: total, added, error });
    return { id, status: error ? 'error' : 'ok', total, added, reported: m.metrics.comments, reason, error, note };
  }
  // What a lookup over these posts would cost at most, before it is started.
  function plan(ids) {
    const list = visible(ids.map((id) => store.getMention(id)).filter(Boolean));
    const ready = list.filter((m) => lookup.support(m).ready);
    const missing = [...new Set(list.filter((m) => { const s = lookup.support(m); return s.supported && !s.ready; }).map((m) => lookup.support(m).platform))];
    return { posts: list.length, social: list.filter((m) => SOCIAL.includes(m.channelId)).length, live: ready.length, missing,
      maxCostUsd: ready.reduce((n, m) => n + estimate(m.channelId), 0), statsCostUsd: ready.reduce((n, m) => n + (lookup.statCost?.(m) || 0), 0), spentUsd: spent(), capUsd: cap() };
  }

  // ---- follow
  const publicFollow = (f) => {
    if (!f) return null;
    const iso = (t) => (t ? new Date(t).toISOString() : null);
    return { status: f.status, startedAt: iso(f.startedAt), until: iso(f.startedAt + FOLLOW_DAYS * DAY), nextAt: f.status === 'active' ? iso(f.nextAt) : null, day: f.slot, days: FOLLOW_DAYS, updates: f.runs, lastAt: iso(f.lastAt), error: f.error };
  };
  // One update of a batch of follows. Engagement first (all together), then comments post by post.
  async function update(list, { wait = true } = {}) {
    const res = new Map((await refresh(list.map((f) => f.id))).map((r) => [r.id, r]));
    const steps = async () => {
      for (const f of list) {
        if (stopped) return;
        if (store.follows().get(f.id)?.startedAt !== f.startedAt) continue; // unfollowed (or started again) meanwhile
        await retrieve(f.id).catch((e) => log?.warn?.('follow: comments failed:', e.message));
      }
    };
    for (const f of list) {
      const r = res.get(f.id), t = now(), cur = store.follows().get(f.id);
      if (cur?.startedAt !== f.startedAt) continue;
      if (r.status === 'error') {
        const over = t > f.startedAt + (FOLLOW_DAYS + 1) * DAY;
        store.putFollow({ ...cur, status: over ? 'done' : 'active', nextAt: over ? null : t + RETRY, error: r.error });
        continue;
      }
      const slot = Math.min(FOLLOW_DAYS, Math.max(0, Math.floor((t - f.startedAt) / DAY)));
      const hidden = r.status === 'gone' && !visible([store.getMention(f.id)].filter(Boolean)).length;
      const done = slot >= FOLLOW_DAYS || hidden;
      store.putFollow({ ...cur, slot, runs: cur.runs + (hidden ? 0 : 1), lastAt: hidden ? cur.lastAt : t, status: hidden ? 'stopped' : done ? 'done' : 'active', nextAt: done ? null : f.startedAt + (slot + 1) * DAY,
        error: hidden ? 'The post was marked as noise or its account was excluded.' : r.status === 'gone' ? 'DXT360 no longer lists this post, so its figures stay as they were.' : null });
    }
    if (wait) await steps();
    else { const p = steps().catch((e) => log?.warn?.('follow: comments failed:', e.message)).finally(() => background.delete(p)); background.add(p); }
    return res;
  }
  async function follow(ids) {
    const list = visible(ids.map((id) => store.getMention(id)).filter(Boolean)), social = list.filter((m) => SOCIAL.includes(m.channelId));
    const active = [...store.follows().values()].filter((f) => f.status === 'active').length;
    const fresh = social.filter((m) => store.follows().get(m.id)?.status !== 'active');
    const take = fresh.slice(0, Math.max(0, MAX_FOLLOWS - active));
    const started = now();
    // Not due again by the timer while its first update is being made here.
    for (const m of take) store.putFollow({ id: m.id, startedAt: started, slot: 0, nextAt: started + RETRY, status: 'active', runs: 0, lastAt: null, error: null });
    const res = take.length ? await update(take.map((m) => store.follows().get(m.id)), { wait: false }) : new Map();
    return { followed: take.map((m) => m.id), already: social.length - fresh.length, notSocial: list.length - social.length, full: fresh.length - take.length, results: [...res.values()] };
  }
  function unfollow(ids) {
    let n = 0;
    for (const id of ids) { const f = store.follows().get(id); if (f?.status === 'active') { store.putFollow({ ...f, status: 'stopped', nextAt: null, error: null }); n++; } }
    return n;
  }
  function tick() {
    if (ticking || stopped) return ticking || Promise.resolve();
    const due = [...store.follows().values()].filter((f) => f.status === 'active' && f.nextAt !== null && f.nextAt <= now());
    if (!due.length) return Promise.resolve();
    ticking = (async () => {
      // Replies DXT360 collected since the app was last looked at arrive with the sync.
      await syncNow().catch(() => {});
      for (let i = 0; i < due.length && !stopped; i += 25) await update(due.slice(i, i + 25));
    })().catch((e) => log?.warn?.('follow run failed:', e.message)).finally(() => { ticking = null; });
    return ticking;
  }
  // The index of replies over posts stored before it existed: small steps in the background, once.
  function indexLinks() {
    if (stopped) return;
    try { if (store.indexLinks()) setTimeout(indexLinks, 20).unref?.(); } catch (e) { log?.warn?.('reply index failed:', e.message); }
  }

  return {
    refresh, retrieve, plan, follow, unfollow, tick,
    done: async () => { await ticking; await Promise.all([...background]); },
    followOf: (id) => publicFollow(store.follows().get(id)),
    // Everything the detail panel shows about a post since it was collected.
    activity(m) {
      const stats = store.statsOf(m.id);
      return { asOf: m.channelId === 12 ? stats.at(-1)?.asOf ?? null : asOf(m.id), checkedAt: stats.length > 1 ? stats.at(-1).at : null, stats, live: (store.liveOf(m.id)?.at || 0) > (Number(store.rawOf(m.id)?.updated_ts_l) * 1000 || 0), follow: publicFollow(store.follows().get(m.id)), social: SOCIAL.includes(m.channelId), comments: comments(m) };
    },
    status() {
      const all = [...store.follows().values()];
      return { platforms: lookup.platforms(), spentUsd: spent(), capUsd: cap(), days: FOLLOW_DAYS, maxFollows: MAX_FOLLOWS,
        follows: all.sort((a, b) => b.startedAt - a.startedAt).map((f) => { const m = store.getMention(f.id); return { id: f.id, author: m?.author || 'Unknown', channel: m?.channel || '', title: (m?.title || m?.text || '').slice(0, 140), url: m?.url || null, ...publicFollow(f) }; }) };
    },
    extraComments,
    setCap(v) { store.kvSet('commentCapUsd', String(v)); },
    restartSpend() { store.kvSet('commentSpentUsd', '0'); },
    schedule() { indexLinks(); timer = setInterval(tick, tickMs); timer.unref?.(); setTimeout(tick, 5000).unref?.(); },
    stop() { stopped = true; clearInterval(timer); },
  };
}
