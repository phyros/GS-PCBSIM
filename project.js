"use strict";
/* Reading a KiCad project from a folder, a zip or single files, and keeping projects in this browser. Nothing is sent anywhere. */
const Project = (() => {
  const base = p => p.split("/").pop(), dir = p => p.slice(0, p.length - base(p).length);
  const wanted = p => /\.(kicad_(pcb|sch)|step|stp|wrl)$/i.test(p) && !/-backups\/|(^|\/)(__MACOSX|\.git|\.history)\//.test(p) && !/^(_autosave-|~|\._)/.test(base(p));

  async function unzip(file) {
    const v = new DataView(await file.arrayBuffer()), n = v.byteLength, bytes = (a, l) => new Uint8Array(v.buffer, a, l), out = []; let e = n - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error(tr`${file.name} is not a zip file I can read.`);
    let at = v.getUint32(e + 16, true), left = v.getUint16(e + 10, true); if (at === 0xffffffff) throw new Error(tr`This zip is in the format for very large archives. Add the project folder instead.`);
    while (left-- > 0 && v.getUint32(at, true) === 0x02014b50) {
      const flags = v.getUint16(at + 8, true), how = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true), nl = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true), path = new TextDecoder().decode(bytes(at + 46, nl)).replace(/\\/g, "/");
      at += 46 + nl + v.getUint16(at + 30, true) + v.getUint16(at + 32, true); if (!wanted(path)) continue; if (flags & 1) throw new Error(tr`This zip has a password. Unpack it and add the folder.`);
      const open = as => async () => { const d = bytes(local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), packed); if (how === 0) return as === "text" ? new TextDecoder().decode(d) : d.slice().buffer; if (how !== 8) throw new Error(tr`This zip uses a compression I can't read. Unpack it and add the folder.`); return new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw")))[as](); }; out.push({ path, text: open("text"), bytes: open("arrayBuffer") });
    }
    return out;
  }
  async function walk(entry, path, out) {
    if (entry.isFile) { const p = path + entry.name; if (wanted(p) || /\.zip$/i.test(p)) out.push(Object.assign(await new Promise((ok, no) => entry.file(ok, no)), { at: p })); return; }
    if (/-backups$|^\.git$|^node_modules$/.test(entry.name)) return;
    const r = entry.createReader(); for (;;) { const some = await new Promise((ok, no) => r.readEntries(ok, no)); if (!some.length) return; for (const e of some) await walk(e, path + entry.name + "/", out); }
  }
  /* Files, or a drop event's items, to [{path, text()}] */
  async function collect(files) {
    const out = [], zips = []; for (const f of files) { const path = f.at || f.webkitRelativePath || f.name; if (wanted(path)) out.push({ path, text: () => f.text(), bytes: () => f.arrayBuffer() }); else if (/\.zip$/i.test(path)) zips.push(f); }
    if (!out.some(f => /pcb$/i.test(f.path))) for (const z of zips) out.push(...await unzip(z)); return out;
  }
  async function dropped(data) {
    const entries = [...data.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean), out = []; if (!entries.length) return [...data.files]; for (const e of entries) await walk(e, "", out); return out;
  }
  const boards = files => files.filter(f => /\.kicad_pcb$/i.test(f.path));
  /* The board's text with the schematic sheets it belongs to, following the sheets from the top one. */
  async function load(files, pcb) {
    const text = await pcb.text(), at = new Map(files.map(f => [f.path, f])), sheets = [], seen = new Set(), todo = [pcb.path.replace(/pcb$/i, "sch")];
    while (todo.length) { const p = todo.pop(), f = at.get(p); if (!f || seen.has(p)) continue; seen.add(p); const t = await f.text(); sheets.push({ path: p, text: t }); for (const m of t.matchAll(/\(property\s+"Sheet ?file"\s+"([^"]+)"/g)) { const parts = (dir(p) + m[1]).split("/"), q = []; for (const x of parts) x === ".." ? q.pop() : x !== "." && q.push(x); todo.push(q.join("/")); } }
    return { name: base(pcb.path).replace(/\.kicad_pcb$/i, ""), text, sheets };
  }

  const memory = new Map(); let db = null;
  const open = () => db ||= new Promise((ok, no) => { const r = indexedDB.open("board-viewer", 1); r.onupgradeneeded = () => { r.result.createObjectStore("list", { keyPath: "id" }); r.result.createObjectStore("boards"); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (mode, f) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(["list", "boards"], mode), r = f(t.objectStore("list"), t.objectStore("boards")); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); };
  let kept = true;
  const guard = async (f, g) => { if (kept) try { return await f(); } catch { kept = false; } return g(); };
  return {
    collect, dropped, boards, load, base, stays: () => kept,
    list: async () => { const a = await guard(() => tx("readonly", l => l.getAll()), () => []); const ids = new Set(a.map(x => x.id)); return [...a, ...[...memory.values()].map(m => m.item).filter(x => x && !ids.has(x.id))].sort((p, q) => q.when - p.when); },
    board: id => memory.get(id)?.board ? Promise.resolve(memory.get(id).board) : guard(() => tx("readonly", (l, b) => b.get(id)), () => null),
    save: (item, board) => { const m = memory.get(item.id) || {}; if (!kept) memory.set(item.id, { item, board: board || m.board }); return guard(() => tx("readwrite", (l, b) => { l.put(item); if (board) b.put(board, item.id); }), () => { memory.set(item.id, { item, board: board || m.board }); }); },
    remove: id => { memory.delete(id); return guard(() => tx("readwrite", (l, b) => { l.delete(id); b.delete(id); }), () => {}); },
  };
})();
