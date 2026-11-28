// Sign-in for the app's own pages: one shared username and password, and a signed session cookie.
//
// This is a preview gate, not user management: there is a single account, and by default it uses the built-in
// preview credentials (which the login page shows, so a reviewer can get in). Set LOGIN_USER and LOGIN_PASSWORD to
// use your own; the page then stops showing them. LOGIN=0 switches sign-in off.
//
// The cookie is "<user>.<expiry>.<signature>": nothing is kept on the server, the signature (HMAC-SHA256 with a
// random secret created on first run and kept in the local database) is what makes it trustworthy. It is
// HttpOnly and SameSite=Strict, so page scripts cannot read it and other sites cannot send it.
// The public API and the AI connector are not affected: they authenticate with their own API keys.
import crypto from 'node:crypto';

const COOKIE = 'dxs';
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64url');

export function createSessions({ store, config, env = {}, now = () => Date.now() }) {
  const enabled = Boolean(config.loginEnabled);
  const ttlMs = config.sessionDays * 86_400_000;
  const secret = () => {
    let s = store.kvGet('sessionSecret');
    if (!s) { s = crypto.randomBytes(32).toString('hex'); store.kvSet('sessionSecret', s); }
    return s;
  };
  const sign = (body) => crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const attrs = (maxAge) => `HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${env.COOKIE_SECURE === '1' ? '; Secure' : ''}`;

  return {
    enabled, cookieName: COOKIE,
    // Both values are compared in constant time (as hashes, so their lengths do not leak either).
    check(user, password) {
      const u = crypto.timingSafeEqual(sha(user), sha(config.loginUser)), p = crypto.timingSafeEqual(sha(password), sha(config.loginPassword));
      return u && p;
    },
    issue(user) {
      const body = `${b64(user)}.${now() + ttlMs}`;
      return `${COOKIE}=${body}.${sign(body)}; ${attrs(Math.floor(ttlMs / 1000))}`;
    },
    clear: () => `${COOKIE}=; ${attrs(0)}`,
    // The signed-in user's name, or null. A cookie that is malformed, altered, expired or for another account
    // (the username was changed since) is refused.
    verify(value) {
      if (!enabled) return config.loginUser;
      const parts = String(value || '').split('.');
      if (parts.length !== 3) return null;
      const body = `${parts[0]}.${parts[1]}`, want = Buffer.from(sign(body)), got = Buffer.from(parts[2]);
      if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
      if (!(Number(parts[1]) > now())) return null;
      let user = '';
      try { user = Buffer.from(parts[0], 'base64url').toString('utf8'); } catch { return null; }
      return user === config.loginUser ? user : null;
    },
  };
}
