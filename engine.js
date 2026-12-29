"use strict";
if (typeof module !== "undefined") require("./i18n.js");
/* Board heat engine: reads a .kicad_pcb, rasterises its copper and solves steady-state heat flow.
   No dependencies; the same file runs in the page's worker and in Node (see test/).
   Units: mm for geometry, SI inside the solver, °C for temperatures. */

/* ---------- 1. KiCad file ---------- */
function parseSexp(text) {
  const re = /"((?:[^"\\]|\\.)*)"|([()])|([^\s()"]+)/g, stack = [[]];
  let m;
  while ((m = re.exec(text))) {
    if (m[2] === "(") stack.push([]);
    else if (m[2] === ")") {
      if (stack.length < 2) throw new Error(tr`The file is damaged: brackets do not match.`);
      const x = stack.pop(); stack[stack.length - 1].push(x);
    } else stack[stack.length - 1].push(m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : m[3]);
  }
  if (stack.length !== 1) throw new Error(tr`The file is cut off before its end.`);
  return stack[0][0];
}
const kids = (x, k) => x.filter(y => Array.isArray(y) && y[0] === k);
const kid = (x, k) => x.find(y => Array.isArray(y) && y[0] === k);
const nums = x => x ? x.slice(1).map(Number) : null;

/* Points along an ellipse, at most 0.02 mm away from the true curve. Angles in radians, `turn` turns the whole ellipse. */
function ellipsePoints(cx, cy, a, b, from, sweep, turn = 0) {
  const step = Math.min(0.15, 2 * Math.acos(Math.max(0, 1 - 0.02 / Math.max(a, b, 0.02)))), n = Math.max(2, Math.ceil(Math.abs(sweep) / step)), c = Math.cos(turn), s = Math.sin(turn);
  return Array.from({ length: n + 1 }, (_, i) => { const t = from + sweep * i / n, u = a * Math.cos(t), v = b * Math.sin(t); return [cx + u * c - v * s, cy + u * s + v * c]; });
}
function arcPoints(a, m, b) {
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]));
  if (Math.abs(d) < 1e-9) return [a, b];
  const s = p => p[0] * p[0] + p[1] * p[1];
  const cx = (s(a) * (m[1] - b[1]) + s(m) * (b[1] - a[1]) + s(b) * (a[1] - m[1])) / d;
  const cy = (s(a) * (b[0] - m[0]) + s(m) * (a[0] - b[0]) + s(b) * (m[0] - a[0])) / d;
  const r = Math.hypot(a[0] - cx, a[1] - cy), t = p => Math.atan2(p[1] - cy, p[0] - cx), T = 2 * Math.PI;
  const t0 = t(a), up = (((t(m) - t0) % T) + T) % T, full = (((t(b) - t0) % T) + T) % T;
  const p = ellipsePoints(cx, cy, r, r, t0, up <= full ? full : full - T); p[0] = a; p[p.length - 1] = b; return p;
}
/* The points of a (pts ...) list, which can hold arcs among its corners. */
const listPoints = l => (l || []).flatMap(q => !Array.isArray(q) ? [] : q[0] === "xy" ? [nums(q)] : q[0] === "arc" ? arcPoints(nums(kid(q, "start")), nums(kid(q, "mid")), nums(kid(q, "end"))) : []);

function shapeLine(g) {            // a graphic item as an open or closed polyline
  const k = g[0].replace(/^(gr|fp)_/, ""), p = n => nums(kid(g, n)), one = n => +(kid(g, n) || [0, 0])[1], rad = Math.PI / 180;
  if (k === "line") return [p("start"), p("end")];
  if (k === "arc") {
    if (kid(g, "mid")) return arcPoints(p("start"), p("mid"), p("end"));
    const c = p("start"), e = p("end");      // KiCad 5 and older: "start" is the centre and "end" is where the arc begins
    return kid(g, "angle") ? ellipsePoints(c[0], c[1], Math.hypot(e[0] - c[0], e[1] - c[1]), Math.hypot(e[0] - c[0], e[1] - c[1]), Math.atan2(e[1] - c[1], e[0] - c[0]), one("angle") * rad) : null;
  }
  if (k === "rect") {
    const a = p("start"), b = p("end"), x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]), r = Math.min(one("radius"), (x1 - x0) / 2, (y1 - y0) / 2);
    if (!(r > 0)) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
    const q = [[x0 + r, y0 + r, 2], [x1 - r, y0 + r, 3], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 1]].flatMap(([x, y, n]) => ellipsePoints(x, y, r, r, n * Math.PI / 2, Math.PI / 2)); return [...q, q[0]];
  }
  if (k === "circle") { const c = p("center"), e = p("end"), r = Math.hypot(e[0] - c[0], e[1] - c[1]), q = ellipsePoints(c[0], c[1], r, r, 0, 2 * Math.PI); q[q.length - 1] = q[0]; return q; }
  if (k === "ellipse" || k === "ellipse_arc") {
    const c = p("center"), full = k === "ellipse", from = full ? 0 : one("start_angle"), to = full ? 360 : one("end_angle"), q = ellipsePoints(c[0], c[1], one("major_radius"), one("minor_radius"), from * rad, (full ? 360 : ((to - from) % 360 + 360) % 360 || 360) * rad, one("rotation_angle") * rad);
    if (full) q[q.length - 1] = q[0]; return q;
  }
  if (k === "poly") { const q = listPoints(kid(g, "pts")); return q.length ? [...q, q[0]] : null; }
  if (k === "curve") {             // a Bezier curve with two control points
    const [a, b, c, d] = listPoints(kid(g, "pts")); if (!d) return null; const n = Math.max(8, Math.min(200, Math.ceil(4 * Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]) + Math.hypot(d[0] - c[0], d[1] - c[1])))));
    return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [0, 1].map(x => u * u * u * a[x] + 3 * u * u * t * b[x] + 3 * u * t * t * c[x] + t * t * t * d[x]); });
  }
  return null;
}

/* Joins the pieces of Edge.Cuts into closed loops. Ends that meet within 0.05 mm belong together, then what is still open may close over gaps up to 0.5 mm.
   Returns nothing when a piece larger than all loops stays open, because the board's edge is then unknown. */
function chain(lines) {
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), last = l => l[l.length - 1], loops = [], seen = new Set();
  const area = l => { let s = 0; for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; s += p[0] * q[1] - q[0] * p[1]; } return Math.abs(s / 2); };
  const span = ls => { const x = ls.flat().map(p => p[0]), y = ls.flat().map(p => p[1]), ends = v => v.reduce(([a, b], c) => [Math.min(a, c), Math.max(b, c)], [1e9, -1e9]), [a, b] = ends(x), [c, d] = ends(y); return ls.length ? Math.hypot(b - a, d - c) : 0; };
  let open = lines.filter(l => {     // without pieces of no length, and each piece once even if it was drawn twice
    if (l.length < 2 || l.every(p => dist(p, l[0]) < 1e-6)) return false; const ends = [l[0], last(l)].map(p => p.map(v => v.toFixed(3)).join()).sort(), mean = [0, 1].map(k => (l.reduce((s, p) => s + p[k], 0) / l.length).toFixed(2)), key = [...ends, ...mean].join("|");
    return !seen.has(key) && !!seen.add(key);
  });
  for (const far of [0.05, 0.5]) {
    const left = open.map(l => l.slice()); open = [];
    while (left.length) {
      let c = left.pop(), closed = false;
      for (let turned = 0; turned < 2 && !closed;) {
        const end = last(c), home = c.length > 2 ? dist(end, c[0]) : 1e9; let best = far, at = -1, flip = false;
        for (let i = 0; i < left.length; i++) { const a = dist(end, left[i][0]), z = dist(end, last(left[i])); if (a < best) { best = a; at = i; flip = false; } if (z < best) { best = z; at = i; flip = true; } }
        if (home < far && home <= best && area(c) > 0.01) closed = true;
        else if (at >= 0) { const [l] = left.splice(at, 1); if (flip) l.reverse(); for (const p of l) if (dist(p, last(c)) > 1e-6) c.push(p); }
        else { c.reverse(); turned++; }              // nothing more at this end, so try the other one
      }
      (closed ? loops : open).push(c);
    }
  }
  return Math.max(0, ...open.map(l => span([l]))) > span(loops) ? [] : loops;
}

