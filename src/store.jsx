import { createContext, useContext, useEffect, useMemo, useReducer, useRef } from "react";
import { ls, uid, today, allEntries, totals, ngn, parseAmount, isActive } from "./lib/util.js";
import { bgMirror, registerBg, parseCsv } from "./lib/pwa.js";

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

const initial = () => ({
  token: localStorage.kd_token || "",
  user: ls("kd_user", null),
  entries: ls("kd_entries", []),
  queue: ls("kd_queue", []),
  stock: ls("kd_stock", []),
  staffList: [],
  range: 7, lang: localStorage.getItem("kd_lang") || "en",
  promo: "",
  syncing: false,
  online: navigator.onLine,
  modal: null, // { name, ...props }
  toast: "",
  toastOn: false,
  formReq: null, // asks the dashboard form to open on a type with prefilled values
  refCode: "",
  authMode: "register",
});

/** All mutable app logic lives here; React re-renders through force() after every change. */
function makeActions(S, force) {
  const set = (p) => { Object.assign(S, p); force(); };

  const persist = () => {
    localStorage.kd_entries = JSON.stringify(S.entries);
    localStorage.kd_queue = JSON.stringify(S.queue);
    localStorage.kd_user = JSON.stringify(S.user);
    localStorage.kd_stock = JSON.stringify(S.stock || []);
    bgMirror(S);
  };

  const toast = (m) => {
    set({ toast: m, toastOn: true });
    clearTimeout(toast.t);
    toast.t = setTimeout(() => set({ toastOn: false }), 3200);
  };

  const A = {};

  A.set = set;
  A.toast = toast;
  A.persist = persist;

  A.api = async (p, o = {}) => {
    const r = await fetch("/api" + p, {
      method: o.method || "GET",
      headers: { "content-type": "application/json", ...(S.token ? { authorization: "Bearer " + S.token } : {}) },
      body: o.body ? JSON.stringify(o.body) : undefined,
    });
    const d = await r.json().catch(() => ({}));
    if ((r.status === 401 || r.status === 403) && S.token && !p.startsWith("/auth")) {
      A.logout(true);
      toast(d.error || "Please log in again");
    }
    if (!r.ok) { const e = new Error(d.error || "Request failed"); e.status = r.status; throw e; }
    return d;
  };

  A.openModal = (name, props = {}) => set({ modal: { name, ...props } });
  A.closeModal = () => {
    const m = S.modal;
    if (m && m.res) m.res(null);
    set({ modal: (m && m.prev) || null });
  };
  A.openAuth = (mode) => set({ authMode: mode || "login", modal: { name: "auth" } });

  /** Small promise-based form dialog (replaces prompt()/confirm()). */
  A.ask = (title, fields = [], ok = "Save") =>
    new Promise((res) => set({ modal: { name: "ask", title, fields, ok, res, prev: S.modal && S.modal.name !== "ask" ? S.modal : null } }));

  A.setSession = (d) => {
    S.token = d.token; localStorage.kd_token = d.token;
    S.user = d.user; S.entries = []; S.queue = []; S.stock = [];
    persist(); set({ modal: null });
    A.sync();
  };

  A.logout = (silent) => {
    localStorage.removeItem("kd_token");
    S.token = ""; S.user = null; S.entries = []; S.queue = []; S.stock = [];
    persist(); set({ modal: null });
    if (!silent) toast("Logged out");
  };

  /* ---- Fingerprint / face / screen-lock login (WebAuthn). The private key never leaves the phone. ---- */
  A.bioSupported = async () => {
    try { return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; }
  };
  A.bioOn = () => !!S.user && localStorage.kd_bio === S.user.phone && !!localStorage.kd_bio_id;
  A.bioEnable = async () => {
    if (!(await A.bioSupported())) throw new Error("This device does not support fingerprint login.");
    const o = await A.api("/me/bio/options", { method: "POST", body: {} });
    let cred;
    try {
      cred = await navigator.credentials.create({ publicKey: {
        challenge: unb64u(o.challenge), rp: { name: "KoboDesk" }, user: { id: unb64u(o.user.id), name: o.user.name, displayName: o.user.displayName || o.user.name },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
        excludeCredentials: o.exclude.map((id) => ({ type: "public-key", id: unb64u(id) })), timeout: 60000, attestation: "none",
      } });
    } catch (e) {
      throw new Error(e.name === "NotAllowedError" ? "Fingerprint setup was cancelled." : e.name === "InvalidStateError" ? "This device is already registered. Turn fingerprint login off and on again." : "Could not set up fingerprint login on this device.");
    }
    const r = cred.response;
    if (!r.getPublicKey || !r.getPublicKeyAlgorithm) throw new Error("This browser cannot set up fingerprint login. Please update it.");
    const d = await A.api("/me/bio/register", { method: "POST", body: { id: cred.id, alg: r.getPublicKeyAlgorithm(), publicKey: b64u(r.getPublicKey()), clientDataJSON: b64u(r.clientDataJSON) } });
    localStorage.kd_bio = S.user.phone; localStorage.kd_bio_id = cred.id;
    S.user = d.user; persist(); force();
  };
  A.bioOff = async () => {
    const id = localStorage.kd_bio_id;
    if (id) { const d = await A.api("/me/bio/remove", { method: "POST", body: { id } }); S.user = d.user; }
    localStorage.removeItem("kd_bio"); localStorage.removeItem("kd_bio_id");
    persist(); force();
  };
  /** Returns the same { token, user } as a password login. */
  A.bioLogin = async () => {
    const phone = localStorage.kd_bio;
    let o;
    try { o = await A.api("/auth/bio/options", { method: "POST", body: { phone } }); }
    catch (e) { if (e.status === 400) { localStorage.removeItem("kd_bio"); localStorage.removeItem("kd_bio_id"); } throw e; }
    let cred;
    try {
      cred = await navigator.credentials.get({ publicKey: { challenge: unb64u(o.challenge), allowCredentials: o.allow.map((id) => ({ type: "public-key", id: unb64u(id), transports: ["internal"] })), userVerification: "required", timeout: 60000 } });
    } catch (e) { throw new Error(e.name === "NotAllowedError" ? "Fingerprint check was cancelled." : "Fingerprint login is not available. Use your password."); }
    const r = cred.response;
    return A.api("/auth/bio/login", { method: "POST", body: { phone, id: cred.id, clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature) } });
  };
  /** Once per device, right after a login: offer to switch fingerprint login on. */
  A.offerBio = async () => {
    if (localStorage.kd_bio || localStorage.kd_bio_ask || !(await A.bioSupported())) return;
    localStorage.kd_bio_ask = "1";
    if (await A.ask("Log in with your fingerprint next time?", [], "Yes, turn on")) {
      try { await A.bioEnable(); toast("Fingerprint login is on 👆"); } catch (e) { toast(e.message); }
    }
  };

  A.openBill = () => {
    if (S.user && !isActive(S.user)) return; // the paywall is already showing
    if ((S.user || {}).role === "staff") return toast("Ask the business owner to renew the pass");
    A.openModal("bill");
  };

  A.syncExtras = async () => {
    try { const d = await A.api("/stock"); S.stock = d.items; persist(); force(); } catch {}
  };

  A.sync = async () => {
    if (!S.token || !navigator.onLine || S.syncing) return;
    S.syncing = true; force();
    try {
      while (S.queue.length) {
        const b = S.queue.slice(0, 100);
        await A.api("/entries", { method: "POST", body: { entries: b } });
        const ids = new Set(b.map((x) => x.id));
        S.queue = S.queue.filter((x) => !ids.has(x.id));
        persist();
      }
      const d = await A.api("/entries");
      S.entries = d.entries; S.user = d.user;
    } catch (e) {
      if (e.status === 402 && S.user) { S.user = { ...S.user, active: false }; A.openBill(); }
    } finally {
      S.syncing = false; persist(); force();
    }
    if (S.token && navigator.onLine) await A.syncExtras();
  };

  A.add = (e) => {
    if (!isActive(S.user)) return toast("Subscribe to a plan to keep saving.");
    S.queue.push({ id: uid(), date: today(), ts: Date.now(), paid: false, method: "cash", party: "", phone: "", note: "", ...e });
    persist(); force(); A.sync();
  };
  A.entry = (id) => allEntries(S).find((x) => x.id === id);
  A.push = (e) => { if (!isActive(S.user)) return toast("Subscribe to a plan to keep saving."); S.queue.push(e); persist(); force(); A.sync(); };

  A.markPaid = (id) => { const e = A.entry(id); if (e) { A.push({ ...e, paid: true, ts: Date.now() }); toast("Marked as paid 🎉"); } };
  A.remove = async (id) => {
    const e = A.entry(id);
    if (e && (await A.ask("Delete this entry?", [], "Yes, delete")) ) { A.push({ ...e, del: true, ts: Date.now() }); toast("Deleted"); }
  };
  A.edit = async (id) => {
    const e = A.entry(id); if (!e) return;
    const r = await A.ask("Edit entry", [
      { n: "amount", l: "Amount (₦)", t: "number", v: e.amount, r: 1 },
      { n: "note", l: "Description", v: e.note },
    ]);
    if (r && +r.amount > 0) { A.push({ ...e, amount: Math.round(+r.amount), note: r.note }); toast("Updated"); }
  };

  A.remind = (id) => {
    const e = A.entry(id); if (!e) return;
    const m = `Good evening ${e.party || ""}, please a gentle reminder of your outstanding balance of ${ngn(e.amount)} at ${S.user.shop}. Kindly settle at your earliest convenience. Thank you!`;
    open(`https://wa.me/${e.phone}?text=${encodeURIComponent(m)}`, "_blank", "noopener");
  };

  A.openForm = (type, pre = {}) => {
    if (!S.token || !S.user) { A.openAuth("login"); return false; }
    set({ formReq: { type, pre, n: Date.now() } });
    return true;
  };

  A.importCsv = (text) => {
    try {
      const rows = parseCsv(text);
      rows.forEach((r) => S.queue.push(r));
      persist(); force(); A.sync();
      toast(rows.length ? rows.length + " entries imported" : "No valid rows found");
    } catch (e) { toast(e.message); }
  };

  A.handleLaunch = () => {
    const p = new URLSearchParams(location.search);
    let act = p.get("action"), pre = {};
    if (p.get("protocol")) {
      try {
        const u = new URL(decodeURIComponent(p.get("protocol")));
        act = u.hostname || u.pathname.replace(/^\/+/, "");
        const a = Math.round(+u.searchParams.get("amount"));
        if (a > 0) pre.amount = a;
        if (u.searchParams.get("note")) pre.note = u.searchParams.get("note").slice(0, 120);
      } catch {}
    }
    if (p.has("text") || p.has("title") || p.has("url")) {
      act = "sale";
      const t = [p.get("title"), p.get("text"), p.get("url")].filter(Boolean).join(" ");
      pre.note = t.slice(0, 120);
      const a = parseAmount(t); if (a > 0) pre.amount = a;
      toast("Shared text added. Check the amount and save.");
    }
    if (!act) return;
    const logged = S.token && S.user;
    if (act === "sale" || act === "expense" || act === "debt") A.openForm(act, pre);
    else if (act === "note") A.openForm("expense", { focus: "note" });
    else if (act === "close") logged ? A.openModal("report", { type: "all", per: "today" }) : A.openAuth("login");
    else if (act === "insights" && logged) A.openModal("insights");
    else if (act === "stock" && logged) A.openModal("stock");
    else if (act === "import" && !logged) A.openAuth("login");
    history.replaceState({}, "", "/");
  };

  return A;
}

