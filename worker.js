"use strict";
importScripts("i18n.js", "engine.js", "autoload.js");
/* Messages in:  {lang} or {load: text|board, name, sheets} or {run: id, sources, nets, stack, plating, ambient, vertical, air}
                 or {time: id, modes: [{sources, nets, ambient}], steps: [{mode, seconds}], stack, plating, vertical} or {compare: id, modes, ...}, and 0 to stop
   Messages out: {board}, {note}, {heat}, {current}, {range}, {error, fatal}, {moment}, {compared}, {timed} */
let b, g, cache = new Map(), latest = 0, warm = null, timing = 0, comparing = 0; const copperKept = new Map();
const say = o => postMessage(o), pause = () => new Promise(r => setTimeout(r)), layersMax = (T, N, nl) => { let m = -1e9; for (let i = 0; i < N * nl; i++) if (T[i] > m) m = T[i]; return m; };
onmessage = async ({ data: d }) => {
  if (d.lang) { setLanguage(d.lang); return; }
  try {
    if (d.load) {
      latest = -1; b = typeof d.load === "string" ? readBoard(d.load, d.name) : d.load;
      if (!b.pads.length) throw new Error(tr`There are no parts on this board yet, so there is nothing to calculate.`);
      if (d.sheets && d.sheets.length) try { b.check = checkSheets(b, d.sheets); } catch { b.check = null; } cache.clear(); copperKept.clear(); timing = comparing = 0; warm = null;
      const [x0, y0, x1, y1] = boardBox(b); g = rasterise(b, Math.max(0.5, Math.sqrt((x1 - x0) * (y1 - y0) / 90000)));   // at most about 90,000 cells a layer
      if (!b.gaps) b.gaps = relayGaps(b);
      return say({ board: b, box: [x0, y0, x1, y1] });
    }
    if (d.time !== undefined) { timing = d.time; if (d.time) await overTime(d); return; } if (d.compare !== undefined) { comparing = d.compare; if (d.compare) await compare(d); return; }
    latest = d.run; await pause(); if (d.run !== latest) return;
    await run(d);
  } catch (e) { say(d.time ? { timed: d.time, error: e.message } : d.compare ? { compared: d.compare, error: e.message } : { error: e.message, run: d.run }); }
};
/* How close the contact side of each relay comes to all other copper. */
function relayGaps(b) {
  const s = survey(b); return s.loads.filter(l => l.kind === "relay").map(l => {
    const ref = b.parts[l.i].ref, side = [...new Set(s.at[l.i].map(p => p.net))].filter(n => n && n !== l.net && !(l.via && n === l.via.net) && !s.gnd[n] && !/^unconnected-/.test(b.nets[n]) && !s.isRail[n]), g = side.length ? copperGap(b, side, 8.5) : null;
    return { ref, mm: g ? g.mm : null, ...(g ? { x: g.x, y: g.y, l: g.l, other: b.nets[g.net] || "copper without a net" } : {}) };
  });
}
async function run(d) {
  const { stack, plating } = d, stop = async () => { await pause(); return d.run !== latest; };
  const maps = newMaps(b, g), spots = [], drops = [], failed = []; let copper = 0;
  const names = Object.keys(d.nets), size = n => { const id = b.nets.indexOf(n); let s = 0; for (const p of b.polys) if (p[1] === id) s += p[2].length; return s; };
  names.sort((p, q) => size(p) - size(q));
  const heatNow = async partial => {
    say({ note: tr`Spreading the heat through the board` }); if (await stop()) return false;
    const net = buildNetwork(b, g, stack, plating), o = { ambient: d.ambient, vertical: d.vertical, air: 1, emissivity: 0.9, sources: d.sources, copperHeat: maps.heat };
    const key = JSON.stringify([stack, d.ambient]), r = solve(b, g, net, o, warm && warm.key === key ? warm.T : null); warm = { key, T: r.T.slice() };
    const out = res => ({ chips: res.chips, under: b.parts.map((p, i) => under(b, g, net, res.T, i)), mean: res.mean });
    say({ heat: { T: Float32Array.from(r.T), nx: g.nx, ny: g.ny, cell: g.cell, x0: g.x0, y0: g.y0, area: Float32Array.from(net.area), max: layersMax(r.T, net.N, net.nl), placed: r.placed, lost: r.lost, film: [r.hTop + r.hRad, r.hBot + r.hRad], warn: r.warn, copper, ...out(r) }, run: d.run });
    if (partial) return { net, o, r, out };
  };
  let ctx = null;
  for (const n of names) {
    const big = size(n) > 30000;
    if (big && !ctx) { ctx = await heatNow(true); if (!ctx) return; sendCurrent(false); }
    say({ note: tr`Following the current through ${n}` }); if (await stop()) return;
    const key = JSON.stringify([n, d.nets[n], stack, plating, d.ambient]); let r = cache.get(n);
    if (!r || r.key !== key) {
      try { r = solveNet(b, n, d.nets[n], stack, plating, d.ambient + 15); } catch (e) { failed.push(e.message); continue; }
      r.key = key; r.spots = weakSpots(b, r, stack, plating); r.cu = null; cache.set(n, r);
    }
    if (r.cut) failed.push(r.cut.length > 6 ? tr`${n}: ${r.cut.slice(0, 6).join(", ")} and others left out, because no copper reaches them in this file.` : tr`${n}: ${r.cut.join(", ")} left out, because no copper reaches them in this file.`); maps.id = b.nets.indexOf(n); addToMaps(maps, g, r); spots.push(...r.spots); copper += r.watts;
    const load = r.drops.filter(x => x.amps < 0); if (load.length) { const w = load.reduce((p, q) => q.drop > p.drop ? q : p); drops.push({ net: n, amps: r.through, pin: w.pin, drop: w.drop, watts: r.watts }); }
  }
  function sendCurrent(done) {
    say({ current: { nx: maps.nx, ny: maps.ny, cell: maps.cell, j: maps.j.slice(), jx: maps.jx.slice(), jy: maps.jy.slice(), net: maps.net.slice(), spots: spots.slice().sort((p, q) => q.use - p.use), drops: drops.slice(), failed, copper, done }, run: d.run });
  }
  if (!ctx) { ctx = await heatNow(true); if (!ctx) return; }
  sendCurrent(true); keepCopper(d, d, maps.heat);
  const range = [];
  for (const scale of [1.3, 0.7]) { say({ note: tr`Working out the range for better and worse cooling` }); if (await stop()) return; const r = solve(b, g, ctx.net, { ...ctx.o, scale }, ctx.r.T); range.push(ctx.out(r)); }
  say({ range, run: d.run });
}