function readBoard(text, name) {
  const b = parseSexp(text.replace(/\)filter_ratio /g, ")(filter_ratio "));     // some KiCad 9 files lack this bracket
  if (!b || b[0] !== "kicad_pcb") throw new Error(tr`This is not a KiCad board. Choose the file that ends in .kicad_pcb.`);
  const netName = {}; for (const n of kids(b, "net")) netName[n[1]] = n[2];
  const net = x => { const n = kid(x, "net"); return n ? (n[2] !== undefined ? n[2] : netName[n[1]] !== undefined ? netName[n[1]] : n[1]) : ""; };
  // copper layers, top to bottom
  const all = kid(b, "layers").slice(1).filter(l => /\.Cu$/.test(l[1])).map(l => l[1]);
  const inner = all.filter(l => /^In/.test(l)).sort((p, q) => parseInt(p.slice(2)) - parseInt(q.slice(2)));
  const layers = ["F.Cu", ...inner, "B.Cu"], L = Object.fromEntries(layers.map((l, i) => [l, i]));
  const total = Number((kid(kid(b, "general") || [], "thickness") || [0, 1.6])[1]);
  // stackup from the file, if it has one
  let copper = null, gap = null; const st = kid(kid(b, "setup") || [], "stackup");
  if (st) {
    copper = []; gap = []; let d = 0;
    for (const l of kids(st, "layer")) {
      const t = kids(l, "thickness").reduce((s, x) => s + Number(x[1]), 0);
      if (/\.Cu$/.test(l[1])) { if (copper.length) gap.push(d); copper.push(t); d = 0; }
      else if (/dielectric/.test(l[1])) d += t;
    }
  }
  const stackInFile = !!(copper && copper.length === layers.length && copper.every(t => t > 0) && gap.every(t => t > 0));
  if (!stackInFile) {
    copper = layers.map(() => 0.035);
    gap = layers.slice(1).map(() => (total - 0.035 * layers.length) / (layers.length - 1));
  }
  const r3 = v => Math.round(v * 1000) / 1000, nets = [""], netId = { "": 0 };
  const id = n => netId[n] !== undefined ? netId[n] : (nets.push(n), netId[n] = nets.length - 1);
  const segs = [], vias = [], polys = [], pads = [], parts = [], edges = [];
  for (const s of kids(b, "segment")) { const a = nums(kid(s, "start")), e = nums(kid(s, "end")), l = L[kid(s, "layer")[1]]; if (l !== undefined) segs.push([l, a[0], a[1], e[0], e[1], +kid(s, "width")[1], id(net(s))]); }
  for (const s of kids(b, "arc")) {
    const p = arcPoints(nums(kid(s, "start")), nums(kid(s, "mid")), nums(kid(s, "end"))), l = L[kid(s, "layer")[1]];
    if (l !== undefined) for (let i = 1; i < p.length; i++) segs.push([l, r3(p[i - 1][0]), r3(p[i - 1][1]), r3(p[i][0]), r3(p[i][1]), +kid(s, "width")[1], id(net(s))]);
  }
  for (const v of kids(b, "via")) {
    const [x, y] = nums(kid(v, "at")), ls = kid(v, "layers").slice(1).map(l => L[l]);
    vias.push([x, y, +kid(v, "size")[1], +kid(v, "drill")[1], Math.min(...ls), Math.max(...ls), id(net(v))]);
  }
  let zones = 0, filled = 0;
  for (const z of kids(b, "zone")) {
    if (kid(z, "keepout")) continue;
    zones++; const f = kids(z, "filled_polygon"), netOfZone = (kid(z, "net_name") || [])[1] || net(z); if (f.length) filled++;
    for (const p of f) { const l = L[(kid(p, "layer") || kid(z, "layer"))[1]]; if (l !== undefined) polys.push([l, id(netOfZone), listPoints(kid(p, "pts")).flatMap(q => [r3(q[0]), r3(q[1])])]); }
  }
  for (const g of b) if (Array.isArray(g) && /^gr_/.test(g[0]) && (kid(g, "layer") || [])[1] === "Edge.Cuts") { const l = shapeLine(g); if (l) edges.push(l); }
  for (const f of [...kids(b, "footprint"), ...kids(b, "module")]) {
    const [fx, fy, fa = 0] = nums(kid(f, "at")), c = Math.cos(fa * Math.PI / 180), s = Math.sin(fa * Math.PI / 180);
    const abs = p => [fx + p[0] * c + p[1] * s, fy - p[0] * s + p[1] * c];
    const prop = k => { const p = kids(f, "property").find(p => p[1] === k); if (p) return p[2]; const t = kids(f, "fp_text").find(t => t[1] === k.toLowerCase()); return t ? t[2] : ""; };
    const back = kid(f, "layer")[1] === "B.Cu", idx = parts.length;
    const box = lay => {
      const q = f.filter(g => Array.isArray(g) && /^fp_(line|rect|arc|circle|poly|curve|ellipse|ellipse_arc)$/.test(g[0]) && (kid(g, "layer") || [])[1] === lay).flatMap(g => shapeLine(g) || []);
      return q.length > 1 ? [Math.min(...q.map(p => p[0])), Math.min(...q.map(p => p[1])), Math.max(...q.map(p => p[0])), Math.max(...q.map(p => p[1]))] : null;
    };
    const own = [];
    for (const p of kids(f, "pad")) {
      const [px, py, pa = 0] = nums(kid(p, "at")), [w, h] = nums(kid(p, "size")), [x, y] = abs([px, py]);
      const lay = kid(p, "layers").slice(1), on = layers.map((l, i) => lay.includes(l) || lay.includes("*.Cu") || (lay.includes("F&B.Cu") && (i === 0 || i === layers.length - 1)) ? 1 : 0);
      const dr = kid(p, "drill"), dn = dr ? dr.slice(1).filter(v => !Array.isArray(v) && v !== "oval").map(Number) : [];
      const drill = dn.length ? [dn[0], dn[1] || dn[0]] : null;
      own.push([px, py, w, h]);
      if (p[2] === "np_thru_hole") { if (drill) pads.push({ c: idx, n: "", net: 0, x: r3(x), y: r3(y), w, h, a: pa, s: "circle", on: [], drill, bare: 1 }); continue; }
      if (!on.some(Boolean)) continue;                         // paste or mask only
      const pf = (kid(p, "pinfunction") || [])[1], pt = (kid(p, "pintype") || [])[1];
      const o = { c: idx, n: p[1], ...(pf ? { f: pf } : {}), ...(pt ? { t: pt.split("+")[0] } : {}), net: id(net(p)), x: r3(x), y: r3(y), w, h, a: pa, s: p[3], on: on.flatMap((v, i) => v ? [i] : []) };
      if (drill) o.drill = drill;
      if (p[3] === "roundrect") o.rr = +(kid(p, "roundrect_rratio") || [0, 0.25])[1];
      if (p[3] === "custom") {
        const g = (kid(p, "primitives") || []).filter(q => q[0] === "gr_poly")[0];
        if (g) { const ca = Math.cos(pa * Math.PI / 180), sa = Math.sin(pa * Math.PI / 180); o.poly = listPoints(kid(g, "pts")).flatMap(q => [r3(x + q[0] * ca + q[1] * sa), r3(y - q[0] * sa + q[1] * ca)]); }
      }
      pads.push(o);
    }
    for (const g of f) if (Array.isArray(g) && /^fp_/.test(g[0]) && (kid(g, "layer") || [])[1] === "Edge.Cuts") { const l = shapeLine(g); if (l) edges.push(l.map(abs)); }
    const bx = box(back ? "B.Fab" : "F.Fab") || box(back ? "B.CrtYd" : "F.CrtYd") ||
      (own.length ? [Math.min(...own.map(p => p[0] - p[2] / 2)), Math.min(...own.map(p => p[1] - p[3] / 2)), Math.max(...own.map(p => p[0] + p[2] / 2)), Math.max(...own.map(p => p[1] + p[3] / 2))] : [-1, -1, 1, 1]);
    const models = kids(f, "model").filter(m => m[1] && !m.includes("hide") && (kid(m, "hide") || [])[1] !== "yes").map(m => { const xyz = (k, d) => nums(kid(kid(m, k) || [], "xyz")) || d, inch = kid(m, "at"); return { path: m[1], at: inch ? xyz("at", [0, 0, 0]).map(v => v * 25.4) : xyz("offset", [0, 0, 0]), scale: xyz("scale", [1, 1, 1]), turn: xyz("rotate", [0, 0, 0]) }; });
    parts.push({ ref: prop("Reference"), val: prop("Value"), fp: String(f[1]).split(":").pop(), x: fx, y: fy, a: fa, back: back ? 1 : 0, box: bx.map(r3), ...((kid(f, "attr") || []).includes("dnp") ? { dnp: 1 } : {}), ...(models.length ? { models } : {}) });
  }
  const outline = chain(edges).map(l => l.flatMap(p => [r3(p[0]), r3(p[1])]));
  if (!outline.length) throw new Error(tr`The board outline (Edge.Cuts) is missing or not closed, so the board's edge is unknown.`);
  const embedded = {}; for (const x of kids(b, "embedded_files")) for (const f of kids(x, "file")) { const d = kid(f, "data"); if (d && (kid(f, "type") || [])[1] === "model") embedded[kid(f, "name")[1]] = d.slice(1).join("").replace(/\|/g, ""); }
  return { ...(Object.keys(embedded).length ? { embedded } : {}), hasModels: 1, name: name || "board", layers, copper, gap, stackInFile, outline, nets, segs, vias, polys, pads, parts, unfilled: zones - filled };
}

