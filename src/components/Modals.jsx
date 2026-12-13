import { useT, LangSelect } from "../lib/i18n.jsx";
import { PW_HINT, strongPw } from "../lib/password.js";
import { useEffect, useRef, useState } from "react";
import { useApp } from "../store.jsx";
import { Modal, Li } from "./ui.jsx";
import { ngn, isActive, stockLeft, daysLeft, dstr, today, waNumber, PLAN_LIST, TRIAL_DAYS, REFEREE_BONUS_DAYS, quote, SUPPORT } from "../lib/util.js";
import { buildReport } from "../lib/reports.js";
import { docPdf, jpgPdf, savePdf, downloadBlob, shareFile } from "../lib/pdf.js";
import { invoiceCanvas, invoiceNo } from "../lib/invoice.js";
import { pushOk, pushOn, pushOff, pushActive } from "../lib/pwa.js";

const Title = ({ children }) => <h3 className="mt">{children}</h3>;
const Close = ({ onClose }) => <button className="btn ghost full mtop" onClick={onClose}>Close</button>;
const fd = (ev) => Object.fromEntries(new FormData(ev.target));

/* ---------- auth ---------- */
function Auth({ onClose }) {
  const { S, A } = useApp();
  const [mode, setMode] = useState(S.authMode), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const reg = mode === "register", [bioOk, setBioOk] = useState(false), [sent, setSent] = useState(false), t = useT();
  useEffect(() => { if (localStorage.kd_bio) A.bioSupported().then(setBioOk); }, []); // eslint-disable-line
  const bio = async () => {
    setBusy(true); setErr("");
    try { const d = await A.bioLogin(); A.setSession(d); A.toast("Welcome back"); } catch (e) { setErr(e.message); setBioOk(!!localStorage.kd_bio); } finally { setBusy(false); }
  };
  const submit = async (ev) => {
    ev.preventDefault(); setBusy(true); setErr("");
    try {
      const f = fd(ev);
      if (reg) { checkPw(f); if (!sent) { await A.api("/auth/register/otp", { method: "POST", body: { phone: f.phone, channel: f.channel } }); setSent(true); A.toast(t("sent")); return; } }
      const d = await A.api("/auth/" + mode, { method: "POST", body: f });
      if (d.user && d.user.staff) { sessionStorage.setItem("at", d.token); location.href = "/admin.html"; return; }
      A.setSession(d); A.toast(reg ? `Welcome! Your ${TRIAL_DAYS}-day free trial has started` : "Welcome back");
      if (isActive(d.user)) A.offerBio();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} label="Account">
      <Title>{reg ? t("create") : t("welcome")}</Title>
      <LangSelect />
      <div className="tabs">
        <button className={reg ? "on" : ""} onClick={() => setMode("register")}>{t("signup")}</button>
        <button className={!reg ? "on" : ""} onClick={() => setMode("login")}>{t("login")}</button>
      </div>
      {!reg && bioOk && <button type="button" className="btn alt big3d3 full mtop" disabled={busy} onClick={bio}>👆 Log in with fingerprint</button>}
      {!reg && bioOk && <div className="err">{err}</div>}
      <form className="f mtop" onSubmit={submit}>
        {reg && <input name="shop" placeholder={t("bizName")} required />}
        <input name="phone" type="tel" placeholder={t("phone")} required />
        <PwInput name="password" placeholder={t("password")} autoComplete={reg ? "new-password" : "current-password"} />
        {reg && <><PwInput name="confirm" placeholder={t("confirm")} autoComplete="new-password" /><small className="muted">{t("hint")}</small></>}
        {reg && <input name="ref" placeholder="Referral code (optional)" autoCapitalize="characters" defaultValue={S.refCode} />}
        {reg && <select name="channel" aria-label={t("via")}><option value="whatsapp">{t("via")}: WhatsApp</option><option value="sms">{t("via")}: SMS</option></select>}
        {reg && sent && <><input name="code" inputMode="numeric" maxLength={6} placeholder={t("code")} required autoComplete="one-time-code" /><button type="button" className="btn ghost" onClick={() => setSent(false)}>{t("resend")}</button></>}
        <div className="err">{err}</div>
        {!reg && <a href="#" className="forgot" onClick={(e) => { e.preventDefault(); A.openModal("otp"); }}>{t("forgot")}</a>}
        <button className="btn alt big3d3" disabled={busy}>{reg ? (sent ? t("start") : t("send")) : t("login")}</button>
      </form>
    </Modal>
  );
}

