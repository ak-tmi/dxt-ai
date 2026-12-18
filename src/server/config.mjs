// Non-secret settings: environment first, then data/settings.json (written by `npm run setup`), then defaults.
import { domainsFrom } from './google.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Where the local database and settings live. On a host whose own files do not survive a deploy (Render), point
// DATA_DIR at a persistent disk.
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export const MODELS = [
  { id: 'anthropic/claude-opus-5.5', label: 'Claude Opus 5.5 (default, best quality)' },
  { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5 (faster, half the price)' },
  { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5 (cheapest, simple tasks)' },
];

function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return {}; }
}

export function writeSettings(patch) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const next = { ...readSettings(), ...patch };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  return next;
}

const int = (v, d, min, max) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

export function loadConfig(env = process.env) {
  const s = readSettings();
  const model = env.OPENROUTER_MODEL || s.model || MODELS[0].id;
  return {
    host: env.HOST || '127.0.0.1',
    port: int(env.PORT, 5360, 1, 65535),
    accessToken: env.APP_ACCESS_TOKEN || '',
    dxtBaseUrl: env.DXT360_BASE_URL || 'https://apigw.dxt360.app/client-sonar',
    openrouterBaseUrl: env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
    model,
    allowedModels: [...new Set([model, ...MODELS.map((m) => m.id)])],
    // Short, structured AI tasks (peak paragraphs, the dashboard builder) use a cheaper, faster model.
    fastModel: env.OPENROUTER_FAST_MODEL || s.fastModel || 'anthropic/claude-haiku-5.5',
    // Changes to a report asked for in plain words: short, structured answers, so the faster model does them.
    editModel: env.REPORT_EDIT_MODEL || s.editModel || env.OPENROUTER_FAST_MODEL || s.fastModel || 'anthropic/claude-haiku-5.5',
    // Summaries and agent Q&A can use a different model per interface language. Thai runs on Gemma 4 31B
    // (tested for Thai quality; about a twelfth of the main model's cost). Format: "TH=model,ID=model".
    langModels: Object.fromEntries((env.OPENROUTER_LANG_MODELS ?? s.langModels ?? 'TH=google/gemma-4-31b-it').split(',').map((x) => x.trim().split('=')).filter((x) => x.length === 2 && /^[A-Z]{2}$/.test(x[0]) && /^[\w.-]+\/[\w.:-]+$/.test(x[1]))),
    tz: env.APP_TZ || s.tz || 'Asia/Jakarta',
    // Shown in the header. The DXT360 data API gives a client number but no account name, so it is set here
    // or in Setup.
    accountName: String(env.ACCOUNT_NAME || s.accountName || '').slice(0, 60),
    // The workspace's icon in the header and menu (else its initials): a picture in public/, e.g. /byd-logo.jpg.
    accountIcon: ((v) => (/^\/[\w-]+(\/[\w-]+)*\.(png|jpe?g|svg|webp)$/i.test(v) ? v : ''))(String(env.ACCOUNT_ICON || s.accountIcon || '').trim()),
    // Sign-in for the app's pages: a default user and an admin, both from the environment (or .env.local). There are no
    // built-in passwords: without one, nobody can sign in. Without an admin, the default user is the admin.
    // LOGIN_PREVIEW=1 shows the default user (never the admin) on the login page; LOGIN=0 switches sign-in off.
    loginEnabled: env.LOGIN !== '0',
    loginUser: env.LOGIN_USER || 'demo',
    loginPassword: env.LOGIN_PASSWORD || '',
    adminUser: env.ADMIN_USER || 'admin',
    adminPassword: env.ADMIN_PASSWORD || '',
    loginPreview: env.LOGIN_PREVIEW === '1' && Boolean(env.LOGIN_PASSWORD),
    // Sign in with Google (google.mjs): on when GOOGLE_CLIENT_ID and the GOOGLE_CLIENT_SECRET secret are set. Only
    // Google Workspace accounts of these domains get in; GOOGLE_ADMINS (emails) get the admin role, everyone else
    // the user role. PUBLIC_URL fixes the address Google returns to (else it follows the request's host).
    googleClientId: String(env.GOOGLE_CLIENT_ID || '').trim(),
    googleDomains: domainsFrom(env.GOOGLE_ALLOWED_DOMAINS ?? 'dataxet.com,sonar.id'),
    googleAdmins: String(env.GOOGLE_ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@')),
    publicUrl: String(env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').trim(),
    sessionDays: int(env.SESSION_DAYS, 7, 1, 90),
    cacheTtlMs: int(env.CACHE_TTL_SECONDS, 120, 10, 3600) * 1000,
    retentionDays: 30,
    demo: env.DEMO_MODE === '1',
    // AI tagging (entities and image objects): a per-post cost, so it has its own spend cap, kept apart from the
    // user-facing AI allowance. Off-switch, cap and window can be changed in Setup.
    tagModel: env.TAG_MODEL || s.tagModel || 'google/gemma-4-31b-it',
    tagEnabled: (env.TAG_ENABLED ?? '1') !== '0',
    tagWindow: ['today', '7d', '30d'].includes(env.TAG_WINDOW) ? env.TAG_WINDOW : 'today',
    // Video: a speech-capable model writes down what is said (it reads YouTube links itself; X video files are
    // sent to it), then a text model summarises the transcript. On demand this counts against the AI allowance;
    // automatic summaries of listed news programmes have their own spend cap and are off until switched on.
    speechModel: env.SPEECH_MODEL || s.speechModel || 'google/gemini-3.5-flash-lite',
    videoSummaryModel: env.VIDEO_SUMMARY_MODEL || s.videoSummaryModel || env.TAG_MODEL || 'google/gemma-4-31b-it',
    // Translating one post in the detail panel, on demand: a low-cost multilingual model. Counts against the AI allowance.
    // Sentiment by Brand perspective or the user's own prompt (Setup → Sentiment analysis). Charged to the AI allowance.
    sentimentModel: env.SENTIMENT_MODEL || s.sentimentModel || env.TAG_MODEL || s.tagModel || 'google/gemma-4-31b-it',
    translateModel: env.TRANSLATE_MODEL || s.translateModel || 'google/gemma-4-31b-it',
    videoAuto: env.VIDEO_AUTO === '1',
    videoMaxFileMb: int(env.VIDEO_MAX_FILE_MB, 18, 1, 40),
    // Video download (videodl.mjs): where yt-dlp is (default <project>/bin/yt-dlp) and the largest file sent.
    ytdlpPath: env.YTDLP_PATH || null,
    videoDownloadMaxMb: int(env.VIDEO_DOWNLOAD_MAX_MB, 500, 10, 4000),
    // Lemon8: public hashtag and keyword pages, read politely (a few pages per run, a pause between requests).
    // Off until switched on in Setup.
    lemon8Enabled: env.LEMON8_ENABLED === '1',
    lemon8Regions: (env.LEMON8_REGIONS ?? 'th').split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z]{2}$/.test(x)).slice(0, 4),
    lemon8IntervalMin: int(env.LEMON8_INTERVAL_MIN, 360, 30, 1440),
    lemon8BaseUrl: env.LEMON8_BASE_URL || 'https://www.lemon8-app.com',
    // Live lookup (Update engagements, Retrieve comments, Follow post): where the sources are, and what may be spent on them.
    youtubeApiBaseUrl: env.YOUTUBE_API_BASE_URL || 'https://www.googleapis.com/youtube/v3',
    socialApiBaseUrl: env.TIKHUB_BASE_URL || 'https://api.tikhub.io',
    facebookCommentsUrl: env.FACEBOOK_COMMENTS_URL || 'https://api.apify.com/v2/acts/apify~facebook-comments-scraper/run-sync-get-dataset-items',
    facebookPostsUrl: env.FACEBOOK_POSTS_URL || 'https://api.apify.com/v2/acts/apify~facebook-posts-scraper/run-sync-get-dataset-items',
    commentBudgetUsd: Math.min(10000, Math.max(0, Number(env.COMMENT_BUDGET_USD ?? 2))),
    // Plan quota: messages held and active campaigns. Deleting posts or removing a campaign returns quota.
    // Defaults follow the CMU TOR minimums; both can be changed in Setup.
    quotaMessages: Math.max(1000, Number(env.QUOTA_MESSAGES) || 500_000),
    quotaCampaigns: Math.max(1, Number(env.QUOTA_CAMPAIGNS) || 50),
    // Short dashboard answers (summary cards, peak paragraphs, the dashboard builder) skip the model's hidden
    // reasoning, which is most of their wait. AI_QUICK_ANSWERS=0 lets the model reason first again.
    quickAnswers: (env.AI_QUICK_ANSWERS ?? '1') !== '0',
    // Peak and dip paragraphs are written in the background once a chart has drawn, so a hover shows them at
    // once. AI_PREWRITE_PEAKS=0 goes back to writing each one on first hover.
    prewritePeaks: (env.AI_PREWRITE_PEAKS ?? '1') !== '0',
    // AI spend allowance in USD; usage is counted down from it. Can be changed in the app.
    aiBudgetUsd: Math.min(10000, Math.max(0.5, Number(env.AI_BUDGET_USD) || 10)),
    // Brand roles by campaign name until someone sets them in the app: the user's own brand and its competitors.
    brandOwn: env.BRAND_OWN ?? 'BYD',
    brandCompetitors: (env.BRAND_COMPETITORS ?? 'AION Y,Chery,Wuling,Xpeng').split(',').map((x) => x.trim()).filter(Boolean),
  };
}

export function isLoopback(host) {
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}