/* ---------- 2. Copper raster ---------- */
const SUB = 5;                     // sub-pixels per heat cell side
function boardBox(b) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const l of b.outline) for (let i = 0; i < l.length; i += 2) { x0 = Math.min(x0, l[i]); x1 = Math.max(x1, l[i]); y0 = Math.min(y0, l[i + 1]); y1 = Math.max(y1, l[i + 1]); }
  return [x0, y0, x1, y1];
}
function brush(x0, y0, W, H, px) {
  const paint = (cx, cy, rad, inside, f) => {
    const c0 = Math.max(0, Math.floor((cx - rad - x0) / px)), c1 = Math.min(W - 1, Math.ceil((cx + rad - x0) / px)), r0 = Math.max(0, Math.floor((cy - rad - y0) / px)), r1 = Math.min(H - 1, Math.ceil((cy + rad - y0) / px));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (inside(x0 + (c + 0.5) * px - cx, y0 + (r + 0.5) * px - cy)) f(r * W + c);
  };
  return {
    fill(loops, f) {                 // even-odd scanline fill at pixel centres
      const rows = new Map();
      for (const l of loops) for (let i = 0, n = l.length; i < n; i += 2) {
        let ax = l[i], ay = l[i + 1], bx = l[(i + 2) % n], by = l[(i + 3) % n];
        if (ay === by) continue; if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
        const r0 = Math.max(0, Math.ceil((ay - y0) / px - 0.5)), r1 = Math.min(H - 1, Math.ceil((by - y0) / px - 0.5) - 1);
        for (let r = r0; r <= r1; r++) { const y = y0 + (r + 0.5) * px, x = ax + (bx - ax) * (y - ay) / (by - ay); let a = rows.get(r); if (!a) rows.set(r, a = []); a.push(x); }
      }
      for (const [r, xs] of rows) { xs.sort((p, q) => p - q); for (let i = 0; i + 1 < xs.length; i += 2) { const a = Math.max(0, Math.ceil((xs[i] - x0) / px - 0.5)), e = Math.min(W - 1, Math.ceil((xs[i + 1] - x0) / px - 0.5) - 1); for (let c = a; c <= e; c++) f(r * W + c); } }
    },
    track([, ax, ay, bx, by, w], f) {
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, r = w / 2, mx = (ax + bx) / 2, my = (ay + by) / 2;
      paint(mx, my, Math.sqrt(l2) / 2 + r, (x, y) => { const qx = x + mx - ax, qy = y + my - ay, t = l2 ? Math.max(0, Math.min(1, (qx * dx + qy * dy) / l2)) : 0; return (qx - t * dx) ** 2 + (qy - t * dy) ** 2 <= r * r; }, f);
    },
    disc(x, y, d, f) { paint(x, y, d / 2, (u, v) => u * u + v * v <= d * d / 4, f); },
    pad(p, f) {
      if (p.poly) this.fill([p.poly], f);
      const c = Math.cos(p.a * Math.PI / 180), s = Math.sin(p.a * Math.PI / 180), hw = p.w / 2, hh = p.h / 2;
      const rad = p.s === "circle" || p.s === "oval" ? Math.min(hw, hh) : p.s === "roundrect" ? Math.min(p.w, p.h) * p.rr : 0;
      paint(p.x, p.y, Math.hypot(hw, hh), (u, v) => { const lx = Math.abs(u * c - v * s), ly = Math.abs(u * s + v * c); if (lx > hw || ly > hh) return false; const ex = lx - hw + rad, ey = ly - hh + rad; return !(ex > 0 && ey > 0) || ex * ex + ey * ey <= rad * rad; }, f);
    }
  };
}
function rasterise(b, cell) {
  const [x0, y0, x1, y1] = boardBox(b), nx = Math.max(2, Math.round((x1 - x0) / cell)), ny = Math.max(2, Math.round((y1 - y0) / cell)), W = nx * SUB, H = ny * SUB, px = cell / SUB, br = brush(x0, y0, W, H, px);
  const mask = new Uint8Array(W * H); br.fill(b.outline, i => { mask[i] = 1; });
  const cu = b.layers.map(() => new Uint8Array(W * H));
  for (const [l, , p] of b.polys) br.fill([p], i => { cu[l][i] = 1; });
  for (const s of b.segs) br.track(s, i => { cu[s[0]][i] = 1; });
  for (const [x, y, d, , a, e] of b.vias) br.disc(x, y, d, i => { for (let l = a; l <= e; l++) cu[l][i] = 1; });
  const padPix = b.pads.map(p => {
    const pix = [];
    if (p.bare) { br.disc(p.x, p.y, p.drill[0], i => { mask[i] = 0; }); return pix; }
    br.pad(p, i => { pix.push(i); }); for (const l of p.on) for (const i of pix) cu[l][i] = 1;
    return pix;
  });
  for (const o of cu) for (let i = 0; i < o.length; i++) if (!mask[i]) o[i] = 0;
  return { x0, y0, nx, ny, W, H, cell, px, mask, cu, padPix };
}

/* ---------- 3. Linear solver ----------
   Solves (D - G) x = b for a network of conductances: conjugate gradients, preconditioned by a multigrid
   cycle whose coarse levels merge the most strongly joined neighbours. */