function PwInput(props) {
  const [show, setShow] = useState(false);
  return <div className="pw"><input {...props} type={show ? "text" : "password"} required /><button type="button" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} onClick={() => setShow(!show)}>{show ? "🙈" : "👁"}</button></div>;
}
const checkPw = (f) => { if (!strongPw(f.password)) throw new Error(PW_HINT); if (f.password !== f.confirm) throw new Error("Passwords do not match"); };

function Otp({ onClose }) {
  const { A } = useApp();
  const [step, setStep] = useState(0), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (ev) => {
    ev.preventDefault(); setBusy(true); setErr("");
    try {
      const f = fd(ev);
      if (!step) { await A.api("/auth/otp/request", { method: "POST", body: { phone: f.phone } }); setStep(1); A.toast("Code sent by SMS"); }
      else { checkPw(f); const d = await A.api("/auth/otp/reset", { method: "POST", body: f }); A.setSession(d); A.toast("Password updated"); }
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose}>
      <Title>Reset password</Title><p className="muted">We'll send a 6-digit code by SMS.</p>
      <form className="f mtop" onSubmit={submit}>
        <input name="phone" type="tel" placeholder="Your phone number" required />
        {step === 1 && <><input name="code" inputMode="numeric" maxLength={6} placeholder="6-digit code" /><PwInput name="password" placeholder="New password" /><PwInput name="confirm" placeholder="Confirm new password" /><small className="muted">{PW_HINT}</small></>}
        <div className="err">{err}</div>
        <button className="btn alt big3d3" disabled={busy}>{step ? "Reset password" : "Send code"}</button>
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      </form>
    </Modal>
  );
}

/* ---------- billing ---------- */
/** Credit banner, promo code box and the plan buttons. Used by the Upgrade screen and by the paywall. */
function PlanPicker() {
  const { S, A } = useApp();
  const [code, setCode] = useState(""), [msg, setMsg] = useState({ t: "", ok: false }), [busy, setBusy] = useState("");
  const credit = S.user.refCredit || 0;
  const onTrial = (S.user.trialEnds || 0) > Date.now() && (S.user.paidUntil || 0) <= Date.now();
  const apply = async () => {
    if (!code.trim()) return;
    try {
      const d = await A.api("/promo/apply", { method: "POST", body: { code: code.trim() } });
      if (d.type === "days") { S.user = d.user; S.promo = ""; A.persist(); setMsg({ ok: true, t: "🎉 " + d.value + " free days added to your account!" }); A.sync(); }
      else { S.promo = code.trim(); setMsg({ ok: true, t: d.value + "% off will be applied to your next payment" }); }
    } catch (e) { S.promo = ""; setMsg({ ok: false, t: e.message }); }
  };
  const pay = async (plan) => {
    setBusy(plan);
    try {
      const d = await A.api("/billing/init", { method: "POST", body: { plan, code: S.promo || "" } });
      if (d.granted) { S.user = d.user; A.persist(); A.sync(); A.toast("🎉 Pass activated with " + d.used + " referral free day" + (d.used === 1 ? "" : "s")); A.closeModal(); return; }
      location.href = d.url;
    } catch (e) { A.toast(e.message); setBusy(""); }
  };
  return (
    <>
      {credit > 0 && <div className="refbox">🎁 You have <b>{credit} referral free day{credit === 1 ? "" : "s"}</b> saved. Each is worth {ngn(100)} and is deducted automatically from the pass you buy.</div>}
      <div className="two promo"><input placeholder="Promo code (optional)" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} /><button className="btn sm alt" onClick={apply}>Apply</button></div>
      <div className="err" style={{ color: msg.ok ? "var(--g7)" : "#e11d48" }}>{msg.t}</div>
      <div className="plans">
        {PLAN_LIST.map((p) => {
          const q = quote(p.price, credit);
          return (
            <button key={p.id} disabled={!!busy} onClick={() => pay(p.id)}>
              {p.save && <span className="save">{p.save}</span>}
              {p.name} · {q.use > 0 ? <><s className="was">{ngn(p.price)}</s> {q.pay ? ngn(q.pay) : "FREE"}</> : ngn(p.price)}
              <br /><small>{p.note}</small>
              {q.use > 0 && <small className="used">Uses {q.use} referral day{q.use === 1 ? "" : "s"} (−{ngn(q.use * 100)})</small>}
            </button>
          );
        })}
      </div>
      {onTrial && <p className="trialnote">Subscribing starts your paid pass today and replaces the {daysLeft(S.user)} day{daysLeft(S.user) === 1 ? "" : "s"} left on your free trial.</p>}
      <p className="muted small">🎁 Bring 5 business owners who buy a weekly pass or longer and get 1 WEEK FREE. No payment needed.</p>
    </>
  );
}