/* The heat that a mode's currents make in the copper, from the last calculation where it is the same. */
const copperKey = (d, m) => JSON.stringify([m.nets, d.stack, d.plating, m.ambient]), keepCopper = (d, m, heat) => { if (copperKept.size > 11) copperKept.delete(copperKept.keys().next().value); copperKept.set(copperKey(d, m), heat); };
async function copperOf(d, m, stop) {
  const k = copperKept.get(copperKey(d, m)); if (k) return k; const maps = newMaps(b, g);
  for (const n of Object.keys(m.nets)) { const key = JSON.stringify([n, m.nets[n], d.stack, d.plating, m.ambient]), old = cache.get(n); let r = old && old.key === key ? old : null; if (!r) { if (await stop()) return null; try { r = solveNet(b, n, m.nets[n], d.stack, d.plating, m.ambient + 15); } catch { continue; } } maps.id = b.nets.indexOf(n); addToMaps(maps, g, r); }
  keepCopper(d, m, maps.heat); return maps.heat;
}
/* The board through a series of modes, from the air's temperature on. */
async function overTime(d) {
  const mine = g, stop = async () => { await pause(); return timing !== d.time || g !== mine; }, modes = []; if (typeof partMass === "undefined") importScripts("solid.js");
  for (const m of d.modes) { const copperHeat = await copperOf(d, m, stop); if (!copperHeat || await stop()) return; modes.push({ ...m, copperHeat }); }
  const net = buildNetwork(b, g, d.stack, d.plating), cells = b.parts.map((_, i) => partCells(b, g, net, i)), byMode = new Map(), steps = d.steps.map(s => { const k = s.mode + "|" + s.seconds; if (!byMode.has(k)) byMode.set(k, { ...modes[s.mode], seconds: s.seconds }); return byMode.get(k); });
  for (const f of warmUp(b, g, net, d.stack, steps, { vertical: d.vertical, air: 1, emissivity: 0.9, mass: partMass(b) })) {
    const T = Float32Array.from(f.T), under = b.parts.map((p, i) => { const o = p.back ? (net.nl - 1) * net.N : 0; let s = 0; for (const q of cells[i]) s += T[o + q]; return cells[i].length ? s / cells[i].length : null; });
    postMessage({ moment: { t: f.t, step: f.step, mean: f.mean, chips: f.chips, under, T, max: layersMax(T, net.N, net.nl) }, time: d.time }, [T.buffer]); if (await stop()) return;
  }
  say({ timed: d.time });
}
/* The steady temperatures of several modes, one after the other. */
async function compare(d) {
  const mine = g, stop = async () => { await pause(); return comparing !== d.compare || g !== mine; }, net = buildNetwork(b, g, d.stack, d.plating);
  for (const m of d.modes) { const copperHeat = await copperOf(d, m, stop); if (!copperHeat || await stop()) return; const r = solve(b, g, net, { ambient: m.ambient, vertical: d.vertical, air: 1, emissivity: 0.9, sources: m.sources, copperHeat }); say({ compared: d.compare, mode: m.id, key: m.key, chips: r.chips, under: b.parts.map((_, i) => under(b, g, net, r.T, i)), mean: r.mean, placed: r.placed }); if (await stop()) return; }
  say({ compared: d.compare, done: true });
}
