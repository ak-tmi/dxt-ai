// Incremental DXT360 sync into the local store.
//
// What the live API does (probed 26 Nov 2026): /latest returns at most 100 mentions per page, newest first,
// across all requested campaigns; start_ts is ignored; each mention lists its campaigns in campaign_id_ls.
// So we keep one combined stream for all campaigns and store it locally:
//   head: page from the newest until we meet a mention we already have (usually one page)
//   back: keep paging older (via the saved cursor) until the stored data reaches the start of the requested period
// Views read from the store, so after the first load they are instant and exact.
import { normalizeItem, NORM_VERSION } from './normalize.mjs';

export function createSync({ dxt, store, log, getCampaignIds, onNew, isPaused, pageDelayMs = 250, headEveryMs = 60_000, maxHeadPages = 30, maxBackPages = 1500,
  retentionDays = 95, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let running = null, wantFrom = null, lastError = null, version = 0, runPages = 0, fillFrom = null;
  const kv = {
    get coveredFrom() { const v = store.kvGet('coveredFrom'); return v === null ? null : Number(v); },
    set coveredFrom(v) { store.kvSet('coveredFrom', v === null ? null : String(v)); },
    get tail() { return store.kvGet('tailCursor'); },
    set tail(v) { store.kvSet('tailCursor', v); },
    get lastHead() { return Number(store.kvGet('lastHead') || 0); },
    set lastHead(v) { store.kvSet('lastHead', String(v)); },
    // Set when someone cancels the loading of older mentions: nothing older is fetched until they resume.
    get stopped() { return store.kvGet('backStopped') === '1'; },
    set stopped(v) { store.kvSet('backStopped', v ? '1' : '0'); },
    get exhausted() { return store.kvGet('exhausted') === '1'; },
    set exhausted(v) { store.kvSet('exhausted', v ? '1' : '0'); },
  };
  // The mapping changed since these mentions were stored: re-map them locally from their kept raw API items
  // (seconds). Only mentions stored before raw items were kept need the period walked again from DXT360.
  if (store.kvGet('normVersion') !== NORM_VERSION) {
    const { remapped, withoutRaw } = store.remapFromRaw(normalizeItem);
    if (remapped) log?.info?.(`mention mapping v${NORM_VERSION}: re-mapped ${remapped} stored mentions locally`);
    if (withoutRaw && store.kvGet('coveredFrom') !== null) {
      log?.info?.(`mention mapping v${NORM_VERSION}: ${withoutRaw} older mentions have no raw item; re-reading the period`);
      kv.coveredFrom = null; kv.tail = null; kv.exhausted = false;
    }
    store.kvSet('normVersion', NORM_VERSION);
  }

  async function page(cursor) {
    const ids = await getCampaignIds();
    const p = await dxt.latestPage({ campaignIds: ids, limit: 100, cursor });
    runPages++;
    let known = 0, minTs = Infinity;
    const fresh = [];
    for (const raw of p.items) {
      const m = normalizeItem(raw);
      if (!m) continue;
      if (store.hasMention(m.id)) known++; else fresh.push(m);
      store.upsertMention(m, raw); // refreshes metrics on mentions we already had; keeps the raw item
      const ts = Number(raw.published_ts_l);
      if (Number.isFinite(ts) && ts > 0) minTs = Math.min(minTs, ts);
    }
    version++;
    return { next: p.next, known, minTs, count: p.items.length, fresh };
  }

  async function head() {
    // Message quota full: stop collecting until space is freed (deleting posts or removing a campaign).
    if (isPaused?.()) { kv.lastHead = now(); return; }
    const first = kv.coveredFrom === null;
    let cursor = null, pages = 0, sawKnown = false, oldest = Infinity, next = null;
    const arrived = [];
    do {
      const p = await page(cursor);
      arrived.push(...p.fresh);
      pages++; oldest = Math.min(oldest, p.minTs); next = p.next;
      if (p.known > 0) sawKnown = true;
      cursor = p.next;
      if (first || sawKnown || !cursor || pages >= maxHeadPages) break;
      await sleep(pageDelayMs);
    } while (cursor);
    if (first || (!sawKnown && pages >= maxHeadPages)) {
      // Fresh start, or a gap too big to close from the top: coverage restarts at what we just fetched.
      kv.coveredFrom = Number.isFinite(oldest) ? oldest : Math.floor(now() / 1000);
      kv.tail = next; kv.exhausted = !next;
    }
    kv.lastHead = now();
    // Tell listeners (webhooks) about mentions that have just arrived. Not on a first load or a re-read, which
    // bring in history, and never waited on: a slow receiver must not hold up the sync.
    if (!first && arrived.length && onNew) Promise.resolve().then(() => onNew(arrived)).catch((e) => log?.warn?.('new-mention listener failed:', e.message));
  }

  async function back(fromTs) {
    let pages = 0;
    let cursor = kv.tail;
    let rewalk = false;
    while (kv.coveredFrom > fromTs && !kv.exhausted && !kv.stopped && pages < maxBackPages) {
      let p;
      try {
        p = await page(rewalk ? cursor : (cursor || null));
      } catch (e) {
        if (!rewalk && cursor) { // saved cursor expired: walk down again from the newest page
          log.warn('DXT360 cursor expired, re-walking from the newest page');
          rewalk = true; cursor = null; continue;
        }
        throw e;
      }
      pages++;
      if (Number.isFinite(p.minTs)) kv.coveredFrom = Math.min(kv.coveredFrom, p.minTs);
      cursor = p.next; kv.tail = cursor;
      if (!cursor) { kv.exhausted = true; break; }
      await sleep(pageDelayMs);
    }
  }

  // Re-read from the newest page back to `sinceTs` without touching the coverage markers: fills a gap left while a
  // campaign was not being collected. History, so nothing is announced to webhooks.
  async function fill(sinceTs) {
    let cursor = null, pages = 0;
    do {
      const p = await page(cursor);
      cursor = p.next; pages++;
      if (!(p.minTs > sinceTs)) break;
      await sleep(pageDelayMs);
    } while (cursor && pages < maxBackPages);
  }

  function kick() {
    if (running) return running;
    runPages = 0;
    running = (async () => {
      // Yield once first: a run with nothing to fetch would otherwise finish before `running` is assigned, and
      // its clean-up would be overwritten, leaving the sync looking busy for good.
      await null;
      try {
        if (kv.coveredFrom === null || now() - kv.lastHead > headEveryMs) await head();
        if (wantFrom !== null && !kv.stopped && !isPaused?.()) await back(wantFrom);
        if (fillFrom !== null && !isPaused?.()) { const since = fillFrom; fillFrom = null; await fill(since); }
        store.pruneMentions(Math.floor(now() / 1000) - retentionDays * 86400);
        lastError = null;
      } catch (e) {
        lastError = e.message;
        log.warn('DXT360 sync failed:', e.message);
      } finally { running = null; }
    })();
    return running;
  }

  return {
    // How many days of posts each run keeps; older ones are removed at the end of the run.
    keepDays: retentionDays,
    // Ask for data back to `fromTs` (unix seconds). Starts a background run if needed; never blocks the request.
    ensure(fromTs) {
      const covered = kv.coveredFrom;
      // After a cancel, older mentions are not asked for again until someone resumes; new ones still arrive.
      if (kv.stopped && covered !== null) { if (now() - kv.lastHead > headEveryMs) kick(); return; }
      wantFrom = wantFrom === null ? fromTs : Math.min(wantFrom, fromTs);
      if (covered === null || covered > fromTs || now() - kv.lastHead > headEveryMs) kick();
    },
    // Stop loading older mentions. What is already stored stays; the page being fetched right now is finished.
    // The very first load (nothing stored yet) is not cancelled.
    cancel() { if (kv.coveredFrom === null) return false; kv.stopped = true; wantFrom = null; return true; },
    resume() { kv.stopped = false; },
    run: kick, // await a run (tests, setup)
    // "Sync now" (the sync button in the header): fetch the newest mentions straight away instead of waiting for the
    // next minute's check. Waits for a run already going, and then fetches once more only if that run did not just
    // check. A second click within `forceGapMs` only reports, so repeated clicks do not hammer DXT360.
    async force(forceGapMs = 15_000) {
      if (running) await running;
      if (isPaused?.()) return { added: 0, paused: true, error: null };
      if (now() - kv.lastHead < forceGapMs && !lastError) return { added: 0, recent: true, error: null };
      const before = store.mentionCount();
      kv.lastHead = 0;
      await kick();
      return { added: Math.max(0, store.mentionCount() - before), error: lastError };
    },
    // After a campaign is restored: collect what was skipped since `sinceTs` (unix seconds), in the background.
    refill(sinceTs) { fillFrom = fillFrom === null ? sinceTs : Math.min(fillFrom, sinceTs); kick(); },
    status(fromTs) {
      const covered = kv.coveredFrom;
      return {
        version,
        running: Boolean(running),
        pages: runPages,
        coveredFrom: covered === null ? null : new Date(covered * 1000).toISOString(),
        complete: covered !== null && (covered <= fromTs || kv.exhausted),
        stopped: kv.stopped && covered !== null && !(covered <= fromTs || kv.exhausted),
        syncedAt: kv.lastHead ? new Date(kv.lastHead).toISOString() : null,
        error: lastError,
        paused: Boolean(isPaused?.()),
        stored: store.mentionCount(),
      };
    },
  };
}