function Bill({ onClose }) {
  const { S } = useApp();
  return (
    <Modal onClose={onClose}>
      <Title>Upgrade your KoboDesk pass</Title>
      <p className="muted">{S.user.active ? "Your access is active. Renew any time; time is added to the end of your current pass." : "Choose a pass to keep recording."}</p>
      <PlanPicker />
      <Close onClose={onClose} />
    </Modal>
  );
}

const noop = () => {};
/** Shown over the whole app when the trial or subscription has run out. Cannot be closed: the only ways out are subscribing or logging out. */
export function Paywall() {
  const { S, A } = useApp();
  const u = S.user, staff = u.role === "staff", subbed = (u.paidUntil || 0) > 0;
  return (
    <Modal onClose={noop} locked label="Subscription required">
      <Title>{subbed ? "Your subscription has expired" : `Your ${TRIAL_DAYS}-day free trial has ended`}</Title>
      {staff ? (
        <p className="muted">This business's pass has expired, so saving is switched off. Ask the business owner to renew it, then log in again.</p>
      ) : (
        <>
          <p className="muted">You can still log in, but saving sales, expenses, credit and stock is switched off until you subscribe. Your records are safe and will be waiting for you.</p>
          <PlanPicker />
        </>
      )}
      <div className="lockhelp">
        <a className="btn ghost" href={"tel:" + SUPPORT.phone}>📞 Call support</a>
        <a className="btn ghost" href={"mailto:" + SUPPORT.email}>✉️ Email support</a>
      </div>
      <button className="btn ghost full mtop" onClick={() => A.logout()}>Log out</button>
    </Modal>
  );
}

/* ---------- reports & invoice ---------- */
function Report({ onClose, type: t0 = "all", per: p0 = "today" }) {
  const { S, A } = useApp();
  const [type, setType] = useState(t0), [per, setPer] = useState(p0);
  const r = buildReport(S, type, per);
  const wa = "https://wa.me/?text=" + encodeURIComponent(r.text);
  const act = async (k) => {
    try {
      if (k === "wa") open(wa, "_blank", "noopener");
      else if (k === "mail") location.href = "mailto:?subject=" + encodeURIComponent(r.head[0]) + "&body=" + encodeURIComponent(r.text);
      else if (k === "sms") location.href = "sms:?&body=" + encodeURIComponent(r.text);
      else if (k === "share") navigator.share ? await navigator.share({ title: r.head[0], text: r.text }) : A.toast("Sharing is not supported here, use Copy");
      else if (k === "copy") { await navigator.clipboard.writeText(r.text); A.toast("Copied"); }
      else if (k === "pdf") {
        const lines = r.sec.map((x) => ({ t: x.replace(/^\n/, ""), s: x.startsWith("NET") || x.startsWith("\n") ? 13 : 11, b: x.startsWith("NET") || x.startsWith("\n") }));
        savePdf(await jpgPdf(docPdf(r.head, lines)), "report-" + type + "-" + today() + ".pdf");
      }
    } catch (e) { if (e.name !== "AbortError") A.toast(e.message); }
  };
  return (
    <Modal onClose={onClose} wide>
      <Title>Reports</Title>
      <div className="two mtop">
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="all">All report</option><option value="sales">Sales report</option><option value="expenses">Expense report</option><option value="credit">Credit report</option><option value="stock">Stock report</option>
        </select>
        <select value={per} onChange={(e) => setPer(e.target.value)}>
          <option value="today">Today</option><option value="yest">Yesterday</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="month">This month</option><option value="all">All time</option>
        </select>
      </div>
      <div className="rp">{r.text}</div>
      <div className="shr">
        <button className="btn" onClick={() => act("wa")}>WhatsApp</button>
        {[["mail", "Email"], ["sms", "SMS"], ["copy", "Copy"], ["share", "Share…"]].map(([k, l]) => <button key={k} className="btn ghost" onClick={() => act(k)}>{l}</button>)}
        <button className="btn alt" onClick={() => act("pdf")}>PDF</button>
      </div>
    </Modal>
  );
}

