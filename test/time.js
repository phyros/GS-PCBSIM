"use strict";
/* Heat over time against answers known without it, and what the operating modes change. Run: node test/time.js */
const E = require("../engine.js"), { partMass } = require("../solid.js"), { passes, above, Modes, FULL } = require("../modes.js"); let bad = 0;
const is = (what, ok, more = "") => { if (!ok) bad++; console.log((ok ? "ok    " : "WRONG ") + what + (more && ": " + more)); };
const S = { copper: [0.035, 0.035], gap: [1.53] }, full = [0, 0, 50, 0, 50, 40, 0, 40], b = { name: "t", layers: ["F.Cu", "B.Cu"], outline: [full], nets: ["", "N"], segs: [], vias: [], polys: [[0, 1, full], [1, 1, full]], pads: [{ c: 0, n: "1", net: 1, x: 25, y: 20, w: 2, h: 2, a: 0, s: "rect", on: [0] }], parts: [{ ref: "U1", val: "", fp: "SOIC-8", x: 25, y: 20, a: 0, back: 0, box: [-2, -2, 2, 2] }] };
const g = E.rasterise(b, 1), n = E.buildNetwork(b, g, S, 0.018), P = new Float64Array(n.n).fill(1 / n.n), plain = { film: [10, 10], emissivity: 0, air: 1 };

// 1. a board heated evenly by 1 W is one lump: it follows 1 - exp(-t / tau), and cools down the same way
{
  const C = 0.05 * 0.04 * (1.53e-3 * 1.9e6 + 70e-6 * 3.45e6), G = 20 * 0.05 * 0.04, tau = C / G; let worst = 0, end = 0;
  for (const f of E.warmUp(b, g, n, S, [{ sources: [], copperHeat: P, ambient: 25, seconds: 3 * tau }, { sources: [], ambient: 25, seconds: 2 * tau }], plain)) { const x = f.t <= 3 * tau + 1e-6 ? 1 - Math.exp(-f.t / tau) : (1 - Math.exp(-3)) * Math.exp(-(f.t - 3 * tau) / tau); worst = Math.max(worst, Math.abs((f.mean - 25) * G - x)); end = f.t; }
  is("warming up and cooling down of a lump, worst error under 1 % of the rise", worst < 0.01, (worst * 100).toFixed(2) + " %"); is("the steps last as long as asked", Math.abs(end - 5 * tau) < 1e-6);
}
// 2. after a long time it reaches the temperatures of the steady calculation
{
  const src = [{ ref: "U1", watts: 0.8, theta: 15 }], o = { ambient: 40, air: 1, emissivity: 0.9 }, s = E.solve(b, g, n, { ...o, sources: src }); let f; for (f of E.warmUp(b, g, n, S, [{ sources: src, ambient: 40, seconds: 7200 }], { ...o, mass: partMass(b) })); let far = 0; for (let i = 0; i < n.n; i++) far = Math.max(far, Math.abs(f.T[i] - s.T[i]));
  is("ends at the steady temperatures, within 0.2 °C", far < 0.2 && Math.abs(f.chips.U1 - s.chips.U1) < 0.2, far.toFixed(3) + " °C");
  // 3. smaller time steps change little
  const at = opt => { let v; for (const q of E.warmUp(b, g, n, S, [{ sources: src, ambient: 40, seconds: 200 }], { ...o, mass: partMass(b), ...opt })) v = q.chips.U1; return v; }, rough = at({}), fine = at({ dt: 0.05, growth: 1.1, least: 100 }); is("time steps are small enough, within 1 % of the rise", Math.abs(rough - fine) < 0.01 * (fine - 40), `${rough.toFixed(2)} and ${fine.toFixed(2)} °C`);
}
// 4. a part stores heat: 4 x 4 mm and about 1.6 mm high at 2 J/cm³K
{ const m = partMass(b)[0]; is("heat stored in a small chip, J/K", m > 0.02 && m < 0.1, m.toFixed(3)); }
// 5. reading a line
is("moment a limit is passed", passes([0, 10, 20], [20, 40, 60], 50) === 15); is("a limit never passed", passes([0, 10], [20, 40], 50) === null); is("time above a limit", above([0, 10, 20, 30], [0, 20, 20, 0], 10) === 20);
// 6. modes: chips scaled, lamps off, entered currents scaled with them
{
  const A = require("../autoload.js"), fs = require("fs"), pcb = (ref, val, x, pads) => `(footprint "a:${ref}" (layer "F.Cu") (at ${x} 5) (property "Reference" "${ref}") (property "Value" "${val}") ${pads.map(([k, net, f], i) => `(pad "${k}" smd rect (at ${i * 2} 0) (size 1 1) (layers "F.Cu") (net ${net} "${["", "+5V", "GND", "L"][net]}") (pinfunction "${f}") (pintype "${/VDD|GND/.test(f) ? "power_in" : "passive"}"))`).join("")})`;
  const B = E.readBoard(`(kicad_pcb (version 20240108) (general (thickness 1.6)) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user)) (net 0 "") (net 1 "+5V") (net 2 "GND") (net 3 "L") (gr_rect (start 0 0) (end 60 10) (layer "Edge.Cuts") (width 0.1)) ${pcb("J1", "Conn 5V", 5, [["1", 1, "Pin_1"], ["2", 2, "Pin_2"]])} ${pcb("U1", "XYZ", 15, [["1", 1, "VDD"], ["2", 2, "GND"]])} ${pcb("R1", "1k", 25, [["1", 1, "1"], ["2", 3, "2"]])} ${pcb("D1", "LED red", 35, [["1", 2, "K"], ["2", 3, "A"]])})`), s = A.survey(B), sup = [{ pin: "J1.1", net: "+5V", volts: 5 }], run = (level, amps = {}) => A.build(B, s, { supplies: sup, level: Modes.level(level), amps }), of = (t, r) => (t.rows.find(x => x.ref === r) || {}).amps;
  const all = run(FULL), idle = run({ chips: 10, relays: "0", lamps: "0" }), key = "U1|+5V"; is("full mode changes nothing", JSON.stringify(all.nets) === JSON.stringify(A.build(B, s, { supplies: sup }).nets)); is("idle scales the chip", Math.abs(of(idle, "U1") - 0.1 * of(all, "U1")) < 1e-12 && of(all, "U1") > 0); is("idle turns the lamp off", of(all, "R1") > 0 && of(idle, "R1") === 0); is("an entered current is scaled too", Math.abs(of(run({ chips: 50, relays: "1", lamps: "1" }, { [key]: 0.2 }), "U1") - 0.1) < 1e-12);
}
console.log(bad ? bad + " checks failed" : "all checks passed"); process.exit(bad ? 1 : 0);
