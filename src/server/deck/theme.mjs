// The brand theme of a report: the client's colour, name and logo, and the neutrals that go with them.
// Colours are used by name everywhere, so a change of brand colour restyles every page and both slide files.
export const NEUTRALS = { ink: '16181D', muted: '5B616B', soft: 'F3F4F6', line: 'D9DCE1', grey: 'AEB4BC', neutral: 'D3D7DC', white: 'FFFFFF', pos: '1E7F5C', neg: 'B4530A' };
export const FONT = 'Arial'; // in PowerPoint, Google Slides and Keynote alike, so line breaks hold everywhere

const lum = (hex) => { const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const luminance = lum;
// a mixed with b: t = 0 is a, t = 1 is b.
export const mix = (a, b, t) => [0, 2, 4].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const isHex = (s) => /^[0-9A-F]{6}$/i.test(String(s || ''));
// A pale brand colour (yellow, mint) is darkened until text in it can be read on white (4.5:1).
export function readable(hex) {
  let c = hex.toUpperCase();
  for (let i = 0; i < 24 && contrast(c, 'FFFFFF') < 4.5; i++) c = [0, 2, 4].map((k) => Math.round(parseInt(c.slice(k, k + 2), 16) * 0.94).toString(16).padStart(2, '0')).join('').toUpperCase();
  return c;
}
// Paler steps of the brand colour for tables shaded by size, worked out the way PowerPoint does it (luminance kept
// times `mod`, plus the rest), so the page and the slide files show the same shade.
export const TINTS = { p1: 12, p2: 28, p3: 48 };
export function tint(hex, mod) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, h = !d ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const L = l * (mod / 100) + 1 - mod / 100, c = (1 - Math.abs(2 * L - 1)) * s, x = c * (1 - Math.abs((h % 2) - 1)), m = L - c / 2;
  return [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
export function makeTheme({ name, color }) {
  const primary = readable(isHex(color) ? color : '1F4E79');
  return { name, font: FONT, colors: { ...NEUTRALS, primary, ...Object.fromEntries(Object.entries(TINTS).map(([k, mod]) => [k, tint(primary, mod)])) } };
}

// Size and type of a picture, read from its first bytes. Only JPEG and PNG go into the slide files.
export function imageInfo(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504E47) return { type: 'png', mime: 'image/png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf.length > 4 && buf[0] === 0xFF && buf[1] === 0xD8) {
    for (let i = 2; i + 9 < buf.length;) {
      if (buf[i] !== 0xFF) { i++; continue; }
      const m = buf[i + 1];
      if (m === 0xFF) { i++; continue; }
      if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) return { type: 'jpeg', mime: 'image/jpeg', w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
      i += m === 0x01 || (m >= 0xD0 && m <= 0xD9) ? 2 : 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}