function Invoice({ onClose, id }) {
  const { S, A } = useApp();
  const e = A.entry(id);
  const cv = useRef(null), [img, setImg] = useState(""), [busy, setBusy] = useState("");
  useEffect(() => {
    if (!e) return;
    try { cv.current = invoiceCanvas(S, e); setImg(cv.current.toDataURL("image/jpeg", 0.92)); } catch (er) { A.toast("Could not draw the invoice: " + er.message); }
  }, [id]); // eslint-disable-line
  if (!e) return null;

  const no = invoiceNo(e), file = "invoice-" + no.slice(4).toLowerCase();
  const owing = e.type === "debt" && !e.paid;
  const summary = `${S.user.shop}\nInvoice ${no} · ${e.date}\n${e.party ? "Customer: " + e.party + "\n" : ""}${owing ? "Balance due: " : "Total paid: "}${ngn(e.amount)}\nThank you for your patronage!`;
  const run = async (k, fn) => { setBusy(k); try { await fn(); } catch (er) { if (er.name !== "AbortError") A.toast(er.message); } finally { setBusy(""); } };
  const pdf = () => jpgPdf([cv.current || invoiceCanvas(S, e)]);

  const share = () => run("share", async () => {
    if (await shareFile(await pdf(), file + ".pdf", "Invoice " + no, summary)) return;
    const num = waNumber(e.phone);
    open((num ? "https://wa.me/" + num : "https://wa.me/") + "?text=" + encodeURIComponent(summary), "_blank", "noopener");
    A.toast("File sharing isn't available here. Opened WhatsApp with the details; use Download to attach the PDF.");
  });
  const download = () => run("pdf", async () => { downloadBlob(await pdf(), file + ".pdf"); A.toast("Invoice PDF downloaded"); });
  const image = () => run("img", async () => {
    const c = cv.current || invoiceCanvas(S, e);
    downloadBlob(await new Promise((r) => c.toBlob(r, "image/png")), file + ".png"); A.toast("Invoice image downloaded");
  });

  return (
    <Modal onClose={onClose} wide label="Invoice">
      <Title>Invoice {no}</Title>
      <div className="shr">
        <button className="btn alt" disabled={!!busy} onClick={share}>{busy === "share" ? "…" : "↗ Share"}</button>
        <button className="btn" disabled={!!busy} onClick={download}>{busy === "pdf" ? "…" : "⬇ PDF"}</button>
        <button className="btn ghost" disabled={!!busy} onClick={image}>{busy === "img" ? "…" : "🖼 Image"}</button>
      </div>
      {img ? <img className="invprev" src={img} alt={"Invoice " + no} /> : <div className="empty mtop">Preparing invoice…</div>}
      <Close onClose={onClose} />
    </Modal>
  );
}

