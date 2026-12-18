// Video download: saves a post's video to the user's computer through yt-dlp (https://github.com/yt-dlp/yt-dlp), which
// reads YouTube, TikTok, Instagram, Facebook and X. The program is not an npm package: it is the standalone build in
// <project>/bin/yt-dlp (or YTDLP_PATH), fetched by hand locally and by the Render build command.
//
// - Only the video of a stored post, never an address sent by the browser, and only on the five platforms' hosts.
// - One file, no merging (there is no ffmpeg here): mp4 when there is one, at most 1080 lines. For YouTube that is
//   the 360p file YouTube still offers whole; its better qualities come as separate sound and picture.
// - yt-dlp is started without a shell, with its own config files ignored, and stopped when the browser goes away,
//   when it takes too long or when the file passes the size limit.
// - The platforms' terms may not allow downloading their videos; the confirmation in the app says so.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HOSTS = /^(?:[\w-]+\.)*(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|twimg\.com)$/i;
const FORMAT = 'best[ext=mp4][height<=1080]/best[height<=1080]/best[ext=mp4]/best';
export const PLATFORM = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', file: 'X', x: 'X' };

// The address yt-dlp should read for a post's video, or null when the post has none it may fetch.
export function downloadUrl(m) {
  const v = m?.media?.video;
  if (!v) return null;
  const u = v.kind === 'youtube' && /^[\w-]{6,20}$/.test(v.id || '') ? `https://www.youtube.com/watch?v=${v.id}`
    // X: the video file on X's own video host (as for the video analysis), else the post.
    : v.kind === 'file' ? (/^https:\/\/video\.twimg\.com\//.test(v.src || '') ? v.src : m.url) : (m.url || v.href);
  try {
    const x = new URL(String(u || '').replace(/^http:\/\//i, 'https://'));
    return x.protocol === 'https:' && HOSTS.test(x.hostname) ? x.href : null;
  } catch { return null; }
}

// A file name for the download: platform, date, author, id; nothing that could leave the folder.
export function fileName(m, ext = 'mp4') {
  const v = m.media?.video || {};
  const bits = [PLATFORM[v.kind] || 'video', (m.publishedAt || '').slice(0, 10), String(m.handle || m.author || '').replace(/^@+/, ''), m.id.slice(0, 12)];
  const base = bits.filter(Boolean).join('-').normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/\.{2,}/g, '.').replace(/_+/g, '_').replace(/^[_.-]+|[_.-]+$/g, '').slice(0, 100);
  return `${base || 'video'}.${/^[a-z0-9]{2,5}$/.test(ext) ? ext : 'mp4'}`;
}

export function createVideoDownloads({ config = {}, log = console, bin: binOverride } = {}) {
  const maxBytes = (config.videoDownloadMaxMb || 500) * 1024 * 1024;
  const find = () => {
    for (const p of [binOverride, config.ytdlpPath, path.join(ROOT, 'bin', 'yt-dlp')]) if (p && fs.existsSync(p)) return p;
    return null;
  };
  const args = (more) => ['--ignore-config', '--no-cache-dir', '--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '30',
    // YouTube needs a JavaScript runtime; the one running this app will do.
    '--js-runtimes', `node:${process.execPath}`, ...more];
  const infoCache = new Map(); // url -> { at, info }
  let running = 0;

  // Title, length and the file that would be saved; read from the platform, nothing downloaded.
  async function info(m) {
    const bin = find(); if (!bin) return { available: false, reason: 'The video downloader (yt-dlp) is not installed on this server.' };
    const url = downloadUrl(m); if (!url) return { available: false, reason: 'This post has no video that can be downloaded.' };
    const hit = infoCache.get(url); if (hit && Date.now() - hit.at < 10 * 60_000) return hit.info;
    const out = await new Promise((resolve) => {
      const p = spawn(bin, args(['-J', '-f', FORMAT, '--', url]), { stdio: ['ignore', 'pipe', 'pipe'] });
      let o = '', e = '';
      const t = setTimeout(() => p.kill('SIGKILL'), 90_000);
      p.stdout.on('data', (d) => { if (o.length < 20e6) o += d; });
      p.stderr.on('data', (d) => { if (e.length < 20e3) e += d; });
      p.on('error', (err) => { clearTimeout(t); resolve({ err: err.message }); });
      p.on('close', (code) => { clearTimeout(t); resolve(code === 0 ? { o } : { err: (e.trim().split('\n').filter((l) => /^ERROR/.test(l)).pop() || e.trim().split('\n').pop() || `stopped (${code})`) }); });
    });
    let res;
    if (out.err) res = { available: false, reason: readable(out.err) };
    else {
      let d; try { d = JSON.parse(out.o); } catch { d = null; }
      if (!d) res = { available: false, reason: 'The platform did not describe this video.' };
      else {
        const f = (d.requested_downloads || [d])[0] || {};
        const size = f.filesize || f.filesize_approx || null;
        res = { available: true, platform: PLATFORM[m.media?.video?.kind] || 'Video', title: String(d.title || '').slice(0, 200), duration: Number(d.duration) || null,
          height: f.height || null, ext: f.ext || 'mp4', sizeBytes: size, tooBig: size ? size > maxBytes : false, maxMb: maxBytes / 1024 / 1024, file: fileName(m, f.ext || 'mp4') };
      }
    }
    infoCache.set(url, { at: Date.now(), info: res });
    if (infoCache.size > 500) infoCache.delete(infoCache.keys().next().value);
    return res;
  }

  // Sends the video to the browser as it arrives from the platform (nothing is kept on this server).
  function stream(m, req, res, { onDone } = {}) {
    const bin = find(); const url = downloadUrl(m);
    if (!bin || !url) return { status: 404, message: !bin ? 'The video downloader is not installed on this server.' : 'This post has no video that can be downloaded.' };
    if (running >= 2) return { status: 429, message: 'Two videos are downloading already. Try again when one has finished.' };
    running++;
    const p = spawn(bin, args(['-f', FORMAT, '--max-filesize', String(maxBytes), '-o', '-', '--', url]), { stdio: ['ignore', 'pipe', 'pipe'] });
    let sent = 0, started = false, err = '', ended = false;
    const finish = (ok, why) => {
      if (ended) return; ended = true; running--; clearTimeout(timer);
      if (p.exitCode === null) p.kill('SIGKILL');
      log.info?.(`video download ${ok ? 'done' : 'stopped'}: ${PLATFORM[m.media?.video?.kind] || 'video'} ${m.id} ${(sent / 1e6).toFixed(1)} MB${why ? ` (${why})` : ''}`);
      onDone?.({ ok, bytes: sent });
    };
    const timer = setTimeout(() => { finish(false, 'took longer than 15 minutes'); res.destroy(); }, 15 * 60_000);
    p.stderr.on('data', (d) => { if (err.length < 20e3) err += d; });
    p.stdout.on('data', (chunk) => {
      if (!started) {
        started = true;
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Disposition': `attachment; filename="${fileName(m)}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      }
      sent += chunk.length;
      if (sent > maxBytes) { finish(false, 'over the size limit'); res.destroy(); return; }
      if (!res.write(chunk)) { p.stdout.pause(); res.once('drain', () => p.stdout.resume()); }
    });
    p.on('error', (e) => { if (!started) res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end(); finish(false, e.message); });
    p.on('close', (code) => {
      if (code === 0 && started) { res.end(); finish(true); return; }
      const why = readable(err.trim().split('\n').filter((l) => /^ERROR/.test(l)).pop() || `stopped (${code})`);
      if (!started) { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(why); } else res.destroy();
      finish(false, why);
    });
    res.on('close', () => { if (!ended) finish(false, 'the browser stopped the download'); });
    return null;
  }

  return { info, stream, installed: () => !!find() };
}

// yt-dlp's error lines, shortened to what a user can act on.
function readable(s) {
  const t = String(s || '').replace(/^ERROR:\s*/, '').replace(/\[[\w:]+\]\s*[\w-]+:\s*/, '').trim();
  // YouTube refuses many data-centre servers (Render's included) with "Sign in to confirm you're not a bot".
  if (/not a bot/i.test(t)) return 'YouTube refuses downloads to this server (it takes it for a bot). Download it from the app running on your own computer instead.';
  if (/removed|unavailable|not available|private/i.test(t)) return `The platform says the video is not available (${t.slice(0, 120)}).`;
  if (/log ?in|sign ?in|cookies|age/i.test(t)) return 'The platform only shows this video to signed-in users, so it cannot be downloaded here.';
  if (/max-filesize|larger than max/i.test(t)) return 'The video is larger than the download limit.';
  return t.slice(0, 200) || 'The video could not be read.';
}
