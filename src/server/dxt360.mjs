// DXT360 data API client (apigw.dxt360.app/client-sonar), the same API OrbitalHQ uses.
// Auth: POST /login with Basic(username:password) + X-Apig-AppCode -> token (cached ~110 min, single-flight).
// Data: GET /campaign and GET /latest (campaign_ids, start_ts, limit, token for the next page).
const TIMEOUT_MS = 30_000;
const TOKEN_TTL_MS = 110 * 60_000;

export class DxtError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

// The sign-in token is a signed token whose middle part is readable JSON: { client_id, user_id, exp }.
// Only the two numbers are kept; the token itself is never exposed.
export function tokenClaims(tk) {
  try {
    const o = JSON.parse(Buffer.from(String(tk).split('.')[1] || '', 'base64url').toString('utf8'));
    const num = (x) => (Number.isSafeInteger(Number(x)) && Number(x) > 0 ? Number(x) : null);
    return { clientId: num(o.client_id), userId: num(o.user_id) };
  } catch { return null; }
}

export function createDxtClient({ baseUrl, creds, fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let token = null, expiry = 0, inflight = null, claims = null;
  const configured = () => Boolean(creds.DXT360_USERNAME && creds.DXT360_PASSWORD && creds.DXT360_API_KEY);

  async function timed(url, init) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try { return await fetchImpl(url, { ...init, signal: ctl.signal }); }
    finally { clearTimeout(t); }
  }

  async function login() {
    if (!configured()) throw new DxtError('DXT360 credentials are not set. Run `npm run setup`.', 503);
    if (token && Date.now() < expiry) return token;
    if (inflight) return inflight;
    inflight = (async () => {
      const basic = Buffer.from(`${creds.DXT360_USERNAME}:${creds.DXT360_PASSWORD}`).toString('base64');
      const res = await timed(`${baseUrl}/login`, {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}`, 'X-Apig-AppCode': creds.DXT360_API_KEY, 'Content-Type': 'application/json' },
      });
      if (!res.ok) throw new DxtError(`DXT360 login failed (${res.status})`, res.status === 401 || res.status === 403 ? 502 : 502);
      const body = await res.json().catch(() => ({}));
      const tk = body.token || body.access_token;
      if (!tk) throw new DxtError('DXT360 login returned no token', 502);
      token = tk; expiry = Date.now() + TOKEN_TTL_MS;
      claims = tokenClaims(tk);
      return token;
    })().finally(() => { inflight = null; });
    return inflight;
  }

  async function get(pathname, params = {}) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    const url = `${baseUrl}${pathname}${qs.size ? `?${qs}` : ''}`;
    let relogged = false;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const tk = await login();
      let res;
      try {
        res = await timed(url, { headers: { 'X-Apig-AppCode': creds.DXT360_API_KEY, 'access-token': tk } });
      } catch (e) {
        if (attempt === 4) throw new DxtError(e.name === 'AbortError' ? 'DXT360 timed out' : 'DXT360 unreachable', 504);
        await sleep(500 * 2 ** attempt);
        continue;
      }
      if (res.status === 401 && !relogged) { token = null; relogged = true; continue; }
      if (res.status === 429) {
        const wait = Math.min(30, Number.parseInt(res.headers.get('retry-after') || '3', 10) || 3);
        await sleep(wait * 1000);
        continue;
      }
      if (res.status >= 500 && attempt < 4) { await sleep(500 * 2 ** attempt); continue; }
      if (!res.ok) throw new DxtError(`DXT360 request failed (${res.status})`, 502);
      return res.json();
    }
    throw new DxtError('DXT360 kept rate limiting; try again shortly', 503);
  }

  return {
    configured,
    login,
    // What the sign-in told us about the account: numbers only (the API gives no account name).
    account: () => claims,
    async campaigns() {
      const d = await get('/campaign');
      const list = d.data || d.campaigns || d.data_list || [];
      return list.map((c) => ({ id: Number(c.id), name: String(c.name ?? c.campaign_name ?? `Campaign ${c.id}`), status: c.status ?? null }))
        .filter((c) => Number.isFinite(c.id));
    },
    // One page of the newest mentions. Returns raw items plus the next-page token and the API total.
    async latestPage({ campaignIds, startTs, limit = 100, cursor, objectIds } = {}) {
      const d = await get('/latest', {
        campaign_ids: campaignIds?.length ? campaignIds.join(',') : undefined,
        start_ts: startTs,
        limit: Math.min(100, Math.max(1, limit)),
        token: cursor,
        object_ids: objectIds,
      });
      return { items: d.data_list || d.data || [], next: d.token || d.next_token || null, total: Number.isFinite(d.total) ? d.total : null };
    },
  };
}

// Page through /latest until there is no next token or `max` items are collected.
export async function fetchAll(client, { campaignIds, startTs, max }) {
  const out = [];
  let cursor = null, total = null, pages = 0;
  do {
    const page = await client.latestPage({ campaignIds, startTs, limit: 100, cursor });
    if (total === null) total = page.total;
    out.push(...page.items);
    cursor = page.next;
    pages++;
    if (!page.items.length) break;
  } while (cursor && out.length < max && pages < 500);
  return { items: out.slice(0, max), total, truncated: Boolean(cursor) && out.length >= max };
}
