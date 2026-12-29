"use strict";
/* Finds the 3D model of each part: in the project itself, in the KiCad on this computer, or else in KiCad's own library on the internet, unless that is turned off.
   Converted models are kept in this browser, so each is fetched and converted once. */
const Models = (() => {
  const TAG = "10.0.9", ONLINE = "https://gitlab.com/api/v4/projects/kicad%2Flibraries%2Fkicad-packages3D/repository/files/", LIB = /^\$[{(](KICAD\d*_3DMODEL_DIR|KISYS3DMOD)[})]\//, isModel = p => /\.(step|stp|wrl)$/i.test(p), stem = p => p.replace(/\.[^./]+$/, ""), base = p => p.split("/").pop(), MAX = 60e6;
  const inClaude = !!(self.claude && self.claude.use), local = self.kicadModels || {};                       // kicadModels: {KICAD9_3DMODEL_DIR: "https://...", ...}, given by the Windows application
  let allowed = true; try { allowed = localStorage.getItem("models-online") !== "no"; } catch {}
  let offline = false, folder = new Map(), pack = null;

  /* ---------- kept in the browser, apart from the projects ---------- */
  const memory = new Map(); let db = null, kept = true;
  const open = () => db ||= new Promise((ok, no) => { const r = indexedDB.open("board-models", 1); r.onupgradeneeded = () => { r.result.createObjectStore("meshes"); r.result.createObjectStore("files"); }; r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => no(r.error); });
  const tx = async (store, mode, f) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(store, mode), r = f(t.objectStore(store)); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); };
  const get = async (store, k) => { if (memory.has(store + k)) return memory.get(store + k); if (kept) try { return await tx(store, "readonly", s => s.get(k)); } catch { kept = false; } };
  const put = async (store, k, v) => { if (kept) try { await tx(store, "readwrite", s => { s.put(v, k); }); return; } catch {} memory.set(store + k, v); };
  const range = id => IDBKeyRange.bound(id + "|", id + "|\uffff");

  /* ---------- converting, one worker ---------- */
  let worker = null, count = 0; const waiting = new Map();
  const convert = (name, data, zstd) => new Promise((ok, no) => {
    if (!worker) { worker = new Worker("model-worker.js"); worker.onmessage = ({ data: d }) => { const w = waiting.get(d.id); waiting.delete(d.id); d.mesh ? w.ok(d.mesh) : w.no(new Error(d.error)); }; worker.onerror = () => { for (const w of waiting.values()) w.no(new Error("stopped")); waiting.clear(); worker = null; }; }
    const id = ++count; waiting.set(id, { ok, no }); worker.postMessage({ id, name, data, zstd }, [data]);
  });

  /* ---------- where a model can be ---------- */
  const tidy = p => { const q = []; for (const x of p.replace(/\\/g, "/").split("/")) if (x === "..") q.pop(); else if (x !== "." && x !== "") q.push(x); return q.join("/"); };
  const web = p => p.split("/").map(encodeURIComponent).join("/"), today = p => /^Connector_Dsub/.test(p) ? p.replace("_Female_", "_Socket_").replace("_Male_", "_Pins_") : p,      // names that KiCad has changed since
    either = p => [...new Set([p, today(p)].flatMap(q => /\.wrl$/i.test(q) ? [q, stem(q) + ".step", stem(q) + ".stp", stem(q) + ".STEP"] : [q, stem(q) + ".step", stem(q) + ".wrl"]))];
  const inLibrary = p => LIB.test(p) ? tidy(p.replace(LIB, "")) : /^[\w-]+\.3dshapes\/[^/]+$/.test(p) ? p : null;
  async function read(url) { const r = await fetch(url); if (!r.ok) return null; const d = await r.arrayBuffer(); return d.byteLength && d.byteLength < MAX ? d : null; }
  async function download(path) {
    const url = ONLINE + encodeURIComponent(path) + "/raw?ref=" + TAG;
    for (let t = 0; t < 4; t++) { let r; try { r = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" }); } catch { offline = true; return null; } if (r.status === 429 || r.status >= 500) { await new Promise(ok => setTimeout(ok, Math.min(30, +r.headers.get("retry-after") || 2 ** t) * 1000)); continue; } return r.ok ? r.arrayBuffer() : null; } return null;
  }
  /* The bytes of a model, with the name they were found under and where. */
  async function find(ref, project, board) {
    const m = /^kicad-embed:\/\/(.+)$/.exec(ref); if (m) { const text = board.embedded && board.embedded[m[1]]; if (!text) return null; const s = atob(text), d = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) d[i] = s.charCodeAt(i); return { name: m[1], data: d.buffer, zstd: true, from: "project" }; }
    const own = await get("files", project + "|" + ref); if (own) return { name: own.name, data: own.data.slice(0), from: "project" };
    const lib = inLibrary(ref), v = /^\$[{(](\w+)[})]\/(.+)$/.exec(ref);
    if (lib) for (const q of either(lib)) { const f = folder.get(q.toLowerCase()); if (f && f.size < MAX) return { name: q, data: await f.arrayBuffer(), from: "kicad" }; }
    const roots = v && local[v[1]] ? [[local[v[1]], tidy(v[2])]] : []; if (lib) for (const k of Object.keys(local)) if (/^KI(CAD\d*_3DMODEL_DIR|SYS3DMOD)$/.test(k) && !roots.some(r => r[0] === local[k])) roots.push([local[k], lib]);
    for (const [root, p] of roots) for (const q of either(p)) { let d = null; try { d = await read(root + "/" + web(q)); } catch {} if (d) return { name: q, data: d, from: "kicad" }; }
    if (lib && allowed && !offline && !inClaude) { const p = stem(today(lib)) + ".step", d = await download(p); if (d) return { name: p, data: d, from: "online" }; }
    return null;
  }
  const library = async () => pack ||= fetch("example-models.bin").then(async r => { if (!r.ok) throw 0; const b = await r.arrayBuffer(), n = new DataView(b).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), at = 4 + n + (4 - n % 4) % 4, cut = (T, [o, l]) => new T(b.slice(at + o, at + o + l * T.BYTES_PER_ELEMENT)); return new Map(list.map(m => [m.name, { pos: cut(Float32Array, m.pos), nor: Float32Array.from(cut(Int8Array, m.nor), v => v / 127), col: cut(Uint8Array, m.col), idx: cut(Uint32Array, m.idx), box: m.box }])); }).catch(() => new Map());

  /* Gets every model of a board. `found` is called with a model's name and its mesh, `tell` when the state changes. Returns a function that stops. */
  function load(board, project, found, tell) {
    const refs = [...new Set(board.parts.flatMap(p => p.dnp ? [] : (p.models || []).map(m => m.path)))], state = { all: refs.length, done: 0, missing: [], busy: refs.length > 0, now: "", got: { project: 0, kicad: 0, online: 0, kept: 0 } }; let stop = false; offline = false; tell(state); if (!refs.length) return { stop() {}, state };
    const one = async ref => {
      const lib = inLibrary(ref), key = lib ? "lib|" + stem(lib) : project + "|" + ref;
      if (lib && project === "sample") { const m = (await library()).get(stem(lib)); if (m) { state.got.kept++; return found(ref, m, ".step"); } }
      const own = lib && await get("files", project + "|" + ref), k = own ? project + "|" + ref : key, old = await get("meshes", k); if (old) { state.got.kept++; return found(ref, old.mesh, old.ext); }
      const f = await find(ref, project, board); if (stop) return; if (!f) { state.missing.push(ref); return; } state.now = base(f.name); tell(state);
      try { const mesh = await convert(f.name, f.data, f.zstd), ext = /\.wrl$/i.test(f.name) ? ".wrl" : ".step"; put("meshes", k, { mesh, ext }); state.got[f.from]++; if (!stop) found(ref, mesh, ext); } catch (e) { console.warn(ref, e.message); state.missing.push(ref); }
    };
    const queue = refs.slice(), run = async () => { while (queue.length && !stop) { const ref = queue.shift(); try { await one(ref); } catch (e) { console.warn(ref, e); state.missing.push(ref); } state.done++; if (!stop) tell(state); } };
    Promise.all(Array.from({ length: 4 }, run)).then(() => { state.busy = false; state.now = ""; if (!stop) tell(state); }); return { stop() { stop = true; }, state };
  }
  /* Keeps the models that came with a project, so that they are there next time. `files` is what Project.collect found, `pcb` the board's path in it. */
  async function keep(id, board, files, pcb) {
    const models = files.filter(f => isModel(f.path)), at = new Map(models.map(f => [f.path.toLowerCase(), f])), names = new Map(models.map(f => [base(f.path).toLowerCase(), f])), dir = pcb.slice(0, pcb.length - base(pcb).length); if (!models.length) return;
    for (const ref of new Set(board.parts.flatMap(p => (p.models || []).map(m => m.path)))) {
      if (/^kicad-embed:/.test(ref)) continue; const m = /^\$[{(]KIPRJMOD[})]\/(.+)$/.exec(ref.replace(/\\/g, "/")), want = m ? either(tidy(dir + m[1])) : [], f = want.map(q => at.get(q.toLowerCase())).find(Boolean) || either(base(ref.replace(/\\/g, "/"))).map(q => names.get(q.toLowerCase())).find(Boolean); if (!f) continue;
      try { const data = await f.bytes(); if (data.byteLength < MAX) await put("files", id + "|" + ref, { name: base(f.path), data }); } catch {}
    }
  }
  async function remove(id) { for (const k of [...memory.keys()]) if (k.startsWith("files" + id + "|") || k.startsWith("meshes" + id + "|")) memory.delete(k); if (kept) try { await tx("files", "readwrite", s => { s.delete(range(id)); }); await tx("meshes", "readwrite", s => { s.delete(range(id)); }); } catch {} }
  return {
    load, keep, remove, isModel, inLibrary, base, inClaude, local: Object.keys(local).length > 0, offline: () => offline, allowed: () => allowed,
    allow(v) { allowed = v; try { localStorage.setItem("models-online", v ? "yes" : "no"); } catch {} },
    /* A KiCad models folder, or any folder above it, chosen by hand. Returns how many models are in it. */
    choose(files) { folder = new Map(); for (const f of files) { const p = (f.webkitRelativePath || f.name).replace(/\\/g, "/"), m = /([^/]+\.3dshapes\/[^/]+)$/i.exec(p); if (m && isModel(p)) folder.set(m[1].toLowerCase(), f); } return folder.size; },
  };
})();
