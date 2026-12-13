export const ngn = (n) => "₦" + Math.round(n || 0).toLocaleString("en-NG");
export const today = () => new Date().toLocaleDateString("en-CA");
export const dstr = (d) => new Date(Date.now() - d * 864e5).toLocaleDateString("en-CA");
export const ls = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "" + Math.random().toString(36).slice(2)).replace(/-/g, "").slice(0, 32);

/** Every entry the user can see: synced entries overlaid with the offline queue (queue wins). */
export const allEntries = (S) => {
  const m = new Map(S.entries.map((e) => [e.id, e]));
  S.queue.forEach((e) => m.set(e.id, e));
  return [...m.values()].filter((e) => !e.del).sort((a, b) => b.ts - a.ts);
};

const isSale = (x) => x.type === "sale" || (x.type === "debt" && x.paid);

export function sumUp(list) {
  let s = 0, e = 0, c = 0, tr = 0;
  list.forEach((x) => {
    if (x.type === "expense") e += x.amount;
    else if (isSale(x)) { s += x.amount; x.method === "transfer" ? (tr += x.amount) : (c += x.amount); }
  });
  return { s, e, c, tr };
}

export function totals(list) {
  const t = today(), a = list.filter((e) => e.date === t);
  const owing = list.filter((x) => x.type === "debt" && !x.paid);
  return { a, ...sumUp(a), owing, owed: owing.reduce((n, x) => n + x.amount, 0) };
}

export function stockLeft(S, i) {
  let q = i.qty;
  S.queue.forEach((e) => { if (e.itemId === i.id && e.qty && !S.entries.some((x) => x.id === e.id)) q -= e.qty; });
  return Math.round(q * 100) / 100;
}

export const daysLeft = (u) =>
  Math.max(0, Math.ceil((Math.max(u.trialEnds, u.paidUntil || 0) - Date.now()) / 864e5));

export const parseAmount = (t) => {
  const m = String(t || "").match(/(?:₦|NGN|N)\s?(\d[\d,]*(?:\.\d+)?)/i);
  return m ? Math.round(parseFloat(m[1].replace(/,/g, ""))) : 0;
};

/** WhatsApp wants international digits only: 0803... becomes 234803... */
export const waNumber = (p) => {
  const d = String(p || "").replace(/\D/g, "");
  if (!d) return "";
  return d.startsWith("234") ? d : d.startsWith("0") ? "234" + d.slice(1) : d.length === 10 ? "234" + d : d;
};

/* ---- Passes. Keep in sync with PLANS in netlify/lib/core.mjs (the server is the source of truth). ---- */
export const DAILY = 100; // ₦ per day
export const TRIAL_DAYS = 7;
export const PLAN_LIST = [
  { id: "daily", name: "1 Day", price: 100, days: 1, note: "1 day of full access" },
  { id: "weekly", name: "1 Week", price: 665, days: 7, note: "7 days · 5% off", save: "SAVE ₦35" },
  { id: "monthly", name: "1 Month", price: 2700, days: 30, note: "30 days · 10% off", save: "SAVE ₦300" },
  { id: "quarterly", name: "3 Months", price: 7650, days: 90, note: "90 days · 15% off", save: "SAVE ₦1,350" },
  { id: "halfyear", name: "6 Months", price: 14400, days: 180, note: "180 days · 20% off", save: "SAVE ₦3,600" },
  { id: "yearly", name: "1 Year", price: 25550, days: 365, note: "365 days · 30% off", save: "SAVE ₦10,950 · BEST VALUE" },
];

/** What a pass costs after spending referral free days (1 day = ₦100). Mirrors applyCredit() on the server. */
export function quote(price, credit = 0) {
  let use = Math.min(Math.max(0, credit | 0), Math.ceil(price / DAILY));
  while (use > 0) { const left = price - use * DAILY; if (left <= 0 || left >= 50) break; use--; }
  return { use, pay: Math.max(0, price - use * DAILY) };
}

export const SUPPORT = { phone: "08122330375", email: "kobodesk@gmail.com" };
export const REFEREE_BONUS_DAYS = 7; // keep in sync with REFEREE_BONUS_DAYS on the server

/** True while the shop has trial or paid time left. Checked against the clock (not just the last server reply) so an expired pass locks the app even offline. */
export const isActive = (u) => !!u && u.active !== false && Math.max(u.trialEnds || 0, u.paidUntil || 0) > Date.now();
