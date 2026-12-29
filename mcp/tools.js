"use strict";
/* What Claude can ask for: the description of each tool, and what it answers. */
const fs = require("fs"), path = require("path"), sim = require("./simulator.js"), { draw, png, forPdf, JMIN, JMAX } = require("./picture.js"), { page, tr, Trouble } = sim;

/* ---------- inputs ---------- */
const text = description => ({ type: "string", minLength: 1, maxLength: 1000, description }), number = (description, minimum, maximum) => ({ type: "number", minimum, maximum, description });
const list = (description, properties, required) => ({ type: "array", maxItems: 500, description, items: { type: "object", properties, required, additionalProperties: false } });
const BOARD = {
  path: text("Full path of a .kicad_pcb file, a KiCad project folder or a zip of one, on the computer where this server runs. The project folder is best, because pin names are also read from the schematic."),
  board: text("Which board to use, when the folder or zip holds several."),
};
const SETTINGS = {
  supplies: list("Where power comes in. Leave out to use the best guess, which inspect_board shows.", { pin: text("Part and pin, such as J1.1"), volts: number("Volts at that pin", 0, 1000) }, ["pin", "volts"]),
  part_currents: list("Supply current of parts, in place of the typical figure or guess. For a connector, the current of what is plugged into it.", { part: text("Such as U3"), net: text("Its supply net. Needed only when the part has several and this current is for one of them."), mA: number("Milliamps", 0, 1e6) }, ["part", "mA"]),
  net_voltages: list("Voltage of nets whose name and regulator don't state it.", { net: text("Net name"), volts: number("Volts", 0, 1000) }, ["net", "volts"]),
  part_heat: list("Heat of parts in watts, in place of the calculated heat.", { part: text("Such as U3"), watts: number("Watts", 0, 1e4), theta: number("Chip to board, °C/W, from the datasheet", 0.01, 1000) }, ["part", "watts"]),
  pin_currents: list("Extra current between two pins of the same net, such as a motor or relay contact current. Added to the other currents.", { from: text("Pin where the current enters the net, such as J5.1"), to: text("Pin where it leaves, such as K1.3"), mA: number("Milliamps", 0, 1e6) }, ["from", "to", "mA"]),
  converter_efficiency: number("Efficiency of switching converters in percent. Default 88.", 30, 100),
  ambient: number("Temperature of the air around the board in °C. Default 25. Inside a closed box it is warmer than the room.", -40, 125),
  upright: { type: "boolean", description: "The board stands upright instead of lying flat. Default false." },
  stackup: { type: "string", enum: ["file", "jlcpcb"], description: "Copper and layer thickness: from the KiCad file, or the JLCPCB standard for 4 layers. Default: the file, or jlcpcb when a 4-layer file states none." },
  operating_mode: { type: "string", enum: ["normal", "idle", "worst_case"], description: "How hard the board works: normal is the typical or given currents, idle is chips at 10 % with relays and lamps off, worst_case is chips at 130 %. These percentages are starting guesses. Default normal." },
  chip_current_percent: number("Current of all chips in percent of their typical or given current, in place of the operating mode's figure.", 0, 500),
  relays_on: { type: "boolean", description: "Whether relay coils are powered, in place of the operating mode's figure." }, lamps_on: { type: "boolean", description: "Whether lamps and LEDs are lit, in place of the operating mode's figure." },
  language: { type: "string", enum: ["en", "es"], description: "Language of the findings and the PDF. Default en." },
};
const { supplies: SUP, part_currents: CUR, part_heat: HOT, pin_currents: PIN, ambient: AIR, operating_mode: MODE, chip_current_percent: CHIPS, relays_on: RELAYS, lamps_on: LAMPS } = SETTINGS;
const MODES = { ...list("Operating modes to use. Each starts from the other settings of this call. Its supplies replace theirs, and its part_currents, part_heat and pin_currents are added to theirs.", { name: { ...text("Name of the mode, such as Motor running"), maxLength: 60 }, operating_mode: MODE, chip_current_percent: CHIPS, relays_on: RELAYS, lamps_on: LAMPS, supplies: SUP, part_currents: CUR, part_heat: HOT, pin_currents: PIN, ambient: AIR }, ["name"]), maxItems: 8 };
const EDITS = {
  block_names: list("Better names for blocks, such as Motor driver for U5.", { part: text("A part of the block, such as U5"), name: { ...text("Name to show"), maxLength: 60 } }, ["part", "name"]),
  groups: list("Blocks to join into one.", { name: { ...text("Name of the group, such as Ethernet"), maxLength: 60 }, parts: { type: "array", maxItems: 200, description: "Parts whose blocks are joined, such as U20 and J12", items: text("Such as U20") } }, ["name", "parts"]),
};
const schema = (properties, required = ["path"]) => ({ type: "object", properties, required, additionalProperties: false });
const reads = { readOnlyHint: true, openWorldHint: false };

