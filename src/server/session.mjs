// Sign-in for the app's own pages: two accounts from the environment, and a signed session cookie.
//
// The default user (LOGIN_USER, LOGIN_PASSWORD) uses the app; the admin (ADMIN_USER, ADMIN_PASSWORD) can also change the
// DXT360 key, which resets the data. Without an admin account the default user is the admin. There are no built-in
// passwords, so with none set nobody can sign in. LOGIN=0 switches sign-in off (local use only).
//
// The cookie is "<user>.<expiry>.<signature>": nothing is kept on the server, the signature (HMAC-SHA256 with a
// random secret created on first run and kept in the local database) is what makes it trustworthy. It is
// HttpOnly and SameSite=Strict, so page scripts cannot read it and other sites cannot send it.
// The public API and the AI connector are not affected: they authenticate with their own API keys.
// With Google sign-in on (google.mjs), the user can also be a Google Workspace email on an allowed domain; such a
// session ends as soon as its domain leaves GOOGLE_ALLOWED_DOMAINS or Google sign-in is switched off.
import crypto from 'node:crypto';

const COOKIE = 'dxs';
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64url');

export function createSessions({ store, config, env = {}, now = () => Date.now(), google = false }) {
  const enabled = Boolean(config.loginEnabled);
  const ttlMs = config.sessionDays * 86_400_000;
  const secret = () => {
    let s = store.kvGet('sessionSecret');
    if (!s) { s = crypto.randomBytes(32).toString('hex'); store.kvSet('sessionSecret', s); }
    return s;
  };
  const sign = (body) => crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const attrs = (maxAge) => `HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${env.COOKIE_SECURE === '1' ? '; Secure' : ''}`;

  const admin = config.adminPassword ? config.adminUser : null;
  // An account with no password does not exist. Two accounts with one name would share a role, so the admin's counts.
  const domains = google ? (config.googleDomains || []) : [];
  const googleUser = (u) => { const at = u.lastIndexOf('@'); return at > 0 && u === u.toLowerCase() && domains.includes(u.slice(at + 1)); };
  const googleAdmins = new Set(config.googleAdmins || []);
  const accounts = [[config.adminUser, config.adminPassword], [config.loginUser, config.loginPassword]].filter(([u, p], i) => u && p && !(i === 1 && u === admin));

  return {
    enabled, cookieName: COOKIE,
    ready: accounts.length > 0 || domains.length > 0,
    google: domains.length > 0,
    role: (user) => (!enabled || user === (admin ?? config.loginUser) || (googleUser(String(user || '')) && googleAdmins.has(user)) ? 'admin' : 'user'),
    // A Google user's name and photo, kept at each sign-in (the cookie holds only the email).
    profile(user) {
      if (!googleUser(String(user || ''))) return null;
      try { return JSON.parse(store.kvGet(`profile:${user}`) || 'null'); } catch { return null; }
    },
    saveProfile(user, p) { store.kvSet(`profile:${user}`, JSON.stringify({ name: p.name || null, given: p.given || null, picture: p.picture || null })); },
    // Signs the Google sign-in's short-lived state cookie with the same secret.
    mac: (body) => sign(body),
    // Both values are compared in constant time (as hashes, so their lengths do not leak either), and every account
    // is looked at, whichever one matches.
    check(user, password) {
      let ok = false;
      for (const [u, p] of accounts) { const a = crypto.timingSafeEqual(sha(user), sha(u)), b = crypto.timingSafeEqual(sha(password), sha(p)); if (a && b) ok = true; }
      return ok;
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
      return accounts.some(([u]) => u === user) || googleUser(user) ? user : null;
    },
  };
}
