// Author pictures that DXT360 does not send, fetched by the server so the browser only loads images from here.
//   ?fb=<page name or id>  Facebook page picture (graph.facebook.com, no token needed for pages)
//   ?site=<domain>         publisher site icon (Google's favicon service, then DuckDuckGo's; both answer 404 when they have none)
// Upstream hosts are fixed and redirects may only lead to their image CDNs, so a request can never be steered
// at another host (no SSRF). Only raster images are passed on (no SVG), size- and time-limited, and cached.

const UPSTREAM_OK = [/(^|\.)fbcdn\.net$/, /(^|\.)facebook\.com$/, /(^|\.)gstatic\.com$/, /(^|\.)google\.com$/, /^icons\.duckduckgo\.com$/];
const TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/avif']);
const MAX_BYTES = 256 * 1024;
const TIMEOUT_MS = 6000;
const HIT_TTL = 24 * 3600_000, MISS_TTL = 6 * 3600_000, MAX_ENTRIES = 4000;

// For a site icon, try the host itself, then its parent domains (lifestyle.example.com → example.com),
// never stripping down to a public suffix such as co.id or com.my.
export function siteCandidates(host) {
  const labels = host.toLowerCase().split('.');
  const out = [labels.join('.')];
  const minLabels = labels.length >= 3 && labels[labels.length - 1].length === 2 && labels[labels.length - 2].length <= 3 ? 3 : 2;
  for (let i = 1; labels.length - i >= minLabels; i++) out.push(labels.slice(i).join('.'));
  return out.slice(0, 3);
}
const faviconUrl = (d) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=64`;

export function avatarUpstream(query) {
  const fb = query.fb, site = query.site;
  if (typeof fb === 'string' && /^[A-Za-z0-9.-]{2,80}$/.test(fb)) {
    return { key: `fb:${fb.toLowerCase()}`, url: `https://graph.facebook.com/${encodeURIComponent(fb)}/picture?type=square&width=96&height=96` };
  }
  if (typeof site === 'string' && site.length <= 253 && /^(?=.*[a-z])[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(site)) {
    const cands = siteCandidates(site);
    const urls = [...cands.map(faviconUrl), `https://icons.duckduckgo.com/ip3/${encodeURIComponent(cands[cands.length - 1])}.ico`];
    return { key: `site:${site.toLowerCase()}`, url: urls[0], urls };
  }
  return null;
}

export function createAvatarProxy({ fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  const cache = new Map(); // key -> { at, ttl, body, type } (body null = no picture)
  const inflight = new Map();

  async function fetchImage(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      for (let hop = 0; hop < 4; hop++) {
        const u = new URL(url);
        if (u.protocol !== 'https:' || !UPSTREAM_OK.some((re) => re.test(u.hostname))) return null;
        const res = await fetchImpl(u, { redirect: 'manual', signal: ctl.signal, headers: { Accept: 'image/*' } });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location'), u).href; continue; }
        if (res.status !== 200) return null;
        const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!TYPES.has(type)) return null;
        if (Number(res.headers.get('content-length') || 0) > MAX_BYTES) return null;
        const chunks = []; let size = 0;
        for await (const c of res.body) { size += c.length; if (size > MAX_BYTES) return null; chunks.push(c); }
        return { body: Buffer.concat(chunks), type };
      }
      return null;
    } catch { return null; } finally { clearTimeout(timer); }
  }

  return async function get(query) {
    const up = avatarUpstream(query);
    if (!up) return { status: 400 };
    const hit = cache.get(up.key);
    if (hit && now() - hit.at < hit.ttl) return hit.body ? { status: 200, body: hit.body, type: hit.type } : { status: 404 };
    if (!inflight.has(up.key)) {
      const tryAll = async () => { for (const u of up.urls || [up.url]) { const img = await fetchImage(u); if (img) return img; } return null; };
      inflight.set(up.key, tryAll().then((img) => {
        if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
        cache.set(up.key, { at: now(), ttl: img ? HIT_TTL : MISS_TTL, body: img?.body || null, type: img?.type });
        return img;
      }).finally(() => inflight.delete(up.key)));
    }
    const img = await inflight.get(up.key);
    return img ? { status: 200, body: img.body, type: img.type } : { status: 404 };
  };
}
