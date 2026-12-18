// Sign in with Google (OpenID Connect: authorization code with PKCE), only for Google Workspace accounts of the
// domains in GOOGLE_ALLOWED_DOMAINS.
//
// 1. /api/auth/google sends the browser to Google with a random state, nonce and PKCE verifier, kept in a signed,
//    HttpOnly cookie that lives 10 minutes. It is SameSite=Lax because Google's redirect back is a cross-site
//    navigation, which never carries a Strict cookie.
// 2. Google sends the browser back to /api/auth/google/callback with a code. The state must match the cookie's;
//    the code (with the verifier) is exchanged for an ID token directly with Google over TLS, which is what makes
//    the token trustworthy (OpenID Connect Core 3.1.3.7), and then the token itself is checked: issuer, audience
//    (this app's client ID), expiry, nonce, a verified email, and the Workspace domain (`hd`) in the allowed list
//    with the email in that same domain. A personal Google account has no `hd`, so it is refused even when its
//    address is on an allowed domain.
// 3. The app's own session cookie is set for the email address, and the page goes on through a tiny page that
//    refreshes to the app: a plain redirect would still count as Google's cross-site navigation, and the app's
//    Strict cookies (the session and, on a hosted server, the access key) would not be sent with it.
// Errors go back to the sign-in page as a short code, never as text from the request.
import crypto from 'node:crypto';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const COOKIE = 'dxg';
const PATH = '/api/auth/google';
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const rand = () => b64u(crypto.randomBytes(32));

export const domainsFrom = (s) => String(s || '').split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));

export function createGoogle({ config, clientSecret, mac, env = {}, now = () => Date.now(), fetchImpl = (...a) => fetch(...a) }) {
  const clientId = config.googleClientId, domains = config.googleDomains || [];
  const enabled = Boolean(config.loginEnabled && clientId && clientSecret && domains.length);
  const secure = env.COOKIE_SECURE === '1' ? '; Secure' : '';
  const cookie = (v, maxAge) => `${COOKIE}=${v}; HttpOnly; SameSite=Lax; Path=${PATH}; Max-Age=${maxAge}${secure}`;
  // The address Google sends the browser back to. It has to match one listed on the Google client exactly.
  const redirectUri = (req) => {
    const base = config.publicUrl || `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${req.headers.host}`;
    return `${base.replace(/\/+$/, '')}${PATH}/callback`;
  };
  const allowed = (email) => {
    const at = String(email || '').toLowerCase().lastIndexOf('@');
    return at > 0 && domains.includes(String(email).toLowerCase().slice(at + 1));
  };

  function start(req) {
    const state = rand(), nonce = rand(), verifier = rand();
    const body = b64u(JSON.stringify({ s: state, n: nonce, v: verifier, e: now() + 600_000 }));
    const q = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri(req), response_type: 'code', scope: 'openid email profile',
      state, nonce, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
      // A hint for Google's account chooser only; the domain is checked again on the way back.
      hd: domains.length === 1 ? domains[0] : '*', prompt: 'select_account',
    });
    return { location: `${AUTH}?${q}`, setCookie: cookie(`${body}.${mac(body)}`, 600) };
  }

  // Returns { email, name } or { error: code }. Always clears the state cookie.
  async function finish(req, query, cookieValue) {
    if (query.error) return { error: query.error === 'access_denied' ? 'cancelled' : 'failed' };
    const [body, sig] = String(cookieValue || '').split('.');
    const want = body ? Buffer.from(mac(body)) : Buffer.alloc(0), got = Buffer.from(String(sig || ''));
    if (!body || want.length !== got.length || !crypto.timingSafeEqual(want, got)) return { error: 'expired' };
    let st;
    try { st = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return { error: 'expired' }; }
    const a = Buffer.from(String(query.state || '')), b = Buffer.from(String(st.s || ''));
    if (!(st.e > now()) || a.length !== b.length || !crypto.timingSafeEqual(a, b) || !query.code) return { error: 'expired' };

    let token;
    try {
      const r = await fetchImpl(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15_000),
        body: new URLSearchParams({ code: String(query.code), client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri(req), grant_type: 'authorization_code', code_verifier: st.v }) });
      token = r.ok ? await r.json() : null;
    } catch { token = null; }
    let c = null;
    try { c = JSON.parse(Buffer.from(String(token?.id_token || '').split('.')[1] || '', 'base64url').toString('utf8')); } catch { c = null; }
    if (!c) return { error: 'failed' };
    const email = String(c.email || '').toLowerCase(), hd = String(c.hd || '').toLowerCase();
    if (!ISSUERS.has(c.iss) || c.aud !== clientId || !(Number(c.exp) * 1000 > now()) || c.nonce !== st.n) return { error: 'failed' };
    if (c.email_verified !== true && c.email_verified !== 'true') return { error: 'domain' };
    if (!hd || !domains.includes(hd) || !email.endsWith(`@${hd}`)) return { error: 'domain' };
    // The name and photo as Google has them, for the header and the greeting. Only Google's own photo host is kept.
    const picture = /^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(String(c.picture || '')) ? String(c.picture).slice(0, 600) : null;
    const clean = (s) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
    return { email, name: clean(c.name), given: clean(c.given_name), picture };
  }

  return { enabled, domains, allowed, start, finish, cookieName: COOKIE, clear: () => cookie('', 0), redirectUri };
}
