"use strict";
/* Runs the page's own calculation in Node. worker.js, review.js and the rest are loaded unchanged, as the page's worker does,
   so a board gives the same figures here and on the page. One board is open at a time. */
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");

let posted = [], each = null, onNote = () => {};
const postMessage = m => { if (m.note) onNote(m.note); else if (each && !m.error) each(m); else posted.push(m); };
/* One function rather than a vm context, where every use of Math in the solver would take a slow path. "module" is hidden, so that the files behave as on the page. */
const page = new Function("postMessage", "importScripts", "module", "let onmessage;\n" + ["i18n.js", "engine.js", "autoload.js", "worker.js", "solid.js", "modes.js", "diagram.js", "pdf.js", "sheet.js", "signals.js", "review.js", "project.js"].map(f => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n") +
  "\nreturn { ask: data => onmessage({ data }), stop: () => { latest = timing = comparing = -1; }, grid: stack => { const area = Float32Array.from(buildNetwork(b, g, stack, 0.018).area); return { nx: g.nx, ny: g.ny, cell: g.cell, x0: g.x0, y0: g.y0, area }; }, tr, trs, setLanguage, language, LOCALE, LEVELS, survey, guessSupply, build, review, reviewPdf, countText, brush, boardBox, Project, Modes, passes, above, span, diagram, edited, carried, taken, arrange, words, sheet, sheetSvg, sheetPdf };")(postMessage, () => {});
const { tr } = page;

/* A mistake in the request, told to the person as it stands. */
class Trouble extends Error {}
const send = async data => { posted = []; await page.ask(data); const e = posted.find(m => m.error); if (e) throw new Trouble(e.error); return Object.assign({}, ...posted); };
/* The same for a calculation that answers in parts. Each part goes to `f`. */
const stream = async (data, f) => { each = f; try { await send(data); } finally { each = null; } };

/* ---------- finding and opening a board ---------- */
const SKIP = /^(\.|node_modules$|__MACOSX$|AppData$|Library$)|-backups$/;
/* Files with these endings under a folder. Stops after `most` entries, so that a whole disk is not searched. */
function walk(dir, ending, depth = 6, most = 40000) {
  const out = [], todo = [[dir, 0]]; let seen = 0, cut = false;
  while (todo.length) {
    const [d, n] = todo.shift(); let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { if (d === dir) throw new Trouble(`I can't read the folder ${d} (${e.code}).`); continue; }
    for (const e of list) { if (++seen > most) { cut = true; break; } const p = path.join(d, e.name); if (e.isDirectory()) { if (!SKIP.test(e.name)) { if (n < depth) todo.push([p, n + 1]); else cut = true; } } else if (ending.test(e.name) && !/^(_autosave-|~|\._)/.test(e.name)) out.push(p); }
    if (seen > most) break;
  }
  return { files: out, cut };
}
const PCB = /\.kicad_pcb$/i, few = l => l.slice(0, 20).join("\n") + (l.length > 20 ? `\nand ${l.length - 20} more` : "");
function pick(boards, want, where) {
  if (!boards.length) throw new Trouble(`There is no KiCad board (.kicad_pcb) in ${where}.`);
  const l = want ? boards.filter(f => { const a = f.replace(/\\/g, "/").toLowerCase(), b = want.replace(/\\/g, "/").toLowerCase(); return a === b || a.endsWith("/" + b) || a.endsWith("/" + b + ".kicad_pcb") || a === b + ".kicad_pcb"; }) : boards;
  if (l.length === 1) return l[0]; throw new Trouble(`${l.length ? "Several boards fit" : `No board called ${want}`} in ${where}. Say which one with "board":\n${few(l.length ? l : boards)}`);
}
/* The project's files as project.js takes them, and a mark that changes when any of them does. */
async function gather(where, board) {
  let at = path.resolve(where), st; try { st = fs.statSync(at); } catch { throw new Trouble(`There is no file or folder at ${where} on the computer where this server runs. Give the full path.`); }
  const mark = l => l.map(f => { const s = fs.statSync(f); return [f, s.size, s.mtimeMs].join(); }).join("|");
  if (/\.zip$/i.test(at)) {
    const files = await page.Project.collect([{ name: path.basename(at), arrayBuffer: async () => { const d = fs.readFileSync(at); return d.buffer.slice(d.byteOffset, d.byteOffset + d.length); } }]), all = page.Project.boards(files), p = pick(all.map(f => f.path), board, where);
    return { files, pcb: all.find(f => f.path === p), key: mark([at]) + p, home: path.dirname(at), at };
  }
  if (st.isDirectory()) at = pick(walk(at, PCB).files, board, where);
  else if (/\.kicad_(pro|sch)$/i.test(at)) { const p = at.replace(/(pro|sch)$/i, "pcb"); if (!fs.existsSync(p)) throw new Trouble(`${where} has no board beside it. Give the .kicad_pcb file.`); at = p; }
  if (!PCB.test(at)) throw new Trouble("Give a KiCad board (.kicad_pcb), a project folder or a zip of one.");
  const home = path.dirname(at), list = [at, ...walk(home, /\.kicad_sch$/i, 4).files], files = list.map(f => ({ path: path.relative(home, f).split(path.sep).join("/"), text: async () => fs.readFileSync(f, "utf8") }));
  return { files, pcb: files[0], key: mark(list), home, at };
}

/* How hard the board works: the page's presets, or the person's own figures on top of one. */
const PRESETS = { normal: { chips: 100, relays: true, lamps: true }, idle: { chips: 10, relays: false, lamps: false }, worst_case: { chips: 130, relays: true, lamps: true } };
function modeOf(a) { const m = PRESETS[a.operating_mode || "normal"]; return { chips: a.chip_current_percent ?? m.chips, relays: a.relays_on ?? m.relays, lamps: a.lamps_on ?? m.lamps }; }

let open = null;                    // {key, at, home, name, b, box, found, last}
async function load(where, board) {
  const p = await gather(where, board); if (open && open.key === p.key) return open; open = null;
  const t = await page.Project.load(p.files, p.pcb), { board: b, box } = await send({ load: t.text, name: t.name, sheets: t.sheets }), found = page.survey(b); found.guess = page.guessSupply(b, found);
  return open = { key: p.key, at: p.at, home: p.home, name: t.name, b, box, found, last: null };
}

/* ---------- the loads, as the page sets them ---------- */
const JLC = { copper: [0.035, 0.0152, 0.0152, 0.035], gap: [0.2104, 1.065, 0.2104] };
function settle(o, a) {
  const { b, found } = o, index = new Map(b.parts.map((p, i) => [p.ref, i]));
  const netOf = pin => { const k = pin.lastIndexOf("."), i = index.get(pin.slice(0, k)), p = b.pads.find(p => p.c === i && p.n === pin.slice(k + 1) && !p.bare); if (!p || !p.net) throw new Trouble(`${pin} is not a connected pin on this board. Write it as part.pin, such as J1.1.`); return b.nets[p.net]; };
  const part = r => { if (!index.has(r)) throw new Trouble(`There is no part called ${r} on this board.`); return r; };
  const net = n => { if (b.nets.includes(n) && n) return n; const l = b.nets.filter(x => x && x.split("/").pop() === n); if (l.length === 1) return l[0]; throw new Trouble(`${l.length ? "Several nets are" : "There is no net"} called ${n}.${l.length ? ` Use the full name: ${l.join(", ")}` : ""}`); };
  let supplies; if (a.supplies) supplies = a.supplies.map(s => ({ pin: s.pin, net: netOf(s.pin), volts: s.volts, sure: true })); else { const g = found.guess.find(c => c.score > 0); supplies = g ? [{ pin: g.pin, net: g.net, volts: g.volts, sure: g.sure }] : []; }
  const volts = Object.fromEntries((a.net_voltages || []).map(v => [net(v.net), v.volts])), eff = (a.converter_efficiency ?? 88) / 100, amps = {}, mode = modeOf(a);
  const plan = { supplies, volts, amps, eff, level: { chips: mode.chips / 100, relays: +mode.relays, lamps: +mode.lamps } }; let tree = page.build(b, found, plan);
  for (const c of a.part_currents || []) {
    part(c.part); const n = c.net && net(c.net), l = tree.rows.filter(r => r.ref === c.part && (!n || r.net === n));
    if (!l.length) throw new Trouble(`${c.part} is not among the loads found${n ? " on " + n : ""}, so its current can't be set here. Use pin_currents to say where the current goes in and out, and part_heat for its watts.`);
    const all = l.reduce((s, r) => s + r.share, 0); for (const r of l) amps[r.key] = c.mA / 1000 * r.share / all;
  }
  if (a.part_currents) tree = page.build(b, found, plan);
  const src = new Map(tree.sources.map(s => [s.ref, s])), nets = tree.nets;
  for (const h of a.part_heat || []) src.set(part(h.part), { ...(src.get(h.part) || {}), ref: h.part, watts: h.watts, basis: "u", note: "", ...(h.theta ? { theta: h.theta } : {}) });
  for (const f of a.pin_currents || []) { const n = netOf(f.from); if (netOf(f.to) !== n) throw new Trouble(`${f.from} and ${f.to} are on different nets. Give two pins of the same net.`); const m = nets[n] = nets[n] || {}, i = f.mA / 1000; m[f.from] = (m[f.from] || 0) + i; m[f.to] = (m[f.to] || 0) - i; }
  if (a.stackup === "jlcpcb" && b.layers.length !== 4) throw new Trouble("The JLCPCB stackup is for boards with 4 layers. This board has " + b.layers.length + ".");
  const jlc = a.stackup ? a.stackup === "jlcpcb" : b.layers.length === 4 && !b.stackInFile;
  return { supplies, tree, src, nets, stack: jlc ? JLC : { copper: b.copper, gap: b.gap }, stackup: jlc ? "JLCPCB standard, 4 layers" : b.stackInFile ? "from the KiCad file" : "assumed: 0.035 mm copper, evenly spaced", ambient: a.ambient ?? 25, vertical: !!a.upright, eff, mode };
}

/* Temperatures against limits, warmest margin first, as in the page's Parts tab. */
function partRows(o, s, heat, range) {
  const rows = []; o.b.parts.forEach((p, i) => {
    const h = s.src.get(p.ref), u = heat.under[i]; if (!u || !h) return; const isChip = !!h.chip && heat.chips[p.ref] !== undefined;
    rows.push({ ref: p.ref, i, t: isChip ? heat.chips[p.ref] : u.mean, lim: isChip ? h.chip : null, isChip, watts: h.watts, range: range.map(q => isChip ? q.chips[p.ref] : q.under[i].mean) });
  });
  const rank = r => r.lim ? r.t - r.lim + (r.t > r.lim ? 1e3 : 0) : r.t - 1e3; return rows.sort((p, q) => rank(q) - rank(p));
}

let runs = 0;
const KEYS = ["supplies", "net_voltages", "part_currents", "part_heat", "pin_currents", "converter_efficiency", "ambient", "upright", "stackup", "operating_mode", "chip_current_percent", "relays_on", "lamps_on"];
async function simulate(a) {
  page.setLanguage(a.language || "en"); const o = await load(a.path, a.board), key = JSON.stringify([page.language(), ...KEYS.map(k => a[k])]); if (o.last && o.last.key === key) return o.last;
  const s = settle(o, a), r = await send({ run: ++runs, sources: [...s.src.values()], nets: s.nets, stack: s.stack, plating: 0.018, ambient: s.ambient, vertical: s.vertical });
  if (!r.range) throw new Trouble("The calculation was stopped.");
  const rows = partRows(o, s, r.heat, r.range), review = page.review({ board: o.b, heat: r.heat, cur: r.current, rows, loads: { src: s.src, nets: s.nets }, tree: s.tree, survey: o.found, own: false, state: s });
  return o.last = { key, o, s, heat: r.heat, cur: r.current, rows, review };
}
/* ---------- operating modes and heat over time ---------- */
const NAMES = { normal: "Normal", idle: "Idle", worst_case: "Worst case", off: "Everything off" };
/* The settings of a mode: its own on top of the shared ones. Its supplies replace the shared ones, other lists are added to them. */
function within(a, m) {
  const out = { ...a, ...m }; for (const k of ["part_currents", "part_heat", "pin_currents"]) if (a[k] || m[k]) out[k] = [...(a[k] || []), ...(m[k] || [])]; return out;
}
function modesOf(o, a, list) {
  const out = new Map(); for (const m of list) { if (out.has(m.name)) throw new Trouble(`Two modes are called ${m.name}. Give each its own name.`); try { out.set(m.name, { name: m.name, s: settle(o, within(a, m)) }); } catch (e) { if (e instanceof Trouble) e.message = `Mode ${m.name}: ${e.message}`; throw e; } } return out;
}
const input = s => ({ sources: [...s.src.values()], nets: s.nets, ambient: s.ambient });
/* The final temperatures of each mode. */
async function compare(a) {
  page.setLanguage(a.language || "en"); const o = await load(a.path, a.board), modes = [...modesOf(o, a, a.modes || Object.keys(PRESETS).map(k => ({ name: NAMES[k], operating_mode: k }))).values()], s = modes[0].s; let done = false;
  await stream({ compare: ++runs, modes: modes.map((m, i) => ({ id: i, key: "", ...input(m.s) })), stack: s.stack, plating: 0.018, vertical: s.vertical }, d => { if (d.done) done = true; else { const m = modes[d.mode]; m.heat = d; m.rows = partRows(o, m.s, d, []); onNote(`${m.name}: ${d.mean.toFixed(0)} °C`); } });
  if (!done) throw new Trouble("The calculation was stopped."); return { o, modes };
}
let line = null;                    // the last heat over time
async function overTime(a) {
  page.setLanguage(a.language || "en"); const o = await load(a.path, a.board), key = JSON.stringify([page.language(), a.modes, a.steps, a.repeat, ...KEYS.map(k => a[k])]); if (line && line.o === o && line.key === key) return line; line = null;
  const own = a.modes || [], repeat = a.repeat || 1, names = [...new Set(a.steps.map(s => s.mode))]; if (a.steps.length * repeat > 40) throw new Trouble("That is more than 40 steps in all. Use fewer steps or repeats.");
  const known = names.map(n => own.find(m => m.name === n) || (NAMES[n] ? { name: n, operating_mode: n === "off" ? "idle" : n } : null)), lost = known.indexOf(null); if (lost >= 0) throw new Trouble(`There is no mode called ${names[lost]}. Describe it in "modes", or use ${Object.keys(NAMES).join(", ")}.`);
  const modes = modesOf(o, a, known), src = new Map(); for (const n of names) if (n === "off" && !own.some(m => m.name === n)) { const m = modes.get(n); m.s = { ...m.s, src: new Map(), nets: {} }; }
  for (const m of modes.values()) for (const [r, q] of m.s.src) if (!src.has(r) || src.get(r).watts < q.watts) src.set(r, q);
  const steps = [], bands = [], s = modes.get(names[0]).s; let t = 0, stride = 1, frames = [], tail = null, done = false; const ts = [], points = [];
  for (let k = 0; k < repeat; k++) for (const e of a.steps) { steps.push({ mode: names.indexOf(e.mode), seconds: e.minutes * 60 }); bands.push({ from: t, to: t += e.minutes * 60, mode: e.mode }); }
  await stream({ time: ++runs, modes: names.map(n => input(modes.get(n).s)), steps, stack: s.stack, plating: 0.018, vertical: s.vertical }, d => {
    if (d.timed) { done = true; return; } const { T, ...p } = d.moment, at = { t: p.t, T, max: p.max, step: p.step }; p.under = p.under.map(m => m === null ? null : { mean: m }); ts.push(p.t); points.push(p); tail = at;
    if ((ts.length - 1) % stride === 0) frames.push(at); if (frames.length > 40) { frames = frames.filter((_, i) => i % 2 === 0); stride *= 2; } onNote(tr`Calculated ${page.span(p.t)} of ${page.span(t)}`);
  });
  if (!done) throw new Trouble("The calculation was stopped."); if (frames[frames.length - 1] !== tail) frames.push(tail);
  const all = points.map(p => new Map(partRows(o, { src }, p, []).map(r => [r.ref, r]))), rows = [...all[0].values()].map(r => { const vs = all.map(m => m.get(r.ref).t); return { ...r, vs, top: Math.max(...vs) }; });
  const rank = r => r.lim ? r.top - r.lim + (r.top > r.lim ? 1e3 : 0) : r.top - 1e3; rows.sort((p, q) => rank(q) - rank(p)); return line = { key, o, modes, bands, ts, total: t, mean: points.map(p => p.mean), rows, frames, repeat, grid: page.grid(s.stack) };
}
/* One moment in the form that picture.js draws. */
function momentOf(l, seconds) {
  const f = l.frames.reduce((p, q) => Math.abs(q.t - seconds) < Math.abs(p.t - seconds) ? q : p), k = l.ts.indexOf(f.t), s = l.modes.get(l.bands[f.step].mode).s; return { t: f.t, mode: l.bands[f.step].mode, o: l.o, s, heat: { ...l.grid, T: f.T, max: f.max }, cur: { spots: [], cell: 1, nx: 0, ny: 0 }, rows: l.rows.map(r => ({ ...r, t: r.vs[k] })) };
}

/* ---------- diagram ---------- */
async function chart(a) {
  const { o, s } = await inspect(a), { b, found } = o, raw = page.diagram(b, found, s.tree, s.supplies), index = new Map(b.parts.map((p, i) => [p.ref, i])), at = r => { if (!index.has(r)) throw new Trouble(`There is no part called ${r} on this board.`); const i = index.get(r), l = raw.blocks.filter(x => x.parts.includes(i)); if (!l.length) throw new Trouble(`${r} has no block of its own in the diagram.`); return l; };
  const names = {}, groups = []; for (const n of a.block_names || []) for (const x of at(n.part)) names[x.key] = n.name;
  for (const g of a.groups || []) { const l = g.parts.flatMap(at), bands = ["power", "signal"].filter(k => new Set(l.filter(x => x.band === k)).size > 1); if (!bands.length) throw new Trouble(`The group ${g.name} needs parts from two or more blocks of the same half of the diagram, power or signals.`); for (const band of bands) groups.push({ name: g.name, band, refs: g.parts }); }
  const d = page.carried(page.edited(raw, b, { names, groups }), b, s.nets), lost = groups.findIndex((_, k) => !d.blocks.some(x => x.members && x.group === k)); if (lost >= 0) throw new Trouble(`The group ${groups[lost].name} can't be made, because power would leave it and come back, or its parts are already in another group.`);
  return { o, s, d, words: page.words(d, b) };
}

async function inspect(a) { page.setLanguage(a.language || "en"); const o = await load(a.path, a.board); return { o, s: settle(o, a) }; }

const centre = p => { const c = Math.cos(p.a * Math.PI / 180), s = Math.sin(p.a * Math.PI / 180), u = (p.box[0] + p.box[2]) / 2, v = (p.box[1] + p.box[3]) / 2; return [p.x + u * c + v * s, p.y - u * s + v * c]; };
/* Where a finding is: [x, y, layer], or null. */
function place(b, f) { if (f.x !== undefined) return [f.x, f.y, f.l]; if (f.part === undefined) return null; const p = b.parts[f.part]; return [...centre(p), p.back ? b.layers.length - 1 : 0]; }

module.exports = { page, tr, Trouble, walk, inspect, simulate, compare, overTime, momentOf, chart, NAMES, stop: page.stop, centre, place, watch: f => { onNote = f; } };
