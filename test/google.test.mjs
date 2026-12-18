// Sign in with Google: the flow against a fake Google, the session rules, and (in server.test.mjs) the routes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGoogle, domainsFrom } from '../src/server/google.mjs';
import { createSessions } from '../src/server/session.mjs';
import { openStore } from '../src/server/store.mjs';

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const idToken = (claims) => `${b64u({ alg: 'RS256' })}.${b64u(claims)}.sig`;
const config = { loginEnabled: true, sessionDays: 7, loginUser: 'demo', loginPassword: 'pw', adminUser: 'admin', adminPassword: 'apw',
  googleClientId: 'client-123.apps.googleusercontent.com', googleDomains: ['dataxet.com', 'sonar.id'], googleAdmins: ['boss@dataxet.com'], publicUrl: '' };
const req = { headers: { host: 'localhost:5360' } };

function setup(claimsFor, t = 1_800_000_000_000) {
  const store = openStore(':memory:');
  const sessions = createSessions({ store, config, google: true, now: () => t });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: Object.fromEntries(new URLSearchParams(init.body)) });
    const claims = claimsFor(calls.at(-1).body);
    return claims ? { ok: true, json: async () => ({ id_token: idToken(claims), access_token: 'x' }) } : { ok: false, json: async () => ({}) };
  };
  const g = createGoogle({ config, clientSecret: 'shh', mac: sessions.mac, now: () => t, fetchImpl });
  return { g, sessions, calls, t };
}
// Goes to Google and back: the state cookie the start set, and the state and nonce Google would echo.
function roundTrip(g) {
  const s = g.start(req), u = new URL(s.location);
  return { u, cookie: s.setCookie.split(';')[0].split('=').slice(1).join('='), state: u.searchParams.get('state'), nonce: u.searchParams.get('nonce'), setCookie: s.setCookie };
}

test('google: the start sends the browser to Google with PKCE, a state and a short Lax cookie', () => {
  const { g } = setup(() => null);
  const { u, setCookie, state } = roundTrip(g);
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const p = Object.fromEntries(u.searchParams);
  assert.equal(p.client_id, config.googleClientId);
  assert.equal(p.redirect_uri, 'http://localhost:5360/api/auth/google/callback');
  assert.equal(p.code_challenge_method, 'S256'); assert.match(p.code_challenge, /^[\w-]{43}$/);
  assert.equal(p.scope, 'openid email profile'); assert.equal(p.hd, '*', 'two domains: any Workspace account in the chooser');
  assert.match(state, /^[\w-]{43}$/);
  assert.match(setCookie, /^dxg=[\w-]+\.[\w-]+; HttpOnly; SameSite=Lax; Path=\/api\/auth\/google; Max-Age=600$/);
  assert.ok(!setCookie.includes('shh') && !u.href.includes('shh'), 'the client secret never goes to the browser');
  assert.equal(g.redirectUri({ headers: { host: 'x.onrender.com', 'x-forwarded-proto': 'https' } }), 'https://x.onrender.com/api/auth/google/callback');
  assert.equal(createGoogle({ config: { ...config, publicUrl: 'https://app.example.com/' }, clientSecret: 's', mac: () => 'm' }).redirectUri(req), 'https://app.example.com/api/auth/google/callback');
});

