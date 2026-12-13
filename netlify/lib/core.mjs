import { getStore } from "@netlify/blobs";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import webpush from "web-push";

export const DAY = 864e5;
/* ---- Pricing (kobo). Daily is the base rate; longer passes are discounted. ---- */
export const DAILY_KOBO = 10000; // ₦100
export const PLANS = {
  daily: { kobo: DAILY_KOBO, days: 1 },
  weekly: { kobo: 66500, days: 7 }, // 5% off
  monthly: { kobo: 270000, days: 30 }, // 10% off
  quarterly: { kobo: 765000, days: 90 }, // 15% off
  halfyear: { kobo: 1440000, days: 180 }, // 20% off
  yearly: { kobo: 2555000, days: 365 }, // 30% off
};
export const TRIAL_DAYS = 7;
export const REFEREE_BONUS_DAYS = 7; // extra trial days for someone who signs up with a referral code (set 0 to switch off)
export const REFERRALS_PER_REWARD = 5; // genuine referrals: phone verified by OTP and has paid for a weekly pass or longer
export const REFERRER_REWARD_DAYS = 7; // free days, queued after the current trial or pass ends
export const MIN_CHARGE_KOBO = 5000; // Paystack will not charge less than ₦50

/** Spend referral free days against a price. Whole days only; never leaves a card charge below the minimum. */
export function applyCredit(kobo, credit) {
  let use = Math.min(Math.max(0, credit | 0), Math.ceil(kobo / DAILY_KOBO));
  while (use > 0) {
    const left = kobo - use * DAILY_KOBO;
    if (left <= 0 || left >= MIN_CHARGE_KOBO) break;
    use--;
  }
  return { use, kobo: Math.max(0, kobo - use * DAILY_KOBO) };
}
export const STAFF = {
  owner: { role: "admin", sha: "4628d2ad76ecd85d4f065915a1421000c7e9b30b2fc7ce08fd2bb4fae3363006" },
  staff: { role: "it", sha: "705f0d8924237efc74170cc4f11ae33f5cce63bb67d25d3701047c011e6a0358" },
};
export const env = (k) => process.env[k] || "";
export const store = (n) => getStore({ name: n, consistency: "strong" });

export class HttpError extends Error { constructor(s, m) { super(m); this.s = s; } }
export const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
export const body = async (req) => {
  const t = await req.text();
  if (!t) return {};
  try { return JSON.parse(t); } catch { throw new HttpError(400, "Invalid JSON body"); }
};
export const str = (v, n) => String(v ?? "").trim().slice(0, n);
export const num = (v, min, max) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, "Invalid number");
  return Math.round(n * 100) / 100;
};
export const phoneOf = (v, optional = false) => {
  let p = String(v || "").replace(/\D/g, "");
  if (!p && optional) return "";
  if (p.startsWith("0")) p = "234" + p.slice(1);
  if (!/^234[789]\d{9}$/.test(p)) throw new HttpError(400, "Enter a valid Nigerian phone number");
  return p;
};
export const normPhone = (p) => {
  let d = String(p || "").replace(/\D/g, "");
  if (d.startsWith("234") && d.length === 13) d = "0" + d.slice(3);
  return d;
};
export const wat = (t = Date.now()) => new Date(t + 36e5).toISOString().slice(0, 10);
export const activeUntil = (o) => Math.max(o.trialEnds || 0, o.paidUntil || 0);
/** Start or renew a paid pass. Any unused free-trial time is dropped: the pass counts from now (or from the end of the current pass when renewing early). */
export const startPass = (u, n) => {
  u.trialEnds = Math.min(u.trialEnds || 0, Date.now());
  u.paidUntil = Math.max(Date.now(), u.paidUntil || 0) + n * DAY;
};
/** A paid pass replaces the free trial: if a pass is running, any leftover trial time is removed (also cleans up accounts that subscribed before this rule). Returns true when it changed the record. */
export const dropTrial = (o) => {
  if ((o.paidUntil || 0) > Date.now() && (o.trialEnds || 0) > Date.now()) { o.trialEnds = Date.now(); return true; }
  return false;
};
export const addDays = (u, n) => { u.paidUntil = Math.max(Date.now(), u.paidUntil || 0, u.trialEnds || 0) + n * DAY; };
export const ipOf = (req) => (req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "x").split(",")[0].trim();
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export const pub = (u, owner = u) => ({
  phone: u.phone, name: u.name || "", shop: owner.shop, address: owner.address || "", shopPhone: owner.shopPhone || "", role: u.role === "staff" ? "staff" : "owner",
  trialEnds: owner.trialEnds, paidUntil: owner.paidUntil || 0, active: activeUntil(owner) > Date.now(),
  refProgress: u.role === "staff" ? 0 : owner.refProgress || 0, refCode: u.role === "staff" ? "" : owner.refCode || "", refCredit: u.role === "staff" ? 0 : owner.refCredit || 0, remind: !!owner.remind,
  bio: (u.bio || []).length,
});

