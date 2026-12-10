import { today, totals, allEntries, uid } from "./util.js";

/* Mirror login + queue + summary into IndexedDB so the service worker can sync and update the widget while the app is closed */
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open("kd-bg", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});

export async function bgMirror(S) {
  try {
    const db = await idb(), tx = db.transaction("kv", "readwrite"), s = tx.objectStore("kv");
    if (!S.token) s.clear();
    else {
      const T = totals(allEntries(S));
      s.put({ token: S.token, queue: S.queue }, "auth");
      s.put({ date: today(), net: T.s - T.e, sales: T.s, exp: T.e, owed: T.owed, debtors: T.owing.length, count: T.a.length, shop: S.user ? S.user.shop : "", ts: Date.now() }, "summary");
    }
    tx.oncomplete = () => db.close();
    if ("serviceWorker" in navigator) {
      const r = await navigator.serviceWorker.ready;
      if (S.token && S.queue.length && r.sync) r.sync.register("kd-sync");
    }
  } catch {}
}

export async function registerBg() {
  try {
    const r = await navigator.serviceWorker.ready;
    if ("periodicSync" in r) {
      const st = await navigator.permissions.query({ name: "periodic-background-sync" });
      if (st.state === "granted") await r.periodicSync.register("kd-daily", { minInterval: 6 * 36e5 });
    }
  } catch {}
}

/* Push notifications */
const b64 = (s) => {
  const p = "=".repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...r].map((c) => c.charCodeAt(0)));
};
export const pushOk = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function pushOn(api) {
  if (!pushOk()) throw new Error("Push notifications are not supported on this device");
  const d = await api("/push/key");
  if (!d.key) throw new Error("Push is not set up on the server yet");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked in your browser settings");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(d.key) });
  await api("/push/subscribe", { method: "POST", body: { subscription: sub.toJSON() } });
}

export async function pushOff(api) {
  const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
  if (sub) {
    try { await api("/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }); } catch {}
    await sub.unsubscribe();
  }
}

export async function pushActive() {
  try {
    const reg = await navigator.serviceWorker.ready;
    return !!(await reg.pushManager.getSubscription()) && Notification.permission === "granted";
  } catch { return false; }
}

/* CSV import (also used by the OS file-handler launch queue) */
function csvRows(t) {
  const r = []; let row = [], c = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(c); c = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; row.push(c); c = ""; if (row.some((x) => x.trim())) r.push(row); row = []; }
    else c += ch;
  }
  row.push(c); if (row.some((x) => x.trim())) r.push(row);
  return r;
}

/** Returns the list of entries parsed from CSV text, or throws an Error with a friendly message. */
export function parseCsv(text) {
  const R = csvRows(text.replace(/^\uFEFF/, ""));
  if (R.length < 2) throw new Error("The CSV file is empty");
  const H = R[0].map((h) => h.trim().toLowerCase()), ix = (k) => H.indexOf(k);
  if (ix("amount") < 0) throw new Error("CSV needs a header row with at least: type, amount");
  const out = []; let n = 0;
  for (const r of R.slice(1, 501)) {
    const g = (k) => (ix(k) < 0 ? "" : (r[ix(k)] || "").trim());
    const amount = Math.round(+g("amount").replace(/[₦,\s]/g, "")), type = (g("type") || "sale").toLowerCase();
    if (!(amount > 0 && amount < 1e9) || !["sale", "expense", "debt"].includes(type)) continue;
    let ph = g("phone").replace(/\D/g, "");
    if (ph.startsWith("0")) ph = "234" + ph.slice(1);
    if (!/^234[789]\d{9}$/.test(ph)) ph = "";
    const d = g("date");
    out.push({ id: uid(), date: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : today(), ts: Date.now() + n, paid: false, method: g("method").toLowerCase() === "transfer" ? "transfer" : "cash", party: g("party").slice(0, 60), phone: ph, note: g("note").slice(0, 120), type, amount });
    n++;
  }
  return out;
}