/* ---------- insights ---------- */
function Insights({ onClose }) {
  const { S, A, list } = useApp();
  const t = useT(), custom = S.range === "custom", from = S.from || dstr(6), to = S.to || today();
  const span = custom ? Math.min(366, Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1)) || 1 : S.range;
  const n = span, staff = S.user.role === "staff";
  const days = Array.from({ length: n }, (_, i) => (custom ? new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10) : dstr(n - 1 - i))), by = {}, who = {};
  days.forEach((d) => (by[d] = { s: 0, e: 0 }));
  list.forEach((x) => {
    const b = by[x.date]; if (!b) return;
    if (x.type === "expense") b.e += x.amount;
    else if (x.type === "sale" || (x.type === "debt" && x.paid)) { b.s += x.amount; if (x.by) who[x.by] = (who[x.by] || 0) + x.amount; }
  });
  const sales = days.reduce((a, d) => a + by[d].s, 0), exp = days.reduce((a, d) => a + by[d].e, 0);
  const max = Math.max(1, ...days.map((d) => by[d].s)), best = days.reduce((a, d) => (by[d].s > by[a].s ? d : a), days[0]);
  const owing = {}; list.filter((x) => x.type === "debt" && !x.paid).forEach((x) => { const k = x.party || "Customer"; owing[k] = (owing[k] || 0) + x.amount; });
  const top = Object.entries(owing).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const worth = S.stock.reduce((a, i) => a + Math.max(0, i.qty) * (i.cost || 0), 0);
  return (
    <Modal onClose={onClose} wide>
      <Title>📊 {t("insights")}</Title>
      <select className="mtop" aria-label={t("period")} value={S.range} onChange={(e) => A.set({ range: e.target.value === "custom" ? "custom" : +e.target.value })}>
        {[[1, "d1"], [3, "d3"], [7, "d7"], [30, "d30"], ["custom", "custom"]].map(([v, k]) => <option key={v} value={v}>{t(k)}</option>)}
      </select>
      {custom && <div className="two mtop">
        <label>{t("from")} <input type="date" value={from} max={to} onChange={(e) => A.set({ from: e.target.value })} /></label>
        <label>{t("to")} <input type="date" value={to} min={from} max={today()} onChange={(e) => A.set({ to: e.target.value })} /></label>
      </div>}
      <div className="stats">{[["Sales", sales], ["Expenses", exp], ["Net profit", sales - exp], ["Daily average", sales / n]].map(([l, v]) => <div className="stat" key={l}><span className="lbl">{l}</span><b>{ngn(v)}</b></div>)}</div>
      <h4>Daily sales · best day {best.slice(5)}</h4>
      <div className="bars3d tall">{days.map((d) => <div key={d} className="b3"><i style={{ height: Math.max(4, (by[d].s / max) * 100) + "%" }} /><small>{n === 7 ? d.slice(8) : ""}</small></div>)}</div>
      <h4>Top debtors</h4>
      {top.length ? top.map(([k, v]) => <Li key={k}><b>{k}</b><span className="amt d">{ngn(v)}</span></Li>) : <div className="empty">No debtors 🎉</div>}
      {Object.keys(who).length > 0 && <><h4>Sales by staff</h4>{Object.entries(who).sort((a, b) => b[1] - a[1]).map(([k, v]) => <Li key={k}><b>{k}</b><span className="amt s">{ngn(v)}</span></Li>)}</>}
      {S.stock.length > 0 && !staff && <><h4>Stock</h4><Li><span>Stock value (at cost)</span><b>{ngn(worth)}</b></Li></>}
      <Close onClose={onClose} />
    </Modal>
  );
}

/* ---------- stock ---------- */
function Stock({ onClose }) {
  const { S, A } = useApp();
  const own = S.user.role !== "staff";
  useEffect(() => { A.syncExtras(); }, []); // eslint-disable-line
  const call = async (fn) => { try { await fn(); await A.syncExtras(); } catch (e) { A.toast(e.message); } };
  const restock = async (i) => { const r = await A.ask("Quantity to add", [{ n: "n", l: i.name, t: "number", r: 1 }], "Add"); if (r && +r.n) call(() => A.api("/stock/restock", { method: "POST", body: { id: i.id, add: +r.n } })); };
  const price = async (i) => { const r = await A.ask("Selling price (₦)", [{ n: "p", l: i.name, t: "number", v: i.price, r: 1 }]); if (r && +r.p >= 0) call(() => A.api("/stock", { method: "POST", body: { items: [{ ...i, price: +r.p, keepQty: true }] } })); };
  const del = async (i) => { if (await A.ask("Remove this item?", [], "Yes, remove")) call(() => A.api("/stock/remove", { method: "POST", body: { id: i.id } })); };
  const add = (ev) => {
    ev.preventDefault(); const d = fd(ev), form = ev.target;
    call(async () => { await A.api("/stock", { method: "POST", body: { items: [{ id: crypto.randomUUID().replace(/-/g, "").slice(0, 32), name: d.name, qty: +d.qty, cost: +d.cost || 0, price: +d.price, low: d.low === "" ? 5 : +d.low }] } }); form.reset(); A.toast("Item added"); });
  };
  return (
    <Modal onClose={onClose} wide>
      <Title>📦 Stock</Title>
      {S.stock.length ? S.stock.map((i) => {
        const q = stockLeft(S, i), low = q <= i.low;
        return (
          <Li key={i.id}><div><b>{i.name}</b><small>{ngn(i.price)} each{own && i.cost ? " · cost " + ngn(i.cost) : ""}</small></div>
            <div className="acts"><span className={"amt " + (low ? "e" : "s")}>{Math.max(0, q)}{low ? " ⚠" : ""}</span>
              {own && <><button className="btn sm ghost" onClick={() => restock(i)}>＋</button><button className="btn sm ghost" onClick={() => price(i)}>✎</button><button className="btn sm ghost" onClick={() => del(i)}>✕</button></>}</div></Li>
        );
      }) : <div className="empty">No stock items yet.</div>}
      {own && (
        <form className="f mtop" onSubmit={add}>
          <input name="name" placeholder="Item name" required />
          <div className="two"><input name="qty" type="number" step="any" placeholder="Quantity" required /><input name="low" type="number" step="any" placeholder="Low-stock alert at" defaultValue={5} /></div>
          <div className="two"><input name="cost" type="number" step="any" placeholder="Cost price (₦)" /><input name="price" type="number" step="any" placeholder="Selling price (₦)" required /></div>
          <button className="btn alt">Add item</button>
        </form>
      )}
      <Close onClose={onClose} />
    </Modal>
  );
}

