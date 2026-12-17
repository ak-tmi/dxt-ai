// AI credits: what the app shows instead of money. Costs are kept in dollars underneath; one credit is one US cent.
// Shared by the pages and the server, so a figure reads the same everywhere.
export const CREDIT_USD = 0.01;
export const toCredits = (usd) => (Number(usd) || 0) / CREDIT_USD;
export const fromCredits = (n) => Math.round(Number(n) * CREDIT_USD * 1e6) / 1e6;
export function creditsNumber(usd) {
  const c = toCredits(usd);
  if (c > 0 && c < 0.05) return '<0.1';
  const r = Math.round(c * 10) / 10;
  return r >= 10 || Number.isInteger(r) ? Math.round(c).toLocaleString('en-US') : r.toFixed(1);
}
export const fmtCredits = (usd) => { const n = creditsNumber(usd); return `${n} ${n === '1' ? 'credit' : 'credits'}`; };
