"use strict";
/* The board as a picture without a browser: heat or current on one layer, with labels, as a PNG or as pixels for the PDF. */
const zlib = require("zlib"), { page, centre } = require("./simulator.js");
const HEAT = ["#0b0720", "#3b0f70", "#8c2981", "#de4968", "#fe9f6d", "#fcfdbf"], CUR = ["#17324d", "#1f6f9c", "#25b0b8", "#a7e06a", "#fff04a", "#ff4d2e"];      // as on the page
const JMIN = 0.1, JMAX = 100;       // A/mm², log scale
const N = 120, WHITE = 240, INK = 241, BOARD = 242, COPPER = 243, YELLOW = 244, OUTLINE = 245, rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/* Colours 0 to 119 are the scale, 120 to 239 the same over copper, then the fixed ones. */
function palette(scale) {
  const c = scale.map(rgb), out = Buffer.alloc(768), ramp = p => { const a = Math.min(c.length - 2, Math.floor(p)); return c[a].map((v, k) => v + (c[a + 1][k] - v) * (p - a)); };
  for (let i = 0; i < N; i++) ramp(i / (N - 1) * (c.length - 1)).forEach((v, k) => { out[i * 3 + k] = Math.round(v); out[(N + i) * 3 + k] = Math.round(v * 0.87 + 33); });
  ["#ffffff", "#161615", "#22221f", "#4b4a45", "#ffe600", "#b9b8b2"].forEach((h, i) => out.set(rgb(h), (WHITE + i) * 3)); return out;
}
/* Letters of 5 x 7 dots, one byte a column, the top dot in the lowest bit. */
const FONT = Object.fromEntries("0:3E5149453E 1:00427F4000 2:4261514946 3:2141454B31 4:1814127F10 5:2745454539 6:3C4A494930 7:0171090503 8:3649494936 9:064949291E A:7E1111117E B:7F49494936 C:3E41414122 D:7F4141221C E:7F49494941 F:7F09090901 G:3E41415132 H:7F0808087F I:00417F4100 J:2040413F01 K:7F08142241 L:7F40404040 M:7F020C027F N:7F0408107F O:3E4141413E P:7F09090906 Q:3E4151215E R:7F09192946 S:4649494931 T:01017F0101 U:3F4040403F V:1F2040201F W:3F4038403F X:6314081463 Y:0304780403 Z:6151494543 .:0060600000 -:0808080808 +:08083E0808 /:2010080402 %:2313086462 _:4040404040 ?:0201510906 m:7C04180478 °:0609090600 ²:0019151200".split(" ").map(s => [s[0], s.slice(2).match(/../g).map(h => parseInt(h, 16))]));

