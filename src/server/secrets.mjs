// Secret storage. Secrets are read in this order and never sent to the browser or logged:
//   1. process environment (for hosted deploys: set them in the platform's secret store)
//   2. macOS Keychain, service "dxt360-orbital" (local default, written by `npm run setup`)
//   3. .env.local in the project root, only if it is readable by the owner alone (0600)
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const run = promisify(execFile);
export const SERVICE = 'dxt360-orbital';
export const SECRET_KEYS = ['DXT360_USERNAME', 'DXT360_PASSWORD', 'DXT360_API_KEY', 'OPENROUTER_API_KEY',
  // Optional: live comment lookup on YouTube, TikTok and Instagram, Facebook (comments.mjs).
  'YOUTUBE_API_KEY', 'TIKHUB_API_KEY', 'APIFY_API_KEY'];
const NAME_RE = /^[A-Z0-9_]+$/;

export const hasKeychain = () => process.platform === 'darwin';

export async function keychainGet(name) {
  if (!hasKeychain() || !NAME_RE.test(name)) return null;
  try {
    const { stdout } = await run('security', ['find-generic-password', '-s', SERVICE, '-a', name, '-w'], { timeout: 5000 });
    const v = stdout.replace(/\n$/, '');
    return v || null;
  } catch {
    return null;
  }
}

// The value goes to `security` on stdin as hex, so it never appears in the process list or shell history.
export function keychainSet(name, value) {
  if (!hasKeychain()) return Promise.reject(new Error('Keychain is only available on macOS'));
  if (!NAME_RE.test(name)) return Promise.reject(new Error('Invalid secret name'));
  const hex = Buffer.from(String(value), 'utf8').toString('hex');
  return new Promise((resolve, reject) => {
    const p = spawn('security', ['-i'], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 && !/error/i.test(err) ? resolve() : reject(new Error('Keychain write failed'))));
    p.stdin.end(`add-generic-password -U -s ${SERVICE} -a ${name} -X ${hex}\n`);
  });
}

export async function keychainDelete(name) {
  if (!hasKeychain() || !NAME_RE.test(name)) return;
  try { await run('security', ['delete-generic-password', '-s', SERVICE, '-a', name], { timeout: 5000 }); } catch { /* not present */ }
}

export function envFilePath(root) { return path.join(root, '.env.local'); }

export function readEnvFile(root) {
  const f = envFilePath(root);
  let st;
  try { st = fs.statSync(f); } catch { return {}; }
  if (process.platform !== 'win32' && (st.mode & 0o077) !== 0) {
    throw new Error('.env.local is readable by other users. Run: chmod 600 .env.local');
  }
  const out = {};
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^".*"$/.test(v)) { try { v = JSON.parse(v); } catch { /* keep raw */ } }
    out[m[1]] = v;
  }
  return out;
}

export function writeEnvFile(root, values) {
  const f = envFilePath(root);
  const existing = (() => { try { return readEnvFile(root); } catch { return {}; } })();
  const merged = { ...existing, ...values };
  const body = Object.entries(merged).map(([k, v]) => `${k}=${JSON.stringify(String(v))}`).join('\n') + '\n';
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, body, { mode: 0o600 });
  fs.renameSync(tmp, f);
  fs.chmodSync(f, 0o600);
}

// Resolve every secret once at startup. Returns { values, sources } where sources says where each came from.
export async function loadSecrets(root, { env = process.env } = {}) {
  const values = {}, sources = {};
  let file = {};
  try { file = readEnvFile(root); } catch (e) { sources._fileError = e.message; }
  for (const k of SECRET_KEYS) {
    if (env[k]) { values[k] = env[k].trim(); sources[k] = 'env'; continue; }
    const kc = await keychainGet(k);
    if (kc) { values[k] = kc.trim(); sources[k] = 'keychain'; continue; }
    if (file[k]) { values[k] = String(file[k]).trim(); sources[k] = 'file'; continue; }
    sources[k] = null;
  }
  return { values, sources };
}

// Replace any known secret value in a string, for safe logging.
export function redactor(values) {
  const secrets = Object.values(values).filter((v) => v && v.length >= 4);
  return (s) => {
    let out = String(s);
    for (const v of secrets) out = out.split(v).join('[redacted]');
    return out.replace(/(Bearer|Basic)\s+[A-Za-z0-9+/=._-]+/g, '$1 [redacted]');
  };
}