/* ---------- answers ---------- */
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => +v.toPrecision(3), cut = s => String(s).replace(/\s+/g, " ").slice(0, 120);
const BASIS = { t: "typical", g: "guess, look it up", c: "calculated from part values", u: "given", n: "nothing plugged in", a: "rests on an assumption" };
const supplies = s => s.supplies.map(u => ({ pin: u.pin, net: u.net, volts: u.volts, basis: u.sure ? "stated" : "voltage is a guess" }));

function describe({ o, s }) {
  const { b, found, box } = o, t = s.tree, taken = new Set(s.supplies.map(u => u.net)), named = new Map(); for (const p of b.pads) if (p.net && !p.bare && /^(U|IC)\d/i.test(b.parts[p.c].ref) && !b.parts[p.c].dnp) named.set(p.c, named.get(p.c) || !!(p.f || p.t));
  const bare = [...named].filter(([, n]) => !n).map(([i]) => b.parts[i].ref), rows = [...t.rows].sort((p, q) => q.amps * q.volts - p.amps * p.volts), notes = [...t.issues];
  if (b.unfilled) notes.push(`${b.unfilled} zones have no filled copper in this file, so their copper is missing. Press B in KiCad, save, and run this again.`);
  if (!s.supplies.length) notes.push("It is not clear where power comes in. Ask, and give supplies."); if (bare.length) notes.push(`No pin names were found for ${bare.slice(0, 20).join(", ")}, so their loads may be missing. Give the project folder with its schematic.`);
  if (t.dark.length) notes.push(`Nothing powers ${t.dark.slice(0, 20).join(", ")}, so parts on those nets are left out.`);
  return {
    board: o.name, file: o.at, size_mm: [r1(box[2] - box[0]), r1(box[3] - box[1])], layers: b.layers, stackup: s.stackup, parts: b.parts.length,
    supplies: supplies(s), other_places_power_may_come_in: found.guess.filter(g => g.score > 0 && !taken.has(g.net)).slice(0, 8).map(g => ({ pin: g.pin, net: g.net, volts: g.volts })),
    input: t.totals.map(u => ({ pin: u.pin, amps: r3(u.amps), watts: r3(u.amps * u.volts) })),
    rails: t.rails.slice(0, 40).map(r => ({ net: r.net, volts: r2(r.volts), amps: r3(r.amps), ...(r.from ? { through: r.from, from: r.up } : {}), ...(r.unknown ? { note: "voltage not stated, check it" } : {}) })),
    loads: rows.slice(0, 60).map(r => ({ part: r.ref, value: cut(r.val), net: r.net, mA: r3(r.amps * 1000), basis: BASIS[r.basis] || r.basis, ...(r.note ? { note: r.note } : {}) })), ...(rows.length > 60 ? { loads_left_out: rows.length - 60 } : {}),
    schematic: b.check ? { sheets: b.check.sheets, not_on_the_board: b.check.missing.slice(0, 30), other_values: b.check.changed.slice(0, 30), do_not_populate: b.check.left.length } : "not found beside the board",
    notes,
  };
}
function results(m) {
  const { o, s, heat, cur, rows, review } = m, { b } = o, spot = p => { const q = sim.place(b, p); return q ? { x: r2(q[0]), y: r2(q[1]), layer: b.layers[q[2]] } : {}; };
  const seen = new Map(), spots = cur.spots.filter(p => { const k = p.net + p.kind + p.l, n = seen.get(k) || 0; seen.set(k, n + 1); return n < 2; }).slice(0, 15);
  return {
    board: o.name, found: page.countText(review.list) || "no problems with these loads",
    settings: { ambient_C: s.ambient, board: s.vertical ? "upright" : "flat", ...working(s), stackup: s.stackup, supplies: supplies(s), converter_efficiency_percent: Math.round(s.eff * 100) },
    heat: { watts: r2(heat.placed), board_average_C: r1(heat.mean), board_hottest_C: r1(heat.max), lost_in_copper_watts: r3(cur.copper) },
    findings: review.list.slice(0, 60).map(f => ({ n: f.n, level: f.level, title: f.title, what: f.what, why: f.why, fix: f.fix, ...(f.net ? { net: f.net } : {}), ...spot(f) })), ...(review.list.length > 60 ? { findings_left_out: review.list.length - 60 } : {}),
    not_certain: review.open,
    parts: rows.slice(0, 25).map(r => ({ part: r.ref, value: cut(b.parts[r.i].val), [r.isChip ? "chip_C" : "board_under_it_C"]: r1(r.t), ...(r.lim ? { usual_limit_C: r.lim } : {}), range_C: [r1(Math.min(...r.range)), r1(Math.max(...r.range))], watts: r3(r.watts), basis: BASIS[(s.src.get(r.ref) || {}).basis] })), ...(rows.length > 25 ? { parts_left_out: rows.length - 25 } : {}),
    narrowest_copper: spots.map(p => ({ net: p.net, kind: p.kind, layer: b.layers[p.l], x: r2(p.x), y: r2(p.y), amps: r3(p.amps), width_mm: r2(p.width), percent_of_IPC2221_for_10C_rise: Math.round(p.use * 100) })),
    voltage_lost: [...cur.drops].sort((p, q) => q.drop - p.drop).slice(0, 15).map(d => ({ net: d.net, amps: r3(d.amps), farthest_pin: d.pin, mV: r3(d.drop * 1000) })),
    notes: ["range_C is for cooling 30 % better or worse than calculated.", "Positions are KiCad coordinates in mm.", "These are estimates from typical currents, not measurements, and don't replace a safety check by a qualified engineer."],
  };
}
const working = s => ({ chip_current_percent: s.mode.chips, relays: s.mode.relays ? "on" : "off", lamps: s.mode.lamps ? "on" : "off" });
const ESTIMATE = "These are estimates from typical currents, not measurements, and don't replace a safety check by a qualified engineer.";
function comparison({ o, modes }) {
  return {
    board: o.name, modes: modes.map(({ name, s, heat, rows }) => {
      const hot = [...rows].sort((p, q) => q.t - p.t)[0], chips = rows.filter(r => r.isChip), one = r => ({ part: r.ref, value: cut(o.b.parts[r.i].val), [r.isChip ? "chip_C" : "board_under_it_C"]: r1(r.t), ...(r.lim ? { usual_limit_C: r.lim } : {}) });
      return { name, ambient_C: s.ambient, ...working(s), supplies: supplies(s), input: s.tree.totals.map(u => ({ pin: u.pin, amps: r3(u.amps), watts: r3(u.amps * u.volts) })), heat_watts: r2(heat.placed), board_average_C: r1(heat.mean), ...(hot ? { hottest: one(hot) } : {}), chips_past_their_limit: chips.filter(r => r.t > r.lim).map(one), ...(chips.length ? { closest_to_its_limit: one(chips[0]) } : {}), parts_with_air_hotter_than_rated: rows.filter(r => r.lim && !r.isChip && r.t > r.lim).map(r => r.ref) };
    }),
    notes: ["Final temperatures, after the board has warmed up. heat_over_time tells how long that takes.", "For the findings, the copper and pictures of one mode, use simulate_board and board_picture with its settings.", ESTIMATE],
  };
}
const min = s => +(s / 60).toPrecision(3);
function history(l) {
  const { o, ts, mean, rows, bands, total } = l, first = mean[0], last = mean[mean.length - 1], top = Math.max(...mean), near = (vs, v) => ts[vs.findIndex(x => x > v - 0.3)], chips = rows.filter(r => r.isChip), show = [...rows.filter(r => r.lim), ...rows.filter(r => !r.lim)].slice(0, 15);
  const at = [...new Set(Array.from({ length: 25 }, (_, i) => ts.reduce((b, t, k) => Math.abs(t - total * i / 24) < Math.abs(ts[b] - total * i / 24) ? k : b, 0)))], moving = Math.abs(last - mean[ts.findIndex(t => t >= total * 0.9)]) > 0.5;
  return {
    board: o.name, total_minutes: min(total), steps: bands.map(b => ({ mode: b.mode, from_minute: min(b.from), to_minute: min(b.to) })), modes: [...l.modes].map(([n, m]) => ({ name: n, ambient_C: m.s.ambient, ...(m.s.src.size ? working(m.s) : { power: "off" }) })),
    board_average: { start_C: r1(first), end_C: r1(last), highest_C: r1(top), highest_at_minute: min(near(mean, top)), ...(bands.length === 1 && last - first > 1 ? moving ? { note: "Still warming up at the end. Try a longer time." } : { minutes_to_90_percent_of_the_rise: min(page.passes(ts, mean, first + 0.9 * (last - first))) } : {}) },
    chips_past_their_limit: chips.filter(r => r.top > r.lim).map(r => ({ part: r.ref, limit_C: r.lim, passes_it_after_minutes: min(page.passes(ts, r.vs, r.lim)), minutes_above_it_in_all: min(page.above(ts, r.vs, r.lim)) })),
    parts: show.map(r => ({ part: r.ref, value: cut(o.b.parts[r.i].val), measured: r.isChip ? "chip" : "board under it", highest_C: r1(r.top), highest_at_minute: min(near(r.vs, r.top)), ...(r.lim ? { [r.isChip ? "usual_limit_C" : "highest_air_C"]: r.lim } : {}) })), ...(rows.length > show.length ? { parts_left_out: rows.length - show.length } : {}),
    series: { minutes: at.map(k => min(ts[k])), board_average_C: at.map(k => r1(mean[k])), ...Object.fromEntries(show.slice(0, 5).map(r => [r.ref + "_C", at.map(k => r1(r.vs[k]))])) },
    notes: ["The board starts at the air temperature of the first step.", "Times are rougher than temperatures, because the heat stored in each part is taken from the size of a plain body.", ESTIMATE],
  };
}
function plan({ o, d, words, s }) {
  const { b } = o, name = i => { const x = d.blocks[i]; return x.title || page.trs(x.role); }, net = n => b.nets[n], ref = l => l.map(i => b.parts[i].ref);
  return {
    board: o.name, supplies: supplies(s), ...working(s),
    blocks: d.blocks.map(x => ({ id: x.id, name: name(x.id), half: x.band === "power" ? "power" : "signals", parts: ref(x.parts), values: [...new Set(x.parts.map(i => cut(words.value(i))).filter(Boolean))].slice(0, 6), ...(x.help && x.help.length ? { helped_by: ref(x.help).slice(0, 40) } : {}), powered_from: x.rails.map(net), ...(x.out && x.out.length ? { makes: x.out.map(net) } : {}), ...(x.kind === "control" ? { controller: true } : {}) })),
    power: d.flows.map(f => ({ from: f.a, to: f.b, net: net(f.net), ...(f.amps ? { mA: r3(f.amps * 1000), ...(f.volts ? { volts: r2(f.volts), watts: r3(f.amps * f.volts) } : {}) } : {}), ...(f.other ? { from_another_supply: true } : {}) })),
    signals: d.links.map(l => ({ between: [l.a, l.b], carries: words.signals(l), nets: l.nets.slice(0, 24).map(net), ...(l.nets.length > 24 ? { nets_left_out: l.nets.length - 24 } : {}) })),
    notes: ["from, to and between are block ids.", "Made from part values, pin names and net names, so a chip that is not known is just called Chip. Give it a name with block_names.", "Currents are estimates."],
  };
}
/* The diagram as the page saves it, in the arrangement that is largest on a sheet. */
function chartFile({ o, d, words }, ending) {
  const size = p => Math.max(Math.min(786 / p.w, 490 / p.h), Math.min(539 / p.w, 730 / p.h)); let best = null; for (const w of [{}, { pairs: true }, { beside: true }, { beside: true, pairs: true }]) { const p = page.arrange(d, w); if (!best || size(p) > size(best) * 1.04) best = p; }
  const when = new Date().toLocaleDateString(page.LOCALE[page.language()], { day: "numeric", month: "long", year: "numeric" }), sheet = page.sheet(d, best, { title: tr`How ${o.name} works`, note: tr`Made from the KiCad board on ${when}. Currents are estimates.`, say: words }); return ending === "svg" ? page.sheetSvg(sheet) : page.sheetPdf(sheet, page.language());
}
const json = o => ({ content: [{ type: "text", text: JSON.stringify(o) }] });
function layerOf(b, name, fall) { if (!name) return fall; const n = name.toLowerCase(), i = n === "top" ? 0 : n === "bottom" ? b.layers.length - 1 : b.layers.findIndex(l => l.toLowerCase() === n); if (i < 0) throw new Trouble(`There is no copper layer called ${name}. This board has ${b.layers.join(", ")}.`); return i; }