/* ---------- account ---------- */
function BioRow() {
  const { S, A } = useApp();
  const [sup, setSup] = useState(null), [busy, setBusy] = useState(false), on = A.bioOn();
  useEffect(() => { A.bioSupported().then(setSup); }, []); // eslint-disable-line
  if (sup === false) return <p className="muted small">This device does not support fingerprint login.</p>;
  const toggle = async () => {
    setBusy(true);
    try { if (on) { await A.bioOff(); A.toast("Fingerprint login turned off"); } else { await A.bioEnable(); A.toast("Fingerprint login is on 👆"); } } catch (e) { A.toast(e.message); }
    setBusy(false);
  };
  return <Li><div><b>{on ? "On for this device" : "Off"}</b><small>Log in with your fingerprint instead of typing your password</small></div><button className={"btn sm " + (on ? "ghost" : "alt")} disabled={busy || sup === null} onClick={toggle}>{on ? "Turn off" : "Turn on"}</button></Li>;
}

function Account({ onClose }) {
  const { S, A } = useApp();
  const [me, setMe] = useState(null), [loaded, setLoaded] = useState(false), [push, setPush] = useState(false);
  const own = S.user.role !== "staff", u = S.user, st = S.staffList;
  const load = async () => {
    try { const m = await A.api("/me"); S.user = m.user; A.persist(); setMe(m); } catch {}
    if (own) { try { S.staffList = (await A.api("/staff")).staff; } catch {} }
    setLoaded(true); A.set({});
  };
  useEffect(() => { load(); pushActive().then(setPush); }, []); // eslint-disable-line
  const pay = st.reduce((n, x) => n + (x.salary || 0), 0);
  const saveProfile = async (ev) => { ev.preventDefault(); try { const d = await A.api("/me/settings", { method: "POST", body: fd(ev) }); S.user = d.user; A.persist(); A.toast("Business details saved"); } catch (e) { A.toast(e.message); } };
  const addStaff = async (ev) => { ev.preventDefault(); const form = ev.target; try { await A.api("/staff", { method: "POST", body: fd(ev) }); form.reset(); A.toast("Staff added"); load(); } catch (e) { A.toast(e.message); } };
  const rmStaff = async (s) => { if (await A.ask("Remove this staff?", [], "Yes, remove")) { try { await A.api("/staff/remove", { method: "POST", body: { id: s.id } }); load(); } catch (e) { A.toast(e.message); } } };
  const toggleRemind = async (ev) => { const on = ev.target.checked; try { const d = await A.api("/me/settings", { method: "POST", body: { remind: on } }); S.user = d.user; A.persist(); A.toast(on ? "Daily reminder on" : "Daily reminder off"); } catch (e) { A.toast(e.message); ev.target.checked = !on; } };
  const togglePush = async (ev) => { const on = ev.target.checked; try { on ? await pushOn(A.api) : await pushOff(A.api); setPush(on); A.toast(on ? "Push notifications on" : "Push notifications off"); } catch (e) { A.toast(e.message); ev.target.checked = !on; } };
  const link = location.origin + "/?ref=" + u.refCode;
  return (
    <Modal onClose={onClose} wide>
      <Title>👤 My account</Title>
      <Li><div><b>{u.shop}</b><small>{u.phone} · {own ? "Owner" : "Staff"}</small></div><span className="pill2">{u.active ? daysLeft(u) + " days left" : "Expired"}</span></Li>
      {own ? (
        <>
          <h4>Business details (shown on invoices)</h4>
          <form className="f" onSubmit={saveProfile} key={u.shop + (u.address || "")}>
            <input name="shop" defaultValue={u.shop} placeholder="Business name" required /><input name="address" defaultValue={u.address || ""} placeholder="Business address" />
            <input name="shopPhone" type="tel" defaultValue={u.shopPhone || ""} placeholder="Business phone number" /><button className="btn alt">Save business details</button>
          </form>
          <h4>Refer &amp; earn</h4>
          <div className="refbox">🔥 <b>Bring 5, get 1 week FREE!</b> No payment. It starts when your current subscription ends.<br /><progress max={5} value={u.refProgress || 0} style={{ width: "100%" }} /><br /><b>{u.refProgress || 0} of 5</b> genuine users (verified, on a weekly pass or longer){u.refCredit ? ` · ${u.refCredit} earlier free day(s) saved` : ""}</div>
          <Li><div><b>{u.refCode || "..."}</b><small>{(me && me.ref.count) || 0} friends subscribed</small></div>
            <div className="acts"><button className="btn sm ghost" onClick={async () => { await navigator.clipboard.writeText(link); A.toast("Link copied"); }}>Copy</button>
              <button className="btn sm alt" onClick={() => open("https://wa.me/?text=" + encodeURIComponent("Run your business the easy way with KoboDesk. Use my code " + u.refCode + " to get " + REFEREE_BONUS_DAYS + " extra free days on top of your " + TRIAL_DAYS + "-day trial: " + link), "_blank", "noopener")}>WhatsApp</button></div></Li>
          <h4>Language</h4><LangSelect />
          <h4>Daily reminder</h4>
          <label className="li chk"><span>6:30 PM reminder to close my business</span><input type="checkbox" defaultChecked={!!u.remind} onChange={toggleRemind} /></label>
          {pushOk() && <label className="li chk"><span>Push notifications on this device</span><input type="checkbox" checked={push} onChange={togglePush} /></label>}
          <h4>Staff · payroll {ngn(pay)}/month</h4>
          {st.length ? st.map((s) => (
            <Li key={s.id}><div><b>{s.name}</b><small>{s.position} · {ngn(s.salary)}</small></div>
              <div className="acts">{s.salary ? <button className="btn sm alt" onClick={() => { A.add({ type: "expense", amount: s.salary, note: "Salary: " + s.name + " (" + s.position + ")" }); A.toast("Salary recorded as expense"); }}>Pay</button> : null}
                <button className="btn sm ghost" onClick={() => rmStaff(s)}>✕</button></div></Li>
          )) : <div className="empty">{loaded ? "No staff yet." : "Loading…"}</div>}
          <form className="f" onSubmit={addStaff}><input name="name" placeholder="Staff name" required /><input name="position" placeholder="Position (e.g. Cashier)" required /><input name="salary" type="number" min="0" placeholder="Monthly salary (₦)" /><button className="btn alt">Add staff</button></form>
        </>
      ) : <p className="muted">You are signed in as staff.</p>}
      <h4>Fingerprint login</h4>
      <BioRow />
      <button className="btn ghost full mtop" onClick={() => A.logout()}>Log out</button>
    </Modal>
  );
}

