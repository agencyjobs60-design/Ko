import crypto from "node:crypto";
import { PLANS, TRIAL_DAYS, REFEREE_BONUS_DAYS, env, store, rateLimit, json, str, ipOf } from "./core.mjs";

/* WhatsApp customer agent.
   Customers message the business WhatsApp number; this answers from the facts on the KoboDesk website
   (features, pricing, trial, referrals...). When it has no answer it asks the customer to reach the team directly.
   Needs these Netlify env vars: WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET. */

export const CONTACT = { phone: "08122330375", email: "emevine@gmail.com" };
export const agentReady = () => !!(env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_ID") && env("WHATSAPP_VERIFY_TOKEN") && env("WHATSAPP_APP_SECRET"));

const ngn = (kobo) => "₦" + Math.round(kobo / 100).toLocaleString("en-NG");
const price = (id) => ngn(PLANS[id].kobo);

export const FALLBACK = `I'm sorry, I don't have an answer to that yet. 🙏\nPlease reach out to our team on ${CONTACT.phone} or ${CONTACT.email} and we'll gladly help you.`;

const MENU = "You can ask me about:\n• Prices & plans\n• The free trial\n• How it works / features\n• Working offline\n• Debtors & reminders\n• Stock, invoices, staff\n• Signing up, logging in, fingerprint login\n• Referrals & promo codes\n• Installing the app";

/* Each topic: words/phrases a customer might use (regex) and the answer, written from the website content. */
const TOPICS = [
  { k: /\b(price|prices|pricing|cost|costs|how much|plan|plans|package|packages|charge|fee|fees|naira|cheap|discount|weekly|monthly|yearly|annual)\b|₦/,
    a: () => `KoboDesk is just ₦100/day. 💰\n• Daily pass: ${price("daily")} (1 day)\n• Weekly pass: ${price("weekly")} (7 days, 20% off)\n• Monthly pass: ${price("monthly")} (30 days, 30% off)\n• Yearly pass: ${price("yearly")} (365 days, 40% off, best value)\nYou can start with a ${TRIAL_DAYS}-day free trial, no card needed.` },
  { k: /\b(trial|free|demo)\b/,
    a: () => `Every new shop gets a ${TRIAL_DAYS}-day free trial, no card needed. 🎉 If you sign up with a referral code you get ${REFEREE_BONUS_DAYS} extra free days. When you subscribe, your paid pass starts from that day and replaces the days left on the trial. If the trial or pass ends you can still log in, but saving is switched off until you subscribe.` },
  { k: /\b(expire|expired|expires|expiry|ended|ends|renew|renewal|stopped|locked|lock|cannot save|can't save|cant save|not saving|unsubscribed|subscription)\b/,
    a: () => `When your free trial or pass ends you can still log in and your records stay safe, but saving sales, expenses, credit and stock is switched off. A screen with the plans appears; choose a pass (from ${price("daily")}) to continue. If you renew early, the time is added to the end of your current pass.` },
  { k: /\b(pay|paying|payment|payments|paystack|card|subscribe|buy|purchase|transfer|ussd|refund)\b/,
    a: () => `Payments are made securely online through Paystack inside the app. Open KoboDesk, tap your days-left button (or the plans screen), choose Daily, Weekly, Monthly or Yearly, and pay. Access is activated as soon as the payment is confirmed. For payment problems please contact ${CONTACT.phone} or ${CONTACT.email}.` },
  { k: /\b(offline|network|internet|no network|without data|signal|wifi)\b/,
    a: () => "Yes, KoboDesk works offline. 📶 No network at the market? Keep recording sales, expenses and debts. Your entries sync automatically when you're back online." },
  { k: /\b(debt|debts|debtor|debtors|credit|owe|owes|owing|remind|reminder|reminders|collect)\b/,
    a: () => "Never lose a debt. 📒 Every \"buy now, pay tomorrow\" is tracked by customer name and phone number, and you can send a polite WhatsApp reminder in one tap. You can also turn on a daily 6:30 PM reminder to close your shop." },
  { k: /\b(stock|inventory|quantity|restock)\b/,
    a: () => "Stock counts itself. 📦 Sell an item and the quantity drops automatically, and you get a warning before you run out of your best sellers." },
  { k: /\b(invoice|invoices|receipt|receipts|pdf|bill)\b/,
    a: () => "You can generate a clean PDF receipt or invoice for any sale and share it straight to your customer. 🧾 Your shop name, address and phone number appear on it (set them in My account)." },
  { k: /\b(staff|staffs|attendant|attendants|worker|workers|employee|employees|payroll|salary|salaries)\b/,
    a: () => "Give attendants their own login. 👥 You can see who sold what and record salaries as expenses. Staff can add sales but only the owner can edit or delete entries." },
  { k: /\b(profit|sales|expense|expenses|closing|report|reports|daily close)\b/,
    a: () => "Close your day in about 60 seconds. 🧮 Log sales and expenses, then see your net profit, the cash in your drawer and your transfers/POS split before you lock the shop. You can share the daily report on WhatsApp." },
  { k: /\b(fingerprint|biometric|biometrics|face id|faceid|touch id|face)\b/,
    a: () => "You can log in with your fingerprint (or face / screen lock) on supported phones. 👆 Log in with your password once, open My account, and turn on Fingerprint login. Next time just tap \"Log in with fingerprint\"." },
  { k: /\b(sign up|signup|register|registration|create account|new account|open account|get started|login|log in|sign in|signin|password|forgot|reset|otp)\b/,
    a: () => `To start, open KoboDesk, tap "Start ${TRIAL_DAYS}-day free trial", and enter your shop name, WhatsApp phone number and a password. To log in, use your phone number and password (or fingerprint if you turned it on). Forgot your password? Tap "Forgot password?" and we'll send a code by SMS.` },
  { k: /\b(refer|referral|referrals|earn|invite|promo|coupon|voucher|bonus)\b/,
    a: () => `Refer a shop owner and earn! 🎁 Every shop that subscribes with your code earns you 1 free day (${ngn(10000)} off your next pass). The new shop gets ${REFEREE_BONUS_DAYS} extra free days on top of the ${TRIAL_DAYS}-day trial. Find your code in My account. Promo codes can be entered on the plans screen.` },
  { k: /\b(install|download|android|iphone|ios|apk|home screen|pwa|play store|app store)\b/,
    a: () => "KoboDesk is a web app that installs on your phone like a normal app, no app store needed. 📲 Open it in your browser, then tap \"Install\" (Android) or Share → \"Add to Home Screen\" (iPhone). It's faster and works offline." },
  { k: /\b(kobodesk|kobo desk|about|explain|features|feature|how it works|how does it work|what does it do|what is it|benefit|benefits)\b/,
    a: () => `KoboDesk helps Nigerian shop owners close their daily sales, expenses and debtors in 60 seconds, for ₦100/day. 🇳🇬 It's built for provision stores, boutiques, POS agents and wholesalers. You get instant daily profit, debt tracking with WhatsApp reminders, offline mode, stock tracking, receipts/invoices and staff logins.` },
  { k: /\b(contact|support|human|phone number|email|talk to|speak to|complain|complaint)\b/,
    a: () => `You can reach our team directly on ${CONTACT.phone} (call/WhatsApp) or ${CONTACT.email}. We're happy to help.` },
  { k: /\b(thanks|thank you|thank|thx|bye|goodbye)\b/,
    a: () => "You're welcome! 😊 If you need anything else, just send me a message." },
];
const GREET = /^(hi|hello|hey|hola|good (morning|afternoon|evening)|howdy|menu|start|help|sannu|bawo)\b/;

const norm = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}₦'\s]/gu, " ").replace(/\s+/g, " ").trim();

/** Returns { text, known }. known=false means nothing on the website covers the question, so the fallback is sent. */
export function answer(msg) {
  const t = norm(msg);
  if (!t) return { text: FALLBACK, known: false };
  if (GREET.test(t) && t.split(" ").length <= 4) return { text: `Hello! 👋 Welcome to KoboDesk. I can answer questions about the app.\n\n${MENU}`, known: true };
  let best = null, bestScore = 0;
  for (const tp of TOPICS) {
    const m = t.match(new RegExp(tp.k.source, "g"));
    const s = m ? m.length : 0;
    if (s > bestScore) { best = tp; bestScore = s; }
  }
  if (!best) return { text: FALLBACK, known: false };
  return { text: best.a(), known: true };
}

export async function sendText(to, text) {
  const r = await fetch(`https://graph.facebook.com/v20.0/${env("WHATSAPP_PHONE_ID")}/messages`, {
    method: "POST", headers: { authorization: "Bearer " + env("WHATSAPP_TOKEN"), "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { preview_url: false, body: text.slice(0, 4000) } }),
  });
  if (!r.ok) console.error("whatsapp agent send failed", r.status, await r.text().catch(() => ""));
}

const ok = (s = 200, b = "ok") => new Response(b, { status: s, headers: { "content-type": "text/plain", "cache-control": "no-store" } });

/** GET = Meta's one-time webhook verification. POST = incoming customer messages. */
export async function whatsappWebhook(req) {
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams, tok = env("WHATSAPP_VERIFY_TOKEN");
    return q.get("hub.mode") === "subscribe" && tok && q.get("hub.verify_token") === tok ? ok(200, q.get("hub.challenge") || "") : ok(403, "forbidden");
  }
  const raw = await req.text(), secret = env("WHATSAPP_APP_SECRET");
  // Without a valid Meta signature anyone could make this endpoint message arbitrary numbers, so it is mandatory.
  const want = "sha256=" + crypto.createHmac("sha256", secret || "x").update(raw).digest("hex"), got = req.headers.get("x-hub-signature-256") || "";
  if (!secret || want.length !== got.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got))) return ok(401, "bad signature");
  if (!env("WHATSAPP_TOKEN") || !env("WHATSAPP_PHONE_ID")) return ok(200);
  let ev; try { ev = JSON.parse(raw); } catch { return ok(200); }
  const seen = store("wamsg");
  for (const en of ev.entry || []) for (const ch of en.changes || []) {
    for (const m of (ch.value && ch.value.messages) || []) {
      try {
        if (!m.from || !m.id || (await seen.get(m.id, { type: "json" }))) continue; // Meta retries: answer each message once
        await seen.setJSON(m.id, { at: Date.now() });
        await rateLimit("wa:" + m.from, 40, 36e5);
        const text = m.type === "text" ? m.text && m.text.body : m.type === "button" ? m.button && m.button.text : m.type === "interactive" ? (m.interactive.button_reply || m.interactive.list_reply || {}).title : "";
        await sendText(m.from, answer(text).text);
      } catch (e) { console.error("whatsapp agent error", e.message); }
    }
  }
  return ok(200);
}

/** Website chat widget: same answers as the WhatsApp agent. POST /api/agent/chat { message } -> { reply, known } */
export async function webChat(b, req) {
  await rateLimit("chat:" + ipOf(req), 60, 36e5);
  const r = answer(str(b.message, 500));
  return json({ reply: r.text, known: r.known });
}
