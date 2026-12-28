"use strict";
/* Names and values are read correctly. If the optional example board is present, its automatic loads are compared with those worked out by hand. */
const fs = require("fs"), path = require("path"), at = f => path.join(__dirname, "..", f), A = require("../autoload.js"), { copperGap, checkSheets } = require("../engine.js");
let bad = 0; const is = (what, got, want, tol) => { const ok = Math.abs(got - want) <= tol; if (!ok) bad++; console.log(ok ? "ok   " : "FAIL ", what, +got.toFixed(4), "expected", +want.toFixed(4), "within", +tol.toFixed(4)); };
if (fs.existsSync(at("board.json")) && fs.existsSync(at("example.js"))) {
  const b = JSON.parse(fs.readFileSync(at("board.json"), "utf8")), { gspLoads } = new Function(fs.readFileSync(at("example.js"), "utf8") + ";return { gspLoads }")();
  const s = A.survey(b), g = A.guessSupply(b, s)[0], r = A.build(b, s, { supplies: [g] }), h = gspLoads({ vin: 24, wifi: "tx", card: true, outputs: true, ssr: 0, k5: 0 }), total = l => l.reduce((a, x) => a + x.watts, 0), w = (l, ref) => (l.find(x => x.ref === ref) || { watts: 0 }).watts;
  is("supply is J1.1 at 24 V", +(g.pin === "J1.1" && g.volts === 24), 1, 0); is("total heat, W", total(r.sources), total(h.sources), 0.1 * total(h.sources));
  for (const ref of ["U2", "U3", "U20", "U21", "U25", "K5"]) is(ref + ", W", w(r.sources, ref), w(h.sources, ref), 0.15 * w(h.sources, ref));
  for (const [n, m] of Object.entries(r.nets)) { const t = Object.values(m).reduce((a, x) => a + x, 0); if (Math.abs(t) > 1e-9) is(n + " balances", t, 0, 1e-9); }
}
for (const [n, v] of [["+3V3", 3.3], ["/x/+5V", 5], ["SYS_1V8", 1.8], ["VBUS", 5], ["+12V", 12], ["/xilinx/+3,3V_OUT", 3.3], ["+3.3V", 3.3], ["3.3_A.ON", 3.3]]) is("voltage in " + n, A.voltsInName(n) ?? -1, v, 0);
for (const [t, v] of [["4k7", 4700], ["0R1", 0.1], ["470", 470], ["1.5k", 1500], ["10 kΩ", 1e4]]) is("resistor " + t, A.ohms(t), v, 1e-6 * v);
const strip = (x, net) => [0, x, 0, x, 20, 1, net], two = o => ({ layers: ["F.Cu", "B.Cu"], outline: o, polys: [], pads: [], vias: [], segs: [strip(5, 1), strip(10, 2)] }), edge = [0, -5, 20, -5, 20, 25, 0, 25];
is("gap between two strips, mm", copperGap(two([edge]), [1], 8).mm, 4, 0.15); is("no straight path across a slot", +(copperGap(two([edge, [7, -3, 8, -3, 8, 23, 7, 23]]), [1], 5) === null), 1, 0);
// a board whose pads carry no pin names takes them from the schematic, and a battery charger passes its input on
const pad = (c, n, net) => ({ c, n: String(n), net, x: 0, y: 0, w: 1, h: 1, on: [0] }), bare = { nets: ["", "GND", "VBUS", "VBAT", "VSYS"], parts: [["J1", "USB_C"], ["U1", "BQ24074RGT"], ["U2", "ESP32-S3"], ["J2", "BAT"]].map(([ref, val]) => ({ ref, val, fp: "" })), pads: [pad(0, 1, 2), pad(0, 2, 1), pad(1, 1, 2), pad(1, 2, 4), pad(1, 3, 3), pad(1, 4, 1), pad(2, 1, 4), pad(2, 2, 1), pad(3, 1, 3), pad(3, 2, 1)] };
const lib = (n, pins) => `(symbol "x:${n}" (symbol "${n}_1_1" ${pins.map(([k, name, t]) => `(pin ${t} line (name "${name}") (number "${k}"))`).join(" ")}))`, placed = (n, ref) => `(symbol (lib_id "x:${n}") (property "Reference" "${ref}"))`;
checkSheets(bare, [{ path: "a", text: `(kicad_sch (lib_symbols ${lib("CH", [[1, "IN", "power_in"], [2, "OUT", "power_out"], [3, "BAT", "power_out"], [4, "VSS", "power_in"]])} ${lib("MCU", [[1, "3V3", "power_in"], [2, "GND", "power_in"]])}) ${placed("CH", "U1")} ${placed("MCU", "U2")})` }]);
const bs = A.survey(bare), run = net => A.build(bare, bs, { supplies: [{ pin: net === "VBUS" ? "J1.1" : "J2.1", net, volts: net === "VBUS" ? 5 : 3.7 }] }).totals.reduce((a, t) => a + t.amps, 0);
is("load behind a charger, A", run("VBUS"), 0.34, 1e-6); is("the same load from the battery, A", run("VBAT"), 0.34, 1e-6);
console.log(bad ? bad + " failed" : "all checks passed"); process.exit(bad ? 1 : 0);