/* The review as the page writes it, with pictures. */
function pdf(m) {
  const { o, s, heat, cur, rows, review } = m, { b } = o, deg = v => v.toFixed(0) + " °C", amp = a => a < 0.0995 ? (a * 1000).toFixed(0) + " mA" : a.toFixed(2) + " A";
  const marks = (net, l) => review.list.flatMap(f => { const q = sim.place(b, f); return q && !!f.net === net && (!net || q[2] === l) ? [{ x: q[0], y: q[1], n: f.n }] : []; }), warm = draw(m, { mode: "heat", layer: 0, marks: marks(false, 0) });
  const pics = [{ title: tr`Temperature, ${b.layers[0]}`, note: tr`Dark is ${deg(s.ambient)}, the lightest colour is ${deg(warm.hi)}. The numbers are the findings below.`, ...forPdf(warm) }], ls = [...new Set(review.list.filter(f => f.net && sim.place(b, f)).map(f => sim.place(b, f)[2]))];
  for (const l of (ls.length ? ls : cur.spots.length ? [cur.spots[0].l] : []).slice(0, 3)) pics.push({ title: tr`Current, ${b.layers[l]}`, note: tr`Blue carries little current for its thickness, yellow and red a lot, on a scale from ${JMIN} to ${JMAX} A/mm². Arrows show the direction.`, ...forPdf(draw(m, { mode: "current", layer: l, marks: marks(true, l) })) });
  const hottest = [...rows].sort((p, q) => q.t - p.t).slice(0, 12).map(r => [r.ref, b.parts[r.i].val, r.isChip ? tr`${deg(r.t)} chip` : tr`${deg(r.t)} board`, r.lim ? r.lim + " °C" : tr`not known`]);
  const air = [s.ambient, heat.placed.toFixed(1), deg(heat.mean)], lines = [s.vertical ? tr`Air around the board: ${air[0]} °C, board upright. ${air[1]} W of heat, average board temperature ${air[2]}.` : tr`Air around the board: ${air[0]} °C, board flat. ${air[1]} W of heat, average board temperature ${air[2]}.`, ...s.tree.totals.map(t => tr`${t.pin} supplies ${amp(t.amps)} at ${t.volts} V.`)];
  const method = [tr`Calculated: how heat and current spread through the tracks, pours, planes and vias of the KiCad board, and cooling by still air and radiation.`, tr`Loads: typical currents by part name, or the figures entered by hand. Switching converters are taken as ${Math.round(s.eff * 100)} % efficient.`, tr`Assumed: the air around the board stays at the set temperature, and via walls are 0.018 mm thick.`, tr`Checked only from the layout: pair lengths of USB and Ethernet, capacitors near chips, I²C pull-ups, and gaps in the plane under fast tracks.`, tr`Not checked: impedance and other signal quality, electromagnetic compatibility, software, and faults such as a short circuit.`, tr`The findings come from fixed rules. No measurement was made, and this review does not replace a safety check by a qualified engineer.`];
  return page.reviewPdf({ name: o.name, when: new Date().toLocaleDateString(page.LOCALE[page.language()], { day: "numeric", month: "long", year: "numeric" }), lines, result: review, pics, hottest, method });
}
/* Writes a new file and never replaces one. */
function save(o, tail, output, make) {
  const name = o.name.replace(/[^\w.-]+/g, "_") + tail, ending = path.extname(tail); let at = output ? path.resolve(output) : path.join(o.home, name); if (output && fs.existsSync(at) && fs.statSync(at).isDirectory()) at = path.join(at, name); else if (output && path.extname(at).toLowerCase() !== ending) throw new Trouble(`The output must be a folder or a file name that ends in ${ending}.`);
  const data = make(); for (let n = 1; n < 1000; n++) { const f = n > 1 ? at.slice(0, -ending.length) + `-${n}${ending}` : at; try { fs.writeFileSync(f, data, { flag: "wx" }); return f; } catch (e) { if (e.code !== "EEXIST") throw new Trouble(`I can't write ${f} (${e.code}). Give another place with "output".`); } } throw new Trouble("Too many files with that name. Give another name.");
}

