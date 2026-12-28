"use strict";
if (typeof module !== "undefined") require("./i18n.js");
/* Turns the results into a review: what is wrong or dangerous, why it matters and what to do. Fixed rules, no AI.
   level: "danger" can damage the board or hurt someone, "problem" should be changed, "check" needs an answer from the designer. */
const LEVELS = { danger: "Danger", problem: "Problem", check: "Check" };
const RES_W = { "0201": 0.05, "0402": 0.063, "0603": 0.1, "0805": 0.125, "1206": 0.25, "1210": 0.5, "2010": 0.75, "2512": 1 };        // usual ratings by size, W at 70 °C

/* "1 danger, 2 problems", or nothing. */
function countText(list) {
  const n = k => list.filter(f => f.level === k).length, d = n("danger"), p = n("problem"), c = n("check");
  return [d && (d === 1 ? tr`1 danger` : tr`${d} dangers`), p && (p === 1 ? tr`1 problem` : tr`${p} problems`), c && (c === 1 ? tr`1 point to check` : tr`${c} points to check`)].filter(Boolean).join(", ");
}
function review({ board: b, heat, cur, rows, loads, tree, survey: s, own, state }) {
  const out = [], add = (level, title, what, why, fix, where = {}) => out.push({ level, title, what, why, fix, ...where });
  const T = v => v.toFixed(0) + " °C", A = a => a < 0.0995 ? (a * 1000).toFixed(0) + " mA" : a.toFixed(2) + " A", list = (l, n = 12) => l.length > n ? tr`${l.slice(0, n).join(", ")} and ${l.length - n} more` : l.length > 1 ? tr`${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}` : l.join("");
  const index = new Map(b.parts.map((p, i) => [p.ref, i])), at = r => ({ part: index.get(r) }), V = new Map(tree.rails.map(r => [r.net, r.volts])), feeder = new Map(s.edges.map(e => [e.i, e.kind])), temp = i => heat.under[i] ? heat.under[i].mean : null;

  // 1. parts against their limits
  for (const r of rows.filter(r => r.lim && r.isChip)) {
    const worse = r.range ? r.range[1] : r.t, over = r.t > r.lim, near = !over && (r.t > r.lim - 10 || worse > r.lim); if (!over && !near) continue; const kind = feeder.get(r.i), src = loads.src.get(r.ref), lin = kind === "reg";
    const assumed = src && (own ? (BASIS[r.ref] || [])[0] === "a" && trs(BASIS[r.ref][1]) : src.basis === "a" && src.note);
    add(over ? "danger" : "problem", over ? tr`${r.ref} runs past its temperature limit` : tr`${r.ref} is close to its temperature limit`,
      [tr`${r.ref} (${b.parts[r.i].val}) calculates to ${T(r.t)} while it turns ${r.watts.toFixed(2)} W into heat.`, own ? tr`Its limit is ${r.lim} °C.` : tr`The usual limit for such a part is ${r.lim} °C.`, near && tr`With 30 % worse cooling it would reach ${T(worse)}.`, assumed && tr`This rests on an assumption: ${assumed.replace(/\.$/, "")}.`].filter(Boolean).join(" "),
      over ? tr`Past its limit a chip can shut down, age quickly or fail, and a failed regulator can pass its full input voltage to the parts behind it.` : tr`There is little margin left for a hotter day, dust or a part that draws more than expected.`,
      lin ? tr`Give its heat pad more copper and a group of vias to the ground plane if that pad is ground, lower the voltage it is fed from, or use a switching regulator.` : kind === "D" || /^D/.test(r.ref) ? tr`Use a diode with a lower voltage drop or a larger package, and widen the copper on its pads.` : tr`Give its heat pad more copper and vias, and move other warm parts away from it.`, at(r.ref));
  }
  const air = rows.filter(r => r.lim && !r.isChip && r.t > r.lim).sort((p, q) => q.t - q.lim - p.t + p.lim);
  if (air.length) add("problem", air.length === 1 ? tr`1 part sits on board hotter than the air it is rated for` : tr`${air.length} parts sit on board hotter than the air they are rated for`, `${list(air.map(r => tr`${r.ref} (board ${T(r.t)}, rated for ${r.lim} °C air)`))}.`, tr`The rating is for the air around the part, so this is a warning and not proof of a fault. Parts used above their rated temperature may misbehave or wear out early.`, tr`Lower the air temperature around the board, cut the heat of nearby parts, or choose versions rated for a higher temperature.`, { parts: air.map(r => r.i) });

  // 2. the board material and hot surfaces
  let top = -1; for (let i = 0; i < heat.T.length; i++) if (heat.area[i % (heat.nx * heat.ny)] && (top < 0 || heat.T[i] > heat.T[top])) top = i;
  const spot = { x: heat.x0 + (top % heat.nx + 0.5) * heat.cell, y: heat.y0 + (Math.floor(top % (heat.nx * heat.ny) / heat.nx) + 0.5) * heat.cell, l: Math.floor(top / (heat.nx * heat.ny)) }, hot = heat.T[top];
  let near = "", far = 8; b.parts.forEach(p => { const d = Math.hypot(p.x - spot.x, p.y - spot.y); if (d < far && loads.src.has(p.ref)) { far = d; near = p.ref; } });
  if (hot > 105) add(hot > 130 ? "danger" : "problem", tr`The board itself reaches ${T(hot)}`, near ? tr`The hottest place is by ${near}, at ${spot.x.toFixed(1)}, ${spot.y.toFixed(1)} mm on ${b.layers[spot.l]}.` : tr`The hottest place is at ${spot.x.toFixed(1)}, ${spot.y.toFixed(1)} mm on ${b.layers[spot.l]}.`, hot > 130 ? tr`Ordinary FR-4 softens at about 130 to 140 °C. Copper can lift, vias can crack and the board can char over time.` : tr`FR-4 darkens and weakens slowly when it stays this hot, and solder joints there age faster.`, tr`Spread the heat over more copper, or reduce the heat made at that place.`, spot);
  if (hot > 70) add("check", tr`Surfaces can burn skin`, tr`Parts of the board pass 70 °C, up to ${T(hot)}, with the air at ${state.ambient} °C.`, tr`Touching metal or parts this hot can burn within about a second.`, tr`Let the board cool before servicing it, and add a hot surface warning where someone can reach it.`);

  // 3. copper that carries too much
  const nets = new Map(); for (const p of cur.spots) if (p.use > 1) { const k = p.net + (p.kind === "via" ? "|via" : ""); if (!nets.has(k)) nets.set(k, []); nets.get(k).push(p); }
  for (const l of nets.values()) {
    const w = l.reduce((p, q) => q.use > p.use ? q : p), rise = 10 * w.use ** (1 / 0.44), via = w.kind === "via";
    add(rise > 30 ? "danger" : "problem", via ? tr`Too few vias on ${w.net}` : tr`Copper on ${w.net} is too narrow for its current`, via ? tr`One ${w.width.toFixed(1)} mm via carries ${A(w.amps)}, which is ${(w.use * 100).toFixed(0)} % of the IPC-2221 guideline for a 10 °C rise.` : tr`${A(w.amps)} passes through ${w.width.toFixed(2)} mm of copper on ${b.layers[w.l]}. That is ${(w.use * 100).toFixed(0)} % of the IPC-2221 guideline for a 10 °C rise, or roughly ${T(rise)} warmer than the board around it.`,
      (rise > 30 ? tr`Copper this overloaded can overheat, lift from the board or burn open like a fuse.` : tr`It runs warm, wastes voltage and heats the parts next to it.`) + (via ? "" : " " + tr`A short neck between wide copper stays cooler than this figure.`),
      via ? tr`Place at least ${Math.ceil(w.use)} vias side by side there.` : tr`Widen it to about ${(w.width * w.use ** (1 / 0.725)).toFixed(1)} mm, use thicker copper, or run the same net on a second layer as well.`, { x: w.x, y: w.y, l: w.l, net: w.net });
  }
  for (const d of cur.drops) { const v = V.get(d.net); if (!v || isGround(d.net)) continue; const p = d.drop / v; if (p > 0.03) add(p > 0.05 ? "problem" : "check", tr`${d.net} loses voltage on the way`, tr`${d.pin} receives ${(d.drop * 1000).toFixed(0)} mV less than the start of the net, ${(p * 100).toFixed(1)} % of ${+v.toFixed(2)} V.`, tr`Many chips accept only 5 % away from their nominal voltage, and the regulator's own error uses part of that.`, tr`Widen the track to that pin or feed it from a plane.`, { net: d.net, ...at(d.pin.split(".")[0]) }); }

  // 4. ratings written in the part values
  b.parts.forEach((p, i) => {
    if (p.dnp) return; const P = s.at[i], v = P.map(q => V.get(b.nets[q.net])).filter(x => x !== undefined);
    if (/^C\d/i.test(p.ref) && v.length && P.some(q => s.gnd[q.net])) { const m = /(?:^|[\s/_-])(\d+(?:[.,]\d+)?)\s*V(?:DC)?\b/i.exec(p.val), u = Math.max(...v), r = m && +m[1].replace(",", "."), pol = /^CP|tantal|elec/i.test(p.fp.split(":").pop() + p.val);
      if (r && u > r) add("danger", tr`${p.ref} has too low a voltage rating`, tr`${p.ref} (${p.val}) sits on ${u} V.`, tr`A capacitor above its rated voltage can short, and electrolytic or tantalum types can burst or burn.`, tr`Use one rated for at least ${Math.ceil(u * 1.5)} V.`, { part: i }); else if (r && u > (/tantal/i.test(p.val + p.fp) ? 0.5 : 0.8) * r) add("problem", tr`${p.ref} has little voltage margin`, tr`${p.ref} (${p.val}) sits on ${u} V.`, /tantal/i.test(p.val + p.fp) ? tr`Tantalum capacitors can catch fire on a surge. Using them at no more than half their rating is the usual rule.` : tr`A surge or a supply at the top of its range could exceed the rating.`, tr`Use one rated for at least ${Math.ceil(u * (/tantal/i.test(p.val + p.fp) ? 2 : 1.5))} V.`, { part: i });
      if (pol && !/tantal|EIA-/i.test(p.val + p.fp) && temp(i) > 85) add("problem", tr`${p.ref} ages quickly in this heat`, tr`The board under this electrolytic capacitor is at ${T(temp(i))}.`, tr`The life of an electrolytic capacitor halves for about every 10 °C. Many are rated for only 1,000 to 2,000 hours at 105 °C, and some only for 85 °C.`, tr`Move it to a cooler place, or use a long-life 105 or 125 °C type or a polymer capacitor.`, { part: i }); }
    const size = /_(0201|0402|0603|0805|1206|1210|2010|2512)_/.exec(p.fp), w = loads.src.get(p.ref); if (/^R\d/i.test(p.ref) && size && w && temp(i) !== null) { const full = RES_W[size[1]], ok = full * Math.max(0, Math.min(1, (155 - temp(i)) / 85)); if (w.watts > 0.6 * ok) add(w.watts > ok ? "danger" : "problem", w.watts > ok ? tr`${p.ref} is overloaded` : tr`${p.ref} is close to its power rating`, tr`It turns ${w.watts.toFixed(3)} W into heat. A usual ${size[1]} resistor may take ${ok.toFixed(3)} W with the board at ${T(temp(i))}.`, tr`An overloaded resistor drifts, discolours the board and can burn open.`, tr`Use a larger size, or share the power between two resistors.`, { part: i }); }
    const f = /(\d+(?:\.\d+)?)\s*(m?)A\b/i.exec(p.val), e = /^F\d/i.test(p.ref) && tree.rails.find(r => r.from === p.ref); if (f && e) { const r = +f[1] * (f[2] ? 1e-3 : 1), ptc = /PTC|poly|reset/i.test(p.val + p.fp), ok = r * (ptc ? Math.max(0.2, 1 - Math.max(0, temp(i) - 23) * 0.0075) : 0.75); if (e.amps > ok) add("problem", tr`${p.ref} may trip in normal use`, ptc ? tr`${A(e.amps)} flows through a ${A(r)} fuse whose board is at ${T(temp(i))}.` : tr`${A(e.amps)} flows through a ${A(r)} fuse.`, ptc ? tr`A resettable fuse trips at a lower current when it is hot.` : tr`Fuses are meant to run at no more than about 75 % of their rating.`, tr`Choose a higher rating that still protects the copper behind it.`, { part: i }); }
  });

  // 5. protection where power comes in
  for (const u of tree.totals) {
    const ref = u.pin.split(".")[0], i = index.get(ref), text = b.parts[i].val + b.parts[i].fp; if (/USB/i.test(text) || u.volts < 3) continue;
    const chain = [u.net]; for (let k = 0; k < chain.length; k++) for (const r of tree.rails) if (r.up === chain[k] && /^(F|D|FB|L|Q|R|JP|SW)/i.test(r.from || "") && !chain.includes(r.net)) chain.push(r.net); const by = re => tree.rails.some(r => chain.includes(r.net) && re.test(r.from || ""));
    const other = s.at[i].map(p => b.nets[p.net]), tvs = b.parts.some((p, k) => /TVS|SMBJ|SMAJ|SMCJ|SM15T|P6KE|1\.5KE|varistor|MOV|14D\d|10D\d/i.test(p.val + p.fp) && s.at[k].some(q => chain.includes(b.nets[q.net]) || other.includes(b.nets[q.net]) && !s.gnd[q.net]));
    if (!by(/^F\d/i)) add("problem", tr`No fuse at ${ref}`, tr`I found no fuse between ${u.pin} and the rest of the board.`, tr`If a part shorts, the supply can feed the full fault current into the board. Copper can burn and start a fire.`, tr`Add a fuse or a resettable fuse close to the connector, unless the supply itself limits the current.`, { part: i });
    if (u.volts >= 5 && !by(/^[DQ]\d/i)) add("check", tr`No reverse polarity protection at ${ref}`, tr`I found no diode or transistor in series with the input.`, tr`If the wires are swapped, the reversed voltage can destroy the board.`, tr`Add a series Schottky diode or a P-channel MOSFET, or use a connector that fits only one way.`, { part: i });
    if (u.volts >= 9 && !tvs) add("check", tr`No surge protection at ${ref}`, tr`I found no surge suppressor on the input, going by part names.`, tr`Long cables, motors and relays cause voltage spikes that can break the first regulator.`, tr`Add a surge suppressor diode rated a little above ${u.volts} V.`, { part: i });
  }

  // 6. relay contacts that might switch mains
  for (const g of b.gaps || []) if (g.mm !== null && g.mm < 8) add(g.mm < 5 ? "danger" : "check", g.mm < 5 ? tr`${g.ref} is not safe for mains voltage` : tr`Check the spacing at ${g.ref} before switching mains`, tr`Along the surface of ${b.layers[g.l]}, copper on the contacts of ${g.ref} comes within ${g.mm.toFixed(1)} mm of ${trs(g.other)}.`, (g.mm < 5 ? tr`At 230 V, safety standards such as IEC 62368-1 usually ask for about 5 mm along the surface between mains and parts people can touch. With less, mains could jump to the low voltage side and give a deadly shock.` : tr`At 230 V, about 5 mm along the surface is the usual need, and up to 8 mm where dirt or damp can settle.`) + " " + tr`At 50 V or less this distance is no concern.`, g.mm < 5 ? tr`Switch only low voltage with ${g.ref}, or widen the gap and add a slot. Have the design checked before it is connected to mains.` : tr`Confirm the voltage it switches and the standard that applies.`, { x: g.x, y: g.y, l: g.l });
  if (own) for (const f of EXAMPLE_TEXT.findings(state)) add(...f);

  // 7. what the result does not know
  const open = [];
  if (!own) { const g = tree.rows.filter(r => r.basis === "g"); if (g.length) open.push(tr`The current of ${list([...new Set(g.map(r => `${r.ref} (${r.val})`))], 8)} is a guess.`); const u = tree.rails.filter(r => r.unknown && r.amps > 0); if (u.length) open.push(tr`The voltage of ${list(u.map(r => r.net))} is not stated on the board.`); for (const x of state.supplies) if (x.sure === false) open.push(tr`The supply voltage at ${x.pin}, ${x.volts} V, is a guess.`); if (tree.dark.length) open.push(tree.dark.length > 1 ? tr`Nothing powers ${list(tree.dark)}, so parts on those nets are left out.` : tr`Nothing powers ${list(tree.dark)}, so parts on that net are left out.`); open.push(...tree.issues); if (!tree.totals.length) open.push(tr`No supply is set, so no heat or current was calculated.`); if (tree.rows.some(r => r.basis === "n")) open.push(tr`Connectors carry no current unless one was entered under Power.`); }
  open.push(...cur.failed); if (b.unfilled) open.push(b.unfilled === 1 ? tr`1 zone has no filled copper in the file, so copper is missing from the result.` : tr`${b.unfilled} zones have no filled copper in the file, so copper is missing from the result.`);
  if (b.check) { if (b.check.missing.length) open.push(tr`In the schematic but not on the board: ${list(b.check.missing)}.`); if (b.check.changed.length) open.push(tr`Different values on the board and in the schematic: ${list(b.check.changed, 6)}.`); }
  const order = Object.keys(LEVELS); out.sort((p, q) => order.indexOf(p.level) - order.indexOf(q.level)); out.forEach((f, i) => { f.n = i + 1; }); return { list: out, open };
}

