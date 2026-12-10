/* PDF without libraries: draw pages on canvas, wrap them as JPEG pages in a tiny PDF (works offline). */
export function docPdf(head, lines) {
  const P = [], K = 1654 / 595;
  let c, x, y;
  const np = () => {
    c = document.createElement("canvas"); c.width = 1654; c.height = 2339;
    x = c.getContext("2d"); x.scale(K, K); x.fillStyle = "#fff"; x.fillRect(0, 0, 595, 842); P.push(c); y = 40;
  };
  np();
  x.fillStyle = "#064e3b"; x.fillRect(0, 0, 595, 96);
  x.fillStyle = "#fff"; x.font = "700 22px Arial,sans-serif"; x.fillText(head[0], 36, 44);
  x.font = "12px Arial,sans-serif"; x.fillStyle = "#a7f3d0";
  head.slice(1).forEach((h, i) => x.fillText(h, 36, 64 + i * 15));
  y = 124;
  lines.forEach((l) => {
    const t = String(l.t), big = l.b, font = () => (big ? "700 " : "") + (l.s || 11) + "px Arial,sans-serif";
    x.font = font();
    const w = []; let cur = "";
    t.split(" ").forEach((wd) => { if (x.measureText(cur + " " + wd).width > 520) { w.push(cur); cur = wd; } else cur += " " + wd; });
    w.push(cur);
    w.forEach((r) => {
      if (y > 800) { np(); x.font = font(); }
      x.fillStyle = l.c || "#0f172a"; x.fillText(r.trim(), 36, y); y += (l.s || 11) + 6;
    });
  });
  return P;
}

export async function jpgPdf(cs) {
  const en = new TextEncoder(), parts = [], offs = [];
  let len = 0;
  const push = (b) => { const u = typeof b === "string" ? en.encode(b) : b; parts.push(u); len += u.length; };
  const im = [];
  for (const c of cs) {
    const bl = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
    im.push({ w: c.width, h: c.height, d: new Uint8Array(await bl.arrayBuffer()) });
  }
  const obj = (i, f) => { offs[i] = len; push(i + " 0 obj\n"); f(); push("\nendobj\n"); };
  push("%PDF-1.4\n");
  obj(1, () => push("<</Type/Catalog/Pages 2 0 R>>"));
  obj(2, () => push(`<</Type/Pages/Kids[${im.map((_, i) => 3 + 3 * i + " 0 R").join(" ")}]/Count ${im.length}>>`));
  im.forEach((m, i) => {
    const p = 3 + 3 * i, cs2 = "q 595 0 0 842 0 0 cm /I Do Q";
    obj(p, () => push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${p + 2} 0 R>>>>/Contents ${p + 1} 0 R>>`));
    obj(p + 1, () => push(`<</Length ${cs2.length}>>\nstream\n${cs2}\nendstream`));
    obj(p + 2, () => {
      push(`<</Type/XObject/Subtype/Image/Width ${m.w}/Height ${m.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${m.d.length}>>\nstream\n`);
      push(m.d); push("\nendstream");
    });
  });
  const xr = len, n = 3 + 3 * im.length;
  push(`xref\n0 ${n}\n0000000000 65535 f \n` + offs.slice(1).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<</Size ${n}/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}

export function downloadBlob(b, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}

/** Opens the phone's share sheet with a file. Returns false when the device cannot share files (caller should fall back). */
export async function shareFile(b, name, title, text) {
  const f = new File([b], name, { type: b.type });
  if (!(navigator.canShare && navigator.canShare({ files: [f] }))) return false;
  try { await navigator.share({ files: [f], title, text }); } catch (e) { if (e.name !== "AbortError") throw e; }
  return true;
}

/** Reports: share the PDF where possible, otherwise download it. */
export async function savePdf(b, name) {
  if (await shareFile(b, name, name)) return;
  downloadBlob(b, name);
}