export function AppProvider({ children }) {
  const R = useRef(null);
  if (!R.current) R.current = initial();
  const S = R.current;
  const [, force] = useReducer((x) => x + 1, 0);
  const A = useMemo(() => makeActions(S, force), []); // eslint-disable-line

  useEffect(() => {
    const q = new URLSearchParams(location.search).get("ref");
    if (q && !S.token) { S.refCode = q.toUpperCase(); A.openAuth("register"); history.replaceState({}, "", "/"); }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
      navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.type === "kd-synced" && S.token) A.sync(); });
    }
    (async () => {
      const ref = new URLSearchParams(location.search).get("reference");
      if (ref && S.token) {
        history.replaceState({}, "", "/");
        try {
          const d = await A.api("/billing/verify?reference=" + encodeURIComponent(ref));
          S.user = d.user; A.persist();
          A.toast(d.verified ? "Payment received. Thank you!" : "Payment not confirmed yet");
        } catch (e) { A.toast(e.message); }
      }
      A.sync(); A.handleLaunch(); registerBg(); bgMirror(S);
    })();

    const on = () => { S.online = true; force(); A.sync(); }, off = () => { S.online = false; force(); };
    addEventListener("online", on); addEventListener("offline", off);
    const iv = setInterval(() => { force(); A.sync(); }, 60000);

    if ("launchQueue" in window) {
      launchQueue.setConsumer(async (lp) => {
        if (!lp.files || !lp.files.length) return;
        if (!S.token || !S.user) { A.toast("Log in first, then open the file again"); A.openAuth("login"); return; }
        for (const h of lp.files) { try { A.importCsv(await (await h.getFile()).text()); } catch { A.toast("Could not read that file"); } }
      });
    }
    return () => { removeEventListener("online", on); removeEventListener("offline", off); clearInterval(iv); };
  }, []); // eslint-disable-line

  const list = allEntries(S);
  const value = { S, A, list, T: totals(list), logged: !!S.token && !!S.user };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