/* The review as a PDF. pics: [{title, note, w, h, and jpeg or pixels (RGB, deflated)}] */
function reviewPdf({ name, when, lines, result, pics, hottest, method }) {
  const d = new Pdf(), L = 48, R = 547, W = R - L, soft = [0.37, 0.36, 0.34], tint = { danger: [0.70, 0.15, 0.12], problem: [0.62, 0.36, 0], check: [0.16, 0.33, 0.6] }; let y;
  const page = () => { d.page(); y = 56; }, room = h => { if (y + h > 786) page(); };
  const para = (t, { size = 10, bold = false, color, x = L, gap = 5, lead = 1.38 } = {}) => { for (const l of Pdf.wrap(t, size, bold, R - x)) { room(size * lead); y += size * lead; d.put(l, x, y, size, { bold, color }); } y += gap; }, tall = (t, size, bold, x) => Pdf.wrap(t, size, bold, R - x).length * size * 1.38;
  const head = (t, need = 60) => { room(need + 34); y += 16; para(t, { size: 14, bold: true, gap: 4 }); };
  page(); para(tr`Board review: ${name}`, { size: 22, bold: true, gap: 4, lead: 1.2 }); para(when, { color: soft, gap: 8 }); for (const l of lines) para(l, { gap: 2 }); y += 6;
  const found = countText(result.list);
  para(found ? tr`Found: ${found}.` : tr`No problems were found with these loads.`, { size: 13, bold: true, gap: 6 });
  const show = p => { const k = Math.min(W / p.w, 330 / p.h), w = p.w * k, h = p.h * k; room(h + 40); para(p.title, { bold: true, gap: 4 }); d.picture(p.jpeg || p.pixels, p.w, p.h, L, y, w, h, p.jpeg ? "DCTDecode" : "FlateDecode"); y += h + 2; para(p.note, { size: 9, color: soft, gap: 10 }); };
  if (pics[0]) show(pics[0]);
  if (result.list.length) head(tr`What was found`, 90);
  for (const f of result.list) {
    const X = L + 26, text = [f.what, tr`Why it matters:` + " " + f.why, tr`What to do:` + " " + f.fix]; room(Math.min(700, 40 + text.reduce((a, t) => a + tall(t, 10, false, X) + 4, tall(f.title, 11.5, true, X))));
    y += 6; d.box(L, y + 2, 18, 16, tint[f.level]); d.put(String(f.n), L + 9 - Pdf.width(String(f.n), 10, true) / 2, y + 13.5, 10, { bold: true, color: [1, 1, 1] }); para(trs(LEVELS[f.level]), { x: X, size: 9, bold: true, color: tint[f.level], gap: 0 }); para(f.title, { x: X, size: 11.5, bold: true, gap: 3 }); for (const t of text) para(t, { x: X, gap: 4 }); y += 4;
  }
  for (const p of pics.slice(1)) show(p);
  if (result.open.length) { head(tr`Not certain`); for (const t of result.open) { room(16); d.put("•", L + 2, y + 13.8, 10); para(t, { x: L + 14, gap: 3 }); } }
  if (hottest.length) { head(tr`Warmest parts`, 80); const cols = [L, L + 74, L + 300, L + 390], row = (c, o) => { room(17); y += 15; c.forEach((t, i) => { let s = String(t); while (s.length > 3 && Pdf.width(s, 9.5, o.bold) > (cols[i + 1] || R) - cols[i] - 8) s = s.slice(0, -2) + "…".slice(0, 1); d.put(s, cols[i], y, 9.5, o); }); d.box(L, y + 4, W, 0.5, [0.85, 0.85, 0.83]); }; row([tr`Part`, tr`Value`, tr`Temperature`, tr`Limit`], { bold: true }); for (const h of hottest) row(h, {}); y += 8; }
  head(tr`How this was worked out`, 30); for (const t of method) { room(16); d.put("•", L + 2, y + 13.8, 10); para(t, { x: L + 14, gap: 3 }); }
  d.pages.forEach((p, i) => { d.at = p; const t = tr`Page ${i + 1} of ${d.pages.length}`; d.put(Pdf.wrap(tr`Board review: ${name}`, 8.5, false, 380)[0], L, 815, 8.5, { color: soft }); d.put(t, R - Pdf.width(t, 8.5), 815, 8.5, { color: soft }); }); return d.bytes(tr`Board review: ${name}`, language());
}
if (typeof module !== "undefined") module.exports = { review, reviewPdf, LEVELS };
