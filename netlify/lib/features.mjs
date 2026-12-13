import { PW_HINT, strongPw } from "../../src/lib/password.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { DAY, PLANS, TRIAL_DAYS, REFEREE_BONUS_DAYS, REFERRER_REWARD_DAYS, REFERRALS_PER_REWARD, sendWaOtp, MIN_CHARGE_KOBO, applyCredit, HttpError, env, store, json, str, num, phoneOf, activeUntil, addDays, startPass, dropTrial, pub, track, markActive, rateLimit, ipOf, staffCheck, sendSms, sendWhatsApp, sendPush, pushReady } from "./core.mjs";

const U = () => store("users");
const userToken = (u) => jwt.sign({ sub: u.phone }, env("JWT_SECRET"), { expiresIn: "30d" });
const CH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const refGen = () => "KD" + Array.from(crypto.randomBytes(6), (x) => CH[x % 32]).join("");
const ownerOnly = (c) => { if (!c.isOwner) throw new HttpError(403, "Only the business owner can do this."); };
const needAccess = (c) => {
  if (activeUntil(c.owner) > Date.now()) return;
  const subbed = (c.owner.paidUntil || 0) > 0;
  throw new HttpError(402, c.isOwner ? (subbed ? "Your subscription has expired. Choose a plan to continue." : "Your free trial has ended. Choose a plan to continue.") : "The business's pass has expired. Ask the owner to renew.");
};
async function ensureRef(o) {
  if (!o.refCode) { o.refCode = refGen(); await store("refs").setJSON(o.refCode, { phone: o.phone }); await U().setJSON(o.phone, o); }
  return o.refCode;
}