function csr(n, a, b, g, m) {        // edge list to symmetric rows
  const ptr = new Int32Array(n + 1); for (let k = 0; k < m; k++) { ptr[a[k] + 1]++; ptr[b[k] + 1]++; }
  for (let i = 0; i < n; i++) ptr[i + 1] += ptr[i];
  const at = ptr.slice(0, n), col = new Int32Array(2 * m), val = new Float64Array(2 * m);
  for (let k = 0; k < m; k++) { let q = at[a[k]]++; col[q] = b[k]; val[q] = g[k]; q = at[b[k]]++; col[q] = a[k]; val[q] = g[k]; }
  return { n, ptr, col, val };
}
function pairUp(A) {
  const { n, ptr, col, val } = A, map = new Int32Array(n).fill(-1); let c = 0;
  for (let i = 0; i < n; i++) if (map[i] < 0) {
    let top = 0, best = -1, bv = 0;
    for (let k = ptr[i]; k < ptr[i + 1]; k++) { if (val[k] > top) top = val[k]; if (map[col[k]] < 0 && col[k] !== i && val[k] > bv) { bv = val[k]; best = col[k]; } }
    map[i] = c; if (best >= 0 && bv >= 0.2 * top) map[best] = c; c++;
  }
  return { map, c };
}
function merge(A, map, c) {
  const { n, ptr, col, val, D } = A, head = new Int32Array(c).fill(-1), next = new Int32Array(n), DD = new Float64Array(c);
  for (let i = n - 1; i >= 0; i--) { next[i] = head[map[i]]; head[map[i]] = i; }
  const p2 = new Int32Array(c + 1), c2 = new Int32Array(col.length), v2 = new Float64Array(col.length), seen = new Int32Array(c).fill(-1); let q = 0;
  for (let I = 0; I < c; I++) {
    const s = q;
    for (let i = head[I]; i >= 0; i = next[i]) { DD[I] += D[i]; for (let k = ptr[i]; k < ptr[i + 1]; k++) { const J = map[col[k]]; if (J === I) { DD[I] -= val[k]; continue; } if (seen[J] >= s) v2[seen[J]] += val[k]; else { seen[J] = q; c2[q] = J; v2[q++] = val[k]; } } }
    p2[I + 1] = q;
  }
  return { n: c, ptr: p2, col: c2.slice(0, q), val: v2.slice(0, q), D: DD };
}
function hierarchy(A) {
  const L = [A];
  while (L[L.length - 1].n > 150 && L.length < 20) {
    const f = L[L.length - 1], p = pairUp(f), m = merge(f, p.map, p.c), p2 = pairUp(m), c = merge(m, p2.map, p2.c);
    if (c.n > 0.8 * f.n) break;
    f.map = p.map; for (let i = 0; i < f.n; i++) f.map[i] = p2.map[p.map[i]];
    L.push(c);
  }
  for (const l of L) { l.x = new Float64Array(l.n); l.b = new Float64Array(l.n); l.r = new Float64Array(l.n); }
  const e = L[L.length - 1];
  if (e.n <= 1500) e.chol = cholesky(e);               // solved exactly on the last level
  return L;
}
function cholesky(e) {
  const n = e.n, M = new Float64Array(n * n);
  for (let i = 0; i < n; i++) { M[i * n + i] = e.D[i] * (1 + 1e-12); for (let k = e.ptr[i]; k < e.ptr[i + 1]; k++) M[i * n + e.col[k]] -= e.val[k]; }
  for (let j = 0; j < n; j++) { let d = M[j * n + j]; for (let k = 0; k < j; k++) d -= M[j * n + k] ** 2; d = Math.sqrt(Math.max(d, 1e-300)); M[j * n + j] = d; for (let i = j + 1; i < n; i++) { let s = M[i * n + j]; for (let k = 0; k < j; k++) s -= M[i * n + k] * M[j * n + k]; M[i * n + j] = s / d; } }
  return M;
}
function sweep(A, x, b, back) {
  const { n, ptr, col, val, D } = A;
  if (back) for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = ptr[i], e = ptr[i + 1]; k < e; k++) s += val[k] * x[col[k]]; x[i] = s / D[i]; }
  else for (let i = 0; i < n; i++) { let s = b[i]; for (let k = ptr[i], e = ptr[i + 1]; k < e; k++) s += val[k] * x[col[k]]; x[i] = s / D[i]; }
}
function cycle(L, d) {
  const A = L[d], { n, ptr, col, val, D, x, b, r } = A;
  if (A.chol) { const M = A.chol; for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= M[i * n + k] * x[k]; x[i] = s / M[i * n + i]; } for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < n; k++) s -= M[k * n + i] * x[k]; x[i] = s / M[i * n + i]; } return; }
  x.fill(0); sweep(A, x, b, false);
  if (d + 1 < L.length) {
    const C = L[d + 1], map = A.map, keep = d > 0 && !C.chol ? 2 : 1;
    for (let rep = 0; rep < keep; rep++) {
      C.b.fill(0); for (let i = 0; i < n; i++) { let s = b[i] - D[i] * x[i]; for (let k = ptr[i], e = ptr[i + 1]; k < e; k++) s += val[k] * x[col[k]]; C.b[map[i]] += s; }
      cycle(L, d + 1); for (let i = 0; i < n; i++) x[i] += C.x[map[i]];
    }
  }
  sweep(A, x, b, true);
}
/* x is the start value and the result. Stops when the unbalanced flow, summed over all nodes, is below `goal`. */
function cg(A, B, x, goal, L = hierarchy(A)) {
  const { n, ptr, col, val, D } = A, r = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n), top = L[0];
  const mul = (v, o) => { for (let i = 0; i < n; i++) { let s = D[i] * v[i]; for (let k = ptr[i], e = ptr[i + 1]; k < e; k++) s -= val[k] * v[col[k]]; o[i] = s; } };
  mul(x, r); for (let i = 0; i < n; i++) r[i] = B[i] - r[i];
  let rz = 0, it = 0;
  for (; it < 500; it++) {
    let left = 0; for (let i = 0; i < n; i++) left += Math.abs(r[i]); if (left < goal) return it;
    top.b.set(r); cycle(L, 0); const z = top.x; let nz = 0; for (let i = 0; i < n; i++) nz += r[i] * z[i];
    const be = it ? nz / rz : 0; rz = nz; for (let i = 0; i < n; i++) p[i] = z[i] + be * p[i];
    mul(p, q); let pq = 0; for (let i = 0; i < n; i++) pq += p[i] * q[i]; const al = rz / pq;
    for (let i = 0; i < n; i++) { x[i] += al * p[i]; r[i] -= al * q[i]; }
  }
  throw new Error(tr`The calculation did not settle. The inputs may be extreme.`);
}

/* ---------- 4. Heat network ---------- */
const K_CU = 385, K_FR4_XY = 0.8, K_FR4_Z = 0.3;       // W/m·K
function buildNetwork(b, g, stack, plating) {
  const { nx, ny, W, px, mask, cu } = g, nl = b.layers.length, N = nx * ny, n = N * nl, mid = SUB >> 1;
  const gx = new Float64Array(n), gy = new Float64Array(n), gz = new Float64Array(n), area = new Float64Array(N);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { let c = 0; for (let j = 0; j < SUB; j++) for (let i = 0; i < SUB; i++) c += mask[(y * SUB + j) * W + x * SUB + i]; area[y * nx + x] = c >= SUB * SUB / 2 ? c * (px * 1e-3) ** 2 : 0; }
  for (let l = 0; l < nl; l++) {
    const diel = ((l ? stack.gap[l - 1] : 0) + (l < nl - 1 ? stack.gap[l] : 0)) / 2 * 1e-3, base = K_FR4_XY * diel, full = base + K_CU * stack.copper[l] * 1e-3, c = cu[l];
    const face = (start, along, across) => {     // each sub-row is a chain of resistors from centre to centre; sub-rows are in parallel
      let sum = 0;
      for (let r = 0; r < SUB; r++) {
        let res = 0, i = start + r * across;
        for (let k = 0; k <= SUB; k++) { const q = i + (mid + k) * along; if (!mask[q]) { res = Infinity; break; } res += (k === 0 || k === SUB ? 0.5 : 1) / (c[q] ? full : base); }
        sum += 1 / res;
      }
      return sum;
    };
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = y * nx + x; if (!area[i]) continue; const s = y * SUB * W + x * SUB;
      if (x + 1 < nx && area[i + 1]) gx[l * N + i] = face(s, 1, W);
      if (y + 1 < ny && area[i + nx]) gy[l * N + i] = face(s, W, 1);
      if (l + 1 < nl) gz[l * N + i] = K_FR4_Z * area[i] / (stack.gap[l] * 1e-3);
    }
  }
  const at = (x, y) => { const i = Math.floor((x - g.x0) / g.cell), j = Math.floor((y - g.y0) / g.cell); return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i; };
  const barrel = (x, y, perim, a, e) => { const i = at(x, y); if (i >= 0 && area[i]) for (let l = a; l < e; l++) gz[l * N + i] += K_CU * perim * plating * 1e-6 / (stack.gap[l] * 1e-3); };
  for (const [x, y, , d, a, e] of b.vias) barrel(x, y, Math.PI * (d + plating), a, e);
  for (const p of b.pads) if (p.drill && !p.bare) barrel(p.x, p.y, Math.PI * (p.drill[0] + p.drill[1]) / 2, 0, nl - 1);
  return { gx, gy, gz, area, n, N, nl };
}

/* A heat source is {ref, watts, theta, pads?, body?}. The part is its own node, joined to its pads by 1/theta (°C/W, junction
   or body to board), shared by pad area, and to the board beneath its body
   through a thin air gap and half the package (GAP). `body` is the surface in mm² of a tall part that also gives heat to the air. */
