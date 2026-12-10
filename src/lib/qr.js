/* Minimal QR Code generator, no libraries, works offline.
   Byte mode, error-correction level M, versions 1-10 (up to 213 bytes). Enough for a WhatsApp link. */

// [total codewords, EC codewords per block, [blocks, data codewords per block], ...]
const VER = [
  null,
  [26, 10, [1, 16]],
  [44, 16, [1, 28]],
  [70, 26, [1, 44]],
  [100, 18, [2, 32]],
  [134, 24, [2, 43]],
  [172, 16, [4, 27]],
  [196, 18, [4, 31]],
  [242, 22, [2, 38], [2, 39]],
  [292, 22, [3, 36], [2, 37]],
  [346, 26, [4, 43], [1, 44]],
];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const VINFO = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };

/* ---- Reed-Solomon over GF(256), polynomial 0x11D ---- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsGen(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    g.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); });
    g = next;
  }
  return g;
}

function rsEncode(data, n) {
  const g = rsGen(n), r = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ r[0];
    r.shift(); r.push(0);
    if (f) for (let i = 0; i < n; i++) r[i] ^= mul(g[i + 1], f);
  }
  return r;
}

/* ---- data encoding ---- */
function utf8(s) {
  return Array.from(new TextEncoder().encode(s));
}

function pickVersion(len) {
  for (let v = 1; v <= 10; v++) {
    const groups = VER[v].slice(2), cap = groups.reduce((a, [n, d]) => a + n * d, 0);
    const head = 4 + (v < 10 ? 8 : 16);
    if (Math.ceil((head + len * 8) / 8) <= cap) return v;
  }
  throw new Error("QR text too long");
}

function makeCodewords(bytes, v) {
  const [, ecLen, ...groups] = VER[v];
  const cap = groups.reduce((a, [n, d]) => a + n * d, 0);
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  for (let i = 0; i < 4 && bits.length < cap * 8; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const cw = [];
  for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; cw.length < cap; pad ^= 0xec ^ 0x11) cw.push(pad);

  const blocks = []; let p = 0;
  groups.forEach(([n, d]) => { for (let i = 0; i < n; i++) { blocks.push(cw.slice(p, p + d)); p += d; } });
  const ecs = blocks.map((b) => rsEncode(b, ecLen));
  const out = [], maxD = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxD; i++) blocks.forEach((b) => i < b.length && out.push(b[i]));
  for (let i = 0; i < ecLen; i++) ecs.forEach((e) => out.push(e[i]));
  return out;
}

/* ---- matrix ---- */
const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (((r / 2) | 0) + ((c / 3) | 0)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function formatBits(mask) {
  const data = (0 << 3) | mask; // level M = 00
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) if ((rem >> (i + 10)) & 1) rem ^= 0x537 << i;
  return ((data << 10) | rem) ^ 0x5412;
}

