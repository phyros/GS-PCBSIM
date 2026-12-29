"use strict";
if (typeof module !== "undefined") { require("./i18n.js"); Object.assign(globalThis, require("./autoload.js")); }
/* What the layout says about signals: signals(b, survey) → {pairs, lost, caps, pulls, gaps}.
   pairs: USB and Ethernet pairs with the length of each leg. caps: chip supplies whose nearest capacitor is far or missing. pulls: I²C lines without a pull-up, or with too strong a one.
   gaps: places where a fast signal leaves the plane under it, and how far its return current has to go around. Loads and temperatures play no part. */
const NEAR_CAP = 6, PAIR_MM = 1.27, SLOW_MM = 25, DETOUR = { USB: 5, Ethernet: 5, fast: 10 }, FAR = 40;       // mm. 6 mm: Microchip's data sheets. 1.27 mm (50 mil): TI SPRAAR7 for 480 Mbit/s USB.
const SLOW_USB = /CP210|CH34\d|CH9102|FT23[012][RXQ]|FT4232|MCP22|PL2303|ESP32|RP2040|RP2350|ATMEGA|ATSAMD|SAMD\d|nRF5|STM32[FGLUW][0-4]|CH32V[02]|CH55/i;
const ETHERNET = /RJ-?45|HR911|HY951|W5[15]\d\d|W6100|LAN8|LAN9|DP83|KSZ|ENC28|ENC42|IP101|RTL8|YT8|Ethernet|MagJack|HX11|H1102|transformer|magnetic/i;
const FAST = /(^|[^A-Z])(Q?SPI_?)?(S?CLK|SCK|SCLK|MOSI|MISO|COPI|CIPO|SDIO_?\w*|SD_?(CLK|CMD|D(AT)?\d)|(REF|TX|RX|M|B|P)_?CLK\d*|R?MII_\w+|QSPI_\w+|SPI\w*CLK)\d*$/;
/* The signal in a net's name: "Net-(J1-D+-PadA6)" and "/usb/USB_D+" give "D+" and "USB_D+". */
const signalName = n => { const m = /^Net-\((.+)\)$/.exec(n); return (m ? m[1].replace(/-Pad[^-]*$/, "").replace(/^[^-]*-/, "") : last(n)).replace(/[{}~]/g, "").toUpperCase(); };
/* One leg of a pair, {base, sign}, or null. */
function leg(name) {
  const t = name.replace(/USBD([PM])_(UP|DN\d?)\b.*/, "USB_D_$2$1"), m = /^(.*?)[_ ]?(\+|-|P|N|M|POS|NEG)(\d?)$/.exec(t); if (!m) return null; const plus = /^(\+|P|POS)$/.test(m[2]); return { base: m[1].replace(/[_ ]+$/, "") + m[3], plus, usb: /(^|[^A-Z])(USB\w*|U?D|HD|HSD|FSD|D_(UP|DN\d?))\d?$/.test(m[1]), eth: /(^|[^A-Z])(ETH_?)?(TX|RX|TD|RD|TXO|RXI|TXD|RXD|TRX?D?\d?|TP[IO]|MDI_?\d?|BI_D[A-D])_?\d?[A-D]?$/.test(m[1]) };
}

