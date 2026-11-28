// Webhooks: real-time pushes to a client's URL when something happens.
//
// Events
//   mentions.new       new mentions arrived (batched, at most 50 per delivery)
//   mention.negative   new mentions with negative sentiment (batched the same way)
//   volume.spike       this hour's volume is at least twice the average of the previous 24 hours (and 30+)
//   webhook.test       sent by the "Send test" button
//
// Each delivery is a JSON POST signed with the webhook's secret:
//   X-DXT-Signature: sha256=<hex HMAC-SHA256 of "<X-DXT-Timestamp>.<body>">
// A delivery succeeds on any 2xx answer within 5 seconds; otherwise it is retried twice (after 5 s and 30 s).
//
// Safety: only https URLs (http is allowed for localhost, for testing); the host is resolved first and refused if
// it points at a private or link-local address; redirects are not followed.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export const EVENTS = ['mentions.new', 'mention.negative', 'volume.spike'];
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const x = ip.toLowerCase();
  return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80') || x.startsWith('::ffff:') && isPrivateAddress(x.slice(7));
}

// Shape check when a webhook is saved. Returns the cleaned URL or throws an Error with a plain message.
export function checkWebhookUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw new Error('Enter a full URL, for example https://example.com/hooks/dxt360'); }
  const local = LOCAL.has(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('Use an https:// URL (http:// only works for localhost testing)');
  if (u.username || u.password) throw new Error('Leave user names and passwords out of the URL');
  if (!local && net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && isPrivateAddress(u.hostname.replace(/^\[|\]$/g, ''))) throw new Error('That address is on a private network');
  if (u.href.length > 500) throw new Error('That URL is too long');
  return u.href;
}

const brief = (m) => ({ id: m.id, publishedAt: m.publishedAt, channel: m.channel, author: m.author, title: m.title || null, text: (m.text || '').slice(0, 280), url: m.url, sentiment: m.sentiment, campaigns: m.campaignIds, engagement: m.metrics?.engagement || 0, reach: m.metrics?.reach || 0 });

export function createWebhooks({ store, log, fetchImpl = globalThis.fetch, lookup = (h) => dns.lookup(h, { all: true }), retryDelays = [5_000, 30_000], now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  async function safeToCall(url) {
    const u = new URL(url);
    if (LOCAL.has(u.hostname)) return true; // explicit local testing
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host);
    return addrs.length > 0 && !addrs.some((a) => isPrivateAddress(a.address));
  }

  async function deliver(hook, event, data, { once = false } = {}) {
    const id = crypto.randomUUID();
    const body = JSON.stringify({ id, event, createdAt: new Date(now()).toISOString(), data });
    const delays = once ? [] : retryDelays;
    for (let attempt = 1; attempt <= delays.length + 1; attempt++) {
      const t0 = now();
      let status = null, error = null;
      try {
        if (!(await safeToCall(hook.url))) throw new Error('address is on a private network');
        const ts = String(Math.floor(now() / 1000));
        const sig = crypto.createHmac('sha256', hook.secret).update(`${ts}.${body}`).digest('hex');
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 5_000);
        try {
          const res = await fetchImpl(hook.url, { method: 'POST', redirect: 'manual', signal: ctl.signal, body,
            headers: { 'Content-Type': 'application/json', 'User-Agent': 'dxt360-webhooks/1', 'X-DXT-Event': event, 'X-DXT-Delivery': id, 'X-DXT-Timestamp': ts, 'X-DXT-Signature': `sha256=${sig}` } });
          status = res.status;
          if (status < 200 || status >= 300) error = `answered ${status}`;
        } finally { clearTimeout(timer); }
      } catch (e) { error = e.name === 'AbortError' ? 'no answer within 5 seconds' : (e.message || 'could not connect'); }
      store.logDelivery({ webhookId: hook.id, event, status, ms: now() - t0, attempt, error });
      if (!error) return { ok: true, status, attempt };
      if (attempt <= delays.length) await sleep(delays[attempt - 1]);
      else { log?.warn?.(`webhook ${hook.id} ${event} failed after ${attempt} attempts: ${error}`); return { ok: false, status, attempt, error }; }
    }
    return { ok: false };
  }

  // Send an event to every webhook subscribed to it. `forCampaigns` narrows mention lists per webhook.
  async function emit(event, build) {
    const hooks = store.webhooks({ withSecret: true }).filter((h) => h.events.includes(event));
    await Promise.all(hooks.map(async (h) => {
      const data = build(h);
      if (data) await deliver(h, event, data);
    }));
  }
  const mine = (h, list) => (h.campaignIds ? list.filter((m) => m.campaignIds.some((c) => h.campaignIds.includes(c))) : list);
  const batches = (list) => { const out = []; for (let i = 0; i < list.length; i += 50) out.push(list.slice(i, i + 50)); return out; };

  return {
    deliver,
    // Called by the sync with mentions it has just seen for the first time.
    async onNewMentions(mentions, visible = (x) => x) {
      const list = visible(mentions);
      if (!list.length) return;
      const neg = list.filter((m) => m.sentiment === 'negative');
      for (const b of batches(list)) await emit('mentions.new', (h) => { const l = mine(h, b); return l.length ? { count: l.length, mentions: l.map(brief) } : null; });
      for (const b of batches(neg)) await emit('mention.negative', (h) => { const l = mine(h, b); return l.length ? { count: l.length, mentions: l.map(brief) } : null; });
      await this.checkSpike();
    },
    // Volume spike: this clock hour against the average of the 24 hours before it. Fires once per hour.
    async checkSpike() {
      const nowSec = Math.floor(now() / 1000), hourStart = nowSec - (nowSec % 3600);
      if (store.kvGet('spikeHour') === String(hourStart)) return false;
      const items = store.mentionsSince(hourStart - 24 * 3600);
      let cur = 0, before = 0;
      for (const m of items) { const t = m.publishedAt ? Math.floor(Date.parse(m.publishedAt) / 1000) : 0; if (t >= hourStart) cur++; else before++; }
      const avg = before / 24;
      if (cur < 30 || cur < avg * 2) return false;
      store.kvSet('spikeHour', String(hourStart));
      await emit('volume.spike', () => ({ hourStart: new Date(hourStart * 1000).toISOString(), mentions: cur, averagePerHour: Math.round(avg * 10) / 10, timesAverage: avg ? Math.round((cur / avg) * 10) / 10 : null }));
      return true;
    },
    async test(id) {
      const hook = store.webhooks({ withSecret: true }).find((h) => h.id === id);
      if (!hook) return null;
      return deliver({ ...hook }, 'webhook.test', { message: 'This is a test delivery from DXT360.', events: hook.events }, { once: true });
    },
  };
}
