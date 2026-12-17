// Entry point: static files + JSON API on node:http. No framework, two frontend dependencies (preact, htm).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig, isLoopback, ROOT, DATA_DIR } from './config.mjs';
import { loadSecrets, redactor } from './secrets.mjs';
import { createDxtClient } from './dxt360.mjs';
import { createOpenRouter } from './openrouter.mjs';
import { createCache } from './cache.mjs';
import { openStore } from './store.mjs';
import { createApi } from './routes.mjs';
import { createSync } from './sync.mjs';
import { createWebhooks } from './webhooks.mjs';
import { createTagger } from './tagger.mjs';
import { createChecks } from './checks.mjs';
import { createVideo } from './video.mjs';
import { createVideoNews } from './videonews.mjs';
import { createLemon8 } from './lemon8.mjs';
import { createCommentLookup } from './comments.mjs';
import { createEngage } from './engage.mjs';
import { createDecks } from './deck/index.mjs';
import { createAccounts } from './accounts.mjs';
import { createSessions } from './session.mjs';
import { HttpError, sendJson, securityHeaders, cspHeader, createRateLimiter, sameOrigin, safeEqual, parseCookies } from './http.mjs';

const PUBLIC = path.join(ROOT, 'public');
const VENDOR = {
  '/vendor/preact.mjs': 'node_modules/preact/dist/preact.module.js',
  '/vendor/hooks.mjs': 'node_modules/preact/hooks/dist/hooks.module.js',
  '/vendor/htm.mjs': 'node_modules/htm/dist/htm.module.js',
  // Word cloud only, loaded when one is drawn: d3 (scales, drawing) and the d3-cloud layout.
  '/vendor/d3.min.js': 'node_modules/d3/dist/d3.min.js',
  '/vendor/d3-cloud.mjs': 'node_modules/d3-cloud/build/d3-cloud.js',
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

export async function createServer({ env = process.env, secrets: injected, storeFile } = {}) {
  const config = loadConfig(env);
  const { values: secrets, sources } = injected || (await loadSecrets(ROOT, { env }));
  const redact = redactor(secrets);
  const log = {
    info: (...a) => console.log(redact(a.join(' '))),
    warn: (...a) => console.warn(redact(a.join(' '))),
    error: (...a) => console.error(redact(a.join(' '))),
  };

  const dxt = createDxtClient({ baseUrl: config.dxtBaseUrl, creds: secrets });
  const ai = createOpenRouter({ baseUrl: config.openrouterBaseUrl, apiKey: secrets.OPENROUTER_API_KEY,
    onNetError: (e) => log.warn('OpenRouter network error:', e.cause?.code || e.code || e.name, e.cause?.message || e.message) });
  const cache = createCache({ ttlMs: config.cacheTtlMs });
  const store = openStore(storeFile || path.join(DATA_DIR, 'app.db'), { retentionDays: config.retentionDays });
  // Webhooks hear about mentions the moment the sync first sees them (excluded accounts are left out).
  const hooks = createWebhooks({ store, log, retryDelays: env.WEBHOOK_RETRY_MS ? env.WEBHOOK_RETRY_MS.split(',').map(Number) : undefined });
  const notExcluded = (items) => { const ex = store.excludedKeys(); return items.filter((m) => !ex.has(store.accountKey(m.channelId, m.author))); };
  // Campaigns removed in this app are no longer collected; the quota gate is filled in by the API below.
  const removedCampaigns = () => { try { return new Set(JSON.parse(store.kvGet('removedCampaigns') || '[]')); } catch { return new Set(); } };
  const gate = { full: () => false };
  // AI tagging (entities, image objects) runs in the background on posts that are shown, within its own spend cap.
  const shown = (items) => { const ex = store.excludedKeys(), del = store.deletedIds(); return items.filter((m) => !del.has(m.id) && !ex.has(store.accountKey(m.channelId, m.author))); };
  const tagger = createTagger({ store, ai, config, log, visible: shown });
  // Video analysis (on demand), automatic summaries of listed news programmes, and the Lemon8 reader. They ask the
  // API for the campaign list through `shared`, which it fills in below.
  const shared = { campaigns: async () => [] };
  // Reads posts against the user's own prompts: noise, sentiment and own tags.
  const checks = createChecks({ store, ai, config, log, tagger, visible: shown, campaigns: () => shared.campaigns() });
  const LANGS = { EN: 'English', ID: 'Bahasa Indonesia', MY: 'Bahasa Melayu', TH: 'Thai' };
  const video = createVideo({ store, ai, config, log });
  const videoNews = createVideoNews({ store, video, ai, config, log, visible: shown, campaigns: () => shared.campaigns(), langName: (l) => LANGS[l] || 'English' });
  const sessions = createSessions({ store, config, env });
  const accounts = createAccounts({ store, ai, config, log, tagger, brands: () => shared.campaigns() });
  const lemon8 = createLemon8({ store, config, log, campaigns: () => shared.campaigns(), classify: (posts) => tagger.sentiment(posts),
    onNew: (ms) => { tagger.kick(); checks.kick(); return hooks.onNewMentions(ms, notExcluded); } });
  const sync = createSync({ dxt, store, log, onNew: (ms) => { tagger.kick(); checks.kick(); videoNews.kick(); return hooks.onNewMentions(ms, notExcluded); }, isPaused: () => gate.full(),
    getCampaignIds: async () => { const gone = removedCampaigns(); return (await cache.wrap('campaigns', () => dxt.campaigns(), 10 * 60_000)).map((c) => c.id).filter((id) => !gone.has(id)); },
    pageDelayMs: Number(env.SYNC_PAGE_DELAY_MS ?? 250) });
  // Engagement updates, comments and followed posts.
  const engage = createEngage({ store, dxt, lemon8, config, log, visible: shown, lookup: createCommentLookup({ secrets, config }), syncNow: () => sync.run(), isFull: () => gate.full(), tickMs: Number(env.FOLLOW_TICK_MS) || undefined });
  const decks = createDecks({ store, ai, config, log });
  const api = createApi({ checks, decks, config, dxt, ai, store, cache, sync, log, hooks, gate, tagger, video, videoNews, lemon8, engage, accounts, sessions, shared });
  lemon8.schedule();
  engage.schedule();

  // index.html: the inline import map is allowed by hash, nothing else inline can run.
  const indexHtml = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const hashes = [...indexHtml.matchAll(/<script type="importmap">([\s\S]*?)<\/script>/g)].map((m) => crypto.createHash('sha256').update(m[1]).digest('base64'));
  const csp = cspHeader({ scriptHashes: hashes });

  const general = createRateLimiter({ windowMs: 60_000, max: Math.min(3000, Math.max(60, Number(env.REQUEST_RATE_PER_MIN) || 600)) });
  const aiLimit = createRateLimiter({ windowMs: 60_000, max: Math.min(200, Math.max(1, Number(env.AI_RATE_PER_MIN) || 20)) });
  const avatarLimit = createRateLimiter({ windowMs: 60_000, max: 3000 });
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
  const OPEN = new Set(['/api/session', '/api/login', '/api/logout']);
  const signedIn = (req, url) => !sessions.enabled || !url.pathname.startsWith('/api/') || OPEN.has(url.pathname) || url.pathname.startsWith('/api/v1/') || url.pathname === '/api/mcp'
    || Boolean(sessions.verify(parseCookies(req)[sessions.cookieName]));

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
      if (!(url.pathname === '/api/avatar' ? avatarLimit : general)(ip).ok) throw new HttpError(429, 'Too many requests');
      if (!authorized(req, res, url)) throw new HttpError(401, 'Access key required');
      if (!signedIn(req, url)) throw new HttpError(401, 'Sign in to continue');

      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
        return serveStatic(req, res, url.pathname);
      }
      const m = api.match(req.method, url.pathname);
      if (!m) throw new HttpError(404, 'Not found');
      if (m.notAllowed) throw new HttpError(405, 'Method not allowed');
      // Browser writes must come from this app's own page. Key-authenticated routes carry a bearer key instead
      // (a browser never attaches one by itself), and check any Origin header themselves.
      if (req.method !== 'GET' && !m.route.opts.key && !sameOrigin(req)) throw new HttpError(403, 'Cross-site request blocked');
      if (m.route.opts.ai) {
        const lim = aiLimit(ip);
        if (!lim.ok) { res.setHeader('Retry-After', String(lim.retryAfter)); throw new HttpError(429, 'Too many AI requests; wait a minute'); }
      }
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

  return { server, config, sources, store, sync, hooks, tagger, checks, video, videoNews, lemon8, engage, accounts, sessions, close: () => new Promise((r) => { lemon8.stop(); engage.stop(); server.close(() => { store.close(); r(); }); }) };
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
    console.log(`DXT360 × Orbital running at http://${config.host === '::1' ? '[::1]' : config.host}:${config.port}`);
    console.log(`  DXT360 credentials: ${['DXT360_USERNAME', 'DXT360_PASSWORD', 'DXT360_API_KEY'].map(where).join(' / ')}`);
    console.log(`  OpenRouter key:     ${where('OPENROUTER_API_KEY')}   model: ${config.model}`);
    if (sources._fileError) console.warn(`  Warning: ${sources._fileError}`);
    console.log(`  Sign-in:            ${!config.loginEnabled ? 'off (LOGIN=0)' : config.loginPreview ? 'preview credentials (shown on the login page)' : 'your LOGIN_USER and LOGIN_PASSWORD'}`);
    if (config.loginEnabled && config.loginPreview && !isLoopback(config.host)) console.warn('  Warning: this is not a local address and sign-in uses the preview credentials. Set LOGIN_USER and LOGIN_PASSWORD.');
    if (![sources.DXT360_USERNAME, sources.OPENROUTER_API_KEY].every(Boolean)) console.log('  Run `npm run setup` to add the missing keys.');
  });
  // A background job whose failure nobody was waiting for (a dropped network, say) is logged, not fatal: the app
  // keeps serving what it has and the job tries again on its own schedule.
  process.on('unhandledRejection', (e) => console.warn('background task failed:', e?.cause?.code || e?.message || e));
  const stop = () => app.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