export async function authed(req) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  let u = null;
  try {
    const { sub } = jwt.verify(t, env("JWT_SECRET"));
    if (!String(sub).startsWith("staff:")) u = await store("users").get(sub, { type: "json" });
  } catch {}
  if (!u) throw new HttpError(401, "Please log in again");
  const owner = u.role === "staff" ? await store("users").get(u.owner, { type: "json" }) : u;
  if (!owner) throw new HttpError(401, "Please log in again");
  if (u.suspended || owner.suspended) throw new HttpError(403, "Account suspended. Please contact support.");
  if (dropTrial(owner)) await store("users").setJSON(owner.phone, owner);
  return { u, owner, shop: owner.phone, isOwner: u.role !== "staff" };
}

function envStaff() {
  const map = {};
  try {
    for (const [p, c] of Object.entries(JSON.parse(env("ADMIN_ACCOUNTS_JSON") || "{}"))) {
      const k = normPhone(p);
      if (k && c && c.password) map[k] = { password: String(c.password).trim(), role: c.role === "it" ? "it" : "admin" };
    }
  } catch {}
  const pw = env("ADMIN_PASSWORD").trim();
  for (const p of (env("ADMIN_PHONES") || env("ADMIN_PHONE")).split(",").map(normPhone).filter(Boolean)) if (!map[p] && pw) map[p] = { password: pw, role: "admin" };
  return map;
}

// returns null (no such staff), {ok:false} (wrong password) or {ok:true,key,role}
export async function staffCheck(idRaw, pw) {
  const id = String(idRaw || "").trim().toLowerCase();
  let acct = null;
  if (STAFF[id]) acct = { key: id, role: STAFF[id].role, sha: STAFF[id].sha };
  else { const k = normPhone(id), e = envStaff()[k]; if (e) acct = { key: k, role: e.role, pw: e.password }; }
  if (!acct) return null;
  const locks = store("locks"), l = (await locks.get(acct.key, { type: "json" })) || {};
  if ((l.until || 0) > Date.now()) throw new HttpError(429, "Too many attempts. Try again in 15 minutes.");
  const ok = acct.sha ? safeEq(crypto.createHash("sha256").update(String(pw)).digest("hex"), acct.sha) : safeEq(String(pw).trim(), acct.pw);
  if (!ok) {
    const fails = (l.fails || 0) + 1;
    await locks.setJSON(acct.key, fails >= 5 ? { fails: 0, until: Date.now() + 15 * 60e3 } : { fails });
    return { ok: false };
  }
  if (l.fails || l.until) await locks.setJSON(acct.key, {});
  return { ok: true, key: acct.key, role: acct.role };
}

