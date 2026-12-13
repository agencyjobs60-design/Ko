/* Invoice drawn on a canvas (A4, 595x842 pt at ~2.8x), then wrapped into a PDF by jpgPdf(). Works offline. */
import { ngn, waNumber } from "./util.js";
import { drawQr } from "./qr.js";

const K = 1654 / 595;
const C = {
  g9: "#064e3b", g8: "#065f46", g7: "#047857", g5: "#10b981", g1: "#d1fae5", g0: "#ecfdf5",
  amber: "#f59e0b", amberL: "#fde68a", ink: "#0f172a", mute: "#64748b", line: "#e2e8f0", faint: "#f8fafc",
  rose: "#e11d48", roseL: "#ffe4e6",
};
const FONT = "Arial,Helvetica,sans-serif";

export const invoiceNo = (e) => "INV-" + e.id.slice(0, 8).toUpperCase();

const niceDate = (d) => {
  const t = new Date(d + "T00:00:00");
  return isNaN(t) ? d : t.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
};

const QR_MAX_BYTES = 200; // the QR generator holds 213 bytes; stay safely under it
const bytes = (t) => new TextEncoder().encode(t).length;

/** What the QR code opens: a WhatsApp chat with the shop about this invoice. Always fits in the QR, however long the shop name is. */
export function invoiceQrText(S, e) {
  const u = S.user, no = invoiceNo(e);
  const num = waNumber(u.shopPhone) || waNumber(u.phone);
  if (num) {
    for (const n of [28, 14, 0]) {
      const msg = `Hello${n ? " " + u.shop.slice(0, n) : ""}, I have an enquiry about invoice ${no} (${e.date}).`;
      const url = `https://wa.me/${num}?text=${encodeURIComponent(msg)}`;
      if (bytes(url) <= QR_MAX_BYTES) return url;
    }
  }
  return `${u.shop.slice(0, 40)} | Invoice ${no} | ${e.date} | ${ngn(e.amount)}`;
}

function rr(x, px, py, w, h, r) {
  x.beginPath();
  x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r);
  x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r);
  x.arcTo(px, py, px + w, py, r);
  x.closePath();
}

