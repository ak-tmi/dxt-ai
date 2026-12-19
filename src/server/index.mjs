// Entry point: static files + JSON API on node:http. No framework, two frontend dependencies (preact, htm).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig, isLoopback, ROOT, DATA_DIR } from './config.mjs';
import { loadSecrets, saveSecrets, appEnv, redactor } from './secrets.mjs';
import { keyChanged, keyMark } from './connection.mjs';
import { createDxtClient } from './dxt360.mjs';
import { createOpenRouter } from './openrouter.mjs';
import { createCache } from './cache.mjs';
import { openStore } from './store.mjs';
import { adoptImport } from './dbimport.mjs';
import { createApi } from './routes.mjs';
import { createSync } from './sync.mjs';
import { createWebhooks } from './webhooks.mjs';
import { createTagger } from './tagger.mjs';
import { createChecks } from './checks.mjs';
import { createVideo } from './video.mjs';
import { createVideoDownloads } from './videodl.mjs';
import { createVideoNews } from './videonews.mjs';
import { createLemon8 } from './lemon8.mjs';
import { createCommentLookup } from './comments.mjs';
import { createEngage } from './engage.mjs';
import { createUploads } from './uploads.mjs';
import { createDecks } from './deck/index.mjs';
import { createAccounts } from './accounts.mjs';
import { createSessions } from './session.mjs';
import { createGoogle } from './google.mjs';
import { createModels } from './models.mjs';
import { HttpError, sendJson, securityHeaders, cspHeader, createRateLimiter, sameOrigin, safeEqual, parseCookies } from './http.mjs';