export async function track(kind, who = "", extra = {}, opts = {}) {
  try {
    const { evt = true, n = 1 } = opts, s = store("stats"), k = "d:" + wat(), d = (await s.get(k, { type: "json" })) || {};
    d[kind] = (d[kind] || 0) + n;
    if (extra.kobo) d.kobo = (d.kobo || 0) + extra.kobo;
    await s.setJSON(k, d);
    if (evt) await store("events").setJSON(String(Date.now()).padStart(13, "0") + "-" + crypto.randomUUID().slice(0, 5), { at: Date.now(), kind, who, ...extra });
  } catch (e) { console.error("track failed", e); }
}
export async function markActive(shop) {
  try {
    const s = store("act"), k = "a:" + wat(), a = (await s.get(k, { type: "json" })) || [];
    if (!a.includes(shop)) { a.push(shop); await s.setJSON(k, a.slice(-5000)); }
  } catch {}
}
export async function rateLimit(key, max, ms) {
  const s = store("rl"), k = key.replace(/[^\w:.-]/g, "_").slice(0, 120), now = Date.now();
  const r = (await s.get(k, { type: "json" })) || { n: 0, exp: now + ms };
  if (r.exp < now) { r.n = 0; r.exp = now + ms; }
  if (++r.n > max) throw new HttpError(429, "Too many attempts. Please wait a while and try again.");
  await s.setJSON(k, r);
}

export async function sendWaOtp(to, code) {
  const r = await fetch(`https://graph.facebook.com/v20.0/${env("WHATSAPP_PHONE_ID")}/messages`, {
    method: "POST", headers: { authorization: "Bearer " + env("WHATSAPP_TOKEN"), "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name: env("WHATSAPP_OTP_TEMPLATE"), language: { code: env("WHATSAPP_OTP_LANG") || "en" }, components: [
      { type: "body", parameters: [{ type: "text", text: code }] },
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] }] } }),
  });
  if (!r.ok) throw new HttpError(502, "Could not send the WhatsApp code. Try SMS.");
}
export async function sendSms(to, text) {
  const r = await fetch("https://api.ng.termii.com/api/sms/send", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ to, from: env("TERMII_SENDER_ID") || "KoboDesk", sms: text, type: "plain", channel: env("TERMII_CHANNEL") || "dnd", api_key: env("TERMII_API_KEY") }),
  });
  if (!r.ok) throw new HttpError(502, "Could not send SMS right now. Please try again.");
}
export async function sendWhatsApp(to, shop) {
  const tok = env("WHATSAPP_TOKEN"), id = env("WHATSAPP_PHONE_ID");
  if (!tok || !id) throw new HttpError(503, "WhatsApp reminders are not set up yet.");
  const r = await fetch(`https://graph.facebook.com/v20.0/${id}/messages`, {
    method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name: env("WHATSAPP_TEMPLATE") || "daily_close_reminder", language: { code: env("WHATSAPP_LANG") || "en" }, components: [{ type: "body", parameters: [{ type: "text", text: shop }] }] } }),
  });
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new HttpError(502, (d.error && d.error.message) || "WhatsApp send failed"); }
      }
  

// ---- Web Push (needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and optionally VAPID_SUBJECT in Netlify env vars)
export const pushReady = () => !!(env("VAPID_PUBLIC_KEY") && env("VAPID_PRIVATE_KEY"));
export async function sendPush(ownerPhone, payload) {
  if (!pushReady()) return false;
  webpush.setVapidDetails(env("VAPID_SUBJECT") || "mailto:support@kobodesk.ng", env("VAPID_PUBLIC_KEY"), env("VAPID_PRIVATE_KEY"));
  const ps = store("push"), subs = (await ps.get(ownerPhone, { type: "json" })) || [];
  if (!subs.length) return false;
  const keep = []; let ok = false;
  for (const s of subs) {
    try { await webpush.sendNotification(s, JSON.stringify(payload), { TTL: 6 * 3600 }); keep.push(s); ok = true; }
    catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) continue; // subscription expired
      keep.push(s); console.error("push failed", e.statusCode || e.message);
    }
  }
  if (keep.length !== subs.length) await ps.setJSON(ownerPhone, keep);
  return ok;
}
