#!/usr/bin/env node
// Run the app against the local mock (synthetic data, canned AI) so you can try it without any keys.
import { startMock } from './mock-dxt360.mjs';
import { createServer } from '../src/server/index.mjs';
import path from 'node:path';
import { DATA_DIR, ROOT } from '../src/server/config.mjs';
import { appEnv } from '../src/server/secrets.mjs';

const mockPort = Number(process.env.MOCK_PORT || 5361);
await startMock(mockPort);
const own = appEnv(ROOT);
const env = {
  ...own,
  // Without sign-in accounts in the environment the mock opens without sign-in: its data is synthetic.
  LOGIN: own.LOGIN ?? (own.LOGIN_PASSWORD || own.ADMIN_PASSWORD ? '1' : '0'),
  DEMO_MODE: '1',
  PORT: process.env.PORT || '5360',
  DXT360_BASE_URL: `http://127.0.0.1:${mockPort}`,
  OPENROUTER_BASE_URL: `http://127.0.0.1:${mockPort}/openrouter`,
  YOUTUBE_API_BASE_URL: `http://127.0.0.1:${mockPort}/youtube`,
};
// Mock credentials are injected directly; the Keychain is not read or written in mock mode.
const secrets = { values: { DXT360_USERNAME: 'mock', DXT360_PASSWORD: 'mock', DXT360_API_KEY: 'mock', OPENROUTER_API_KEY: 'mock', YOUTUBE_API_KEY: 'mock' }, sources: { DXT360_USERNAME: 'mock', DXT360_PASSWORD: 'mock', DXT360_API_KEY: 'mock', OPENROUTER_API_KEY: 'mock' } };
const app = await createServer({ env, secrets, storeFile: path.join(DATA_DIR, 'mock.db') });
app.server.listen(app.config.port, '127.0.0.1', () => console.log(`Mock mode: http://127.0.0.1:${app.config.port}  (synthetic data, canned AI replies)`));
