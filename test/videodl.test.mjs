import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { downloadUrl, fileName, createVideoDownloads } from '../src/server/videodl.mjs';

const post = (video, url, extra = {}) => ({ id: 'abcdef0123456789', publishedAt: '2026-12-18T01:00:00Z', handle: '@some_brand', url, media: { video }, ...extra });

test('video download: only a stored post\'s video on the five platforms, never another address', () => {
  assert.equal(downloadUrl(post({ kind: 'youtube', id: 'dQw4w9WgXcQ' }, null)), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(downloadUrl(post({ kind: 'tiktok' }, 'https://www.tiktok.com/@a/video/1')), 'https://www.tiktok.com/@a/video/1');
  assert.equal(downloadUrl(post({ kind: 'instagram' }, 'https://www.instagram.com/reel/X/')), 'https://www.instagram.com/reel/X/');
  assert.equal(downloadUrl(post({ kind: 'facebook' }, 'https://www.facebook.com/reel/1/')), 'https://www.facebook.com/reel/1/');
  assert.equal(downloadUrl(post({ kind: 'file', src: 'https://video.twimg.com/amplify_video/1/vid/a.mp4' }, 'http://twitter.com/a/status/1')), 'https://video.twimg.com/amplify_video/1/vid/a.mp4', 'X: the file on X\'s video host');
  assert.equal(downloadUrl(post({ kind: 'file', src: 'https://evil.example/a.mp4' }, 'http://twitter.com/a/status/1')), 'https://twitter.com/a/status/1', 'X: another host\'s file is not used; http becomes https');
  assert.equal(downloadUrl(post({ kind: 'tiktok' }, 'https://tiktok.com.evil.example/v')), null, 'look-alike host');
  assert.equal(downloadUrl(post({ kind: 'tiktok' }, 'file:///etc/passwd')), null);
  assert.equal(downloadUrl(post({ kind: 'youtube', id: '../../x' }, null)), null);
  assert.equal(downloadUrl({ id: 'x', media: {} }), null, 'no video');
});

test('video download: the file name keeps to safe characters', () => {
  assert.equal(fileName(post({ kind: 'tiktok' }, '')), 'TikTok-2026-12-18-some_brand-abcdef012345.mp4');
  const n = fileName(post({ kind: 'youtube', id: 'x' }, '', { handle: '../../etc/"passwd";\r\n' }), 'mp4');
  assert.match(n, /^[\w.-]+\.mp4$/); assert.ok(!n.includes('..'));
  assert.equal(fileName(post({ kind: 'facebook' }, ''), 'exe;rm'), 'Facebook-2026-12-18-some_brand-abcdef012345.mp4', 'odd extensions become mp4');
});

// A stand-in for yt-dlp: -J prints a description, otherwise it writes a small mp4-like file to stdout.
function fakeBin(dir, { fail = false } = {}) {
  const p = path.join(dir, 'yt-dlp');
  fs.writeFileSync(p, `#!/bin/sh
for a in "$@"; do [ "$a" = "-J" ] && J=1; done
${fail ? 'echo "ERROR: [TikTok] 1: This video is private" >&2; exit 1' : ''}
if [ "$J" = "1" ]; then echo '{"title":"A test video","duration":61,"requested_downloads":[{"ext":"mp4","height":720,"filesize":1234}]}'; else printf '\\000\\000\\000\\030ftypmp42-test-bytes'; fi
`, { mode: 0o755 });
  return p;
}
function fakeRes() {
  const r = new EventEmitter(); r.chunks = []; r.headers = null;
  r.writeHead = (s, h) => { r.status = s; r.headers = h; }; r.write = (c) => { r.chunks.push(Buffer.from(c)); return true; };
  r.end = (c) => { if (c) r.chunks.push(Buffer.from(c)); r.writableEnded = true; r.emit('finish'); r.emit('close'); }; r.destroy = () => r.emit('close');
  return r;
}

test('video download: describes the file, then streams it as an attachment; a refusal reads plainly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vdl-'));
  try {
    const m = post({ kind: 'tiktok' }, 'https://www.tiktok.com/@a/video/1');
    const dl = createVideoDownloads({ bin: fakeBin(dir), log: { info() {} } });
    const i = await dl.info(m);
    assert.deepEqual([i.available, i.title, i.duration, i.height, i.sizeBytes, i.tooBig, i.file], [true, 'A test video', 61, 720, 1234, false, 'TikTok-2026-12-18-some_brand-abcdef012345.mp4']);
    const res = fakeRes();
    const done = new Promise((r) => res.on('finish', r));
    assert.equal(dl.stream(m, new EventEmitter(), res), null);
    await done;
    assert.equal(res.status, 200); assert.equal(res.headers['Content-Type'], 'video/mp4');
    assert.equal(res.headers['Content-Disposition'], 'attachment; filename="TikTok-2026-12-18-some_brand-abcdef012345.mp4"');
    assert.equal(Buffer.concat(res.chunks).subarray(4, 8).toString(), 'ftyp');
    assert.equal(dl.stream({ id: 'x', media: {} }, new EventEmitter(), fakeRes()).status, 404, 'no video');
    const bad = createVideoDownloads({ bin: fakeBin(fs.mkdtempSync(path.join(dir, 'b-')), { fail: true }), log: { info() {} } });
    const b = await bad.info(m);
    assert.equal(b.available, false); assert.match(b.reason, /not available/);
    const bot = createVideoDownloads({ bin: (() => { const d2 = fs.mkdtempSync(path.join(dir, 'c-')); const p = path.join(d2, 'yt-dlp'); fs.writeFileSync(p, '#!/bin/sh\necho "ERROR: [youtube] x: Sign in to confirm you\u2019re not a bot. Use --cookies" >&2; exit 1\n', { mode: 0o755 }); return p; })(), log: { info() {} } });
    assert.match((await bot.info(post({ kind: 'youtube', id: 'dQw4w9WgXcQ' }, null))).reason, /YouTube refuses downloads to this server/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