function signals(b, s) {
  const live = n => n && !s.gnd[n] && !/^unconnected-/.test(b.nets[n]), pre = i => (/^[A-Z]+/i.exec(b.parts[i].ref) || [""])[0].toUpperCase(), text = i => b.parts[i].val + " " + b.parts[i].fp, comps = n => [...new Set(s.onNet[n].map(p => p.c))];
  const segs = b.nets.map(() => []), vias = b.nets.map(() => []); for (const g of b.segs) segs[g[6]].push(g); for (const v of b.vias) vias[v[6]].push(v);
  const inPad = (p, x, y) => { const c = Math.cos(p.a * Math.PI / 180), k = Math.sin(p.a * Math.PI / 180), dx = x - p.x, dy = y - p.y; return Math.abs(dx * c - dy * k) <= p.w / 2 + 0.01 && Math.abs(dx * k + dy * c) <= p.h / 2 + 0.01; };

  /* ---------- lengths ---------- */
  const kept = new Map();
  /* A net's tracks as a graph: nodes are track ends, crossings, vias on each layer and pads. */
  function graph(n) {
    if (kept.has(n)) return kept.get(n); const G = new Map(), join = (p, q, d) => { if (p === q) return; for (const [x, y] of [[p, q], [q, p]]) { if (!G.has(x)) G.set(x, []); G.get(x).push([y, d]); } }, at = (l, x, y) => l + "|" + x.toFixed(2) + "|" + y.toFixed(2), S = segs[n], P = s.onNet[n].map(p => ({ p, id: "p" + b.pads.indexOf(p) }));
    vias[n].forEach((v, k) => { for (let l = v[4]; l < v[5]; l++) join("v" + k + "|" + l, "v" + k + "|" + (l + 1), b.gap[l] + b.copper[l]); });
    S.forEach((g, k) => {
      const [l, x0, y0, x1, y1, w] = g, dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), cuts = [[0, x0, y0], [L, x1, y1]], foot = (x, y) => { const t = L ? Math.max(0, Math.min(L, ((x - x0) * dx + (y - y0) * dy) / L)) : 0, fx = x0 + (L ? dx * t / L : 0), fy = y0 + (L ? dy * t / L : 0); return [t, fx, fy, Math.hypot(x - fx, y - fy)]; };
      const hang = (id, x, y, reach) => { const [t, fx, fy, d] = foot(x, y); if (d > reach) return; cuts.push([t, fx, fy]); join(at(l, fx, fy), id, d); };
      S.forEach((h, j) => { if (j !== k && h[0] === l) for (const [x, y] of [[h[1], h[2]], [h[3], h[4]]]) hang(at(l, x, y), x, y, w / 2); }); vias[n].forEach((v, j) => { if (l >= v[4] && l <= v[5]) hang("v" + j + "|" + l, v[0], v[1], (v[2] + w) / 2); });
      for (const { p, id } of P) if (p.on.includes(l)) for (const [x, y] of [[x0, y0], [x1, y1]]) if (inPad(p, x, y)) join(at(l, x, y), id, Math.hypot(x - p.x, y - p.y));
      cuts.sort((p, q) => p[0] - q[0]); for (let i = 1; i < cuts.length; i++) join(at(l, cuts[i - 1][1], cuts[i - 1][2]), at(l, cuts[i][1], cuts[i][2]), cuts[i][0] - cuts[i - 1][0]);
    });
    kept.set(n, G); return G;
  }
  /* The shortest way along the copper from any of `from` to any of `to`, or null. */
  function track(n, from, to) {
    const G = graph(n), id = p => "p" + b.pads.indexOf(p), end = new Set(to.map(id)), D = new Map(from.map(p => [id(p), 0])), open = new Map(D), done = new Set();
    while (open.size) { let u, d = Infinity; for (const [k, v] of open) if (v < d) { d = v; u = k; } open.delete(u); if (end.has(u)) return d; done.add(u); for (const [v, w] of G.get(u) || []) if (!done.has(v) && d + w < (D.get(v) ?? Infinity)) { D.set(v, d + w); open.set(v, d + w); } }
    return null;
  }

  /* ---------- pairs ---------- */
  const found = new Map(), take = (p, n, kind, base) => { if (p !== n && live(p) && live(n) && !s.isRail[p] && !s.isRail[n]) { const k = Math.min(p, n) + "-" + Math.max(p, n); if (!found.has(k)) found.set(k, { p, n, kind, base }); } };
  const match = list => { for (const x of list) if (x.plus) for (const y of list) if (!y.plus && y.base === x.base && x.net !== y.net && (x.usb && y.usb || x.eth && y.eth)) { const kind = x.usb && y.usb ? "USB" : "Ethernet", who = [...comps(x.net), ...comps(y.net)]; if (kind === "USB" || who.some(i => ETHERNET.test(text(i)))) take(x.net, y.net, kind, x.base); } };
  const named = new Map(); b.nets.forEach((n, k) => { if (!live(k) || /^Net-/.test(n)) return; const g = leg(signalName(n)); if (g) { const w = n.slice(0, n.length - last(n).length); named.set(w, [...(named.get(w) || []), { ...g, net: k }]); } }); for (const l of named.values()) match(l);
  const guard = i => /ESD|TVS|USBLC|TPD\d|PRTR|SRV05/i.test(text(i)); b.parts.forEach((_, i) => guard(i) || match(s.at[i].filter(p => live(p.net) && p.f).flatMap(p => { const g = leg(s.nm(p).split("/").pop()); return g ? [{ ...g, net: p.net }] : []; })));
  // the two sides of series resistors, capacitors or a choke are one pair
  const list = [...found.values()], through = i => /^(R|C|L|FB|RN|RA|RP|FL|CM|CMC)$/.test(pre(i)) && !b.parts[i].dnp, bridge = (m, n) => m !== n && comps(m).some(i => through(i) && s.at[i].some(p => p.net === n)), up = list.map((_, i) => i), root = i => up[i] === i ? i : root(up[i]);
  list.forEach((x, i) => list.forEach((y, j) => { if (j > i && bridge(x.p, y.p) && bridge(x.n, y.n)) { up[root(i)] = root(j); x.more = y.more = true; } }));
  const pairs = [], lost = []; for (const g of new Set(list.map((_, i) => root(i)))) {
    const legs = list.filter((_, i) => root(i) === g), who = new Set(), sum = { p: 0, n: 0 }; let ok = true;
    for (const x of legs) {
      const both = comps(x.p).filter(i => comps(x.n).includes(i)), onward = n => legs.flatMap(y => [y.p, y.n]).filter(m => m !== n && bridge(n, m)), pads = (i, n) => i === -1 ? s.onNet[n].filter(p => through(p.c) && s.at[p.c].some(q => q.net !== n && onward(n).includes(q.net))) : s.at[i].filter(p => p.net === n), ends = both.length > 1 ? both : [...both, ...(x.more && both.length ? [-1] : [])]; let best = null;
      for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) { const P = track(x.p, pads(ends[i], x.p), pads(ends[j], x.p)), N = track(x.n, pads(ends[i], x.n), pads(ends[j], x.n)); if (P !== null && N !== null && (!best || P + N > best.p + best.n)) best = { p: P, n: N }; }
      for (const i of both) if (!through(i)) who.add(i); if (!best) { if (ends.length > 1) ok = false; else if (legs.length === 1) ok = null; continue; } sum.p += best.p; sum.n += best.n;
    }
    const name = legs.map(x => [x.p, x.n]).sort((x, y) => /^Net-/.test(b.nets[x[0]]) - /^Net-/.test(b.nets[y[0]]))[0].map(n => signalName(b.nets[n])), o = { kind: legs[0].kind, name, nets: legs.flatMap(x => [x.p, x.n]), parts: [...who] }; if (ok === null) continue; if (!ok || !sum.p) { lost.push(o); continue; }
    const slow = o.kind === "USB" && o.parts.some(i => SLOW_USB.test(text(i))), limit = slow ? SLOW_MM : PAIR_MM, most = segs[legs[0].p][0]; pairs.push({ ...o, p: sum.p, n: sum.n, skew: Math.abs(sum.p - sum.n), limit, slow, far: Math.abs(sum.p - sum.n) > limit, part: o.parts.sort((i, j) => s.at[j].length - s.at[i].length)[0], l: most ? most[0] : 0 });
  }

  /* ---------- a capacitor near each chip supply ---------- */
  const caps = [], size = p => Math.min(p.w, p.h) / 2, supply = new Map();
  for (const l of s.loads) if (l.kind === "chip" && !b.parts[l.i].dnp && !/^[XY]$/.test(pre(l.i)) && !l.pins.every(p => /BAT|BACKUP/.test(s.nm(p)))) { const k = l.i + "|" + l.net; supply.set(k, { i: l.i, net: l.net, pins: [...((supply.get(k) || {}).pins || []), ...l.pins] }); }
  for (const { i, net, pins } of supply.values()) {
    let best = null; for (const q of s.onNet[net]) if (pre(q.c) === "C" && !b.parts[q.c].dnp && s.at[q.c].some(p => s.gnd[p.net] || p.net !== net && s.at[i].some(x => x.net === p.net && /GND|VSS|COM/.test(s.nm(x))))) for (const p of pins) { const d = Math.max(0, Math.hypot(p.x - q.x, p.y - q.y) - size(p) - size(q)); if (!best || d < best.mm) best = { mm: d, cap: q.c }; }
    if (!best || best.mm > NEAR_CAP) caps.push({ part: i, net, ...(best || { mm: null }) });
  }
  caps.sort((p, q) => (q.mm ?? 1e9) - (p.mm ?? 1e9));

  /* ---------- I²C pull-ups ---------- */
  const pulls = [], seen = new Set(), i2c = n => { const w = signalName(b.nets[n]), hit = /SDA/.test(w) ? "SDA" : /SCL(?!K)/.test(w) ? "SCL" : null; if (hit) return hit; const f = s.onNet[n].filter(p => p.f).map(p => s.nm(p)); return ["SDA", "SCL"].find(k => f.filter(x => (k === "SDA" ? /SDA/ : /SCL(?!K)/).test(x)).length > 1) || null; };
  const link = i => /^(JP|SJ|NT)$/.test(pre(i)) || pre(i) === "R" && !b.parts[i].dnp && s.at[i].length === 2 && (ohms(b.parts[i].val) ?? 1e9) < 1000;
  b.nets.forEach((_, n) => {
    if (!live(n) || seen.has(n) || s.isRail[n] || !i2c(n)) return; const line = [n]; for (let k = 0; k < line.length; k++) { seen.add(line[k]); for (const i of comps(line[k])) if (link(i)) for (const p of s.at[i]) if (live(p.net) && !s.isRail[p.net] && !line.includes(p.net)) line.push(p.net); }
    const on = [...new Set(line.flatMap(comps))].filter(i => !b.parts[i].dnp), chips = on.filter(i => s.at[i].length > 2 && !/^(R|RN|RA|RP|C|D|Q|JP|SJ|TP|L|FB)$/.test(pre(i)) && !guard(i)), plug = on.filter(i => s.conns.some(c => c.i === i)); if (chips.length < 2) return;
    let g = 0, volts = null, any = false; for (const i of on) if (/^R[NAP]?$/.test(pre(i))) for (const p of s.at[i].filter(p => line.includes(p.net))) { const two = s.at[i].length === 2, far = two ? s.at[i].find(q => q !== p) : s.at[i].find(q => s.isRail[q.net]); if (!far || !live(far.net) || !s.isRail[far.net]) continue; any = true; const r = ohms(b.parts[i].val); if (r >= 100) g += 1 / r; volts = volts ?? voltsInName(b.nets[far.net]); }
    const what = { name: signalName(b.nets[line.find(n => !/^Net-/.test(b.nets[n])) ?? n]), net: n, kind: i2c(n), parts: chips, plug: plug.length > 0, part: chips.filter(i => !plug.includes(i)).sort((i, j) => s.at[j].length - s.at[i].length)[0] ?? chips[0] };
    if (!any) pulls.push(what); else if (g && volts && 1 / g < (volts - 0.4) / 0.003 * 0.98) pulls.push({ ...what, ohms: 1 / g, least: (volts - 0.4) / 0.003, volts });
  });

  return { pairs, lost, caps, pulls, gaps: gaps() };

  /* ---------- fast signals over gaps in the plane ---------- */
  function gaps() {
    const xs = b.outline.flatMap(l => l.filter((_, i) => i % 2 === 0)), ys = b.outline.flatMap(l => l.filter((_, i) => i % 2)), lo = v => v.reduce((a, x) => Math.min(a, x), Infinity), hi = v => v.reduce((a, x) => Math.max(a, x), -Infinity), x0 = lo(xs), y0 = lo(ys), W = hi(xs) - x0, H = hi(ys) - y0, h = Math.max(0.2, Math.max(W, H) / 1500), nx = Math.ceil(W / h) + 1, ny = Math.ceil(H / h) + 1, nl = b.layers.length;
    const plane = n => s.gnd[n] || s.isRail[n], grid = b.layers.map(() => null), cells = b.layers.map(() => 0), cell = (x, y) => { const i = Math.floor((x - x0) / h), j = Math.floor((y - y0) / h); return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i; };
    for (const [l, n, p] of b.polys) {                       // filled copper, cell by cell
      if (!plane(n)) continue; const g = grid[l] = grid[l] || new Uint32Array(nx * ny); let a = Infinity, z = -Infinity; for (let i = 1; i < p.length; i += 2) { a = Math.min(a, p[i]); z = Math.max(z, p[i]); } const J = Math.max(0, Math.floor((a - y0) / h)), K = Math.min(ny - 1, Math.floor((z - y0) / h)), cut = Array.from({ length: Math.max(0, K - J + 1) }, () => []);
      for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) { const [ax, ay, bx, by] = p[i + 1] < p[k + 1] ? [p[i], p[i + 1], p[k], p[k + 1]] : [p[k], p[k + 1], p[i], p[i + 1]]; if (ay === by) continue; for (let j = Math.max(J, Math.ceil((ay - y0) / h - 0.5)); j <= K; j++) { const y = y0 + (j + 0.5) * h; if (y >= by) break; if (y >= ay) cut[j - J].push(ax + (bx - ax) * (y - ay) / (by - ay)); } }
      cut.forEach((c, r) => { c.sort((p, q) => p - q); for (let i = 1; i < c.length; i += 2) for (let k = Math.max(0, Math.ceil((c[i - 1] - x0) / h - 0.5)), e = Math.min(nx - 1, Math.floor((c[i] - x0) / h - 0.5)); k <= e; k++) { const o = (r + J) * nx + k; if (!g[o]) cells[l]++; g[o] = n; } });
    }
    const area = Math.max(1, Math.abs(b.outline.map(l => { let a = 0; for (let i = 0, k = l.length - 2; i < l.length; k = i, i += 2) a += l[k] * l[i + 1] - l[i] * l[k + 1]; return Math.abs(a / 2); }).reduce((m, a) => Math.max(m, a), 0)) / h / h), isPlane = cells.map(c => c > 0.4 * area), out = [];
    const beside = l => [l - 1, l + 1].filter(k => k >= 0 && k < nl && isPlane[k]).sort((p, q) => b.gap[Math.min(p, l)] - b.gap[Math.min(q, l)]);
    const below = (l, x, y) => { const c = cell(x, y); if (c < 0) return null; const k = beside(l); for (const m of k) if (s.gnd[grid[m][c]]) return { l: m, c, n: grid[m][c], x, y }; for (const m of k) if (grid[m][c]) return { l: m, c, n: grid[m][c], x, y }; return null; };
    const holes = new Map(); const hole = (n, x, y, p, q) => { const c = cell(x, y); if (c < 0) return; if (!holes.has(n)) holes.set(n, new Map()); holes.get(n).set(c, [p, q]); }; for (const v of b.vias) if (plane(v[6])) hole(v[6], v[0], v[1], v[4], v[5]); for (const p of b.pads) if (p.drill && !p.bare && plane(p.net)) hole(p.net, p.x, p.y, 0, nl - 1);
    /* How far the return current goes from p to q in the copper of their net, through its vias too. Null: more than FAR mm. */
    const around = (p, q) => {
      const N = nx * ny, near = holes.get(p.n), dist = new Map(), buckets = [], most = Math.ceil((Math.hypot(p.x - q.x, p.y - q.y) + FAR) / h * 5), goal = q.l * N + q.c, via = Math.ceil(5 / h), put = (o, d) => { if (d > most || d >= (dist.get(o) ?? Infinity)) return; dist.set(o, d); (buckets[d] = buckets[d] || []).push(o); }; put(p.l * N + p.c, 0);
      for (let d = 0; d < buckets.length; d++) for (const o of buckets[d] || []) { if (dist.get(o) !== d) continue; if (o === goal) return d / 5 * h; const l = Math.floor(o / N), c = o % N, i = c % nx; for (const [u, v, w] of [[-1, 0, 5], [1, 0, 5], [0, -1, 5], [0, 1, 5], [-1, -1, 7], [1, -1, 7], [-1, 1, 7], [1, 1, 7]]) { const t = c + u + v * nx; if (i + u >= 0 && i + u < nx && t >= 0 && t < N && grid[l][t] === p.n) put(l * N + t, d + w); }
        if (near) for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const t = near.get(c + u + v * nx); if (t && l >= t[0] && l <= t[1]) for (let m = t[0]; m <= t[1]; m++) if (m !== l && grid[m]) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const e = c + u + x + (v + y) * nx; if (e >= 0 && e < N && grid[m][e] === p.n) put(m * N + e, d + via); } } }
      return null;
    };
    const kindOf = new Map(list.flatMap(x => [[x.p, x.kind], [x.n, x.kind]])); b.nets.forEach((n, k) => { if (live(k) && !s.isRail[k] && !kindOf.has(k) && FAST.test(signalName(n))) kindOf.set(k, "fast"); });
    if (!isPlane.some(Boolean)) return [];
    for (const [n, kind] of kindOf) {
      const pts = [], joint = new Map(), add = (l, x, y, end) => { const k = l + "|" + x.toFixed(2) + "|" + y.toFixed(2); if (end && joint.has(k)) return joint.get(k); pts.push({ l, x, y, on: below(l, x, y), next: [] }); if (end) joint.set(k, pts.length - 1); return pts.length - 1; }, tie = (p, q) => { pts[p].next.push(q); pts[q].next.push(p); };
      for (const [l, ax, ay, bx, by] of segs[n]) { if (!beside(l).length) continue; const m = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / h)); let was = add(l, ax, ay, true); for (let i = 1; i <= m; i++) { const now = add(l, ax + (bx - ax) * i / m, ay + (by - ay) * i / m, i === m); if (now !== was) tie(was, now); was = now; } }
      const over = (p, q, x, y, l) => { if (p.n === q.n && p.l === q.l && p.c === q.c || p.n !== q.n && kind === "fast") return; const straight = Math.hypot(p.x - q.x, p.y - q.y); let extra = null; if (p.n === q.n) { const d = around(p, q); if (d !== null) { extra = Math.max(0, d - straight); if (extra < DETOUR[kind]) return; } } out.push({ net: n, kind, x, y, l, extra, wide: straight, from: p.n, to: q.n }); }, gone = new Set();
      pts.forEach((p, i) => {
        if (p.on) { for (const j of p.next) if (j > i && pts[j].on && pts[j].on.n !== p.on.n) over(p.on, pts[j].on, p.x, p.y, p.l); return; }
        if (gone.has(i)) return; const todo = [i], edge = []; let sx = 0, sy = 0, c = 0; gone.add(i); while (todo.length) { const k = todo.pop(); sx += pts[k].x; sy += pts[k].y; c++; for (const j of pts[k].next) if (pts[j].on) edge.push(pts[j].on); else if (!gone.has(j)) { gone.add(j); todo.push(j); } }
        if (edge.length < 2) return; let pair = null, d = -1; for (const u of edge) for (const v of edge) { const k = Math.hypot(u.x - v.x, u.y - v.y) + (u.n !== v.n ? 1e3 : 0); if (k > d) { d = k; pair = [u, v]; } } over(...pair, sx / c, sy / c, p.l);
      });
    }
    const spots = []; out.sort((p, q) => (q.extra ?? 1e9) - (p.extra ?? 1e9)); for (const g of out) { const k = spots.find(t => t.l === g.l && Math.hypot(t.x - g.x, t.y - g.y) < 3); if (k) { if (!k.nets.includes(g.net)) k.nets.push(g.net); } else spots.push({ ...g, nets: [g.net] }); }
    const rank = { USB: 0, Ethernet: 0, fast: 1 }; return spots.sort((p, q) => rank[p.kind] - rank[q.kind]);
  }
}
if (typeof module !== "undefined") module.exports = { signals, signalName, leg, FAR };