const DEFAULT_THETA = 15, GAP = 1 / (0.0001 / 0.028 + 0.001 / 0.7);   // GAP in W/m²K: 0.1 mm of air plus 1 mm of moulding
/* Where each source gives its heat to the board, and the heat made in the copper itself. */
function attach(b, g, net, src, copperHeat) {
  const { area, n, N, nl } = net, nx = g.nx, warn = [];
  const byRef = new Map(b.parts.map((p, i) => [p.ref, i])), chips = [], P = new Float64Array(n);
  let placed = 0;
  for (const s of src) {
    const c = byRef.get(s.ref), cells = new Map(); let tot = 0;
    if (c === undefined) { warn.push(s.ref + " is not on this board"); continue; }
    const face = b.parts[c].back ? nl - 1 : 0;
    const add = only => b.pads.forEach((p, k) => { if (p.c === c && !p.bare && (!only || only.includes(p.n)) && p.on.includes(face)) for (const i of g.padPix[k]) { const q = Math.floor(Math.floor(i / g.W) / SUB) * nx + Math.floor(i % g.W / SUB); if (area[q]) { cells.set(q, (cells.get(q) || 0) + 1); tot++; } } });
    add(s.pads); if (!tot) add();
    if (!tot) { warn.push(s.ref + " has no pads to pass its heat to"); continue; }
    placed += s.watts;
    const list = [...cells].map(([q, w]) => [face * N + q, w / tot]);
    const skip = new Set(cells.keys()), below = s.pads ? partCells(b, g, net, c).filter(q => !skip.has(q)).map(q => [face * N + q, area[q] * GAP]) : [];
    chips.push({ below, ref: s.ref, watts: s.watts, theta: s.theta || DEFAULT_THETA, list, body: (s.body || 0) * 1e-6 });
  }
  if (copperHeat) for (let i = 0; i < n; i++) if (copperHeat[i] && area[i % N]) { P[i] += copperHeat[i]; placed += copperHeat[i]; }
  return { chips, P, placed, warn };
}
/* The board and its sources as one network of conductances. `own` is what leaves each node towards its neighbours. */
function wire(net, nx, chips) {
  const { gx, gy, gz, n, N } = net, M = n + chips.length;
  const ea = [], eb = [], eg = [], join = (a, b, v) => { if (v) { ea.push(a); eb.push(b); eg.push(v); } };
  for (let k = 0; k < n; k++) { join(k, k + 1, gx[k]); join(k, k + nx, gy[k]); join(k, k + N, gz[k]); }
  chips.forEach((c, j) => { for (const [i, w] of c.list) join(i, n + j, w / c.theta); for (const [i, G] of c.below) join(i, n + j, G); });
  const A = csr(M, ea, eb, eg, ea.length), own = new Float64Array(M); for (let k = 0; k < ea.length; k++) { own[ea[k]] += eg[k]; own[eb[k]] += eg[k]; }
  return { A, own };
}
/* Still-air film coefficients of the top and bottom, in W/m²K, for a mean board temperature. */
function films(net, g, opt, mean) {
  let Atot = 0; for (const a of net.area) Atot += a; const wide = g.nx * g.cell * 1e-3, high = g.ny * g.cell * 1e-3, Ta = opt.ambient;
  const dT = Math.max(0.5, Math.abs(mean - Ta)), Tf = 273.15 + (mean + Ta) / 2, k = 0.0263 * (Tf / 300) ** 0.82, nu = 1.589e-5 * (Tf / 300) ** 1.75;
  const nus = (c, L) => c * (9.81 / Tf * dT * L ** 3 / nu ** 2 * 0.707) ** 0.25 * k / L, L = Atot / (2 * (wide + high)), up = opt.vertical;
  return opt.film || [0.54, 0.27].map(c => (up ? nus(0.59, high) : nus(c, L)) * opt.air * (opt.scale || 1));
}
function solve(b, g, net, opt, start) {
  const { area, n, N, nl } = net, Ta = opt.ambient, { chips, P, placed, warn } = attach(b, g, net, opt.sources.filter(s => s.watts > 0), opt.copperHeat);
  const M = n + chips.length, T = new Float64Array(M).fill(Ta + 5), B = new Float64Array(M), sink = new Float64Array(2 * N);
  if (start && start.length === n) T.set(start);
  chips.forEach((c, k) => { T[n + k] = Ta + 5; });
  const { A, own } = wire(net, g.nx, chips);
  let levels = null;
  let Atot = 0, W = 0; for (const a of area) Atot += a;
  let hTop = 0, hBot = 0, hRad = 0, iters = 0;
  for (let pass = 0; pass < 12; pass++) {
    // film coefficients from the present temperatures
    let mean = 0; for (let i = 0; i < N; i++) if (area[i]) mean += area[i] * (T[i] + T[(nl - 1) * N + i]) / 2;
    mean /= Atot; const [nt, nb] = films(net, g, opt, mean), change = Math.abs(nt - hTop); hTop = nt; hBot = nb;
    B.fill(0); B.set(P); const D = own.slice(); chips.forEach((c, j) => { const t = T[n + j] + 273.15, a = Ta + 273.15, G = c.body * (opt.emissivity * 5.67e-8 * (t * t + a * a) * (t + a) + (nt + nb) / 2); c.G = G; D[n + j] += G; B[n + j] = c.watts + G * Ta; });
    let rad = 0;
    for (let i = 0; i < N; i++) if (area[i]) for (const s of [0, 1]) {
      const c = (s ? (nl - 1) * N : 0) + i, t = T[c] + 273.15, a = Ta + 273.15, hr = (opt.scale || 1) * opt.emissivity * 5.67e-8 * (t * t + a * a) * (t + a), G = (hr + (s ? hBot : hTop)) * area[i];
      sink[s * N + i] = G; D[c] += G; B[c] += G * Ta; rad += hr * area[i];
    }
    hRad = rad / (2 * Atot);
    for (let c = 0; c < n; c++) if (!area[c % N]) { D[c] = 1; B[c] = Ta; T[c] = Ta; }
    A.D = D; if (!levels) levels = hierarchy(A); else levels[0].D = D;                 // the coarse levels of the first pass stay good enough
    iters += cg(A, B, T, 3e-4 * Math.max(placed, 1e-3), levels);
    if (pass && change < 0.05) break;
  }
  W = 0; for (let i = 0; i < N; i++) if (area[i]) W += sink[i] * (T[i] - Ta) + sink[N + i] * (T[(nl - 1) * N + i] - Ta);
  chips.forEach((c, j) => { W += c.G * (T[n + j] - Ta); });
  let mean = 0; for (let i = 0; i < N; i++) mean += area[i] * (T[i] + T[(nl - 1) * N + i]) / 2;
  return { T: T.slice(0, n), chips: Object.fromEntries(chips.map((c, k) => [c.ref, T[n + k]])), placed, lost: W, mean: mean / Atot, hTop, hBot, hRad, iters, warn };
}

/* ---------- 4b. Heat over time ----------
   The same network with the heat each piece stores. `mass` is J/K of every part, taken from the size of its body; a part that gives off heat
   stores it itself, the others add to the board under them. Second-order backward steps that grow, and start small again whenever the loads change. */
const C_CU = 3.45e6, C_FR4 = 1.9e6;                    // J/m³K
function storage(b, g, net, stack, mass, chips) {
  const { area, n, N, nl } = net, C = new Float64Array(n + chips.length), W = g.W, own = new Set(chips.map(c => c.ref));
  for (let l = 0; l < nl; l++) {
    const diel = ((l ? stack.gap[l - 1] : 0) + (l < nl - 1 ? stack.gap[l] : 0)) / 2 * 1e-3;
    for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) { const i = y * g.nx + x; if (!area[i]) continue; let c = 0; for (let j = 0; j < SUB; j++) for (let k = 0; k < SUB; k++) c += g.cu[l][(y * SUB + j) * W + x * SUB + k]; C[l * N + i] = area[i] * diel * C_FR4 + c * (g.px * 1e-3) ** 2 * stack.copper[l] * 1e-3 * C_CU; }
  }
  b.parts.forEach((p, i) => { const m = mass ? mass[i] : 0; if (!m || own.has(p.ref)) return; const cells = partCells(b, g, net, i), o = p.back ? (nl - 1) * N : 0; for (const q of cells) C[o + q] += m / cells.length; });
  const at = new Map(b.parts.map((p, i) => [p.ref, i])); chips.forEach((c, k) => { C[n + k] = Math.max(1e-3, mass ? mass[at.get(c.ref)] : 0); }); return C;
}
/* steps: [{sources, copperHeat, ambient, seconds}], done one after the other from a board at `opt.start` °C, or the first step's air.
   Yields {t, step, T, chips, mean} at the start and after every time step. */