function build(v, codewords, mask) {
  const n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => new Array(n).fill(false));
  const fn = Array.from({ length: n }, () => new Array(n).fill(false)); // reserved/function modules
  const set = (r, c, val, f = true) => { if (r >= 0 && c >= 0 && r < n && c < n) { m[r][c] = !!val; if (f) fn[r][c] = true; } };

  const finder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const on = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      set(r0 + r, c0 + c, on);
    }
  };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);

  const pos = ALIGN[v];
  pos.forEach((r, i) => pos.forEach((c, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) return;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }));

  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  set(n - 8, 8, true); // dark module

  // reserve format areas
  for (let i = 0; i < 9; i++) { fn[8][i] = true; fn[i][8] = true; }
  for (let i = 0; i < 8; i++) { fn[8][n - 1 - i] = true; fn[n - 1 - i][8] = true; }
  if (v >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { fn[i][n - 11 + j] = true; fn[n - 11 + j][i] = true; }

  // place data bits (zigzag, right to left, skipping the timing column)
  const bits = [];
  codewords.forEach((b) => { for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1); });
  let k = 0, up = true;
  for (let c = n - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let i = 0; i < n; i++) {
      const r = up ? n - 1 - i : i;
      for (let d = 0; d < 2; d++) {
        const cc = c - d;
        if (fn[r][cc]) continue;
        let bit = k < bits.length ? bits[k] === 1 : false; k++;
        if (MASKS[mask](r, cc)) bit = !bit;
        m[r][cc] = bit;
      }
    }
    up = !up;
  }

  // format info
  const f = formatBits(mask);
  for (let i = 0; i < 15; i++) {
    const bit = (f >> i) & 1;
    if (i < 6) set(i, 8, bit); else if (i < 8) set(i + 1, 8, bit); else set(n - 15 + i, 8, bit);
    if (i < 8) set(8, n - 1 - i, bit); else if (i < 9) set(8, 15 - i, bit); else set(8, 14 - i, bit);
  }
  // version info
  if (v >= 7) {
    const vi = VINFO[v];
    for (let i = 0; i < 18; i++) {
      const bit = (vi >> i) & 1, a = (i / 3) | 0, b = (i % 3) + n - 11;
      set(a, b, bit); set(b, a, bit);
    }
  }
  return m;
}

function penalty(m) {
  const n = m.length; let p = 0;
  const run = (line) => {
    let s = 0, cnt = 1;
    for (let i = 1; i < n; i++) {
      if (line[i] === line[i - 1]) cnt++; else { if (cnt >= 5) s += cnt - 2; cnt = 1; }
    }
    if (cnt >= 5) s += cnt - 2;
    return s;
  };
  for (let i = 0; i < n; i++) { p += run(m[i]); p += run(m.map((row) => row[i])); }
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const x = m[r][c];
    if (x === m[r][c + 1] && x === m[r + 1][c] && x === m[r + 1][c + 1]) p += 3;
  }
  const pat = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], rev = [...pat].reverse();
  const match = (get, i, q) => q.every((x, j) => (get(i + j) ? 1 : 0) === x);
  for (let a = 0; a < n; a++) for (let b = 0; b <= n - 11; b++) {
    const row = (j) => m[a][j], col = (j) => m[j][a];
    if (match(row, b, pat) || match(row, b, rev)) p += 40;
    if (match(col, b, pat) || match(col, b, rev)) p += 40;
  }
  const dark = m.reduce((s, row) => s + row.filter(Boolean).length, 0);
  p += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return p;
}

/** Returns a square array of booleans (true = dark module), without the quiet zone. */
export function qrMatrix(text) {
  const bytes = utf8(text), v = pickVersion(bytes.length), cw = makeCodewords(bytes, v);
  let best = null, bestP = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const m = build(v, cw, mask), p = penalty(m);
    if (p < bestP) { bestP = p; best = m; }
  }
  return best;
}

/** Draws the QR at (x, y) inside a size x size square, with a 4-module white quiet zone.
    Modules are snapped to whole device pixels so every module is the same size and scanners read it reliably. */
export function drawQr(ctx, text, x, y, size, dark = "#064e3b") {
  const m = qrMatrix(text), q = 4, total = m.length + q * 2;
  const k = (ctx.getTransform && ctx.getTransform().a) || 1; // device pixels per drawing unit
  const mod = Math.max(1, Math.floor((size * k) / total)); // whole device pixels per module
  const span = (mod * total) / k, ox = Math.round((x + (size - span) / 2) * k) / k, oy = Math.round((y + (size - span) / 2) * k) / k;
  const u = mod / k;
  ctx.fillStyle = "#fff"; ctx.fillRect(x, y, size, size);
  ctx.fillStyle = dark;
  m.forEach((row, r) => row.forEach((on, c) => { if (on) ctx.fillRect(ox + (c + q) * u, oy + (r + q) * u, u, u); }));
}
