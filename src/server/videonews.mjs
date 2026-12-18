// Video news: a list of news programmes (YouTube channels) whose videos are summarised.
//
// The list is chosen in Setup from the channels seen in the data. A video is summarised when someone asks
// (counted against the AI allowance), or automatically as it arrives when that is switched on. Automatic
// summaries are a background cost, so they have their own running total and spend cap, like AI tagging.
import { createUsage } from './usage.mjs';
import { rangeStart } from './analytics.mjs';
import { videoRef } from './video.mjs';

const YOUTUBE = 7, MAX_PROGRAMMES = 60, PARALLEL = 2;
const norm = (s) => String(s || '').trim().toLowerCase();

export function createVideoNews({ store, video, ai, config, log, visible = (x) => x, campaigns = async () => [], langName = () => 'English', now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), usage = createUsage({ store, ai, config, log }) }) {
  let running = null, lastError = null, lastErrorAt = 0;
  const num = (k, d) => { const raw = store.kvGet(k), n = Number(raw); return raw !== null && Number.isFinite(n) ? n : d; };
  const programmes = () => { try { const a = JSON.parse(store.kvGet('newsProgrammes') || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []; } catch { return []; } };
  const settings = () => ({
    enabled: store.kvGet('videoAuto') === null ? config.videoAuto : store.kvGet('videoAuto') === '1',
    lang: store.kvGet('videoAutoLang') || 'EN',
  });
  const spent = () => num('videoSpentUsd', 0);
  // Automatic summaries are charged to the AI credits and stop when they are used up.
  const full = () => usage.remaining() <= 0;

  // Videos from the listed programmes among these mentions, one per video (a video matching several posts once).
  function videosOf(items) {
    const set = new Set(programmes().map(norm));
    if (!set.size) return [];
    const seen = new Set(), out = [];
    for (const m of items) {
      if (m.channelId !== YOUTUBE || !set.has(norm(m.author))) continue;
      const ref = videoRef(m);
      if (!ref?.supported || seen.has(ref.key)) continue;
      seen.add(ref.key); out.push({ m, ref });
    }
    return out;
  }
  function todo() {
    const s = settings();
    const list = videosOf(visible(store.mentionsSince(rangeStart('today', config.tz))));
    const state = store.videoState(list.map((x) => x.ref.key), s.lang);
    // Waiting: no transcript yet, or speech without a summary in the automatic language. Unreadable ones are left.
    return { s, list, pending: list.filter((x) => { const st = state.get(x.ref.key); return !st || (!st.error && st.speech && !st.summary); }) };
  }

  async function run() {
    const busy = new Set(), state = { stop: false };
    const worker = async () => {
      for (;;) {
        const { s, pending } = todo();
        if (state.stop || !s.enabled || !ai.configured() || full()) return;
        const next = pending.find((x) => !busy.has(x.ref.key));
        if (!next) return;
        busy.add(next.ref.key);
        try {
          await video.analyze(next.m, { lang: s.lang, langName: langName(s.lang), campaigns: await campaigns(), onCost: ({ step, model, usage: u, costUsd }) => { usage.record({ action: 'video-auto', label: `Automatic video ${step === 'speech' ? 'transcript' : 'summary'}`, model, usage: { prompt_tokens: Number(u?.prompt_tokens) || 0, completion_tokens: Number(u?.completion_tokens) || 0, cost: Number(costUsd) || 0 } }); store.kvSet('videoSpentUsd', String(spent() + costUsd)); store.kvSet('videoCalls', String(num('videoCalls', 0) + 1)); } });
        } catch (e) {
          // A video that cannot be read is remembered and skipped; anything else (an outage, no credit) stops the run.
          if (e.status === 422 || e.status === 502) video.markUnreadable(next.m, e.message);
          else { state.stop = true; throw e; }
        } finally { busy.delete(next.ref.key); }
        await sleep(200);
      }
    };
    const bad = (await Promise.allSettled(Array.from({ length: PARALLEL }, worker))).find((d) => d.status === 'rejected');
    if (bad) throw bad.reason;
  }
  function kick() {
    if (running) return running;
    if (!settings().enabled || (lastError && now() - lastErrorAt < 60_000)) return null;
    running = run().then(() => { lastError = null; }).catch((e) => { lastError = e.message || 'video summaries failed'; lastErrorAt = now(); log?.warn?.('video news stopped:', lastError); }).finally(() => { running = null; });
    return running;
  }

  return {
    kick, videosOf, programmes,
    done: () => running || Promise.resolve(),
    setProgrammes(names) {
      const seen = new Set(), out = [];
      for (const n of Array.isArray(names) ? names : []) { const s = String(n ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120); if (s && !seen.has(norm(s))) { seen.add(norm(s)); out.push(s); } if (out.length >= MAX_PROGRAMMES) break; }
      store.kvSet('newsProgrammes', JSON.stringify(out));
      kick();
      return out;
    },
    // YouTube channels seen in these mentions, most videos first, for picking programmes.
    suggestions(items, limit = 40) {
      const by = new Map(), set = new Set(programmes().map(norm));
      for (const m of items) { if (m.channelId !== YOUTUBE || !m.author || !videoRef(m)?.supported) continue; const k = norm(m.author); const x = by.get(k) || { name: m.author, videos: 0, followers: 0 }; x.videos++; x.followers = Math.max(x.followers, m.metrics?.followers || 0); by.set(k, x); }
      return [...by.values()].map((x) => ({ ...x, listed: set.has(norm(x.name)) })).sort((a, b) => b.videos - a.videos || (a.name < b.name ? -1 : 1)).slice(0, limit);
    },
    status() {
      const { s, list, pending } = todo();
      return { enabled: s.enabled, lang: s.lang, spentUsd: Math.round(spent() * 1e6) / 1e6, creditsLeftUsd: usage.remaining(), capReached: full(), running: Boolean(running), error: lastError, calls: num('videoCalls', 0), today: { videos: list.length, pending: pending.length } };
    },
    set({ enabled, lang }) {
      if (typeof enabled === 'boolean') store.kvSet('videoAuto', enabled ? '1' : '0');
      if (typeof lang === 'string' && /^[A-Z]{2}$/.test(lang)) store.kvSet('videoAutoLang', lang);
      lastError = null;
      kick();
    },
  };
}