function* warmUp(b, g, net, stack, steps, opt) {
  const { area, n, N, nl } = net, all = new Map(); for (const s of steps) for (const q of s.sources) if (q.watts > 0 && !all.has(q.ref)) all.set(q.ref, q);
  let Atot = 0; for (const a of area) Atot += a; const list = [...all.values()], first = attach(b, g, net, list), refs = first.chips.map(c => c.ref), C = storage(b, g, net, stack, opt.mass, first.chips), M = C.length, begin = opt.start ?? steps[0].ambient, cache = new Map(), growth = opt.growth || 1.35;
  let T = new Float64Array(M).fill(begin), t = 0; const mean = T => { let s = 0; for (let i = 0; i < N; i++) s += area[i] * (T[i] + T[(nl - 1) * N + i]) / 2; return s / Atot; };
  const out = step => ({ t, step, T: T.slice(0, n), chips: Object.fromEntries(refs.map((r, k) => [r, T[n + k]])), mean: mean(T) }); yield out(0);
  const built = s => {                                      // the network of a step; repeated steps share it
    if (cache.has(s)) return cache.get(s); const now = new Map(s.sources.map(q => [q.ref, q])), a = attach(b, g, net, list.map(q => { const m = now.get(q.ref); return m ? { ...q, ...m } : { ...q, watts: 0 }; }), s.copperHeat), w = wire(net, g.nx, a.chips); w.A.D = w.own.slice(); for (let c = 0; c < n; c++) if (!area[c % N]) w.A.D[c] = 1; else w.A.D[c] += C[c]; for (let c = n; c < M; c++) w.A.D[c] += C[c];
    const o = { ...a, ...w, levels: hierarchy(w.A), B: new Float64Array(M) }; o.B.set(a.P); a.chips.forEach((c, k) => { o.B[n + k] = c.watts; }); cache.set(s, o); return o;
  };
  const most = Math.max(1e-3, ...steps.map(s => built(s).placed));
  for (let k = 0; k < steps.length; k++) {
    const s = steps[k], o = built(s), Ta = s.ambient, end = t + s.seconds, top = s.seconds / (opt.least || 14), e = 5.67e-8 * (opt.emissivity ?? 0.9); let dt = Math.min(opt.dt || 0.5, s.seconds / 40), was = null, old = 0;
    while (t < end - 1e-9) {
      if (end - t < dt * 1.5) dt = end - t; const w = was ? dt / old : 0, a0 = (1 + 2 * w) / (1 + w), D = o.own.slice(), B = o.B.slice(), X = new Float64Array(M);
      for (let i = 0; i < M; i++) { X[i] = was ? T[i] + w * (T[i] - was[i]) : T[i]; D[i] += a0 * C[i] / dt; B[i] += C[i] / dt * (was ? (1 + w) * T[i] - w * w / (1 + w) * was[i] : T[i]); }
      const [ht, hb] = films(net, g, { ...opt, ambient: Ta }, mean(X)), rad = x => { const p = x + 273.15, a = Ta + 273.15; return e * (p * p + a * a) * (p + a); };
      for (let i = 0; i < N; i++) if (area[i]) for (const [c, h] of [[i, ht], [(nl - 1) * N + i, hb]]) { const G = (h + rad(X[c])) * area[i]; D[c] += G; B[c] += G * Ta; }
      o.chips.forEach((c, j) => { const G = c.body * (rad(X[n + j]) + (ht + hb) / 2); D[n + j] += G; B[n + j] += G * Ta; });
      for (let c = 0; c < n; c++) if (!area[c % N]) { D[c] = 1; B[c] = Ta; X[c] = Ta; }
      again(o.levels, D); cg(o.A, B, X, (opt.goal || 5e-3) * most, o.levels); was = T; T = X; t += dt; old = dt; yield out(k); dt = Math.min(dt * growth, Math.max(top, dt / 1.2));
    }
  }
}
/* New diagonals for a set of levels whose joins stay the same. */
function again(L, D) {
  L[0].D = D; for (let k = 0; k + 1 < L.length; k++) { const f = L[k], c = L[k + 1], d = f.D, o = f.own ||= outward(f), m = f.map, E = (c.own ||= outward(c)).slice(); for (let i = 0; i < f.n; i++) E[m[i]] += d[i] - o[i]; c.D = E; }
  const e = L[L.length - 1]; if (e.chol) e.chol = cholesky(e);
}
const outward = A => { const o = new Float64Array(A.n); for (let i = 0; i < A.n; i++) for (let k = A.ptr[i]; k < A.ptr[i + 1]; k++) o[i] += A.val[k]; return o; };

/* ---------- 5. Currents in the copper ----------
   One net at a time. `inject` maps pads ("U2.3", or "U14.2/7" for pins that act together) to amps entering the copper there;
   it must sum to zero. Pads are solid; every bit of track, pour and plane has its own resistance; vias are plated barrels. */
const rhoCu = t => 1.724e-8 * (1 + 0.00393 * (t - 20));
const MIL2 = 1550.0031;
const ipcAmps = (mm2, outer, rise) => (outer ? 0.048 : 0.024) * rise ** 0.44 * (mm2 * MIL2) ** 0.725;   // IPC-2221

function solveNet(b, name, inject, stack, plating, tempC, coarse) {
  const id = b.nets.indexOf(name), nl = b.layers.length, pads = b.pads.filter(p => p.net === id && !p.bare), segs = b.segs.filter(s => s[6] === id), vias = b.vias.filter(v => v[6] === id), polys = b.polys.filter(p => p[1] === id);
  if (id < 1) throw new Error(tr`The board has no net called ${name}.`);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const see = (x, y, r) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); };
  for (const p of pads) see(p.x, p.y, Math.hypot(p.w, p.h) / 2); for (const s of segs) { see(s[1], s[2], s[5]); see(s[3], s[4], s[5]); } for (const v of vias) see(v[0], v[1], v[2]);
  let areaMm = 0; for (const [, , p] of polys) { let a = 0; for (let i = 0, n = p.length; i < n; i += 2) { see(p[i], p[i + 1], 0); a += p[i] * p[(i + 3) % n] - p[(i + 2) % n] * p[i + 1]; } areaMm += Math.abs(a) / 2; }
  const h = (areaMm > 2500 ? 0.2 : 0.1) * (coarse || 1), px = h / 2; x0 -= h; y0 -= h;
  const nx = Math.ceil((x1 - x0) / h) + 1, ny = Math.ceil((y1 - y0) / h) + 1, W = 2 * nx, H = 2 * ny, N = nx * ny, br = brush(x0, y0, W, H, px);
  const cu = b.layers.map(() => new Uint8Array(W * H)), paint = l => i => { cu[l][i] = 1; };
  for (const [l, , p] of polys) br.fill([p], paint(l)); for (const s of segs) br.track(s, paint(s[0]));
  for (const [x, y, d, , a, e] of vias) for (let l = a; l <= e; l++) br.disc(x, y, d, paint(l)); for (const p of pads) for (const l of p.on) br.pad(p, paint(l));
  // solid nodes: one per pin, one per via and layer
  const node = new Int32Array(N * nl).fill(-1), cellBrush = brush(x0, y0, nx, ny, h), pin = new Map(); let M = 0;
  const grab = (l, k, draw) => { let any = false; const f = i => { if (node[l * N + i] < 0) node[l * N + i] = k; any = true; }; draw(f); return any; };
  const cellAt = (x, y) => Math.floor((y - y0) / h) * nx + Math.floor((x - x0) / h);
  for (const p of pads) { const key = b.parts[p.c].ref + "." + p.n; if (!pin.has(key)) pin.set(key, M++); const k = pin.get(key); for (const l of p.on) if (!grab(l, k, f => cellBrush.pad(p, f))) { const i = l * N + cellAt(p.x, p.y); if (node[i] < 0) node[i] = k; } }
  const barrels = [];
  for (const [x, y, , d, a, e] of vias) { const ks = []; for (let l = a; l <= e; l++) { const c = l * N + cellAt(x, y); if (node[c] < 0) { const k = M++; node[c] = k; grab(l, k, f => cellBrush.disc(x, y, d, f)); } ks.push(node[c]); } barrels.push({ x, y, d, a, ks }); }
  const solid = M;
  for (let l = 0; l < nl; l++) { const c = cu[l]; for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const i = l * N + y * nx + x, q = 2 * y * W + 2 * x; if (node[i] < 0 && (c[q] || c[q + 1] || c[q + W] || c[q + W + 1])) node[i] = M++; } }
  // conductances
  const rho = rhoCu(tempC), ea = [], eb = [], eg = [], ec = [];      // ec: where the edge sits, face index*2 (+1 for y), or -1-k for barrel k
  const add = (p, q, g, c) => { if (p !== q && g > 0) { ea.push(p); eb.push(q); eg.push(g); ec.push(c); } };
  for (let l = 0; l < nl; l++) {
    const G = stack.copper[l] * 1e-3 / rho, c = cu[l];
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = l * N + y * nx + x, k = node[i]; if (k < 0) continue; const q = 2 * y * W + 2 * x;
      if (x + 1 < nx && node[i + 1] >= 0) add(k, node[i + 1], G * ((c[q + 1] & c[q + 2]) + (c[q + W + 1] & c[q + W + 2])) / 2, 2 * i);
      if (y + 1 < ny && node[i + nx] >= 0) add(k, node[i + nx], G * ((c[q + W] & c[q + 2 * W]) + (c[q + W + 1] & c[q + 2 * W + 1])) / 2, 2 * i + 1);
    }
  }
  const bar = []; for (const v of barrels) for (let j = 0; j + 1 < v.ks.length; j++) { bar.push({ v, l: v.a + j, e: ea.length }); const g = Math.PI * (v.d + plating) * plating * 1e-6 / (rho * stack.gap[v.a + j] * 1e-3); if (v.ks[j] === v.ks[j + 1]) bar.pop(); else add(v.ks[j], v.ks[j + 1], g, -bar.length); }
  // loads
  const B = new Float64Array(M), ask = []; let sum = 0, through = 0;
  const tie = s => { const [ref, ns] = [s.slice(0, s.lastIndexOf(".")), s.slice(s.lastIndexOf(".") + 1).split("/")]; return ns.map(n => { const k = pin.get(ref + "." + n); if (k === undefined) throw new Error(tr`${s} is not on ${name}.`); return k; }); };
  for (const [s, amps] of Object.entries(inject)) { const ks = tie(s); for (let j = 1; j < ks.length; j++) { ea.push(ks[0]); eb.push(ks[j]); eg.push(1e5); ec.push(-1e9); } B[ks[0]] += amps; sum += amps; through += Math.abs(amps) / 2; ask.push([s, ks[0], amps]); }
  if (Math.abs(sum) > 1e-6 * Math.max(1, through)) throw new Error(tr`${name}: the currents do not add up to zero.`);
  const A = csr(M, ea, eb, eg, ea.length), ref = ask.reduce((a, c) => c[2] > a[2] ? c : a)[1];
  const live = new Uint8Array(M), todo = [ref]; live[ref] = 1; while (todo.length) { const i = todo.pop(); for (let k = A.ptr[i]; k < A.ptr[i + 1]; k++) if (!live[A.col[k]]) { live[A.col[k]] = 1; todo.push(A.col[k]); } }
  const off = ask.filter(a => !live[a[1]]), cut = off.map(a => a[0]);
  if (cut.length) {                 // too coarse a grid can part a fine track, so look closer once; then leave out pins that no copper reaches
    if (h > 0.11 && N < 4e6) return solveNet(b, name, inject, stack, plating, tempC, (coarse || 1) / 2);
    const lost = off.reduce((a, c) => a + c[2], 0); if (cut.length === ask.length - 1 || Math.abs(lost) > 0.5 * through) throw new Error(cut.length > 6 ? tr`${name}: ${cut.slice(0, 6).join(", ")} and others are not joined to the source by copper in this file.` : cut.length > 1 ? tr`${name}: ${cut.join(", ")} are not joined to the source by copper in this file.` : tr`${name}: ${cut[0]} is not joined to the source by copper in this file.`);
    const rest = Object.fromEntries(Object.entries(inject).filter(([k]) => !cut.includes(k))), src = ask.find(a => a[1] === ref)[0]; rest[src] += lost; const r = solveNet(b, name, rest, stack, plating, tempC, coarse); r.cut = [...(r.cut || []), ...cut]; return r;
  }
  const D = new Float64Array(M); for (let k = 0; k < ea.length; k++) { D[ea[k]] += eg[k]; D[eb[k]] += eg[k]; } for (let i = 0; i < M; i++) if (!live[i]) D[i] += 1; D[ref] += 100;
  A.D = D; const V = new Float64Array(M), iters = cg(A, B, V, 1e-5 * through);
  // currents through every face
  const fx = new Float64Array(N * nl), fy = new Float64Array(N * nl), heat = []; let watts = 0;
  const pos = c => { const i = c >> 1, l = Math.floor(i / N), j = i % N; return [l, x0 + (j % nx + (c & 1 ? 0.5 : 1)) * h, y0 + (Math.floor(j / nx) + (c & 1 ? 1 : 0.5)) * h]; };
  const viaOut = [];
  for (let k = 0; k < ea.length; k++) {
    const dv = V[ea[k]] - V[eb[k]], I = dv * eg[k], c = ec[k]; if (c === -1e9) continue; const w = I * dv; watts += w;
    if (c >= 0) { if (c & 1) fy[c >> 1] = I; else fx[c >> 1] = I; if (w > 1e-12) heat.push([...pos(c), w]); }
  }
  for (const { v, l, e } of bar) { const I = (V[ea[e]] - V[eb[e]]) * eg[e]; viaOut.push({ x: v.x, y: v.y, d: v.d, l, amps: Math.abs(I) }); heat.push([l, v.x, v.y, I * I / eg[e]]); }
  const Vs = V[ref];
  const drops = ask.map(([s, k, amps]) => ({ pin: s, amps, drop: Vs - V[k] }));
  return { name, h, x0, y0, nx, ny, N, nl, cu, W, node, solid, fx, fy, heat, watts, vias: viaOut, drops, iters, M, through };
}

