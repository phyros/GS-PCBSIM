"use strict";
/* The 3D models: reading VRML, joining converted bodies, what a board says about its models, and where a model is looked for. */
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm"), root = path.join(__dirname, "..");
const { readWrl, joinBodies } = require("../model-worker.js"), { readBoard } = require("../engine.js");

const wrl = `#VRML V2.0 utf8
Shape { appearance Appearance { material DEF RED Material { diffuseColor 1 0 0 } } geometry IndexedFaceSet { coord Coordinate { point [ 0 0 0, 1 0 0, 1 1 0, 0 1 0 ] } coordIndex [ 0,1,2,3,-1 ] } }
Transform { translation 0 0 2 children [ Shape { appearance Appearance { material USE RED } geometry IndexedFaceSet { coord Coordinate { point [ 0 0 0, 1 0 0, 1 1 0 ] } coordIndex [ 0 1 2 -1 ] } } ] }`;
const w = readWrl(wrl); assert.equal(w.idx.length, 9); assert.deepEqual([...w.col.slice(0, 3)], [255, 0, 0]); assert.deepEqual([...w.col.slice(-3)], [255, 0, 0]);
[0, 0, 0, 2.54, 2.54, 5.08].forEach((v, i) => assert(Math.abs(w.box[i] - v) < 1e-9)); assert.deepEqual([...w.nor.slice(0, 3)], [0, 0, 1]); assert.throws(() => readWrl("#VRML V2.0 utf8\n"));
const j = joinBodies([0, 1].map(k => ({ color: [0, 1, 0], attributes: { position: { array: [k, 0, 0, k + 1, 0, 0, k, 1, 0] }, normal: { array: [0, 0, 1, 0, 0, 1, 0, 0, 1] } }, index: { array: [0, 1, 2] }, brep_faces: k ? [{ first: 0, last: 0, color: [0, 0, 1] }] : [] })));
assert.deepEqual([...j.idx], [0, 1, 2, 3, 4, 5]); assert.deepEqual([...j.col.slice(0, 3)], [0, 255, 0]); assert.deepEqual([...j.col.slice(9, 12)], [0, 0, 255]);

const LIB = "${KICAD9_3DMODEL_DIR}/Resistor_SMD.3dshapes/R_0603_1608Metric", DSUB = "${KICAD8_3DMODEL_DIR}/Connector_Dsub.3dshapes/DSUB-9_Female_X.wrl", OWN = "${KIPRJMOD}/3d/own part.step";
const part = (ref, model, x) => `(footprint "a:b" (layer "F.Cu") (at ${x} 5) (property "Reference" "${ref}") (property "Value" "v") (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net 1 "A")) (model "${model}" (offset (xyz 1 2 3)) (scale (xyz 1 1 1)) (rotate (xyz -90 0 180))))`;
const board = readBoard(`(kicad_pcb (version 20240108) (general (thickness 1.6)) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user)) (net 0 "") (net 1 "A") (gr_rect (start 0 0) (end 40 10) (layer "Edge.Cuts") (width 0.1)) ${part("R1", LIB + ".wrl", 5)} ${part("J1", DSUB, 15)} ${part("U1", OWN, 25)})`);
assert.deepEqual(board.parts[0].models, [{ path: LIB + ".wrl", at: [1, 2, 3], scale: [1, 1, 1], turn: [-90, 0, 180] }]); assert(board.hasModels);

/* models.js in a pretend browser: no database, a worker that only says which file it was given, and the addresses in `there`. */
async function look({ there = [], online = "yes", kicad, claude, files, choose }) {
  const asked = [], found = {}; class Worker { postMessage(d) { setTimeout(() => this.onmessage({ data: { id: d.id, mesh: d.name } })); } }
  const self = { kicadModels: kicad, claude: claude && { use: true } }, box = vm.createContext({ self, Worker, setTimeout, console, localStorage: { getItem: () => online, setItem() {} }, indexedDB: { open() { throw 0; } }, fetch: async u => { asked.push(decodeURIComponent(u)); const ok = there.some(t => decodeURIComponent(u).includes(t)); return { ok, status: ok ? 200 : 404, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(8) }; } });
  vm.runInContext(fs.readFileSync(path.join(root, "models.js"), "utf8") + ";this.M = Models", box); if (files) await box.M.keep("p", board, files, "proj/x.kicad_pcb"); if (choose) assert.equal(box.M.choose(choose), choose.length);
  const state = await new Promise(ok => { const l = box.M.load(board, "p", (ref, mesh) => { found[ref] = mesh; }, s => { if (!s.busy) ok(s); }); void l; }); return { asked, found, state };
}
(async () => {
  let r = await look({ there: ["gitlab.com"] }); assert.equal(r.found[LIB + ".wrl"], "Resistor_SMD.3dshapes/R_0603_1608Metric.step"); assert.equal(r.found[DSUB], "Connector_Dsub.3dshapes/DSUB-9_Socket_X.step"); assert.deepEqual([...r.state.missing], [OWN]); assert(!r.asked.some(u => /own part|KIPRJMOD/.test(u)), "only library names leave the computer");
  r = await look({ there: ["gitlab.com"], online: "no" }); assert.equal(r.asked.length, 0); assert.equal(r.state.missing.length, 3);
  r = await look({ there: ["gitlab.com"], claude: true }); assert.equal(r.asked.length, 0);
  r = await look({ there: ["models1.example/Resistor_SMD", "gitlab.com"], kicad: { KICAD10_3DMODEL_DIR: "https://models1.example" } }); assert.equal(r.state.got.kicad, 1); assert.equal(r.state.got.online, 1); assert(!r.asked.some(u => /gitlab.*R_0603/.test(u)), "KiCad on the computer comes before the internet");
  r = await look({ online: "no", files: [{ path: "proj/3d/own part.step", bytes: async () => new ArrayBuffer(8) }] }); assert.equal(r.found[OWN], "own part.step");
  r = await look({ online: "no", choose: [{ webkitRelativePath: "3dmodels/Resistor_SMD.3dshapes/R_0603_1608Metric.step", size: 8, arrayBuffer: async () => new ArrayBuffer(8) }] }); assert.equal(r.state.got.kicad, 1);
  console.log("3D models: all checks passed");
})().catch(e => { console.error(e); process.exit(1); });