/* ---------- generic ask dialog ---------- */
function Ask({ m }) {
  const { A } = useApp();
  const submit = (ev) => { ev.preventDefault(); const v = fd(ev), res = m.res; m.res = null; A.set({ modal: m.prev || null }); res(v); };
  return (
    <Modal onClose={A.closeModal} label={m.title}>
      <Title>{m.title}</Title>
      <form className="f mtop" onSubmit={submit}>
        {m.fields.map((q) => q.opts
          ? <label key={q.n} className="fl">{q.l}<select name={q.n}>{q.opts.map((o) => <option key={o}>{o}</option>)}</select></label>
          : <label key={q.n} className="fl">{q.l}<input name={q.n} type={q.t || "text"} step="any" defaultValue={q.v ?? ""} required={!!q.r} autoFocus /></label>)}
        <button className="btn alt big3d3">{m.ok}</button>
      </form>
    </Modal>
  );
}

const MAP = { auth: Auth, otp: Otp, bill: Bill, report: Report, invoice: Invoice, insights: Insights, stock: Stock, account: Account };

export default function ModalHost() {
  const { S, A } = useApp();
  const m = S.modal; if (!m) return null;
  if (m.name === "ask") return <Ask m={m} key="ask" />;
  const C = MAP[m.name]; if (!C) return null;
  const { name, ...props } = m;
  return <C key={name} onClose={A.closeModal} {...props} />;
}
