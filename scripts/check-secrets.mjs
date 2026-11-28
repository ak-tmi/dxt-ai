#!/usr/bin/env node
// Pre-commit guard: fail if anything that looks like a credential is in files git would track.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const PATTERNS = [
  [/sk-or-v1-[a-f0-9]{32,}/i, 'OpenRouter key'],
  [/sk-ant-[A-Za-z0-9_-]{20,}/, 'Anthropic key'],
  [/^\s*(DXT360_(PASSWORD|API_KEY|APP_CODE)|OPENROUTER_API_KEY)\s*=\s*["']?[^\s"'#]{6,}/, 'credential in an env file'],
  [/(DXT360_(PASSWORD|API_KEY|APP_CODE)|OPENROUTER_API_KEY)["']?\s*[:=]\s*["'][^"'\s]{6,}["']/, 'credential literal'],
  [/Basic\s+[A-Za-z0-9+/]{20,}={0,2}/, 'Basic auth header'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
];
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean)
  .filter((f) => !f.startsWith('node_modules/') && !/\.(png|jpg|ico|woff2?)$/.test(f) && f !== 'scripts/check-secrets.mjs');
let bad = 0;
for (const f of files) {
  let text;
  try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
  text.split('\n').forEach((line, i) => {
    if (/SHOULD-NEVER-LEAK|['"]mock['"]/.test(line)) return; // test fixtures and mock-mode placeholders
    for (const [re, what] of PATTERNS) if (re.test(line)) { console.error(`${f}:${i + 1}: possible ${what}`); bad++; }
  });
}
if (bad) { console.error(`\n${bad} possible secret(s). Move them to the Keychain (npm run setup) or the environment.`); process.exit(1); }
console.log(`No secrets found in ${files.length} tracked files.`);
