#!/usr/bin/env node
// Interactive setup: asks for the DXT360 and OpenRouter credentials in your terminal (secret input is hidden),
// checks them against the live APIs, then stores them in the macOS Keychain (or .env.local, mode 600, elsewhere).
//   npm run setup            ask, verify, save
//   npm run setup -- --check verify what is stored, change nothing
//   npm run setup -- --reset remove stored credentials
import readline from 'node:readline';
import { ROOT, MODELS, loadConfig, writeSettings } from '../src/server/config.mjs';
import { SECRET_KEYS, loadSecrets, keychainSet, keychainDelete, hasKeychain, writeEnvFile, envFilePath, appEnv } from '../src/server/secrets.mjs';
import { createDxtClient } from '../src/server/dxt360.mjs';
import { createOpenRouter } from '../src/server/openrouter.mjs';
import { normalizeItem } from '../src/server/normalize.mjs';
import fs from 'node:fs';

const args = new Set(process.argv.slice(2));
const bold = (s) => `\x1b[1m${s}\x1b[0m`, dim = (s) => `\x1b[2m${s}\x1b[0m`, green = (s) => `\x1b[32m${s}\x1b[0m`, red = (s) => `\x1b[31m${s}\x1b[0m`;

function ask(question, { hidden = false, current = false } = {}) {
  const hint = current ? dim(' (Enter keeps the saved one)') : '';
  if (!hidden) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((res) => rl.question(`${question}${hint}: `, (a) => { rl.close(); res(a.trim()); }));
  }
  return new Promise((res, rej) => {
    process.stdout.write(`${question}${hint}: `);
    const stdin = process.stdin;
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); process.stdout.write('\n'); return res(value.trim()); }
        if (ch === '\u0003') { stdin.setRawMode(false); process.stdout.write('\n'); return rej(new Error('cancelled')); }
        if (ch === '\u007f' || ch === '\b') { if (value) { value = value.slice(0, -1); process.stdout.write('\b \b'); } continue; }
        if (ch >= ' ') { value += ch; process.stdout.write('*'); }
      }
    };
    stdin.on('data', onData);
  });
}

async function checkDxt(creds, baseUrl) {
  const client = createDxtClient({ baseUrl, creds });
  await client.login();
  const campaigns = await client.campaigns();
  const page = campaigns.length ? await client.latestPage({ campaignIds: campaigns.map((c) => c.id), limit: 100 }) : { items: [], total: 0 };
  const ch = {}, sent = {};
  for (const it of page.items) {
    const m = normalizeItem(it);
    if (m) ch[m.channel] = (ch[m.channel] || 0) + 1;
    const s = it.sentiment_value_i ?? 'missing';
    sent[s] = (sent[s] || 0) + 1;
  }
  return { campaigns, sample: page.items.length, total: page.total, ch, sent };
}

async function store(values) {
  if (hasKeychain()) {
    for (const [k, v] of Object.entries(values)) await keychainSet(k, v);
    return 'macOS Keychain (service "dxt360-ai")';
  }
  writeEnvFile(ROOT, values);
  return `${envFilePath(ROOT)} (readable by you only)`;
}