test('google: only a verified Workspace account on an allowed domain gets in', async () => {
  let claims;
  const { g, sessions, calls, t } = setup((body) => claims(body));
  const ok = (rt, extra = {}) => ({ iss: 'https://accounts.google.com', aud: config.googleClientId, exp: t / 1000 + 3600, nonce: rt.nonce, email: 'Ana@Dataxet.com', email_verified: true, hd: 'dataxet.com', name: 'Ana', ...extra });
  const tryWith = async (extra, q = {}) => { const rt = roundTrip(g); claims = () => ok(rt, extra); return g.finish(req, { code: 'c0de', state: rt.state, ...q }, rt.cookie); };

  const good = await tryWith({ given_name: 'Ana', picture: 'https://lh3.googleusercontent.com/a/abc=s96-c' });
  assert.deepEqual(good, { email: 'ana@dataxet.com', name: 'Ana', given: 'Ana', picture: 'https://lh3.googleusercontent.com/a/abc=s96-c' });
  assert.equal((await tryWith({ picture: 'https://evil.example/p.png' })).picture, null, 'only Google\'s photo host');
  assert.equal((await tryWith({ picture: 'http://lh3.googleusercontent.com/a/x' })).picture, null, 'https only');
  assert.equal((await tryWith({ name: 'Ana\u0000 Krisna\n' })).name, 'Ana Krisna');
  const sent = calls.at(-1);
  assert.equal(sent.url, 'https://oauth2.googleapis.com/token');
  assert.deepEqual(Object.keys(sent.body).sort(), ['client_id', 'client_secret', 'code', 'code_verifier', 'grant_type', 'redirect_uri']);
  assert.equal(sent.body.client_secret, 'shh'); assert.equal(sent.body.code, 'c0de');
  assert.equal((await tryWith({ email: 'budi@sonar.id', hd: 'sonar.id' })).email, 'budi@sonar.id');

  // Refused: a personal account (no hd) even with an allowed address, another Workspace, an address outside its own
  // Workspace, an unverified email, and a token for another app, an old one, or one with another nonce.
  assert.equal((await tryWith({ hd: undefined })).error, 'domain');
  assert.equal((await tryWith({ hd: 'gmail.com', email: 'x@gmail.com' })).error, 'domain');
  assert.equal((await tryWith({ hd: 'other.co', email: 'x@other.co' })).error, 'domain');
  assert.equal((await tryWith({ hd: 'dataxet.com', email: 'x@other.co' })).error, 'domain');
  assert.equal((await tryWith({ hd: 'evil-dataxet.com', email: 'x@evil-dataxet.com' })).error, 'domain');
  assert.equal((await tryWith({ email_verified: false })).error, 'domain');
  assert.equal((await tryWith({ aud: 'someone-else' })).error, 'failed');
  assert.equal((await tryWith({ iss: 'https://evil.example' })).error, 'failed');
  assert.equal((await tryWith({ exp: t / 1000 - 1 })).error, 'failed');
  assert.equal((await tryWith({ nonce: 'other' })).error, 'failed');
  // Google said no, or the code did not work.
  assert.equal((await tryWith({}, { error: 'access_denied' })).error, 'cancelled');
  { const rt = roundTrip(g); claims = () => null; assert.equal((await g.finish(req, { code: 'c', state: rt.state }, rt.cookie)).error, 'failed'); }

  // The state: missing, altered, from another start, or expired.
  const n = calls.length;
  { const rt = roundTrip(g); claims = () => ok(rt);
    assert.equal((await g.finish(req, { code: 'c', state: rt.state }, '')).error, 'expired');
    assert.equal((await g.finish(req, { code: 'c', state: rt.state }, rt.cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')))).error, 'expired');
    assert.equal((await g.finish(req, { code: 'c', state: roundTrip(g).state }, rt.cookie)).error, 'expired');
    assert.equal((await g.finish(req, { state: rt.state }, rt.cookie)).error, 'expired', 'no code'); }
  { const store = openStore(':memory:'), s2 = createSessions({ store, config, google: true, now: () => t });
    const late = createGoogle({ config, clientSecret: 'shh', mac: s2.mac, now: () => t, fetchImpl: async () => { throw new Error('not called'); } });
    const rt = roundTrip(late), later = createGoogle({ config, clientSecret: 'shh', mac: s2.mac, now: () => t + 601_000, fetchImpl: async () => { throw new Error('not called'); } });
    assert.equal((await later.finish(req, { code: 'c', state: rt.state }, rt.cookie)).error, 'expired', 'after 10 minutes'); }
  assert.equal(calls.length, n, 'a bad state never reaches Google');

  // The session: a Google user on an allowed domain, admin only if listed.
  const cookie = sessions.issue('ana@dataxet.com').split(';')[0].split('=')[1];
  assert.equal(sessions.verify(cookie), 'ana@dataxet.com');
  assert.equal(sessions.role('ana@dataxet.com'), 'user');
  assert.equal(sessions.role('boss@dataxet.com'), 'admin');
  assert.equal(sessions.verify(sessions.issue('x@other.co').split(';')[0].split('=')[1]), null, 'another domain');
  assert.equal(sessions.verify(sessions.issue('Ana@dataxet.com').split(';')[0].split('=')[1]), null, 'only the lower-case form');
  assert.equal(createSessions({ store: openStore(':memory:'), config, google: false }).google, false);
  // The name and photo kept at sign-in, read back for Google users only.
  sessions.saveProfile('ana@dataxet.com', good);
  assert.deepEqual(sessions.profile('ana@dataxet.com'), { name: 'Ana', given: 'Ana', picture: 'https://lh3.googleusercontent.com/a/abc=s96-c' });
  assert.equal(sessions.profile('demo'), null);
  assert.equal(sessions.profile('nobody@dataxet.com'), null);
});

test('google: the session ends when Google sign-in is switched off or the domain is removed', () => {
  const store = openStore(':memory:'), t = 1_800_000_000_000;
  const on = createSessions({ store, config, google: true, now: () => t });
  const v = on.issue('budi@sonar.id').split(';')[0].split('=')[1];
  assert.equal(on.verify(v), 'budi@sonar.id');
  assert.equal(createSessions({ store, config, google: false, now: () => t }).verify(v), null, 'switched off');
  assert.equal(createSessions({ store, config: { ...config, googleDomains: ['dataxet.com'] }, google: true, now: () => t }).verify(v), null, 'domain removed');
  assert.equal(createSessions({ store, config: { ...config, loginPassword: '', adminPassword: '' }, google: true }).ready, true, 'Google alone is enough to sign in');
});

test('google: allowed domains are read safely', () => {
  assert.deepEqual(domainsFrom(' dataxet.com, @Sonar.ID ,,not a domain, x'), ['dataxet.com', 'sonar.id']);
  assert.deepEqual(domainsFrom(''), []);
});