/* mode "heat" or "current". marks: [{x, y, n}] draws numbered dots in place of the labels. */
function draw(sim, { mode, layer, marks }) {
  const { o, s, heat, cur } = sim, { b, box } = o, L = b.layers.length, M = 14, FOOT = 34, bw = box[2] - box[0], bh = box[3] - box[1], k = Math.min(1000 / bw, 1000 / bh), W = Math.max(330, Math.round(bw * k) + 2 * M), H = Math.round(bh * k) + 2 * M, all = H + FOOT, px = 1 / k, X0 = box[0] - (W - bw * k) / 2 * px, Y0 = box[1] - M * px;
  const pic = new Uint8Array(W * all).fill(WHITE), mask = new Uint8Array(W * H), cu = new Uint8Array(W * H), br = page.brush(X0, Y0, W, H, px), hot = mode === "heat", on = i => { cu[i] = 1; };
  br.fill(b.outline, i => { mask[i] = 1; });
  for (const p of b.polys) if (p[0] === layer) br.fill([p[2]], on); for (const t of b.segs) if (t[0] === layer) br.track(t, on); for (const v of b.vias) if (v[4] <= layer && layer <= v[5]) br.disc(v[0], v[1], v[2], on); for (const p of b.pads) if (!p.bare && p.on.includes(layer)) br.pad(p, on);
  const hi = Math.max(s.ambient + 10, Math.ceil(heat.max / 5) * 5), level = v => Math.max(0, Math.min(N - 1, Math.round(v * (N - 1))));
  const cells = heat.nx * heat.ny, warm = (x, y) => {          // between the four nearest cells that are on the board
    const u = (x - heat.x0) / heat.cell - 0.5, v = (y - heat.y0) / heat.cell - 0.5, i = Math.floor(u), j = Math.floor(v); let t = 0, w = 0;
    for (const [p, q] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) { if (p < 0 || q < 0 || p >= heat.nx || q >= heat.ny || !heat.area[q * heat.nx + p]) continue; const g = Math.max(1e-6, (1 - Math.abs(u - p)) * (1 - Math.abs(v - q))); t += g * heat.T[layer * cells + q * heat.nx + p]; w += g; } return w ? t / w : null;
  };
  const C = cur.nx * cur.ny, thick = s.stack.copper[layer], flow = (x, y) => { const i = Math.floor((x - heat.x0) / cur.cell), j = Math.floor((y - heat.y0) / cur.cell); return i < 0 || j < 0 || i >= cur.nx || j >= cur.ny ? -1 : layer * C + j * cur.nx + i; };
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const i = r * W + c; if (!mask[i]) continue; const x = X0 + (c + 0.5) * px, y = Y0 + (r + 0.5) * px;
    if (hot) { const t = warm(x, y); pic[i] = t === null ? INK : level((t - s.ambient) / (hi - s.ambient)) + (cu[i] ? N : 0); } else { const q = flow(x, y), j = q < 0 ? 0 : cur.j[q] / thick; pic[i] = j >= JMIN ? level(Math.log(j / JMIN) / Math.log(JMAX / JMIN)) : cu[i] ? COPPER : BOARD; }
  }
  const at = (x, y) => [(x - X0) / px, (y - Y0) / px], dot = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < all) pic[y * W + x] = c; };
  const line = (a, z, c) => { const n = Math.max(1, Math.ceil(Math.hypot(z[0] - a[0], z[1] - a[1]))); for (let t = 0; t <= n; t++) dot(a[0] + (z[0] - a[0]) * t / n, a[1] + (z[1] - a[1]) * t / n, c); };
  const rect = (x, y, w, h, c) => { for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) dot(x + u, y + v, c); };
  const text = (t, x, y, c) => { for (const ch of t) { if (ch !== " ") (FONT[ch] || FONT[ch.toUpperCase()] || FONT["?"]).forEach((col, u) => { for (let v = 0; v < 7; v++) if (col >> v & 1) rect(Math.round(x) + 2 * u, Math.round(y) + 2 * v, 2, 2, c); }); x += 12; } };
  const holes = i => { if (mask[i]) pic[i] = INK; }; for (const v of b.vias) if (v[3] * k > 3) br.disc(v[0], v[1], v[3], holes); for (const p of b.pads) if (p.drill) br.disc(p.x, p.y, Math.min(...p.drill), holes);
  for (const p of b.parts) if (p.back ? layer === L - 1 : layer < L - 1) { const c = Math.cos(p.a * Math.PI / 180), t = Math.sin(p.a * Math.PI / 180), [x0, y0, x1, y1] = p.box, q = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([u, v]) => at(p.x + u * c + v * t, p.y - u * t + v * c)); q.forEach((e, i) => line(e, q[(i + 1) % 4], OUTLINE)); }
  if (!hot) for (let r = 0; r < H; r += 24) for (let c = 0; c < W; c += 24) {                // arrows, each at the strongest current in its square
    let top = JMIN * 2, q = -1, X = 0, Y = 0; for (let v = 0; v < 24; v += 3) for (let u = 0; u < 24; u += 3) { const e = flow(X0 + (c + u) * px, Y0 + (r + v) * px); if (e >= 0 && cur.j[e] / thick > top) { top = cur.j[e] / thick; q = e; X = c + u; Y = r + v; } }
    if (q < 0) continue; const g = Math.atan2(cur.jy[q], cur.jx[q]), tip = [X + 8 * Math.cos(g), Y + 8 * Math.sin(g)]; line([X - 8 * Math.cos(g), Y - 8 * Math.sin(g)], tip, WHITE); for (const d of [0.55, -0.55]) line(tip, [tip[0] - 6 * Math.cos(g + d), tip[1] - 6 * Math.sin(g + d)], WHITE);
  }
  const used = [], label = (x, y, t) => {                      // beside its place, unless another label is there
    const w = t.length * 12 + 6, h = 20, X = Math.max(0, Math.min(W - w, Math.round(x - w / 2))); for (const Y of [y - h - 6, y + 8]) { const v = Math.max(0, Math.min(H - h, Math.round(Y))); if (used.some(u => u[0] < X + w && u[0] + u[2] > X && Math.abs(u[1] - v) < h)) continue; used.push([X, v, w]); rect(X, v, w, h, INK); text(t, X + 4, v + 3, WHITE); return true; } return false;
  };
  if (marks) for (const m of marks) { let [x, y] = at(m.x, m.y); x = Math.max(15, Math.min(W - 15, x)); y = Math.max(15, Math.min(H - 15, y)); for (let t = 0; t < 12 && used.some(u => Math.hypot(u[0] - x, u[1] - y) < 29); t++) x += x > W - 60 ? -30 : 30; used.push([x, y]); for (let v = -14; v <= 14; v++) for (let u = -14; u <= 14; u++) { const d = u * u + v * v; if (d <= 196) dot(x + u, y + v, d > 150 ? INK : YELLOW); } const n = String(m.n); text(n, x - n.length * 6 + 1, y - 7, INK); }
  else if (hot) { let n = 0; for (const r of [...sim.rows].sort((p, q) => q.t - p.t)) { if (n >= 14) break; if (label(...at(...centre(b.parts[r.i])), `${r.ref} ${r.t.toFixed(0)}°`)) n++; } }
  else { let n = 0; for (const p of cur.spots) { if (n >= 10) break; if (p.l === layer && label(...at(p.x, p.y), `${(p.use * 100).toFixed(0)}%`)) n++; } }
  const lo = hot ? `${s.ambient}°C` : `${JMIN}`, end = hot ? `${hi}°C` : `${JMAX} A/mm²`, a = lo.length * 12 + M + 8, z = W - M - end.length * 12 - 8; text(lo, M, H + 9, INK); text(end, z + 8, H + 9, INK); for (let c = a; c < z; c++) rect(c, H + 7, 1, 18, level((c - a) / (z - a)));
  return { w: W, h: all, pic, colours: palette(hot ? HEAT : CUR), hi };
}

const CRC = Int32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function png({ w, h, pic, colours }) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), e = Buffer.alloc(4); let c = -1; for (const v of body) c = CRC[(c ^ v) & 255] ^ (c >>> 8); n.writeUInt32BE(data.length); e.writeInt32BE(~c); return Buffer.concat([n, body, e]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 3; const rows = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) rows.set(pic.subarray(y * w, (y + 1) * w), y * (w + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("PLTE", colours), chunk("IDAT", zlib.deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
/* As pdf.js takes it. */
function forPdf({ w, h, pic, colours }) { const out = Buffer.alloc(w * h * 3); for (let i = 0; i < pic.length; i++) colours.copy(out, i * 3, pic[i] * 3, pic[i] * 3 + 3); return { pixels: zlib.deflateSync(out), w, h }; }
module.exports = { draw, png, forPdf, JMIN, JMAX };