/* Places where a net's current is squeezed. For each peak in current density: walk square to the flow until the copper
   ends or the flow fades to a quarter, and compare the current through that width with IPC-2221 at 10 °C rise. */
function weakSpots(b, r, stack, plating, per = 4) {
  const id = b.nets.indexOf(r.name), { nx, ny, N, nl, h, fx, fy, node, solid } = r, out = [], J = new Float64Array(N);
  for (let l = 0; l < nl; l++) {
    const o = l * N, t = stack.copper[l], cand = [], outer = l === 0 || l === nl - 1;
    const ix = i => (fx[o + i] + (i % nx ? fx[o + i - 1] : 0)) / 2 / h, iy = i => (fy[o + i] + (i >= nx ? fy[o + i - nx] : 0)) / 2 / h;   // A per mm of width
    let top = 0; for (let i = 0; i < N; i++) { J[i] = node[o + i] >= solid ? Math.hypot(ix(i), iy(i)) : 0; if (J[i] > top) top = J[i]; }
    if (top * h < 1e-4) continue;
    // pours and planes are searched apart from tracks, which would otherwise hide them
    const inPour = new Uint8Array(N), br = brush(r.x0, r.y0, nx, ny, h); for (const p of b.polys) if (p[0] === l && p[1] === id) br.fill([p[2]], i => { inPour[i] = 1; });
    for (const pour of [0, 1]) {
    let peak = 0, got = []; cand.length = 0; for (let i = 0; i < N; i++) if (inPour[i] === pour && J[i] > peak) peak = J[i];
    if (peak * h < 1e-4) continue;
    for (let i = 0; i < N; i++) if (inPour[i] === pour && J[i] > peak * 0.15) cand.push(i);
    cand.sort((p, q) => J[q] - J[p]);
    for (const i of cand) {
      const x = i % nx, y = (i - x) / nx; if (got.some(g => Math.hypot(g[0] - x, g[1] - y) * h < 3)) continue; got.push([x, y]);
      // try cuts at several angles and keep the one that carries most for its width
      const step = h / 2; let w = 0, amps = 0, best = -1;
      for (let turn = -45; turn <= 45; turn += 9) {
        const c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180), ux = (ix(i) * c - iy(i) * s) / J[i], uy = (ix(i) * s + iy(i) * c) / J[i]; let cw = 0, ca = 0;
        for (const dir of [1, -1]) for (let k = dir > 0 ? 0 : 1; k < 400; k++) {
          const X = Math.floor(x + 0.5 - uy * dir * k / 2), Y = Math.floor(y + 0.5 + ux * dir * k / 2); if (X < 0 || Y < 0 || X >= nx || Y >= ny) break;
          const q = Y * nx + X; if (node[o + q] < 0) break; const f = node[o + q] < solid ? 0 : ix(q) * ux + iy(q) * uy; if (f < 0.25 * J[i]) break; cw += step; ca += f * step;
        }
        const v = ca / cw ** 0.725; if (cw && v > best) { best = v; w = cw; amps = ca; }
      }
      if (!w) continue;
      out.push({ net: r.name, kind: pour ? "pour" : "track", l, x: r.x0 + (x + 0.5) * h, y: r.y0 + (y + 0.5) * h, amps, width: w, density: J[i] / t, use: amps / ipcAmps(w * t, outer, 10) });
      if (got.length >= per) break;
    }
    }
  }
  const byVia = new Map(); for (const v of r.vias) { const k = v.x + "," + v.y, a = byVia.get(k); if (!a || v.amps > a.amps) byVia.set(k, v); }
  for (const v of [...byVia.values()].sort((p, q) => q.amps - p.amps).slice(0, per)) { const a = Math.PI * (v.d + plating) * plating; if (v.amps > 1e-3) out.push({ net: r.name, kind: "via", l: v.l, x: v.x, y: v.y, amps: v.amps, width: v.d, density: v.amps / a, use: v.amps / ipcAmps(a, false, 10) }); }
  return out;
}

