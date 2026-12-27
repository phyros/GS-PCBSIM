"use strict";
/* Checks of the engine against answers known without it. Run: node test/check.js */
const E = require("../engine.js");
let bad = 0; const near = (what, got, want, tol) => { const ok = Math.abs(got - want) <= tol * Math.abs(want); if (!ok) bad++; console.log((ok ? "ok    " : "WRONG ") + what + ": " + got.toPrecision(4) + ", expected " + want.toPrecision(4) + " within " + tol * 100 + " %"); };
const S = { copper: [0.035, 0.035], gap: [1.53] };
const board = o => ({ name: "t", layers: ["F.Cu", "B.Cu"], outline: [[0, 0, 100, 0, 100, 40, 0, 40]], nets: ["", "N"], segs: [], vias: [], polys: [], pads: [], parts: [{ ref: "A", x: 0, y: 0, a: 0, box: [-1, -1, 1, 1] }, { ref: "B", x: 0, y: 0, a: 0, box: [-1, -1, 1, 1] }], ...o });
const pad = (c, x, y, w = 1, h = 1) => ({ c, n: "1", net: 1, x, y, w, h, a: 0, s: "rect", on: [0] });
const rho = E.rhoCu(20);

// 1. a straight strip of pour, 20 x 2 mm between pads: R = rho L / (w t)
let r = E.solveNet(board({ polys: [[0, 1, [10, 10, 32, 10, 32, 12, 10, 12]]], pads: [pad(0, 10.5, 11, 1, 2), pad(1, 31.5, 11, 1, 2)] }), "N", { "A.1": 1, "B.1": -1 }, S, 0.018, 20);
near("drop along a strip, V", r.drops.find(d => d.pin === "B.1").drop, rho * 0.020 / (2e-3 * 35e-6), 0.02);
// 2. a 0.3 mm track at 45 degrees, 28.28 mm long
r = E.solveNet(board({ segs: [[0, 10, 10, 30, 30, 0.3, 1]], pads: [pad(0, 10, 10, 0.3, 0.3), pad(1, 30, 30, 0.3, 0.3)] }), "N", { "A.1": 1, "B.1": -1 }, S, 0.018, 20);
near("drop along a 45 degree track, V", r.drops.find(d => d.pin === "B.1").drop, rho * 0.02828 / (0.3e-3 * 35e-6), 0.12);
// 3. a 1 mm neck in a 10 mm pour is found, with its width and current
r = E.solveNet(board({ polys: [[0, 1, [10, 10, 30, 10, 30, 14.5, 33, 14.5, 33, 10, 53, 10, 53, 20, 33, 20, 33, 15.5, 30, 15.5, 30, 20, 10, 20]]], pads: [pad(0, 11, 15, 1, 9), pad(1, 52, 15, 1, 9)] }), "N", { "A.1": 2, "B.1": -2 }, S, 0.018, 20);
const w = E.weakSpots(board({}), r, S, 0.018).sort((a, b) => b.use - a.use)[0];
near("neck x position, mm", w.x, 31.5, 0.06); near("neck width, mm", w.width, 1, 0.1); near("neck current, A", w.amps, 2, 0.05);
// 4. two parallel vias share a current; the barrel sets the drop between layers
r = E.solveNet(board({ polys: [[0, 1, [10, 10, 20, 10, 20, 20, 10, 20]], [1, 1, [10, 10, 20, 10, 20, 20, 10, 20]]], vias: [[15, 13, 0.6, 0.3, 0, 1, 1], [15, 17, 0.6, 0.3, 0, 1, 1]], pads: [pad(0, 10.5, 15, 1, 10), { ...pad(1, 19.5, 15, 1, 10), on: [1] }] }), "N", { "A.1": 1, "B.1": -1 }, S, 0.018, 20);
near("current per via, A", r.vias[0].amps, 0.5, 0.01);
// 5. heat along a bare-edged copper strip (a cooling fin): T = q cosh(m(L-x)) / (k t w m sinh(mL))
{
  const b = board({ outline: [[0, 0, 100, 0, 100, 10, 0, 10]], polys: [[0, 1, [0, 0, 100, 0, 100, 10, 0, 10]], [1, 1, [0, 0, 100, 0, 100, 10, 0, 10]]], pads: [pad(0, 0.25, 5, 0.5, 10)] }), g = E.rasterise(b, 0.5), n = E.buildNetwork(b, g, S, 0.018);
  const o = E.solve(b, g, n, { ambient: 25, film: [10, 10], emissivity: 0, sources: [{ ref: "A", watts: 0.2, theta: 1 }] });
  const kt = 385 * 70e-6 + 0.8 * 1.53e-3, m = Math.sqrt(20 / kt), L = 0.1, want = x => 25 + 0.2 * Math.cosh(m * (L - x)) / (kt * 0.01 * m * Math.sinh(m * L));
  for (const x of [20, 50, 95]) near(`strip temperature at ${x} mm, rise °C`, (o.T[10 * g.nx + 2 * x] + o.T[n.N + 10 * g.nx + 2 * x]) / 2 - 25, want((x + 0.25) / 1000) - 25, 0.03);
  near("heat out equals heat in, W", o.lost, 0.2, 0.001);
}
// 6. the TLV1117LV on the standard test board of its datasheet (JEDEC high-K, 114.3 x 76.2 mm; layer spacing and trace fan-out are my reading of the standard): datasheet says 62.9 °C/W
{
  const segs = [], cx = 57, cy = 38, pads = []; [-2.3, 0, 2.3].forEach((d, i) => { pads.push({ ...pad(0, cx - 3.15, cy + d, 2, 1), n: String(i + 1) }); segs.push([0, cx - 3.15, cy + d, cx - 28, cy + d * 4, 0.25, 1]); }); pads.push({ ...pad(0, cx + 3.15, cy, 2, 3.3), n: "2" }); segs.push([0, cx + 3.15, cy, cx + 28, cy, 0.25, 1]);
  const pl = [20, 1, 94, 1, 94, 75, 20, 75], b = board({ layers: ["F.Cu", "In1.Cu", "In2.Cu", "B.Cu"], outline: [[0, 0, 114.3, 0, 114.3, 76.2, 0, 76.2]], segs, pads, polys: [[1, 1, pl], [2, 1, pl]] });
  const g = E.rasterise(b, 0.5), n = E.buildNetwork(b, g, { copper: [0.07, 0.035, 0.035, 0.07], gap: [0.25, 0.9, 0.25] }, 0.025);
  b.parts[0] = { ref: "A", x: cx, y: cy, a: 0, box: [-1.85, -3.35, 1.85, 3.35] };
  const o = E.solve(b, g, n, { ambient: 25, air: 1, emissivity: 0.9, sources: [{ ref: "A", watts: 1, theta: 11.9, pads: ["2"] }] });
  near("regulator on a JEDEC-style test board, °C/W", o.chips.A - 25, 62.9, 0.1);
}
console.log(bad ? bad + " checks failed" : "all checks passed"); process.exit(bad ? 1 : 0);