const PUBLIC = path.join(ROOT, 'public');
const VENDOR = {
  '/vendor/preact.mjs': 'node_modules/preact/dist/preact.module.js',
  '/vendor/hooks.mjs': 'node_modules/preact/hooks/dist/hooks.module.js',
  '/vendor/htm.mjs': 'node_modules/htm/dist/htm.module.js',
  // Word cloud only, loaded when one is drawn.
  '/vendor/d3-cloud.mjs': 'node_modules/d3-cloud/build/d3-cloud.js',
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json' };

// After a start the posts' text is not in the system's file cache yet, and the first search of the last 7 days read it
// all from the disk in one go: about 5 s on Render (19 Dec 2026) in which nothing else was answered, long enough for
// the health check to fail and the app to be restarted. So the last 8 days are read here first, newest first, a quarter
// of an hour of posts at a time, with a pause after each so requests are answered in between.
export function warmSearch(store, { now = Date.now(), days = 8, step = 900, log = console } = {}) {
  const t0 = Date.now(), end = Math.ceil(now / 1000) + 1, first = end - days * 86400;
  let to = end, posts = 0;
  return new Promise((done) => {
    const next = () => {
      if (to <= first) { log.log(`  Search:             last ${days} days read ahead, ${posts} posts in ${((Date.now() - t0) / 1000).toFixed(1)} s`); return done(posts); }
      try { posts += store.readThrough(Math.max(first, to - step), to); } catch (e) { log.warn(`  Search:             not read ahead (${e.message})`); return done(posts); }
      to -= step; setTimeout(next, 5).unref?.();
    };
    next();
  });
}

export async function createServer({ env = appEnv(ROOT), secrets: injected, storeFile, saveSecrets: save } = {}) {
  const config = loadConfig(env);
  let { values: secrets, sources } = injected || (await loadSecrets(ROOT, { env }));
  // Where a key changed in Settings is kept. Keys handed in (tests, mock mode) are not saved anywhere.
  const saveKeys = save || (injected ? async () => {} : (values, from, old) => saveSecrets(ROOT, values, from, old));
  let redact = redactor(secrets);
  const log = {
    info: (...a) => console.log(redact(a.join(' '))),
    warn: (...a) => console.warn(redact(a.join(' '))),
    error: (...a) => console.error(redact(a.join(' '))),
  };

  // Everything that works on the database, built in one go so a change of DXT360 key can build it again: the old
  // database is closed first, so nothing still under way for the old account can write into the new one's data.
  function build() {
    const dxt = createDxtClient({ baseUrl: config.dxtBaseUrl, creds: secrets });
    const ai = createOpenRouter({ baseUrl: config.openrouterBaseUrl, apiKey: secrets.OPENROUTER_API_KEY,
      onNetError: (e) => log.warn('OpenRouter network error:', e.cause?.code || e.code || e.name, e.cause?.message || e.message) });
    const cache = createCache({ ttlMs: config.cacheTtlMs });
    const store = openStore(storeFile || path.join(DATA_DIR, 'app.db'), { retentionDays: config.retentionDays });
    // Posts stored before the text search index existed are added to it in small steps, so the app keeps answering;
    // searches read the posts table until it is done (store.mjs, indexSearchBatch).
    if (!store.searchIndexStatus().ready) {
      const t0 = Date.now();
      const step = () => {
        try {
          if (store.indexSearchBatch(500)) { if (store.searchIndexStatus().ready) log.info(`Search index ready (${Math.round((Date.now() - t0) / 1000)} s)`); return; }
          setTimeout(step, 25).unref?.();
        } catch (e) { log.warn('search index:', e.message); }
      };
      setTimeout(step, 3000).unref?.();
    }
    // The stored data came from another key (it was changed outside the app): nothing is read or collected until an
    // admin confirms the reset, or the old key is back.
    const held = keyChanged(store, secrets.DXT360_API_KEY);
    if (held) log.warn('The DXT360 API key is not the one the stored data came from. Sign in as the admin to confirm the reset, or put the old key back and restart.');
    // Webhooks hear about mentions the moment the sync first sees them (excluded accounts are left out).
    const hooks = createWebhooks({ store, log, retryDelays: env.WEBHOOK_RETRY_MS ? env.WEBHOOK_RETRY_MS.split(',').map(Number) : undefined });
    const notExcluded = (items) => { const ex = store.excludedKeys(); return items.filter((m) => !ex.has(store.accountKey(m.channelId, m.author))); };
    // Campaigns removed in this app are no longer collected; the quota gate is filled in by the API below.
    const removedCampaigns = () => { try { return new Set(JSON.parse(store.kvGet('removedCampaigns') || '[]')); } catch { return new Set(); } };
    const gate = { full: () => false };
    // AI tagging (entities, image objects) runs in the background on posts that are shown, within its own spend cap.
    const shown = (items) => store.visible(items);
    // Which model does which task: the choices made in Setup → AI models are applied to the shared config first.
    const models = createModels({ store, ai, config });
    models.apply();
    const tagger = createTagger({ store, ai, config, log, visible: shown });
    // Video analysis (on demand), automatic summaries of listed news programmes, and the Lemon8 reader. They ask the
    // API for the campaign list through `shared`, which it fills in below.
    const shared = { campaigns: async () => [] };
    // Reads posts against the user's own prompts: noise, sentiment and own tags.
    const checks = createChecks({ store, ai, config, log, tagger, visible: shown, campaigns: () => shared.campaigns() });
    const LANGS = { EN: 'English', ID: 'Bahasa Indonesia', MY: 'Bahasa Melayu', TH: 'Thai' };
    const video = createVideo({ store, ai, config, log });
    const videoDl = createVideoDownloads({ config, log });
    const videoNews = createVideoNews({ store, video, ai, config, log, visible: shown, campaigns: () => shared.campaigns(), langName: (l) => LANGS[l] || 'English' });
    const googleOn = Boolean(config.loginEnabled && config.googleClientId && secrets.GOOGLE_CLIENT_SECRET && config.googleDomains.length);
    const sessions = createSessions({ store, config, env, google: googleOn });
    const google = googleOn ? createGoogle({ config, clientSecret: secrets.GOOGLE_CLIENT_SECRET, mac: sessions.mac, env }) : null;
    const accounts = createAccounts({ store, ai, config, log, tagger, brands: () => shared.campaigns() });
    const lemon8 = createLemon8({ store, config, log, campaigns: () => shared.campaigns(), classify: (posts) => tagger.sentiment(posts),
      onNew: (ms) => { tagger.kick(); checks.kick(); return hooks.onNewMentions(ms, notExcluded); } });
    const sync = createSync({ dxt, store, log, onNew: (ms) => { tagger.kick(); checks.kick(); videoNews.kick(); return hooks.onNewMentions(ms, notExcluded); }, isPaused: () => gate.full(),
      getCampaignIds: async () => { const gone = removedCampaigns(); return (await cache.wrap('campaigns', () => dxt.campaigns(), 10 * 60_000)).map((c) => c.id).filter((id) => !gone.has(id)); },
      pageDelayMs: Number(env.SYNC_PAGE_DELAY_MS ?? 250) });
    // Engagement updates, comments and followed posts.
    const engage = createEngage({ store, dxt, lemon8, config, log, visible: shown, lookup: createCommentLookup({ secrets, config }), syncNow: () => sync.run(), isFull: () => gate.full(), tickMs: Number(env.FOLLOW_TICK_MS) || undefined });
    // Posts added by hand (Setup → Upload content): read from their links or written in a file, queued.
    const uploads = createUploads({ store, config, secrets, lemon8, log, keepDays: sync.keepDays, campaigns: () => shared.campaigns(),
      onNew: (ms) => { tagger.kick(); checks.kick(); return hooks.onNewMentions(ms, notExcluded); } });
    const decks = createDecks({ store, ai, config, log });
    const api = createApi({ models, checks, decks, config, dxt, ai, store, cache, sync, log, hooks, gate, tagger, video, videoDl, videoNews, lemon8, engage, accounts, sessions, google, shared, uploads, connection: { secrets, sources, held, changeKey, reset } });
    // The posts are read into memory in steps. Until that is done, requests for data wait for it and the scheduled jobs
    // are not started, as each would otherwise read the rest in one go and leave the app unable to answer meanwhile.
    const t0 = Date.now(), begin = () => { if (!held) { lemon8.schedule(); engage.schedule(); } };
    const loading = store.loadInSteps();
    if (!loading) begin();
    const built = { loading: loading?.then((ok) => { built.loading = null; if (ok) log.info(`  Posts in memory:    ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`); if (!store.closed()) begin(); }) || null };
    return Object.assign(built, { store, sync, hooks, tagger, checks, video, videoNews, lemon8, engage, accounts, sessions, uploads, api, held });
  }
  let cur = null, resetting = null;

  // Remove the data collected with the old key and start again with the one in use now.
  function startAgain() {
    const removed = cur.store.resetCounts();
    cur.lemon8.stop(); cur.engage.stop();
    try { cur.store.resetData(keyMark(secrets.DXT360_API_KEY)); } finally { cur.store.close(); cur = build(); }
    log.info(`DXT360 key changed: ${removed.posts} posts and everything made from them were removed`);
    return { reset: true, removed };
  }
  const once = (fn) => { if (resetting) throw new HttpError(409, 'The key is being changed already'); resetting = fn().finally(() => { resetting = null; }); return resetting; };
  const reset = () => once(async () => startAgain());
  // A new key is tried first, then saved, then the data is reset. If it does not work, nothing has changed.
  function changeKey(creds) {
    return once(async () => {
      const next = { ...secrets, ...creds };
      try { const c = createDxtClient({ baseUrl: config.dxtBaseUrl, creds: next }); await c.login(); await c.campaigns(); }
      catch (e) { log.warn('new DXT360 key not accepted:', redactor(next)(e.message)); throw new HttpError(400, 'DXT360 did not accept these details. Nothing was changed.'); }
      try { await saveKeys(creds, sources, secrets); }
      catch (e) { log.error('the new DXT360 key could not be saved:', redactor(next)(e.message)); throw new HttpError(500, 'The new key could not be saved. Nothing was changed.'); }
      secrets = next; redact = redactor(secrets);
      return startAgain();
    });
  }

  // A database copied in from elsewhere (see dbimport.mjs) is put in place before it is opened.
  if (!storeFile) adoptImport(DATA_DIR, log);
  cur = build();

  // index.html: the inline import map is allowed by hash, nothing else inline can run.
  const indexHtml = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const hashes = [...indexHtml.matchAll(/<script type="importmap">([\s\S]*?)<\/script>/g)].map((m) => crypto.createHash('sha256').update(m[1]).digest('base64'));
  const csp = cspHeader({ scriptHashes: hashes });

  const general = createRateLimiter({ windowMs: 60_000, max: Math.min(3000, Math.max(60, Number(env.REQUEST_RATE_PER_MIN) || 600)) });
  const aiLimit = createRateLimiter({ windowMs: 60_000, max: Math.min(200, Math.max(1, Number(env.AI_RATE_PER_MIN) || 20)) });
  const avatarLimit = createRateLimiter({ windowMs: 60_000, max: 3000 });
  // The page's own files (scripts, styles, pictures) are not counted against the request limit: one page load is
  // ~40 script files with no build step, so a few reloads used up the data requests' allowance. A separate, much
  // larger bucket still stops a flood.
  const pageFiles = createRateLimiter({ windowMs: 60_000, max: 20_000 });
  const port = config.port;
  const allowedHosts = new Set(isLoopback(config.host)
    ? [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]
    // On Render the service's own host name is known from the environment, so ALLOWED_HOSTS is only needed for
    // custom domains.
    : (env.ALLOWED_HOSTS || env.RENDER_EXTERNAL_HOSTNAME || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));

  function authorized(req, res, url) {
    if (!config.accessToken) return true;
    // The public API and the AI connector authenticate with an API key of their own (checked in the route).
    if (url.pathname.startsWith('/api/v1/') || url.pathname === '/api/mcp') return true;
    // Google's redirect back is a cross-site navigation, so it never carries the (Strict) access-key cookie. It is safe
    // to let it through: it only works with the state cookie that /api/auth/google, behind the key, set.
    if (url.pathname === '/api/auth/google/callback') return true;
    const cookies = parseCookies(req);
    if (cookies.dxo && safeEqual(cookies.dxo, config.accessToken)) return true;
    // A generated key can contain "+", which a browser's address bar sends as a space unless it is encoded.
    const key = url.searchParams.get('key')?.replace(/ /g, '+');
    if (req.method === 'GET' && key && safeEqual(key, config.accessToken)) {
      res.setHeader('Set-Cookie', `dxo=${encodeURIComponent(config.accessToken)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${env.COOKIE_SECURE === '1' ? '; Secure' : ''}`);
      return true;
    }
    return false;
  }

  // The app's own API needs a signed-in session. Open without one: the three sign-in routes, and the public API
  // and AI connector, which check their own API keys. Pages and scripts are public (the login page is one of them).
  const OPEN = new Set(['/api/session', '/api/login', '/api/logout', '/api/auth/google', '/api/auth/google/callback']);
  const WHILE_HELD = new Set([...OPEN, '/api/connection', '/api/connection/key', '/api/connection/reset']);
  const signedIn = (req, url) => !cur.sessions.enabled || !url.pathname.startsWith('/api/') || OPEN.has(url.pathname) || url.pathname.startsWith('/api/v1/') || url.pathname === '/api/mcp'
    || Boolean(cur.sessions.verify(parseCookies(req)[cur.sessions.cookieName]));

  function serveStatic(req, res, pathname) {
    let file;
    if (VENDOR[pathname]) file = path.join(ROOT, VENDOR[pathname]);
    else {
      const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
      file = path.resolve(PUBLIC, rel);
      if (!file.startsWith(PUBLIC + path.sep)) throw new HttpError(404, 'Not found');
    }
    let st;
    try { st = fs.statSync(file); } catch { st = null; }
    if (!st || !st.isFile()) {
      // Client-side routes fall back to the app shell.
      if (!path.extname(pathname)) { file = path.join(PUBLIC, 'index.html'); } else throw new HttpError(404, 'Not found');
    }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': file.endsWith('index.html') ? 'no-store' : 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    securityHeaders(res, csp);
    try {
      // Health check for the hosting platform: answers before the host, access-key and sign-in checks (the platform
      // calls it from inside, without any of those) and says nothing but that the process is up.
      if (req.url === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) return sendJson(res, 200, { ok: true });
      // DNS-rebinding guard: only answer to the host names this server is meant to have.
      if (allowedHosts.size && !allowedHosts.has(String(req.headers.host || '').toLowerCase())) throw new HttpError(421, 'Unknown host');
      const url = new URL(req.url, 'http://local');
      const ip = req.socket.remoteAddress || 'unknown';
      // Avatars get their own, larger bucket: a long list loads many small images and must not starve the data API.
      const bucket = !url.pathname.startsWith('/api/') ? pageFiles : url.pathname === '/api/avatar' ? avatarLimit : general;
      if (!bucket(ip).ok) throw new HttpError(429, 'Too many requests');
      if (!authorized(req, res, url)) throw new HttpError(401, 'Access key required');
      if (!signedIn(req, url)) throw new HttpError(401, 'Sign in to continue');

      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
        return serveStatic(req, res, url.pathname);
      }
      if (cur.held && !WHILE_HELD.has(url.pathname)) throw new HttpError(409, 'The DXT360 API key has changed. An admin has to confirm the data reset first.');
      const m = cur.api.match(req.method, url.pathname);
      if (!m) throw new HttpError(404, 'Not found');
      if (m.notAllowed) throw new HttpError(405, 'Method not allowed');
      // Browser writes must come from this app's own page. Key-authenticated routes carry a bearer key instead
      // (a browser never attaches one by itself), and check any Origin header themselves.
      if (req.method !== 'GET' && !m.route.opts.key && !sameOrigin(req)) throw new HttpError(403, 'Cross-site request blocked');
      if (m.route.opts.ai) {
        const lim = aiLimit(ip);
        if (!lim.ok) { res.setHeader('Retry-After', String(lim.retryAfter)); throw new HttpError(429, 'Too many AI requests; wait a minute'); }
      }
      if (cur.loading && !OPEN.has(url.pathname)) await cur.loading;
      await m.route.handler(req, res, { params: m.params, query: Object.fromEntries(url.searchParams), sources });
    } catch (e) {
      const status = e instanceof HttpError || (e.status >= 400 && e.status < 600) ? e.status : 500;
      if (status >= 500) log.error(`${req.method} ${req.url?.split('?')[0]} -> ${status}: ${e.message}${e.detail ? ` (${e.detail})` : ''}`);
      if (!res.headersSent) sendJson(res, status, { error: status === 500 ? 'Something went wrong on the server' : e.message });
      else res.end();
    } finally {
      if (env.LOG_REQUESTS === '1') log.info(`${req.method} ${req.url?.split('?')[0]} ${res.statusCode} ${Date.now() - started}ms`);
    }
  });
  server.requestTimeout = 180_000;
  server.headersTimeout = 20_000;

  return { server, config, sources, get held() { return cur.held; }, get loading() { return cur.loading; },
    get store() { return cur.store; }, get sync() { return cur.sync; }, get hooks() { return cur.hooks; }, get tagger() { return cur.tagger; }, get checks() { return cur.checks; },
    get video() { return cur.video; }, get videoNews() { return cur.videoNews; }, get lemon8() { return cur.lemon8; }, get engage() { return cur.engage; }, get accounts() { return cur.accounts; }, get sessions() { return cur.sessions; },
    close: () => new Promise((r) => { cur.lemon8.stop(); cur.engage.stop(); server.close(() => { cur.store.close(); r(); }); }) };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const app = await createServer();
  const { config, sources } = app;
  if (!isLoopback(config.host) && !config.accessToken) {
    console.error('Refusing to listen on a public address without APP_ACCESS_TOKEN. Set it, or keep HOST=127.0.0.1.');
    process.exit(1);
  }
  app.server.listen(config.port, config.host, () => {
    const where = (k) => sources[k] || 'missing';
    console.log(`DXT360 AI running at http://${config.host === '::1' ? '[::1]' : config.host}:${config.port}`);
    console.log(`  DXT360 credentials: ${['DXT360_USERNAME', 'DXT360_PASSWORD', 'DXT360_API_KEY'].map(where).join(' / ')}`);
    console.log(`  OpenRouter key:     ${where('OPENROUTER_API_KEY')}   model: ${config.model}`);
    if (sources._fileError) console.warn(`  Warning: ${sources._fileError}`);
    Promise.resolve(app.loading).then(() => warmSearch(app.store));
    console.log(`  Sign-in:            ${!config.loginEnabled ? 'off (LOGIN=0)' : !app.sessions.ready ? 'NOT SET: add LOGIN_USER and LOGIN_PASSWORD to .env.local (see .env.example)' : `${config.loginPassword ? `user "${config.loginUser}"${config.loginPreview ? ', shown on the login page' : ''}` : 'no default user'}${config.adminPassword ? `, admin "${config.adminUser}"` : ' (also the admin)'}`}`);
    if (config.loginEnabled && config.loginPreview && !isLoopback(config.host)) console.warn('  Warning: this is not a local address and the login page shows the default user. Remove LOGIN_PREVIEW.');
    if (![sources.DXT360_USERNAME, sources.OPENROUTER_API_KEY].every(Boolean)) console.log('  Run `npm run setup` to add the missing keys.');
  });
  // A background job whose failure nobody was waiting for (a dropped network, say) is logged, not fatal: the app
  // keeps serving what it has and the job tries again on its own schedule.
  process.on('unhandledRejection', (e) => console.warn('background task failed:', e?.cause?.code || e?.message || e));
  const stop = () => app.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
