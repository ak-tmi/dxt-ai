// Reading Office files without dependencies: the zip container and its XML parts. Files come from outside, so every
// size is capped, entity declarations are refused, and nothing in a file can name a path on this computer.
import zlib from 'node:zlib';
import { HttpError } from '../http.mjs';

const MAX_ENTRIES = 6000, MAX_XML = 12 * 1024 * 1024, MAX_TOTAL = 160 * 1024 * 1024;
const broken = () => new HttpError(400, 'This file could not be read as a PowerPoint file. Save it again as .pptx and upload that.');

export function openZip(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw broken();
  const n = buf.readUInt16LE(end + 10), files = new Map(); let at = buf.readUInt32LE(end + 16), left = MAX_TOTAL;
  if (n > MAX_ENTRIES || at >= buf.length) throw broken();
  for (let i = 0; i < n; i++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw broken();
    const nl = buf.readUInt16LE(at + 28), name = buf.toString('utf8', at + 46, at + 46 + nl);
    files.set(name.replace(/^\/+/, ''), { method: buf.readUInt16LE(at + 10), crypt: buf.readUInt16LE(at + 8) & 1, size: buf.readUInt32LE(at + 20), full: buf.readUInt32LE(at + 24), at: buf.readUInt32LE(at + 42) });
    at += 46 + nl + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  function read(name, max = MAX_XML) {
    const f = files.get(name); if (!f) return null;
    if (f.crypt) throw new HttpError(400, 'This file is protected with a password. Remove the password and upload it again.');
    if (f.full > max || f.at + 30 > buf.length || buf.readUInt32LE(f.at) !== 0x04034b50) return null;
    const from = f.at + 30 + buf.readUInt16LE(f.at + 26) + buf.readUInt16LE(f.at + 28), raw = buf.subarray(from, from + f.size);
    let out; try { out = f.method === 0 ? raw : f.method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: max }) : null; } catch { return null; }
    if (!out) return null;
    left -= out.length; if (left < 0) throw new HttpError(400, 'This file is too large once unpacked.');
    return out;
  }
  return { names: [...files.keys()], has: (n2) => files.has(n2), read };
}

const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (s) => (s.includes('&') ? s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{1,8});/gi, (m, e) => { if (e[0] !== '#') return ENT[e] ?? ''; const c = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return c > 0 && c <= 0x10FFFF && !(c >= 0xD800 && c <= 0xDFFF) ? String.fromCodePoint(c) : ''; }) : s);

// A small tree: { n: name without prefix, a: attributes (r:id keeps its prefix), c: children, t: text }.
export function parseXml(buf) {
  const src = buf.toString('utf8').replace(/^﻿/, ''), root = { n: '#', a: {}, c: [], t: '' }, stack = [root];
  if (/<!(DOCTYPE|ENTITY)/i.test(src)) throw broken();
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:"[^"]*"|'[^']*'|[^>"'/]|\/(?!>))*)(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(src));) {
    const top = stack[stack.length - 1];
    if (m[6] !== undefined) { if (top.n === 't') top.t += decode(m[6]); continue; }
    if (m[1] !== undefined) { top.t += m[1]; continue; }
    if (!m[3]) continue;
    const name = m[3].slice(m[3].indexOf(':') + 1);
    if (m[2]) { if (stack.length > 1) stack.pop(); continue; }
    const node = { n: name, a: {}, c: [], t: '' };
    for (const [, k, , v1, v2] of m[4].matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) node.a[k.startsWith('r:') ? k : k.slice(k.indexOf(':') + 1)] = decode(v1 ?? v2 ?? '');
    top.c.push(node); if (!m[5]) { if (stack.length > 250) throw broken(); stack.push(node); }
  }
  return root.c[0] || root;
}
export const kid = (x, n) => x?.c.find((y) => y.n === n);
export const kids = (x, n) => (x ? x.c.filter((y) => y.n === n) : []);
export const path = (x, ...ns) => ns.reduce((y, n) => kid(y, n), x);
