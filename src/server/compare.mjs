// Comparison view: every campaign side by side on volume (voice), engagement, sentiment and channel mix, for the
// current period and for the same stretch of the previous period (e.g. the last 7 days up to now, against the
// 7 days before that up to the same time), plus per-hour or per-day series so both periods fit on one chart.
import { zonedSlot, RANGES } from './analytics.mjs';

const tsOf = (m) => (m.publishedAt ? Math.floor(Date.parse(m.publishedAt) / 1000) : 0);

function stats(list) {
  const s = { mentions: list.length, engagement: 0, positive: 0, neutral: 0, negative: 0, unscored: 0, channels: {} };
  const authors = new Set();
  for (const m of list) {
    s.engagement += m.metrics?.engagement || 0;
    s[['positive', 'neutral', 'negative'].includes(m.sentiment) ? m.sentiment : 'unscored']++;
    s.channels[m.channelId] = (s.channels[m.channelId] || 0) + 1;
    authors.add(`${m.channelId}:${m.author}`);
  }
  s.authors = authors.size;
  s.net = s.mentions ? ((s.positive - s.negative) / s.mentions) * 100 : 0;
  return s;
}

// Period bounds in unix seconds. The previous period ends at the same point as "now" one period earlier.
export function periodBounds(range, curStart, nowSec) {
  const days = RANGES[range] + 1;
  return { days, curStart, curEnd: nowSec, prevStart: curStart - days * 86400, prevEnd: nowSec - days * 86400 };
}

export function comparePeriods({ items, campaigns, range, tz, bounds }) {
  const { days, curStart, curEnd, prevStart, prevEnd } = bounds;
  const cur = [], prev = [];
  for (const m of items) { const t = tsOf(m); if (t >= curStart && t <= curEnd) cur.push(m); else if (t >= prevStart && t < prevEnd) prev.push(m); }

  const rows = campaigns.map((c) => {
    const a = stats(cur.filter((m) => m.campaignIds.includes(c.id))), b = stats(prev.filter((m) => m.campaignIds.includes(c.id)));
    return { id: c.id, name: c.name, role: c.role || null, cur: a, prev: b };
  });
  const sumCur = rows.reduce((x, r) => x + r.cur.mentions, 0), sumPrev = rows.reduce((x, r) => x + r.prev.mentions, 0);
  for (const r of rows) { r.cur.share = sumCur ? r.cur.mentions / sumCur : 0; r.prev.share = sumPrev ? r.prev.mentions / sumPrev : 0; }
  rows.sort((a, b) => (a.role === 'own' ? -1 : b.role === 'own' ? 1 : 0) || b.cur.mentions - a.cur.mentions);

  // Time series: buckets of the current period, and the previous period shifted onto the same positions.
  const hourly = range === 'today';
  const shift = days * 86400;
  const keyOf = (t) => { const p = zonedSlot(t * 1000, tz); return hourly ? p.hour : p.date; };
  const keys = [];
  if (hourly) { const last = zonedSlot(curEnd * 1000, tz).hour; for (let h = 0; h <= last; h++) keys.push(h); }
  else for (let t = curStart; t <= curEnd; t += 86400) keys.push(zonedSlot(t * 1000, tz).date);
  const idx = new Map(keys.map((k, i) => [k, i]));
  const blank = () => keys.map(() => ({ mentions: 0, engagement: 0, positive: 0, negative: 0 }));
  const add = (b, m) => { b.mentions++; b.engagement += m.metrics?.engagement || 0; if (m.sentiment === 'positive') b.positive++; else if (m.sentiment === 'negative') b.negative++; };
  // One pass per period: a post counts in the total and in every compared campaign it belongs to.
  const series = (list, offset) => {
    const total = blank(), by = new Map(rows.map((r) => [r.id, blank()]));
    for (const m of list) {
      const i = idx.get(keyOf(tsOf(m) + offset)); if (i === undefined) continue;
      add(total[i], m); for (const id of m.campaignIds) { const s = by.get(id); if (s) add(s[i], m); }
    }
    return { total, by };
  };
  const now = series(cur, 0), before = series(prev, shift);
  const trend = {
    unit: hourly ? 'hour' : 'day', keys, total: { cur: now.total, prev: before.total },
    byCampaign: rows.map((r) => ({ id: r.id, cur: now.by.get(r.id), prev: before.by.get(r.id) })),
  };
  return {
    rows, trend,
    totals: { cur: stats(cur), prev: stats(prev), sumCur, sumPrev },
    periods: { cur: { from: new Date(curStart * 1000).toISOString(), to: new Date(curEnd * 1000).toISOString() }, prev: { from: new Date(prevStart * 1000).toISOString(), to: new Date(prevEnd * 1000).toISOString() } },
  };
}
