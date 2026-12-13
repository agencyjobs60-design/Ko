import { useT } from "../lib/i18n.jsx";
import { useEffect, useRef, useState } from "react";
import { useApp } from "../store.jsx";
import { ngn, stockLeft, daysLeft, dstr, SUPPORT } from "../lib/util.js";
import { Tilt, CountUp, Li } from "./ui.jsx";

const LABEL = { sale: "Add sale", expense: "Add expense", debt: "Record credit sale" };
const blank = { amount: "", method: "cash", note: "", party: "", phone: "", item: "", qty: "" };

function WeekBars({ list }) {
  const days = Array.from({ length: 7 }, (_, i) => dstr(6 - i));
  const v = days.map((d) => list.filter((x) => x.date === d && (x.type === "sale" || (x.type === "debt" && x.paid))).reduce((n, x) => n + x.amount, 0));
  const max = Math.max(1, ...v);
  return (
    <div className="bars3d" aria-label="Sales, last 7 days">
      {v.map((n, i) => (
        <div key={i} className="b3"><i style={{ height: Math.max(6, (n / max) * 100) + "%", animationDelay: i * 60 + "ms" }} /><small>{days[i].slice(8)}</small></div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { S, A, T, list } = useApp();
  const t = useT();
  const [type, setType] = useState("sale");
  const [f, setF] = useState(blank);
  const [coins, setCoins] = useState([]);
  const amountRef = useRef(null), noteRef = useRef(null);
  const staff = S.user.role === "staff";
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  /* open the form from shortcuts / share target / protocol links */
  useEffect(() => {
    const r = S.formReq; if (!r) return;
    setType(r.type); setF((p) => ({ ...p, ...(r.pre.amount ? { amount: r.pre.amount } : {}), ...(r.pre.note ? { note: r.pre.note } : {}) }));
    setTimeout(() => (r.pre.focus === "note" ? noteRef : amountRef).current?.focus(), 50);
    S.formReq = null;
  }, [S.formReq]); // eslint-disable-line

  /* picking a stock item + qty fills in the amount */
  const it = S.stock.find((i) => i.id === f.item);
  useEffect(() => { if (it && +f.qty > 0) setF((p) => ({ ...p, amount: Math.round(it.price * f.qty) })); }, [f.item, f.qty]); // eslint-disable-line

  const submit = (ev) => {
    ev.preventDefault();
    const amount = Math.round(+f.amount);
    if (!(amount > 0)) return A.toast("Enter a valid amount");
    if (type === "debt" && !f.party.trim()) return A.toast("Enter the customer's name");
    if (type === "expense" && !f.note.trim()) return A.toast("Add a description for this expense");
    A.add({ type, amount, method: type === "debt" ? "cash" : f.method, note: f.note, party: type === "expense" ? "" : f.party.trim(), phone: type === "expense" ? "" : f.phone, itemId: type !== "expense" ? f.item : "", qty: type !== "expense" && f.item ? +f.qty || 0 : 0 });
    setF(blank); A.toast("Saved");
    if (type !== "expense") { const id = Date.now(); setCoins((c) => [...c, id]); setTimeout(() => setCoins((c) => c.filter((x) => x !== id)), 1400); }
  };

  const showItems = (type === "sale" || type === "debt") && S.stock.length;

  return (
    <div className="app">
      <div className="top"><div className="w row">
        <div><div className="date">{new Date().toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" })}</div><b className="shopname">{S.user.shop}</b></div>
        <div className="row gap">
          {!staff && <button className="btn sm alt" onClick={A.openBill}>⚡ Upgrade</button>}
          <span className={"pill" + (S.online ? "" : " off")}>{!S.online ? "OFFLINE" : S.queue.length ? "SYNCING " + S.queue.length : "ONLINE"}</span>
          {!staff && <button className="btn sm ghost" onClick={A.openBill}>{S.user.active ? daysLeft(S.user) + "d left" : "Expired"}</button>}
          <button className="btn sm ghost" onClick={() => A.logout()}>Exit</button>
        </div>
      </div></div>

      <div className="w dash">
        <div className="colA">
          <Tilt className="sum" max={5}>
            <div className="lbl">Net profit today</div>
            <div className="net"><CountUp value={T.s - T.e} /></div>
            <div className="stats">
              {[["Sales", T.s], ["Expenses", T.e], ["Cash", T.c], ["Transfer/POS", T.tr]].map(([l, v]) => (
                <div className="stat" key={l}><span className="lbl">{l}</span><b><CountUp value={v} /></b></div>
              ))}
            </div>
            <WeekBars list={list} />
            <button className="btn big3d full" onClick={() => A.openModal("report", { type: "all", per: "today" })}>Close day &amp; share report</button>
          </Tilt>

          <div className="quick">
            {[["📊 " + t("insights"), "insights"], ["📑 " + t("reports"), "report"], ["📦 " + t("stock"), "stock"], ["👤 " + t("account"), "account"]].map(([l, n]) => (
              <button key={n} className="btn sm ghost lift" onClick={() => A.openModal(n, n === "report" ? { type: "all", per: "today" } : {})}>{l}</button>
            ))}
          </div>

          <div className="seg" role="tablist">
            {[["sale", "+ Sale"], ["expense", "+ Expense"], ["debt", "+ Credit"]].map(([k, l]) => (
              <button key={k} className={type === k ? "on" : ""} onClick={() => setType(k)}>{l}</button>
            ))}
          </div>
          <form className="f formcard" onSubmit={submit} autoComplete="off">
            {type === "sale" && (
              <div className="two"><input placeholder="Customer name (optional)" value={f.party} onChange={set("party")} /><input type="tel" placeholder="Customer phone (optional)" value={f.phone} onChange={set("phone")} /></div>
            )}
            <input ref={amountRef} type="number" inputMode="numeric" min="1" placeholder="Amount (₦)" value={f.amount} onChange={set("amount")} required />
            {type !== "debt" && (
              <div className="two">
                <select value={f.method} onChange={set("method")}><option value="cash">Cash</option><option value="transfer">Transfer / POS</option></select>
                <input ref={noteRef} placeholder={type === "expense" ? "Description (what was it for?)" : "Description (optional)"} value={f.note} onChange={set("note")} />
              </div>
            )}
            {type === "debt" && (
              <>
                <div className="two"><input placeholder="Customer name" value={f.party} onChange={set("party")} /><input type="tel" placeholder="WhatsApp number" value={f.phone} onChange={set("phone")} /></div>
                <input ref={noteRef} placeholder="Description (optional)" value={f.note} onChange={set("note")} />
              </>
            )}
            {showItems && (
              <div className="two">
                <select value={f.item} onChange={set("item")}>
                  <option value="">Item sold (optional)</option>
                  {S.stock.map((i) => <option key={i.id} value={i.id}>{i.name} ({Math.max(0, stockLeft(S, i))} left)</option>)}
                </select>
                <input type="number" step="any" min="0" placeholder="Qty sold" value={f.qty} onChange={set("qty")} />
              </div>
            )}
            <button className="btn alt big3d3">{LABEL[type]}</button>
          </form>
          <div className="coinfx" aria-hidden="true">{coins.map((id) => [0, 1, 2, 3, 4].map((k) => <span key={id + "-" + k} style={{ "--k": k }}>₦</span>))}</div>
        </div>

        <div className="colB">
          <h4>Debtors owing you · <span>{ngn(T.owed)}</span></h4>
          {T.owing.length ? T.owing.map((d) => (
            <Li key={d.id}>
              <div><b>{d.party || "Customer"}</b><small>{d.date}{d.note ? " · " + d.note : ""}</small></div>
              <div className="acts"><span className="amt d">{ngn(d.amount)}</span>
                {d.phone && <button className="btn sm alt" onClick={() => A.remind(d.id)}>Remind</button>}
                <button className="btn sm ghost" onClick={() => A.markPaid(d.id)}>Paid</button>
                {!staff && <button className="btn sm ghost" onClick={() => A.remove(d.id)}>✕</button>}</div>
            </Li>
          )) : <div className="empty">No one owes you. 🎉</div>}

          <h4>Today's entries</h4>
          {T.a.length ? T.a.map((e) => {
            const item = S.stock.find((x) => x.id === e.itemId);
            return (
              <Li key={e.id}>
                <div><b>{e.type === "debt" ? "Credit: " + (e.party || "Customer") : e.type === "sale" ? "Sale" + (e.party ? " to " + e.party : "") : "Expense"}{e.note ? " · " + e.note : ""}</b>
                  <small>{item && e.qty ? item.name + " ×" + e.qty + " · " : ""}{e.method === "transfer" ? "Transfer/POS" : "Cash"}{e.by ? " · " + e.by : ""}</small></div>
                <div className="acts"><span className={"amt " + (e.type === "debt" && !e.paid ? "d" : e.type === "expense" ? "e" : "s")}>{e.type === "expense" ? "−" : ""}{ngn(e.amount)}</span>
                  {e.type !== "expense" && <button className="btn sm ghost" onClick={() => A.openModal("invoice", { id: e.id })}>🧾</button>}
                  {!staff && <><button className="btn sm ghost" onClick={() => A.edit(e.id)}>✎</button><button className="btn sm ghost" onClick={() => A.remove(e.id)}>✕</button></>}</div>
              </Li>
            );
          }) : <div className="empty">No entries yet today.</div>}

          <div className="support">
            <h4>Need help? Contact KoboDesk support</h4>
            <p>Questions about your account, billing or a feature? We're happy to help.</p>
            <div className="two">
              <a className="btn alt" href={"tel:" + SUPPORT.phone}>📞 Call support</a>
              <a className="btn ghost" href={"mailto:" + SUPPORT.email + "?subject=" + encodeURIComponent("KoboDesk support: " + S.user.shop)}>✉️ Email support</a>
            </div>
            <small>{SUPPORT.phone} · {SUPPORT.email}</small>
          </div>
        </div>
      </div>
    </div>
  );
}
