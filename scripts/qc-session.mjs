// Shared by the QC scripts: sign in to the running app when it asks for a sign-in, and return the request
// headers to send with every call. The credentials are the ones the app itself is configured with (LOGIN_USER and
// LOGIN_PASSWORD, from the environment or .env.local); nothing is printed.
import { loadConfig, ROOT } from '../src/server/config.mjs';
import { appEnv } from '../src/server/secrets.mjs';

export async function sessionHeaders(base) {
  const s = await (await fetch(`${base}/api/session`)).json().catch(() => ({}));
  if (!s.loginEnabled) return {};
  const c = loadConfig(appEnv(ROOT));
  const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ username: c.loginUser, password: c.loginPassword }) });
  if (!r.ok) throw new Error(`Could not sign in to ${base} (${r.status}). Set LOGIN_USER and LOGIN_PASSWORD to the app's credentials.`);
  const cookie = (r.headers.getSetCookie?.() || []).map((x) => x.split(';')[0]).join('; ');
  return { Cookie: cookie };
}