export async function registerOtp(b, req) {
  const phone = phoneOf(b.phone), wa = b.channel === "whatsapp";
  if (wa ? !(env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_ID") && env("WHATSAPP_OTP_TEMPLATE")) : !env("TERMII_API_KEY")) throw new HttpError(503, (wa ? "WhatsApp" : "SMS") + " codes are not set up yet. Try the other option.");
  await rateLimit("otp:" + ipOf(req), 10, 36e5);
  await rateLimit("otpp:" + phone, 3, 36e5);
  if (await U().get(phone, { type: "json" })) throw new HttpError(409, "This number already has an account. Please log in.");
  const code = String(crypto.randomInt(100000, 1000000));
  await store("otp").setJSON("reg_" + phone, { h: otpHash(phone, code), exp: Date.now() + 6e5, tries: 0 });
  if (wa) await sendWaOtp(phone, code);
  else await sendSms(phone, `Your KoboDesk code is ${code}. It expires in 10 minutes. Never share it.`);
  return json({ ok: true });
}
export async function register(b, req) {
  await rateLimit("reg:" + ipOf(req), 10, 36e5);
  const phone = phoneOf(b.phone), shop = str(b.shop, 60), pw = String(b.password || "");
  if (shop.length < 2) throw new HttpError(400, "Enter your business name");
  if (!strongPw(pw)) throw new HttpError(400, "Password: " + PW_HINT);
  if (await U().get(phone, { type: "json" })) throw new HttpError(409, "This number already has an account. Please log in.");
  const os = store("otp"), o = await os.get("reg_" + phone, { type: "json" });
  if (!o || o.exp < Date.now() || o.tries >= 5) throw new HttpError(400, "Code expired or missing. Request a new one.");
  if (otpHash(phone, String(b.code || "").trim()) !== o.h) { o.tries++; await os.setJSON("reg_" + phone, o); throw new HttpError(400, "Wrong code. Please check and try again."); }
  let bonus = 0, referredBy = "";
  const code = str(b.ref, 12).toUpperCase();
  if (code) {
    const r = await store("refs").get(code, { type: "json" });
    if (!r || r.phone === phone) throw new HttpError(400, "Referral code not found. Check it or leave it empty.");
    referredBy = r.phone; bonus = REFEREE_BONUS_DAYS;
  }
  const user = { phone, shop, hash: await bcrypt.hash(pw, 10), trialEnds: Date.now() + (TRIAL_DAYS + bonus) * DAY, paidUntil: 0, created: Date.now(), referredBy, refCode: refGen() };
  await U().setJSON(phone, user);
  await os.delete("reg_" + phone);
  await store("refs").setJSON(user.refCode, { phone });
  await track("signup", phone, { shop, referredBy });
  return json({ token: userToken(user), user: pub(user) }, 201);
}

export async function login(b, req, staffOnly) {
  const idRaw = String(b.phone || b.username || "").trim(), pw = String(b.password || "");
  if (staffOnly || /^[a-z]/i.test(idRaw)) {
    const st = await staffCheck(idRaw, pw);
    if (st && st.ok) {
      await track("staff_login", st.key);
      return json({ token: jwt.sign({ sub: "staff:" + st.key, role: st.role }, env("JWT_SECRET"), { expiresIn: "12h" }), role: st.role, user: { staff: true, name: st.key, role: st.role } });
    }
    throw new HttpError(401, staffOnly ? "Invalid staff username or password" : "Wrong phone number or password");
  }
  const phone = phoneOf(idRaw), s = U(), u = await s.get(phone, { type: "json" });
  if (!u) throw new HttpError(401, "Wrong phone number or password");
  if ((u.lockUntil || 0) > Date.now()) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  if (!(await bcrypt.compare(pw, u.hash))) {
    u.fails = (u.fails || 0) + 1;
    if (u.fails >= 5) { u.lockUntil = Date.now() + 15 * 60e3; u.fails = 0; }
    await s.setJSON(phone, u);
    throw new HttpError(401, "Wrong phone number or password");
  }
  const owner = u.role === "staff" ? await s.get(u.owner, { type: "json" }) : u;
  if (!owner) throw new HttpError(401, "Wrong phone number or password");
  if (u.suspended || owner.suspended) throw new HttpError(403, "Account suspended. Please contact support.");
  if (u.fails || u.lockUntil) { u.fails = 0; u.lockUntil = 0; await s.setJSON(phone, u); }
  if (dropTrial(owner)) await s.setJSON(owner.phone, owner);
  await track("login", phone, {}, { evt: false });
  return json({ token: userToken(u), user: pub(u, owner) });
}

/* ---- Fingerprint / face / screen-lock login (WebAuthn, platform authenticator).
   The device keeps the private key behind the biometric check; we store only the public key (SPKI) and verify signatures with node:crypto. ---- */
const b64u = (b) => Buffer.from(b).toString("base64url");
const sha256 = (b) => crypto.createHash("sha256").update(b).digest();
const bioOrigins = (req) => [new URL(req.url).origin, env("SITE_URL").replace(/\/$/, "")].filter(Boolean);
async function bioChallenge(kind, phone) {
  const ch = b64u(crypto.randomBytes(32));
  await store("bio").setJSON(sha256(ch).toString("hex"), { kind, phone, exp: Date.now() + 5 * 60e3 });
  return ch;
}
/** Parses clientDataJSON, checks type, origin and the one-time challenge, and returns { cd, raw, rpHash }. */
async function bioClient(a, kind, phone, req) {
  let raw, cd;
  try { raw = Buffer.from(String(a.clientDataJSON || ""), "base64url"); cd = JSON.parse(raw.toString("utf8")); } catch { throw new HttpError(400, "Fingerprint check failed. Please try again."); }
  const bs = store("bio"), key = sha256(String(cd.challenge || "")).toString("hex"), rec = await bs.get(key, { type: "json" });
  if (rec) await bs.delete(key); // one use only
  if (!rec || rec.kind !== kind || rec.phone !== phone || rec.exp < Date.now() || cd.type !== (kind === "reg" ? "webauthn.create" : "webauthn.get") || !bioOrigins(req).includes(cd.origin)) throw new HttpError(400, "Fingerprint check expired. Please try again.");
  return { raw, rpHash: sha256(new URL(cd.origin).hostname) };
}

export async function bioOptions(c) {
  const have = c.u.bio || [];
  return json({ challenge: await bioChallenge("reg", c.u.phone), user: { id: b64u(c.u.phone), name: c.u.phone, displayName: c.owner.shop }, exclude: have.map((x) => x.id) });
}
export async function bioRegister(c, b, req) {
  await bioClient(b, "reg", c.u.phone, req);
  const id = str(b.id, 512), alg = Number(b.alg);
  if (!/^[\w-]{16,512}$/.test(id) || ![-7, -257].includes(alg)) throw new HttpError(400, "This device could not be registered for fingerprint login.");
  try { crypto.createPublicKey({ key: Buffer.from(String(b.publicKey || ""), "base64url"), format: "der", type: "spki" }); } catch { throw new HttpError(400, "This device could not be registered for fingerprint login."); }
  const list = (c.u.bio || []).filter((x) => x.id !== id);
  list.push({ id, pk: String(b.publicKey), alg, at: Date.now() });
  c.u.bio = list.slice(-3);
  await U().setJSON(c.u.phone, c.u);
  await track("bio_enabled", c.u.phone, {}, { evt: false });
  return json({ ok: true, user: pub(c.u, c.owner) });
}
export async function bioRemove(c, b) {
  c.u.bio = (c.u.bio || []).filter((x) => x.id !== String(b.id || ""));
  await U().setJSON(c.u.phone, c.u);
  return json({ ok: true, user: pub(c.u, c.owner) });
}
export async function bioLoginOptions(b, req) {
  await rateLimit("bioo:" + ipOf(req), 30, 36e5);
  const phone = phoneOf(b.phone), u = await U().get(phone, { type: "json" });
  if (!u || !(u.bio || []).length) throw new HttpError(400, "Fingerprint login is not set up for this number. Log in with your password, then turn it on in My account.");
  return json({ challenge: await bioChallenge("auth", phone), allow: u.bio.map((x) => x.id) });
}
export async function bioLogin(b, req) {
  await rateLimit("biol:" + ipOf(req), 20, 36e5);
  const phone = phoneOf(b.phone), s = U(), u = await s.get(phone, { type: "json" }), bad = () => new HttpError(401, "Fingerprint login failed. Use your password instead.");
  if (!u) throw bad();
  const cred = (u.bio || []).find((x) => x.id === b.id);
  if (!cred) throw bad();
  const { raw, rpHash } = await bioClient(b, "auth", phone, req);
  const ad = Buffer.from(String(b.authenticatorData || ""), "base64url"), sig = Buffer.from(String(b.signature || ""), "base64url");
  // flags: bit0 = user present, bit2 = user verified (the fingerprint / face / PIN check really happened)
  if (ad.length < 37 || !ad.subarray(0, 32).equals(rpHash) || !(ad[32] & 1) || !(ad[32] & 4)) throw bad();
  let ok = false;
  try { ok = crypto.verify("sha256", Buffer.concat([ad, sha256(raw)]), crypto.createPublicKey({ key: Buffer.from(cred.pk, "base64url"), format: "der", type: "spki" }), sig); } catch {}
  if (!ok) throw bad();
  const owner = u.role === "staff" ? await s.get(u.owner, { type: "json" }) : u;
  if (!owner) throw bad();
  if (u.suspended || owner.suspended) throw new HttpError(403, "Account suspended. Please contact support.");
  if (dropTrial(owner)) await s.setJSON(owner.phone, owner);
  await track("login", phone, { via: "bio" }, { evt: false });
  return json({ token: userToken(u), user: pub(u, owner) });
}

const otpHash = (phone, code) => crypto.createHash("sha256").update(`${code}:${phone}:${env("JWT_SECRET")}`).digest("hex");
export async function otpRequest(b, req) {
  if (!env("TERMII_API_KEY")) throw new HttpError(503, "SMS service is not set up yet. Please contact support.");
  const phone = phoneOf(b.phone);
  await rateLimit("otp:" + ipOf(req), 10, 36e5);
  await rateLimit("otpp:" + phone, 3, 36e5);
  const u = await U().get(phone, { type: "json" });
  if (u && !u.suspended) {
    const code = String(crypto.randomInt(100000, 1000000));
    await store("otp").setJSON(phone, { h: otpHash(phone, code), exp: Date.now() + 6e5, tries: 0 });
    await sendSms(phone, `Your KoboDesk code is ${code}. It expires in 10 minutes. Never share it.`);
    await track("otp_sent", phone, {}, { evt: false });
  }
  return json({ ok: true, message: "If this number is registered, a code has been sent by SMS." });
}
export async function otpReset(b) {
  const phone = phoneOf(b.phone), code = String(b.code || "").trim(), pw = String(b.password || "");
  if (!strongPw(pw)) throw new HttpError(400, "Password: " + PW_HINT);
  const os = store("otp"), o = await os.get(phone, { type: "json" }), u = await U().get(phone, { type: "json" });
  if (!o || !u || o.exp < Date.now() || o.tries >= 5) throw new HttpError(400, "Code expired or invalid. Request a new one.");
  const good = crypto.timingSafeEqual(Buffer.from(otpHash(phone, code)), Buffer.from(o.h));
  if (!good) { o.tries++; await os.setJSON(phone, o); throw new HttpError(400, "Wrong code. Please check and try again."); }
  u.hash = await bcrypt.hash(pw, 10); u.fails = 0; u.lockUntil = 0;
  await U().setJSON(phone, u); await os.delete(phone);
  await track("password_reset", phone);
  const owner = u.role === "staff" ? await U().get(u.owner, { type: "json" }) : u;
  return json({ token: userToken(u), user: pub(u, owner || u) });
}

export async function me(c) {
  if (c.isOwner) await ensureRef(c.owner);
  return json({ user: pub(c.u, c.owner), ref: { count: c.owner.refCount || 0 } });
}
export async function settings(c, b) {
  needAccess(c);
  if (typeof b.name === "string") c.u.name = str(b.name, 40);
  if (c.isOwner && typeof b.remind === "boolean") c.owner.remind = b.remind;
  if (c.isOwner && typeof b.address === "string") c.owner.address = str(b.address, 120);
  if (c.isOwner && typeof b.shopPhone === "string") c.owner.shopPhone = str(b.shopPhone, 20);
  if (c.isOwner && typeof b.shop === "string" && str(b.shop, 60).length > 1) c.owner.shop = str(b.shop, 60);
  await U().setJSON(c.u.phone, c.u);
  if (c.isOwner) await U().setJSON(c.owner.phone, c.owner);
  return json({ user: pub(c.u, c.owner) });
}
export async function reminderTest(c) {
  ownerOnly(c); needAccess(c);
  let ok = false, err = null;
  try { await sendWhatsApp(c.owner.phone, c.owner.shop); ok = true; } catch (e) { err = e; }
  if (await sendPush(c.owner.phone, { title: c.owner.shop + ": test reminder", body: "Push notifications are working.", url: "/?action=close", tag: "kd-test" })) ok = true;
  if (!ok) throw err || new HttpError(400, "No reminder channel is set up yet.");
  return json({ ok: true });
}

// ---- Web Push subscriptions
export async function pushKey() { return json({ key: env("VAPID_PUBLIC_KEY") }); }
export async function pushSubscribe(c, b) {
  ownerOnly(c);
  const s = b.subscription;
  if (!pushReady()) throw new HttpError(503, "Push notifications are not set up on the server yet.");
  if (!s || typeof s.endpoint !== "string" || !s.endpoint.startsWith("https://") || !s.keys || !s.keys.p256dh || !s.keys.auth) throw new HttpError(400, "Invalid subscription");
  const ps = store("push"), list = ((await ps.get(c.owner.phone, { type: "json" })) || []).filter((x) => x.endpoint !== s.endpoint);
  list.push({ endpoint: s.endpoint.slice(0, 600), keys: { p256dh: str(s.keys.p256dh, 200), auth: str(s.keys.auth, 100) } });
  await ps.setJSON(c.owner.phone, list.slice(-5));
  return json({ ok: true });
}
export async function pushUnsubscribe(c, b) {
  ownerOnly(c);
  const ps = store("push"), list = ((await ps.get(c.owner.phone, { type: "json" })) || []).filter((x) => x.endpoint !== b.endpoint);
  await ps.setJSON(c.owner.phone, list);
  return json({ ok: true });
}

function cleanEntry(e) {
  if (!e || !/^[\w-]{8,40}$/.test(e.id || "") || !["sale", "expense", "debt"].includes(e.type)) throw new HttpError(400, "Invalid entry");
  const amount = Math.round(Number(e.amount));
  if (!(amount > 0 && amount < 1e9)) throw new HttpError(400, "Invalid amount");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw new HttpError(400, "Invalid date");
  const item = ["sale", "debt"].includes(e.type) && /^[\w-]{8,40}$/.test(e.itemId || "") && Number(e.qty) > 0;
  return {
    id: e.id, type: e.type, amount, date: e.date, method: e.method === "transfer" ? "transfer" : "cash",
    party: str(e.party, 60), phone: phoneOf(e.phone, true), note: str(e.note, 160), paid: !!e.paid, del: !!e.del,
    ts: Number(e.ts) || Date.now(), itemId: item ? e.itemId : "", qty: item ? num(e.qty, 0.01, 1e6) : 0,
  };
}
export async function getEntries(c) {
  needAccess(c);
  return json({ entries: (await store("entries").get(c.shop, { type: "json" })) || [], user: pub(c.u, c.owner) });
}
export async function saveEntries(c, b) {
  needAccess(c);
  if (!Array.isArray(b.entries) || b.entries.length < 1 || b.entries.length > 100) throw new HttpError(400, "Send 1-100 entries");
  const es = store("entries"), ss = store("stock");
  const map = new Map(((await es.get(c.shop, { type: "json" })) || []).map((e) => [e.id, e]));
  const sm = new Map(((await ss.get(c.shop, { type: "json" })) || []).map((i) => [i.id, i]));
  let touched = false;
  const move = (e, sign) => { const i = e && e.itemId && e.qty && sm.get(e.itemId); if (i) { i.qty = Math.round((i.qty + sign * e.qty) * 100) / 100; touched = true; } };
  for (const raw of b.entries) {
    const e = cleanEntry(raw), ex = map.get(e.id);
    if (!c.isOwner && ex && (e.del || e.amount !== ex.amount || e.type !== ex.type)) throw new HttpError(403, "Only the business owner can edit or delete entries.");
    if (ex) move(ex, 1);
    if (e.del) { map.delete(e.id); continue; }
    const fin = !c.isOwner && ex ? { ...ex, paid: e.paid } : { ...e, by: ex ? ex.by : c.u.name || c.u.phone };
    move(fin, -1);
    map.set(fin.id, fin);
  }
  const next = [...map.values()].sort((a, d) => d.ts - a.ts).slice(0, 10000);
  await es.setJSON(c.shop, next);
  if (touched) await ss.setJSON(c.shop, [...sm.values()]);
  await markActive(c.shop);
  await track("entries", c.shop, {}, { evt: false, n: b.entries.length });
  return json({ ok: true, count: next.length });
}

const cleanItem = (i) => {
  if (!i || !/^[\w-]{8,40}$/.test(i.id || "") || !str(i.name, 40)) throw new HttpError(400, "Invalid item");
  return { id: i.id, name: str(i.name, 40), qty: num(i.qty, -1e6, 1e7), cost: num(i.cost || 0, 0, 1e9), price: num(i.price, 0, 1e9), low: num(i.low ?? 5, 0, 1e6) };
};
export async function getStock(c) { needAccess(c); return json({ items: (await store("stock").get(c.shop, { type: "json" })) || [] }); }
export async function saveStock(c, b) {
  ownerOnly(c); needAccess(c);
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 50) throw new HttpError(400, "Send 1-50 items");
  const ss = store("stock"), m = new Map(((await ss.get(c.shop, { type: "json" })) || []).map((i) => [i.id, i]));
  b.items.map((raw) => cleanItem(raw && raw.keepQty && m.get(raw.id) ? { ...raw, qty: m.get(raw.id).qty } : raw)).forEach((i) => m.set(i.id, i));
  if (m.size > 500) throw new HttpError(400, "Stock list is full (500 items)");
  await ss.setJSON(c.shop, [...m.values()]);
  return json({ ok: true });
}
export async function restock(c, b) {
  ownerOnly(c); needAccess(c);
  const ss = store("stock"), list = (await ss.get(c.shop, { type: "json" })) || [], i = list.find((x) => x.id === b.id);
  if (!i) throw new HttpError(404, "Item not found");
  i.qty = Math.round((i.qty + num(b.add, -1e6, 1e6)) * 100) / 100;
  await ss.setJSON(c.shop, list);
  return json({ ok: true });
}
export async function removeStock(c, b) {
  ownerOnly(c); needAccess(c);
  const ss = store("stock");
  await ss.setJSON(c.shop, ((await ss.get(c.shop, { type: "json" })) || []).filter((i) => i.id !== b.id));
  return json({ ok: true });
}

export async function staffList(c) {
  ownerOnly(c); needAccess(c);
  const raw = (await store("staff").get(c.shop, { type: "json" })) || [], out = [];
  for (const x of raw) {
    if (typeof x === "string") { const u = await U().get(x, { type: "json" }); if (u) out.push({ id: x, name: u.name, position: "Staff", salary: 0, phone: x }); }
    else out.push(x);
  }
  return json({ staff: out });
}
export async function staffAdd(c, b) {
  ownerOnly(c); needAccess(c);
  const name = str(b.name, 40), position = str(b.position, 40);
  if (name.length < 2) throw new HttpError(400, "Enter the staff member's name");
  if (!position) throw new HttpError(400, "Enter the staff position");
  const ss = store("staff"), list = (await ss.get(c.shop, { type: "json" })) || [];
  if (list.length >= 20) throw new HttpError(400, "You can add up to 20 staff");
  list.push({ id: crypto.randomUUID().replace(/-/g, "").slice(0, 16), name, position, salary: num(b.salary || 0, 0, 1e9), phone: phoneOf(b.phone, true) });
  await ss.setJSON(c.shop, list);
  return json({ ok: true });
}
export async function staffRemove(c, b) {
  ownerOnly(c); needAccess(c);
  const ss = store("staff"), list = (await ss.get(c.shop, { type: "json" })) || [], id = String(b.id || b.phone || "");
  if (!list.some((x) => (x.id || x) === id)) throw new HttpError(404, "Staff not found");
  if (/^234\d{10}$/.test(id)) await U().delete(id);
  await ss.setJSON(c.shop, list.filter((x) => (x.id || x) !== id));
  return json({ ok: true });
}

async function usablePromo(codeRaw, owner) {
  const code = String(codeRaw || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, ""), p = code && (await store("promos").get(code, { type: "json" }));
  if (!p || !p.active) throw new HttpError(400, "Invalid promo code");
  if (p.exp && p.exp < Date.now()) throw new HttpError(400, "This code has expired");
  if (p.max && (p.used || 0) >= p.max) throw new HttpError(400, "This code has been fully used");
  if (await store("promouse").get(code + "." + owner.phone, { type: "json" })) throw new HttpError(400, "You have already used this code");
  return p;
}
async function markPromo(p, owner) {
  p.used = (p.used || 0) + 1;
  await store("promos").setJSON(p.code, p);
  await store("promouse").setJSON(p.code + "." + owner.phone, { at: Date.now() });
  await track("promo_used", owner.phone, { code: p.code });
}
export async function promoApply(c, b) {
  ownerOnly(c);
  await rateLimit("promo:" + c.shop, 20, 36e5);
  const p = await usablePromo(b.code, c.owner);
  if (p.type === "days") {
    addDays(c.owner, p.value); await U().setJSON(c.owner.phone, c.owner); await markPromo(p, c.owner);
    return json({ type: "days", value: p.value, user: pub(c.u, c.owner) });
  }
  return json({ type: "percent", value: p.value });
}

export async function billingInit(c, b, req) {
  ownerOnly(c);
  const p = PLANS[b.plan];
  if (!p) throw new HttpError(400, "Unknown plan");
  let kobo = p.kobo, code = "", pr = null;
  if (b.code) {
    pr = await usablePromo(b.code, c.owner);
    if (pr.type !== "percent") throw new HttpError(400, "This code gives free days. Tap Apply to redeem it.");
    kobo = Math.max(MIN_CHARGE_KOBO, Math.round((p.kobo * (100 - pr.value)) / 100)); code = pr.code;
  }
  // Referral free days are deducted here, at subscription time (1 day = ₦100 off).
  const credit = applyCredit(kobo, c.owner.refCredit || 0);
  kobo = credit.kobo;

  if (kobo === 0) { // the free days cover the whole pass: no card payment needed
    c.owner.refCredit = (c.owner.refCredit || 0) - credit.use;
    startPass(c.owner, p.days);
    await U().setJSON(c.owner.phone, c.owner);
    await store("payments").setJSON("kdc_" + crypto.randomUUID().replace(/-/g, ""), { uid: c.owner.phone, plan: b.plan, kobo: 0, credit: credit.use, code, at: Date.now() });
    if (pr) await markPromo(pr, c.owner);
    await track("payment", c.owner.phone, { kobo: 0, plan: b.plan, credit: credit.use });
    return json({ granted: true, used: credit.use, user: pub(c.owner, c.owner) });
  }

  if (!env("PAYSTACK_SECRET_KEY")) throw new HttpError(503, "Payments are not set up yet. Please contact support.");
  const ref = "kd_" + crypto.randomUUID().replace(/-/g, "");
  const r = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST", headers: { authorization: "Bearer " + env("PAYSTACK_SECRET_KEY"), "content-type": "application/json" },
    body: JSON.stringify({ email: `${c.shop}@kobodesk.ng`, amount: kobo, currency: "NGN", reference: ref, callback_url: (env("SITE_URL") || new URL(req.url).origin) + "/", metadata: { uid: c.shop, plan: b.plan, code, credit: credit.use } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.data) throw new HttpError(502, "Payment provider unavailable. Try again.");
  await store("pending").setJSON(ref, { uid: c.shop, plan: b.plan, kobo, code, credit: credit.use, at: Date.now() });
  return json({ url: d.data.authorization_url });
}
async function applyPayment(ref) {
  if (!env("PAYSTACK_SECRET_KEY")) throw new HttpError(503, "Payments are not set up yet.");
  const pend = ref && (await store("pending").get(ref, { type: "json" }));
  if (!pend) return null;
  const r = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(ref), { headers: { authorization: "Bearer " + env("PAYSTACK_SECRET_KEY") } });
  const d = (await r.json().catch(() => ({}))).data;
  if (!r.ok || !d || d.status !== "success" || d.amount !== pend.kobo || d.currency !== "NGN") return null;
  const owner = await U().get(pend.uid, { type: "json" });
  if (!owner) return null;
  const pays = store("payments");
  if (await pays.get(ref, { type: "json" })) return owner;
  await pays.setJSON(ref, { uid: pend.uid, plan: pend.plan, kobo: pend.kobo, code: pend.code, credit: pend.credit || 0, at: Date.now() });
  startPass(owner, PLANS[pend.plan].days);
  if (pend.credit) owner.refCredit = Math.max(0, (owner.refCredit || 0) - pend.credit); // referral free days spent on this pass
  // Only weekly or longer passes count, so cheap day passes cannot be used to farm free weeks.
  if (owner.referredBy && !owner.refPaid && PLANS[pend.plan].days >= PLANS.weekly.days) {
    owner.refPaid = true;
    const rr = await U().get(owner.referredBy, { type: "json" });
    if (rr) {
      rr.refCount = (rr.refCount || 0) + 1;
      rr.refProgress = (rr.refProgress || 0) + 1;
      if (rr.refProgress >= REFERRALS_PER_REWARD) { rr.refProgress = 0; addDays(rr, REFERRER_REWARD_DAYS); await track("referral_reward", rr.phone, { from: owner.phone }); }
      await U().setJSON(rr.phone, rr);
    }
  }
  await U().setJSON(owner.phone, owner);
  if (pend.code) { const p = await store("promos").get(pend.code, { type: "json" }); if (p) await markPromo(p, owner); }
  await track("payment", owner.phone, { kobo: pend.kobo, plan: pend.plan, ref });
  return owner;
}
export async function billingVerify(c, req) {
  ownerOnly(c);
  const paid = await applyPayment(new URL(req.url).searchParams.get("reference") || "");
  const fresh = await U().get(c.shop, { type: "json" });
  return json({ user: pub(fresh, fresh), verified: !!paid && paid.phone === c.shop });
}
export async function webhook(req) {
  if (!env("PAYSTACK_SECRET_KEY")) throw new HttpError(503, "Payments are not set up yet.");
  const raw = await req.text();
  const sig = crypto.createHmac("sha512", env("PAYSTACK_SECRET_KEY")).update(raw).digest("hex");
  if (sig !== req.headers.get("x-paystack-signature")) return json({ error: "Bad signature" }, 401);
  const ev = JSON.parse(raw);
  if (ev.event === "charge.success") await applyPayment(ev.data.reference);
  return json({ ok: true });
                       }
      