/* Adds one net's result to board-wide maps: current per mm of width (x, y, strongest) and heat per heat-cell. */
function addToMaps(maps, g, r) {
  const { nx, N, nl, h, fx, fy } = r, m = maps, k = h * h / (m.cell * m.cell);
  for (let l = 0; l < nl; l++) for (let i = 0; i < N; i++) {
    const c = l * N + i; if (r.node[c] < 0) continue;
    const x = i % nx, u = (fx[c] + (x ? fx[c - 1] : 0)) / 2 / h, v = (fy[c] + (i >= nx ? fy[c - nx] : 0)) / 2 / h, s = Math.hypot(u, v); if (s < 1e-7) continue;
    const X = Math.floor((r.x0 + (x + 0.5) * h - g.x0) / m.cell), Y = Math.floor((r.y0 + (Math.floor(i / nx) + 0.5) * h - g.y0) / m.cell); if (X < 0 || Y < 0 || X >= m.nx || Y >= m.ny) continue;
    const q = l * m.nx * m.ny + Y * m.nx + X; m.jx[q] += u * k; m.jy[q] += v * k; if (s > m.j[q]) { m.j[q] = s; m.net[q] = m.id; }
  }
  for (const [l, x, y, w] of r.heat) { const X = Math.floor((x - g.x0) / g.cell), Y = Math.floor((y - g.y0) / g.cell); if (X >= 0 && Y >= 0 && X < g.nx && Y < g.ny) m.heat[l * g.nx * g.ny + Y * g.nx + X] += w; }
}
function newMaps(b, g, cell = 0.25) {
  const nx = Math.ceil(g.nx * g.cell / cell), ny = Math.ceil(g.ny * g.cell / cell), n = nx * ny * b.layers.length;
  return { cell, nx, ny, j: new Float32Array(n), jx: new Float32Array(n), jy: new Float32Array(n), net: new Uint16Array(n), heat: new Float64Array(g.nx * g.ny * b.layers.length), id: 0 };
}

/* Heat cells covered by a part's body. */
function partCells(b, g, net, idx) {
  const p = b.parts[idx], [x0, y0, x1, y1] = p.box, c = Math.cos(p.a * Math.PI / 180), s = Math.sin(p.a * Math.PI / 180), step = g.cell / 2, set = new Set();
  const nu = Math.max(1, Math.ceil((x1 - x0) / step)), nv = Math.max(1, Math.ceil((y1 - y0) / step));
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = x0 + (x1 - x0) * i / nu, v = y0 + (y1 - y0) * j / nv, X = Math.floor((p.x + u * c + v * s - g.x0) / g.cell), Y = Math.floor((p.y - u * s + v * c - g.y0) / g.cell);
    if (X >= 0 && Y >= 0 && X < g.nx && Y < g.ny && net.area[Y * g.nx + X]) set.add(Y * g.nx + X);
  }
  return [...set];
}
/* Warmest and mean board temperature under one part, on the side it is mounted. */
function under(b, g, net, T, idx) {
  const cells = partCells(b, g, net, idx), off = b.parts[idx].back ? (net.nl - 1) * net.N : 0; if (!cells.length) return null;
  let max = -1e9, sum = 0; for (const q of cells) { const t = T[off + q]; if (t > max) max = t; sum += t; }
  return { max, mean: sum / cells.length };
}

/* The shortest distance along the top or bottom of the board between the copper of some nets and all other copper, in mm, looked for up to `far`.
   Straight lines across a slot or a cutout don't count, because the surface ends there. */
function copperGap(b, nets, far) {
  const mine = new Set(nets), px = 0.1; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const see = (x, y, r) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); };
  for (const p of b.pads) if (mine.has(p.net)) see(p.x, p.y, Math.hypot(p.w, p.h) / 2); for (const s of b.segs) if (mine.has(s[6])) { see(s[1], s[2], s[5]); see(s[3], s[4], s[5]); } for (const q of b.polys) if (mine.has(q[1])) for (let i = 0; i < q[2].length; i += 2) see(q[2][i], q[2][i + 1], 0);
  x0 -= far; y0 -= far; x1 += far; y1 += far; const W = Math.ceil((x1 - x0) / px), H = Math.ceil((y1 - y0) / px), br = brush(x0, y0, W, H, px); let best = null;
  const solid = new Uint8Array(W * H); if (b.outline.length) br.fill(b.outline, i => { solid[i] = 1; }); else solid.fill(1);
  const across = (x, y, u, v) => { const n = Math.ceil(Math.hypot(u - x, v - y)); for (let t = 1; t < n; t++) if (!solid[Math.round(y + (v - y) * t / n) * W + Math.round(x + (u - x) * t / n)]) return true; return false; };
  for (const l of new Set([0, b.layers.length - 1])) {
    const c = new Int32Array(W * H).fill(-1), put = n => i => { c[i] = n; }; for (const mode of [false, true]) { for (const q of b.polys) if (q[0] === l && mine.has(q[1]) === mode) br.fill([q[2]], put(q[1])); for (const s of b.segs) if (s[0] === l && mine.has(s[6]) === mode) br.track(s, put(s[6])); for (const v of b.vias) if (l >= v[4] && l <= v[5] && mine.has(v[6]) === mode) br.disc(v[0], v[1], v[2], put(v[6])); for (const p of b.pads) if (!p.bare && p.on.includes(l) && mine.has(p.net) === mode) br.pad(p, put(p.net)); }
    const edge = want => { const o = []; for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (c[i] >= 0 && mine.has(c[i]) === want && (c[i - 1] < 0 || c[i + 1] < 0 || c[i - W] < 0 || c[i + W] < 0)) o.push(i); } return o; };
    const cells = new Map(), key = (x, y) => Math.floor(y / 10) * 4096 + Math.floor(x / 10); for (const i of edge(false)) { const k = key(i % W, (i / W) | 0); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
    let lim = best ? best.mm / px : far / px; for (const i of edge(true)) { const x = i % W, y = (i / W) | 0, n = Math.ceil(lim / 10); for (let v = -n; v <= n; v++) for (let u = -n; u <= n; u++) for (const j of cells.get(key(x, y) + v * 4096 + u) || []) { const r = Math.hypot(j % W - x, ((j / W) | 0) - y); if (r < lim && !across(x, y, j % W, (j / W) | 0)) { lim = r; best = { mm: Math.max(0, r - 1) * px, l, x: x0 + (x + 0.5) * px, y: y0 + (y + 0.5) * px, net: c[j] }; } } }
  }
  return best;
}
/* Compares the schematic with the board: parts missing from the board, other values, and parts marked "do not populate".
   Pads that carry no pin name or type on the board get them from the schematic, because finding supplies and loads depends on them. */
function checkSheets(b, sheets) {
  const on = new Map(b.parts.map(p => [p.ref, p])), seen = new Map(), pins = new Map(), get = (l, k) => l.find(x => Array.isArray(x) && x[0] === k), all = (l, k) => l.filter(x => Array.isArray(x) && x[0] === k);
  for (const s of sheets) { const tree = parseSexp(s.text), lib = new Map(); for (const y of all(get(tree, "lib_symbols") || [], "symbol")) lib.set(y[1], all(y, "symbol").flatMap(u => all(u, "pin")).map(p => [(get(p, "number") || [])[1], (get(p, "name") || [])[1], p[1]])); for (const y of all(tree, "symbol")) {
    const prop = n => (all(y, "property").find(p => p[1] === n) || [])[2], flag = k => (get(y, k) || [])[1], refs = new Set(), i = get(y, "instances"); if (flag("on_board") === "no") continue;
    if (i) for (const p of all(i, "project")) for (const q of all(p, "path")) { const r = get(q, "reference"); if (r) refs.add(r[1]); } if (!refs.size && prop("Reference")) refs.add(prop("Reference"));
    for (const r of refs) if (!/^#|\?$/.test(r)) seen.set(r, { val: prop("Value") || "", dnp: flag("dnp") === "yes" });
    for (const r of refs) pins.set(r, lib.get(flag("lib_name")) || lib.get(flag("lib_id")) || []);
  } }
  for (const p of b.pads) if (!p.f && !p.t && p.n !== "") { const q = (pins.get(b.parts[p.c].ref) || []).find(q => q[0] === p.n); if (q) { if (q[1] && q[1] !== "~") p.f = q[1]; p.t = q[2]; } }
  const missing = [], changed = [], left = []; for (const [r, s] of seen) { const p = on.get(r); if (!p) { if (!s.dnp) missing.push(r); continue; } if (s.dnp && !p.dnp) { p.dnp = 1; } if (p.dnp) left.push(r); if (s.val && p.val && s.val !== p.val) changed.push(`${r} (${p.val} on the board, ${s.val} in the schematic)`); }
  return { sheets: sheets.length, missing, changed, left };
}
if (typeof module !== "undefined") module.exports = { copperGap, checkSheets, readBoard, rasterise, buildNetwork, solve, warmUp, under, SUB, solveNet, weakSpots, newMaps, addToMaps, ipcAmps, rhoCu, csr, cg };