function wrap(x, text, maxW) {
  const out = []; let cur = "";
  String(text).split(/\s+/).forEach((w) => {
    const t = cur ? cur + " " + w : w;
    if (x.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t;
  });
  if (cur) out.push(cur);
  return out.length ? out : [""];
}

/** Keep the first n lines; if text was cut, end the last kept line with an ellipsis. */
function clip(lines, n) {
  const out = lines.slice(0, n);
  if (lines.length > n) out[n - 1] = out[n - 1].replace(/\s*\S{0,2}$/, "") + "…";
  return out;
}

export function invoiceCanvas(S, e) {
  const u = S.user, no = invoiceNo(e);
  const c = document.createElement("canvas");
  c.width = 1654; c.height = 2339;
  const x = c.getContext("2d");
  x.scale(K, K);
  x.fillStyle = "#fff"; x.fillRect(0, 0, 595, 842);

  const T = (s, px, py, { size = 11, bold = false, color = C.ink, align = "left" } = {}) => {
    x.font = `${bold ? "700 " : ""}${size}px ${FONT}`; x.fillStyle = color; x.textAlign = align; x.fillText(s, px, py);
  };

  const it = S.stock.find((i) => i.id === e.itemId);
  const owing = e.type === "debt" && !e.paid;
  const qty = it && e.qty ? e.qty : 1;
  const unit = e.amount / qty;
  const method = owing ? "On credit" : e.method === "transfer" ? "Transfer / POS" : "Cash";

  /* ---- header band ---- */
  const hg = x.createLinearGradient(0, 0, 595, 120);
  hg.addColorStop(0, C.g9); hg.addColorStop(1, C.g7);
  x.fillStyle = hg; x.fillRect(0, 0, 595, 116);
  x.fillStyle = C.amber; x.fillRect(0, 116, 595, 5);
  x.fillStyle = "rgba(255,255,255,.07)"; x.beginPath(); x.arc(560, 20, 110, 0, 7); x.fill();
  x.beginPath(); x.arc(470, 130, 70, 0, 7); x.fill();

  x.font = `700 24px ${FONT}`;
  const shopLines = clip(wrap(x, u.shop, 330), 2);
  shopLines.forEach((l, i) => T(l, 36, 46 + i * 27, { size: 24, bold: true, color: "#fff" }));
  const sub = [u.address, u.shopPhone && "Tel: " + u.shopPhone].filter(Boolean).join("   |   ") || u.phone;
  x.font = `11px ${FONT}`;
  wrap(x, sub, 330).slice(0, 2).forEach((l, i) => T(l, 36, 46 + shopLines.length * 27 - 4 + i * 15, { size: 11, color: "#a7f3d0" }));

  T("INVOICE", 559, 50, { size: 30, bold: true, color: "#fff", align: "right" });
  T(no, 559, 72, { size: 12, bold: true, color: C.amberL, align: "right" });
  const label = owing ? "BALANCE DUE" : "PAID", pw = owing ? 98 : 62;
  rr(x, 559 - pw, 84, pw, 22, 11); x.fillStyle = owing ? C.rose : C.g5; x.fill();
  T(label, 559 - pw / 2, 99, { size: 10.5, bold: true, color: "#fff", align: "center" });

  /* ---- info cards ---- */
  const box = (px, title) => {
    rr(x, px, 142, 255, 92, 10); x.fillStyle = C.g0; x.fill(); x.strokeStyle = C.g1; x.lineWidth = 1; x.stroke();
    x.fillStyle = C.g7; rr(x, px, 142, 5, 92, 2); x.fill();
    T(title, px + 16, 160, { size: 9, bold: true, color: C.g7 });
  };
  box(36, "BILLED TO");
  x.font = `700 15px ${FONT}`;
  const who = wrap(x, e.party || "Walk-in customer", 222);
  clip(who, 2).forEach((l, i) => T(l, 52, 184 + i * 17, { size: 15, bold: true }));
  T(e.phone || "No phone number given", 52, 184 + Math.min(who.length, 2) * 17 + 9, { size: 11, color: C.mute });

  box(304, "INVOICE DETAILS");
  [["Invoice no", no], ["Date", niceDate(e.date)], ["Payment", method], ["Served by", (e.by || "Business owner").slice(0, 22)]].forEach(([a, b], i) => {
    T(a, 320, 178 + i * 15, { size: 10, color: C.mute });
    T(b, 543, 178 + i * 15, { size: 10, bold: true, align: "right" });
  });

  /* ---- items table ---- */
  let y = 256;
  x.fillStyle = C.g7; rr(x, 36, y, 523, 26, 6); x.fill();
  T("DESCRIPTION", 48, y + 17, { size: 9.5, bold: true, color: "#fff" });
  T("QTY", 330, y + 17, { size: 9.5, bold: true, color: "#fff", align: "center" });
  T("UNIT PRICE", 440, y + 17, { size: 9.5, bold: true, color: "#fff", align: "right" });
  T("AMOUNT", 547, y + 17, { size: 9.5, bold: true, color: "#fff", align: "right" });
  y += 26;

  x.font = `700 12px ${FONT}`;
  const d1 = wrap(x, it ? it.name : e.note || "Goods / services", 245);
  x.font = `10.5px ${FONT}`;
  const d2 = it && e.note ? wrap(x, e.note, 245) : [];
  const rows = d1.length + d2.length, rh = Math.max(40, rows * 15 + 20);
  x.fillStyle = C.faint; x.fillRect(36, y, 523, rh);
  x.strokeStyle = C.line; x.lineWidth = 1; x.strokeRect(36.5, y + 0.5, 522, rh);
  d1.forEach((l, i) => T(l, 48, y + 24 + i * 15, { size: 12, bold: true }));
  d2.forEach((l, i) => T(l, 48, y + 24 + d1.length * 15 + i * 15, { size: 10.5, color: C.mute }));
  const mid = y + rh / 2 + 4;
  T(String(Math.round(qty * 100) / 100), 330, mid, { size: 12, align: "center" });
  T(ngn(unit), 440, mid, { size: 12, align: "right" });
  T(ngn(e.amount), 547, mid, { size: 12, bold: true, align: "right" });
  y += rh + 18;

  /* ---- totals ---- */
  const tx = 339, tw = 220;
  const sumRow = (a, b, col) => { T(a, tx + 12, y, { size: 11, color: C.mute }); T(b, tx + tw - 12, y, { size: 11, bold: true, color: col || C.ink, align: "right" }); y += 20; };
  sumRow("Subtotal", ngn(e.amount));
  sumRow("Amount paid", ngn(owing ? 0 : e.amount), owing ? C.mute : C.g7);
  y += 2;
  rr(x, tx, y - 4, tw, 40, 10); x.fillStyle = owing ? C.rose : C.g7; x.fill();
  T(owing ? "BALANCE DUE" : "TOTAL PAID", tx + 14, y + 20, { size: 10.5, bold: true, color: "#fff" });
  T(ngn(e.amount), tx + tw - 14, y + 22, { size: 17, bold: true, color: "#fff", align: "right" });
  const totalsBottom = y + 40;

  // left of totals: payment status note
  rr(x, 36, totalsBottom - 78, 280, 62, 10); x.fillStyle = owing ? C.roseL : C.g0; x.fill();
  T(owing ? "Payment pending" : "Payment received", 50, totalsBottom - 54, { size: 11, bold: true, color: owing ? C.rose : C.g7 });
  x.font = `10.5px ${FONT}`;
  wrap(x, owing ? "Please settle this balance at your earliest convenience. Thank you." : `Paid by ${method}. Nothing more to pay.`, 250)
    .slice(0, 2).forEach((l, i) => T(l, 50, totalsBottom - 38 + i * 14, { size: 10.5, color: C.mute }));

  /* ---- complaints & enquiries ---- */
  const sy = Math.max(468, totalsBottom + 30);
  x.fillStyle = C.amber; rr(x, 36, sy, 5, 22, 2); x.fill();
  T("COMPLAINTS & ENQUIRIES", 50, sy + 16, { size: 13, bold: true, color: C.g9 });
  T("Something not right, or a question? Write it here and hand it to the cashier, or scan the code to chat with us.", 36, sy + 36, { size: 9.5, color: C.mute });

  const py = sy + 48, ph = 218;
  // writing panel
  rr(x, 36, py, 372, ph, 12); x.fillStyle = "#fff"; x.fill(); x.strokeStyle = C.g5; x.lineWidth = 1.2; x.setLineDash([5, 4]); x.stroke(); x.setLineDash([]);
  [["Complaint", 52], ["Enquiry", 140], ["Suggestion", 218]].forEach(([l, bx]) => {
    x.strokeStyle = C.g7; x.lineWidth = 1.2; rr(x, bx, py + 14, 12, 12, 3); x.stroke();
    T(l, bx + 18, py + 24, { size: 10.5, bold: true, color: C.g8 });
  });
  x.strokeStyle = C.line; x.lineWidth = 1;
  for (let i = 0; i < 6; i++) { const ly = py + 56 + i * 24; x.beginPath(); x.moveTo(52, ly); x.lineTo(392, ly); x.stroke(); }
  T("Name:", 52, py + ph - 16, { size: 10, bold: true, color: C.g8 });
  x.beginPath(); x.moveTo(86, py + ph - 17); x.lineTo(210, py + ph - 17); x.stroke();
  T("Phone:", 222, py + ph - 16, { size: 10, bold: true, color: C.g8 });
  x.beginPath(); x.moveTo(258, py + ph - 17); x.lineTo(392, py + ph - 17); x.stroke();

  // QR panel
  rr(x, 420, py, 139, ph, 12); x.fillStyle = C.g0; x.fill(); x.strokeStyle = C.g1; x.lineWidth = 1; x.stroke();
  drawQr(x, invoiceQrText(S, e), 432, py + 12, 115, C.g9);
  T("SCAN TO CHAT", 489.5, py + 144, { size: 10.5, bold: true, color: C.g9, align: "center" });
  T("with " + (u.shop.length > 18 ? u.shop.slice(0, 17) + "…" : u.shop), 489.5, py + 158, { size: 9, color: C.mute, align: "center" });
  const contact = u.shopPhone || (/^\d{10,}$/.test(u.phone) ? u.phone : "");
  if (contact) { T("or call", 489.5, py + 176, { size: 9, color: C.mute, align: "center" }); T(contact, 489.5, py + 192, { size: 11, bold: true, color: C.g8, align: "center" }); }
  else T("on WhatsApp", 489.5, py + 172, { size: 9, color: C.mute, align: "center" });

  /* ---- footer ---- */
  const fy = 842 - 52;
  x.fillStyle = C.g9; x.fillRect(0, fy, 595, 52);
  x.fillStyle = C.amber; x.fillRect(0, fy, 595, 3);
  T("Thank you for your patronage!", 297.5, fy + 24, { size: 13, bold: true, color: "#fff", align: "center" });
  T(`Invoice ${no}  ·  Generated with KoboDesk.ng`, 297.5, fy + 41, { size: 9, color: "#a7f3d0", align: "center" });

  return c;
}