async function main() {
  const config = loadConfig(appEnv(ROOT));
  if (args.has('--reset')) {
    for (const k of SECRET_KEYS) await keychainDelete(k);
    // The file also holds settings such as the sign-in accounts; only the keys go.
    if (fs.existsSync(envFilePath(ROOT))) writeEnvFile(ROOT, Object.fromEntries(SECRET_KEYS.map((k) => [k, null])));
    console.log(green('Stored credentials removed.'));
    return;
  }
  const { values: saved } = await loadSecrets(ROOT);
  if (args.has('--check')) {
    console.log(bold('Checking stored credentials…'));
    await report(saved, config);
    return;
  }
  if (!process.stdin.isTTY) {
    console.error('Run this in an interactive terminal so secrets are typed, not piped. For servers, set the environment variables instead (see README).');
    process.exit(1);
  }

  console.log(bold('\nDXT360 AI setup'));
  console.log(dim(`Secrets are stored in ${hasKeychain() ? 'your macOS Keychain' : '.env.local with permissions 600'} and only the local server reads them.`));
  console.log(dim('They are never sent to the browser, written to logs, or committed to git.\n'));

  console.log(bold('1. DXT360 data API') + dim('  (same login the production app uses)'));
  console.log(dim('   Copy the three values from Render: dashboard.render.com > the production web service (srv-d76v1mdm5p6s73a68er0) > Environment.'));
  console.log(dim('   Click the eye icon to reveal a value, copy it, and paste it here. Pasted secrets show as * only.'));
  const next = {};
  next.DXT360_USERNAME = (await ask('   DXT360_USERNAME', { current: !!saved.DXT360_USERNAME })) || saved.DXT360_USERNAME;
  next.DXT360_PASSWORD = (await ask('   DXT360_PASSWORD', { hidden: true, current: !!saved.DXT360_PASSWORD })) || saved.DXT360_PASSWORD;
  next.DXT360_API_KEY = (await ask('   DXT360_API_KEY (the X-Apig-AppCode)', { hidden: true, current: !!saved.DXT360_API_KEY })) || saved.DXT360_API_KEY;

  console.log('\n' + bold('2. OpenRouter') + dim('  (create a key at openrouter.ai/keys; a spending limit on the key is a good idea)'));
  next.OPENROUTER_API_KEY = (await ask('   API key', { hidden: true, current: !!saved.OPENROUTER_API_KEY })) || saved.OPENROUTER_API_KEY;
  console.log('   Model for summaries, chat and reports:');
  MODELS.forEach((m, i) => console.log(`     ${i + 1}. ${m.label}${m.id === config.model ? dim('  (current)') : ''}`));
  const pick = Number.parseInt(await ask('   Choose 1-3', {}), 10);
  const model = MODELS[pick - 1]?.id || config.model;

  console.log('\n' + bold('3. Live figures and comments (optional)') + dim('  (Update engagements, Retrieve comments and Follow post in My Data; press Enter to skip)'));
  console.log(dim('   The production app uses the same names, so its values work here too (Render > srv-d76v1mdm5p6s73a68er0 > Environment).'));
  next.YOUTUBE_API_KEY = (await ask('   YOUTUBE_API_KEY (YouTube, free daily quota)', { hidden: true, current: !!saved.YOUTUBE_API_KEY })) || saved.YOUTUBE_API_KEY;
  next.TIKHUB_API_KEY = (await ask('   TIKHUB_API_KEY (TikTok and Instagram, about $0.002 a request)', { hidden: true, current: !!saved.TIKHUB_API_KEY })) || saved.TIKHUB_API_KEY;
  next.APIFY_API_KEY = (await ask('   APIFY_API_KEY (Facebook, about $0.005 a post and $0.0025 a comment)', { hidden: true, current: !!saved.APIFY_API_KEY })) || saved.APIFY_API_KEY;

  if (saved.DXT360_API_KEY && next.DXT360_API_KEY !== saved.DXT360_API_KEY) {
    console.log('\n' + red(bold('   CRITICAL: this is a different DXT360 API key.')));
    console.log(red('   All data in the app is reset when the key changes: posts, dashboards, reports, summaries, API keys and webhooks.'));
    console.log(red('   At the next start the app holds until an admin confirms the reset there. It cannot be undone after that.'));
    if ((await ask('   Type RESET to go on with the new key')) !== 'RESET') { console.log('Nothing saved.'); return; }
  }

  const ok = await report(next, { ...config, model });
  const values = Object.fromEntries(Object.entries(next).filter(([, v]) => v));
  if (!ok) {
    const yes = (await ask(red('\nSome checks failed. Save anyway? (y/N)'))).toLowerCase() === 'y';
    if (!yes) { console.log('Nothing saved.'); return; }
  }
  const where = await store(values);
  writeSettings({ model });
  console.log(green(`\nSaved to ${where}.`) + ` Model: ${model}`);
  console.log(`Start the app with ${bold('npm start')} and open http://127.0.0.1:${config.port}\n`);
}

async function report(creds, config) {
  let ok = true;
  process.stdout.write('\n   DXT360: ');
  if (!creds.DXT360_USERNAME || !creds.DXT360_PASSWORD || !creds.DXT360_API_KEY) { console.log(red('missing')); ok = false; }
  else {
    try {
      const r = await checkDxt(creds, config.dxtBaseUrl);
      console.log(green(`signed in, ${r.campaigns.length} campaigns`) + dim(` (${r.campaigns.slice(0, 6).map((c) => c.name).join(', ')}${r.campaigns.length > 6 ? ', …' : ''})`));
      console.log(dim(`     Newest page: ${r.sample} mentions${r.total != null ? ` of ${r.total.toLocaleString('en-US')}` : ''}. Channels: ${Object.entries(r.ch).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`));
      console.log(dim(`     sentiment_value_i values seen: ${Object.entries(r.sent).map(([k, v]) => `${k} ×${v}`).join(', ') || 'none'} (the app reads <0 negative, 0 neutral, >0 positive)`));
    } catch (e) { console.log(red(e.message)); ok = false; }
  }
  process.stdout.write('   OpenRouter: ');
  if (!creds.OPENROUTER_API_KEY) { console.log(red('missing')); ok = false; }
  else {
    try {
      const k = await createOpenRouter({ baseUrl: config.openrouterBaseUrl, apiKey: creds.OPENROUTER_API_KEY }).checkKey();
      if (k.ok) console.log(green('key accepted') + dim(k.limitRemaining != null ? ` (credit left on key: $${Number(k.limitRemaining).toFixed(2)})` : ' (no spending limit set on this key)'));
      else { console.log(red(`key rejected${k.status ? ` (${k.status})` : ''}`)); ok = false; }
    } catch { console.log(red('unreachable')); ok = false; }
  }
  // Presence only: checking these would use up quota or credit.
  console.log(dim(`   Live figures and comments: ${[['YouTube', 'YOUTUBE_API_KEY'], ['TikTok and Instagram', 'TIKHUB_API_KEY'], ['Facebook', 'APIFY_API_KEY']].map(([n, k]) => `${n} ${creds[k] ? 'key set' : 'no key'}`).join(', ')} (optional)`));
  return ok;
}

main().catch((e) => { console.error(e.message === 'cancelled' ? 'Cancelled.' : red(e.message)); process.exit(1); });