const TOOLS = [
  { name: "find_boards", title: "Find KiCad boards", annotations: reads, description: "Lists the KiCad boards (.kicad_pcb) in a folder and the folders below it. Use it when the person names a folder or project but not the board file.",
    inputSchema: schema({ folder: text("Full path of a folder on the computer where this server runs") }, ["folder"]),
    run: a => { const at = path.resolve(a.folder); if (!fs.existsSync(at) || !fs.statSync(at).isDirectory()) throw new Trouble(`There is no folder at ${a.folder} on the computer where this server runs.`); const w = sim.walk(at, /\.kicad_pcb$/i), l = w.files.map(f => { const s = fs.statSync(f); return { path: f, changed: s.mtime.toISOString().slice(0, 10), kB: Math.round(s.size / 1024) }; }).sort((p, q) => q.changed.localeCompare(p.changed)); return json({ boards: l.slice(0, 100), ...(l.length > 100 ? { left_out: l.length - 100 } : {}), ...(w.cut ? { note: "Not every folder was searched. Give a folder closer to the project." } : {}) }); } },
  { name: "inspect_board", title: "Read a board's supplies and loads", annotations: reads, description: "Reads a KiCad board in a moment, without simulating it: size, layers, where power comes in, the rails and regulators, and the current each part is taken to draw, with how sure each figure is. Use it first, so that guesses can be corrected before simulate_board.",
    inputSchema: schema({ ...BOARD, ...SETTINGS }), run: async a => json(describe(await sim.inspect(a))) },
  { name: "simulate_board", title: "Simulate heat and current", annotations: reads, description: "Calculates how hot a KiCad board and its parts get and how current moves through its copper, then reviews it. Returns the dangers and problems with their fixes, part temperatures, the narrowest copper and the voltage lost on each net. Takes seconds, or a minute or more for large boards.",
    inputSchema: schema({ ...BOARD, ...SETTINGS }), run: async a => json(results(await sim.simulate(a))) },
  { name: "board_picture", title: "Picture of heat or current", annotations: reads, description: "Draws one copper layer of the board as a picture, coloured by temperature with the warmest parts labelled, or by current density with arrows and the narrowest places labelled in percent of the IPC-2221 guideline. Give the same settings as for simulate_board, and the finished result is reused.",
    inputSchema: schema({ ...BOARD, show: { type: "string", enum: ["heat", "current"], description: "What to colour. Default heat." }, layer: text("Copper layer such as F.Cu or In1.Cu, or top or bottom. Default: the top for heat, the layer with the narrowest copper for current."), ...SETTINGS }),
    run: async a => { const m = await sim.simulate(a), b = m.o.b, mode = a.show || "heat", layer = layerOf(b, a.layer, mode === "current" && m.cur.spots[0] ? m.cur.spots[0].l : 0), p = draw(m, { mode, layer }); return { content: [{ type: "image", data: png(p).toString("base64"), mimeType: "image/png" }, { type: "text", text: mode === "heat" ? `${m.o.name}, ${b.layers[layer]}: temperature from ${m.s.ambient} °C (dark) to ${p.hi} °C (light), seen from the top. Labels give the warmest parts: the chip itself for regulators and diodes, the board under the others.` : `${m.o.name}, ${b.layers[layer]}: current density from ${JMIN} to ${JMAX} A/mm² on a log scale, seen from the top. Labels give the current as a share of the IPC-2221 guideline for a 10 °C rise.` }] }; } },
  { name: "save_review_pdf", title: "Save the review as a PDF", annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }, description: "Writes the review of a board as a PDF with pictures, on the computer where this server runs. Use it when the person asks for a report or PDF. Never replaces a file. Give the same settings as for simulate_board.",
    inputSchema: schema({ ...BOARD, output: text("Folder or .pdf file to write. Default: beside the board."), ...SETTINGS }), run: async a => { const m = await sim.simulate(a); return json({ saved: save(m.o, tr`-review.pdf`, a.output, () => pdf(m)), found: page.countText(m.review.list) || "no problems with these loads" }); } },
  { name: "compare_modes", title: "Compare operating modes", annotations: reads, description: "Calculates the final temperatures of a board in several operating modes, such as normal, idle and worst case, and puts them side by side: watts, board average, hottest part and chips past their limit. Takes seconds a mode, or a minute or more in all for large boards.",
    inputSchema: schema({ ...BOARD, modes: { ...MODES, description: MODES.description + " Default: Normal, Idle and Worst case." }, ...SETTINGS }), run: async a => { if (a.modes && !a.modes.length) throw new Trouble("Give at least one mode, or leave modes out."); return json(comparison(await sim.compare(a))); } },
  { name: "heat_over_time", title: "Heat over time", annotations: reads, description: "Runs a board through a series of operating modes and calculates how it warms up and cools down: how long until a chip passes its limit, how long it stays above it, and how long the board takes to settle. Use it for questions such as how long a load may run. Can add the heat map of one moment. Often takes ten seconds or more a step, longer for large boards.",
    inputSchema: schema({ ...BOARD, steps: { ...list("The series, in order, starting with the board as cold as the air. At most 40 steps with repeats.", { mode: { ...text("normal, idle, worst_case, off (no power), or the name of a mode in modes"), maxLength: 60 }, minutes: number("How long it lasts", 0.1, 10080) }, ["mode", "minutes"]), maxItems: 40 }, repeat: number("How many times to run the series. Default 1.", 1, 40), modes: MODES, picture_at_minute: number("Also draw the heat map near this moment. With the same settings, the finished calculation is reused.", 0, 1e6), layer: text("Copper layer of that picture, such as F.Cu, or top or bottom. Default: the top."), ...SETTINGS }, ["path", "steps"]),
    run: async a => {
      if (!a.steps.length) throw new Trouble("Give at least one step."); if (a.repeat && !Number.isInteger(a.repeat)) throw new Trouble("repeat must be a whole number."); const l = await sim.overTime(a), out = json(history(l)); if (a.picture_at_minute === undefined) return out;
      const m = sim.momentOf(l, a.picture_at_minute * 60), b = l.o.b, layer = layerOf(b, a.layer, 0), p = draw(m, { mode: "heat", layer }); out.content.push({ type: "image", data: png(p).toString("base64"), mimeType: "image/png" }, { type: "text", text: `${l.o.name}, ${b.layers[layer]}, after ${min(m.t)} minutes, mode ${m.mode}: temperature from ${m.s.ambient} °C (dark) to ${p.hi} °C (light), seen from the top. Labels give the warmest parts: the chip itself for regulators and diodes, the board under the others.` }); return out;
    } },
  { name: "board_diagram", title: "Explain how a board works", annotations: reads, description: "Reads a block diagram from a KiCad board: how power gets from each supply through each regulator, with currents, and which chips and connectors are joined by I²C, SPI, USB and other signals. Use it to explain how a board works, or before save_diagram.",
    inputSchema: schema({ ...BOARD, ...EDITS, ...SETTINGS }), run: async a => json(plan(await sim.chart(a))) },
  { name: "save_diagram", title: "Save the block diagram as PDF or SVG", annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }, description: "Draws the block diagram of a board and writes it as a PDF or SVG file, on the computer where this server runs. Never replaces a file. Give the same names, groups and settings as for board_diagram.",
    inputSchema: schema({ ...BOARD, format: { type: "string", enum: ["pdf", "svg"], description: "Default pdf." }, output: text("Folder, or file name with the ending of the format. Default: beside the board."), ...EDITS, ...SETTINGS }), run: async a => { const c = await sim.chart(a), ending = a.format || "pdf"; return json({ saved: save(c.o, tr`-diagram` + "." + ending, a.output, () => chartFile(c, ending)), blocks: c.d.blocks.length }); } },
];

