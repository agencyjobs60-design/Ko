import { ngn, today, dstr, allEntries, sumUp, stockLeft } from "./util.js";

export const PL = { today: "Today", yest: "Yesterday", 7: "Last 7 days", 30: "Last 30 days", month: "This month", all: "All time" };

export function range(p) {
  const t = today(), m = t.slice(0, 8) + "01";
  return { today: [t, t], yest: [dstr(1), dstr(1)], 7: [dstr(6), t], 30: [dstr(29), t], month: [m, t], all: ["0000", "9999"] }[p] || [t, t];
}

export function line(S, e) {
  const it = S.stock.find((x) => x.id === e.itemId);
  return `${e.date} ${e.type === "expense" ? "−" : "+"}${ngn(e.amount)} ${
    e.type === "debt" ? "Credit(" + (e.paid ? "paid" : "owing") + ") " + (e.party || "") : e.type === "sale" ? "Sale" + (e.party ? " to " + e.party : "") : "Expense"
  }${it && e.qty ? " · " + it.name + " x" + e.qty : ""}${e.note ? " · " + e.note : ""} [${e.method === "transfer" ? "Transfer" : "Cash"}${e.by ? ", " + e.by : ""}]`;
}

export function buildReport(S, type, per) {
  const [f, t] = range(per), everything = allEntries(S), L = everything.filter((e) => e.date >= f && e.date <= t);
  const { s, e: ex, c, tr } = sumUp(L);
  const owing = everything.filter((x) => x.type === "debt" && !x.paid), owed = owing.reduce((n, x) => n + x.amount, 0), sec = [];
  const name = { all: per === "today" ? "Daily Close" : "All report", sales: "Sales report", expenses: "Expense report", credit: "Credit report", stock: "Stock report" }[type];
  const head = [`${S.user.shop} – ${name}`, PL[per] + " (" + (per === "all" ? "all dates" : f === t ? f : f + " to " + t) + ")"];
  if (type === "all" || type === "sales") sec.push(`Sales: ${ngn(s)}  (Cash ${ngn(c)} · Transfer/POS ${ngn(tr)})`);
  if (type === "all" || type === "expenses") sec.push(`Expenses: ${ngn(ex)}`);
  if (type === "all") sec.push(`NET PROFIT: ${ngn(s - ex)}`);
  let rows = [];
  if (type === "all") rows = L;
  else if (type === "sales") rows = L.filter((x) => x.type === "sale" || (x.type === "debt" && x.paid));
  else if (type === "expenses") rows = L.filter((x) => x.type === "expense");
  else if (type === "credit") rows = L.filter((x) => x.type === "debt");
  if (type !== "stock") { sec.push(`\nTransactions (${rows.length})`); rows.forEach((e) => sec.push("• " + line(S, e))); }
  if (type === "all" || type === "credit") {
    sec.push(`\nDebtors owing: ${ngn(owed)} (${owing.length})`);
    owing.forEach((d) => sec.push(`• ${d.party || "Customer"} ${ngn(d.amount)} (${d.date})${d.note ? " · " + d.note : ""}`));
  }
  if (type === "stock") {
    sec.push("Item · left · price · sold in period");
    S.stock.forEach((i) => {
      const sold = L.filter((e) => e.itemId === i.id && e.type !== "expense").reduce((n, e) => n + (e.qty || 0), 0);
      sec.push(`• ${i.name} · ${Math.max(0, stockLeft(S, i))}${stockLeft(S, i) <= i.low ? " (LOW)" : ""} · ${ngn(i.price)} · sold ${sold}`);
    });
    sec.push("Stock value (cost): " + ngn(S.stock.reduce((a, i) => a + Math.max(0, i.qty) * (i.cost || 0), 0)));
  }
  return { head, sec, text: head.join("\n") + "\n\n" + sec.join("\n") + "\n\nGenerated on KoboDesk.ng" };
}

export const dailyReport = (S) => buildReport(S, "all", "today").text;

export const shopHead = (S) => [S.user.shop, [S.user.address, S.user.shopPhone && "Tel: " + S.user.shopPhone].filter(Boolean).join("  |  ") || S.user.phone];

export function invLines(S, e) {
  const it = S.stock.find((x) => x.id === e.itemId);
  const pay = e.type === "debt" && !e.paid ? "ON CREDIT (owing)" : e.method === "transfer" ? "Paid by Transfer/POS" : "Paid in Cash";
  return [
    { t: "INVOICE", s: 20, b: 1, c: "#047857" },
    { t: "Invoice no: INV-" + e.id.slice(0, 8).toUpperCase() + "    Date: " + e.date, s: 12 },
    { t: "Billed to: " + (e.party || "Walk-in customer") + (e.phone ? " (" + e.phone + ")" : ""), s: 12 },
    { t: " ", s: 8 },
    { t: "Description: " + (it ? it.name + " x " + e.qty + (it.price ? " @ " + ngn(it.price) : "") : "Goods / services") + (e.note ? " - " + e.note : ""), s: 12 },
    { t: " ", s: 8 },
    { t: "TOTAL: " + ngn(e.amount), s: 22, b: 1 },
    { t: "Status: " + pay, s: 12, b: 1 },
    { t: " ", s: 10 },
    { t: "Served by: " + (e.by || S.user.shop), s: 10, c: "#64748b" },
    { t: "Thank you for your patronage!", s: 12 },
  ];
}
