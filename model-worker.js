"use strict";
/* Turns a STEP or VRML model into triangles, away from the page. In: {id, name, data: ArrayBuffer, zstd}. Out: {id, mesh} or {id, error}.
   A mesh is {pos, nor, col, idx, box}: mm, unit normals, colours as bytes, three corners a triangle, and the space it fills. */

/* VRML 2, as KiCad and most model makers write it: shapes with a colour, perhaps moved by Transform nodes. One unit is 0.1 inch. */
function readWrl(text) {
  const T = text.replace(/#[^\n]*/g, " ").match(/"(?:[^"\\]|\\.)*"|[[\]{}]|[^\s,[\]{}"]+/g) || [], known = new Map(); let i = 0; const isNum = t => t !== undefined && /^[-+.\d]/.test(t);
  const value = () => {
    if (T[i] === "[") { i++; const l = []; while (i < T.length && T[i] !== "]") { if (isNum(T[i])) l.push(+T[i++]); else if (T[i][0] === '"') { i++; } else l.push(node()); } i++; return l; }
    if (T[i] === "DEF" || T[i] === "USE" || T[i + 1] === "{") return node(); if (T[i] === "NULL" || T[i] === "TRUE" || T[i] === "FALSE" || T[i]?.[0] === '"') return T[i++]; const l = []; while (isNum(T[i])) l.push(+T[i++]); if (!l.length) i++; return l;
  };
  const node = () => { if (T[i] === "USE") { i += 2; return known.get(T[i - 1]) || {}; } let name = null; if (T[i] === "DEF") { name = T[i + 1]; i += 2; } const n = { is: T[i++] }; if (T[i] !== "{") throw new Error("not understood: " + n.is); i++; while (i < T.length && T[i] !== "}") { const k = T[i++]; n[k] = value(); } i++; if (name) known.set(name, n); return n; };
  const all = []; while (i < T.length) { if (T[i] === "DEF" || T[i] === "USE" || T[i + 1] === "{") all.push(node()); else i++; }
  const pos = [], nor = [], col = [], idx = [], turn = (v, r) => { if (!r || !r[3]) return v; const [x, y, z, a] = r, l = Math.hypot(x, y, z) || 1, k = [x / l, y / l, z / l], c = Math.cos(a), s = Math.sin(a), d = (k[0] * v[0] + k[1] * v[1] + k[2] * v[2]) * (1 - c); return [v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * d, v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * d, v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * d]; };
  const walk = (n, move) => {
    if (!n || !n.is) return; if (n.is === "Transform") { const s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0], c = n.center || [0, 0, 0], m = v => move(turn([0, 1, 2].map(k => (v[k] - c[k]) * s[k]), n.rotation).map((x, k) => x + c[k] + t[k])); for (const k of [n.children].flat()) walk(k, m); return; } if (n.is !== "Shape") { for (const k of [n.children].flat()) walk(k, move); return; }
    const g = n.geometry, p = g && g.coord && g.coord.point; if (!p || !g.coordIndex) return; const paint = ((n.appearance || {}).material || {}).diffuseColor || [0.7, 0.7, 0.7], face = [], V = k => move([p[k * 3], p[k * 3 + 1], p[k * 3 + 2]]).map(v => v * 2.54);
    const flush = () => { for (let k = 1; k + 1 < face.length; k++) { const q = [V(face[0]), V(face[k]), V(face[k + 1])], a = q[1].map((v, j) => v - q[0][j]), b = q[2].map((v, j) => v - q[0][j]), m = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...m); if (!(l > 0)) continue; for (const v of q) { idx.push(pos.length / 3); pos.push(...v); nor.push(m[0] / l, m[1] / l, m[2] / l); col.push(...paint.slice(0, 3).map(c => Math.round(Math.max(0, Math.min(1, c)) * 255))); } } face.length = 0; };
    for (const k of g.coordIndex) if (k < 0) flush(); else face.push(k); flush();
  };
  for (const n of all) walk(n, v => v); return finish(pos, nor, col, idx);
}
/* What occt-import-js returns: one or more bodies, whose faces can have colours of their own. */
function joinBodies(meshes) {
  const pos = [], nor = [], col = [], idx = []; for (const m of meshes) {
    const p = m.attributes.position.array, q = m.attributes.normal ? m.attributes.normal.array : [], t = m.index.array, first = pos.length / 3, own = m.color || [0.7, 0.7, 0.7], bytes = c => c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255)); for (const v of p) pos.push(v); for (let i = 0; i < p.length; i++) nor.push(q.length ? q[i] : i % 3 === 2 ? 1 : 0);
    const c = bytes(own); for (let i = 0; i < p.length / 3; i++) col.push(...c); for (const f of m.brep_faces || []) if (f.color) { const c = bytes(f.color); for (let i = f.first * 3; i <= f.last * 3 + 2; i++) for (let k = 0; k < 3; k++) col[(first + t[i]) * 3 + k] = c[k]; } for (const v of t) idx.push(first + v);
  } return finish(pos, nor, col, idx);
}
function finish(pos, nor, col, idx) {
  if (!idx.length) throw new Error("no shapes in it"); const box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < pos.length; i++) { const k = i % 3; if (pos[i] < box[k]) box[k] = pos[i]; if (pos[i] > box[k + 3]) box[k + 3] = pos[i]; }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), col: Uint8Array.from(col), idx: Uint32Array.from(idx), box };
}
let occt = null;
async function reader() {                                   // the converter is large, so it is loaded with the first STEP file
  importScripts("vendor/occt-import-js.js"); const r = await fetch("vendor/occt-import-js.wasm.bin"); if (!r.ok) throw new Error("the converter is missing"); let wasm = await r.arrayBuffer(); if (new Uint8Array(wasm)[0] === 0x1f) wasm = await new Response(new Blob([wasm]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); return occtimportjs({ wasmBinary: wasm });
}
async function convert({ name, data, zstd }) {
  let bytes = new Uint8Array(data); if (zstd) { if (typeof fzstd === "undefined") importScripts("vendor/fzstd.js"); bytes = fzstd.decompress(bytes); }
  if (/\.wrl$/i.test(name)) return readWrl(new TextDecoder().decode(bytes)); if (!/ISO-10303-21/.test(new TextDecoder("latin1").decode(bytes.subarray(0, 400)))) throw new Error("not a STEP file");
  const o = await (occt ||= reader().catch(e => { occt = null; throw e; })), r = o.ReadStepFile(bytes, { linearUnit: "millimeter", linearDeflectionType: "bounding_box_ratio", linearDeflection: 0.002, angularDeflection: 0.6 }); if (!r.success) throw new Error("the converter could not read it"); return joinBodies(r.meshes);
}
if (typeof importScripts === "function") { let line = Promise.resolve(); onmessage = ({ data: d }) => { line = line.then(async () => { try { const mesh = await convert(d); postMessage({ id: d.id, mesh }, [mesh.pos, mesh.nor, mesh.col, mesh.idx].map(a => a.buffer)); } catch (e) { postMessage({ id: d.id, error: String(e && e.message || e) }); } }); }; }
if (typeof module !== "undefined") module.exports = { readWrl, joinBodies };