/* Checks the arguments against the parts of JSON Schema used above. Returns what is wrong, or nothing. */
function wrong(v, s, at = "") {
  const here = at || "the arguments", type = Array.isArray(v) ? "array" : v === null ? "null" : typeof v; if (type !== s.type || (type === "number" && !Number.isFinite(v))) return `${here} must be ${s.type === "array" ? "a list" : `a${/^[ao]/.test(s.type) ? "n" : ""} ${s.type}`}`;
  if (s.enum && !s.enum.includes(v)) return `${here} must be one of ${s.enum.join(", ")}`; if (v < s.minimum || v > s.maximum) return `${here} must be from ${s.minimum} to ${s.maximum}`; if (type === "string" && (v.length < s.minLength || v.length > s.maxLength)) return `${here} is empty or too long`;
  if (type === "array") { if (v.length > s.maxItems) return `${here} is too long`; for (let i = 0; i < v.length; i++) { const e = wrong(v[i], s.items, `${at}[${i}]`); if (e) return e; } }
  if (type === "object") { for (const k of s.required) if (!Object.hasOwn(v, k)) return `${at ? at + "." : ""}${k} is missing`; for (const k of Object.keys(v)) { if (!Object.hasOwn(s.properties, k)) return `${at ? at + "." : ""}${k} is not known. Use ${Object.keys(s.properties).join(", ")}`; const e = wrong(v[k], s.properties[k], (at ? at + "." : "") + k); if (e) return e; } }
  return null;
}
module.exports = { TOOLS, wrong };
