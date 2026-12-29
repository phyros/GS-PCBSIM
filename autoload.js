"use strict";
if (typeof module !== "undefined") require("./i18n.js");
/* Works out how a board is powered from its pin names, part values and net names.
   survey(b) reads what each part does. build(b, survey, plan) follows the power from the supplies the person confirmed,
   and returns the heat of every part and the current at every pad, in the form engine.js takes. */

const last = n => n.split("/").filter(Boolean).pop() || "";
const isGround = n => /^((P|A|D|S|C|E|USB_?|CHASSIS_?|EXT_?)?GND(A|D|S|REF|PWR|IO|\d|_\w+)*|V(SS|EE)[A-Z]?\d*|0V|EARTH|GROUND)$/i.test(last(n));
function voltsInName(n) {
  if (/^(Net-\(|unconnected-)/.test(n)) return null; const s = last(n).toUpperCase().replace(/(\d),(\d)/g, "$1.$2"); let m;
  if (/(EN|SENSE|PG|GOOD|FB|DET|MON|ADC|SEL)$/.test(s)) return null;
  if ((m = /(?:^|[^A-Z0-9.]|[A-Z_])(\d{1,2})V(\d{1,2})(?!\d)/.exec(" " + s))) return +(m[1] + "." + m[2]);
  if ((m = /(\d{1,2}(?:\.\d+)?)V/.exec(s))) return +m[1];
  if ((m = /^\+?(\d{1,2}\.\d{1,2})(?=[_.]|$)/.exec(s))) return +m[1];          // 3.3_A
  if (/^V?USB$|VBUS/.test(s)) return 5;
  return null;
}
function ohms(v) {
  const s = String(v).replace(/\s|ohms?|Ω|Ω/gi, "").replace(",", "."), m = /^(\d*\.?\d*)([mRrkKM]?)(\d*)/.exec(s); if (!m || (!m[1] && !m[3])) return null;
  const k = { m: 1e-3, R: 1, r: 1, k: 1e3, K: 1e3, M: 1e6, "": 1 }[m[2]]; return +(m[1] + (m[3] && m[2] ? "." + m[3] : "") || 0) * k;
}
function voltsInValue(v) {
  let m; if ((m = /(\d)V(\d)/i.exec(v)) || (m = /[-_ ](\d{1,2})[.,](\d)/.exec(v))) return +(m[1] + "." + m[2]);
  if ((m = /78[LMT]?(05|06|08|09|12|15|24)/i.exec(v))) return +m[1];
  if ((m = /\D\w*?(12|15|18|25|28|30|33|50)(?=\D*$)/.exec(v))) return +m[1] / 10; return null;
}
/* Typical working currents in mA. From general knowledge of the parts, so each is shown as a value to check. */
const KNOWN = [[/ESP32-?S3/i, 340, "Wi-Fi transmitting"], [/ESP32-?C[36]/i, 335, "Wi-Fi transmitting"], [/ESP32/i, 239, "Wi-Fi transmitting, average"], [/ESP8266|ESP-?12/i, 170, "Wi-Fi transmitting"], [/nRF(52|53|54|91)|BL54|NINA|RAK4/i, 10, "radio on"], [/SIM(7|8)\d\d|BG9\d|EC2\d|A76\d\d/i, 500, "cellular, average while sending"],
  [/W5500/i, 132, ""], [/W5100/i, 150, ""], [/LAN87[24]\d|DP838\d\d|KSZ80|RTL8201/i, 60, ""], [/ENC28J60/i, 160, ""], [/RP2040|RP2350/i, 50, ""], [/STM32[HF]7/i, 200, ""], [/STM32F4|STM32G4/i, 90, ""], [/STM32/i, 35, ""], [/ATSAM|SAMD/i, 15, ""], [/ATMEGA|ATTINY|PIC1/i, 12, ""], [/MCF5|LPC|MK\d/i, 80, ""],
  [/ICE40|XC6S|XC7|EP4CE|10M\d|LFE5|XCR3/i, 150, "depends on the design"], [/CP210|FT232|FT231|CH34\d|MCP2200/i, 15, ""], [/FT2232|FT4232/i, 70, ""], [/USB25\d\d|FE1\.1|XR224|GL85|TUSB/i, 90, "hub"], [/micro ?SD|SD[_ ]?card|DM3/i, 200, "writing"], [/OLED|SSD13/i, 30, ""], [/LCD|TFT|ILI9/i, 80, ""], [/W25Q|AT25|MX25|GD25|IS25/i, 15, ""], [/WS2812|SK6812/i, 36, "all colours on"],
  [/MAX485|SN65HVD|SP3485|THVD/i, 30, "driving the bus"], [/MCP25[56]|TJA10|82C251/i, 40, "driving the bus"], [/MAX2?32\d\d?|MAX202|SP32/i, 10, ""], [/SN74|74(HC|LVC|AHC|LV|CB)|TXU|TXB|TXS|NC7/i, 1, ""], [/TCA|PCA9|PCF85|MCP23|DS3231|SHT|BME|BMP|AT24|24LC|TPS38|LM75/i, 0.5, ""], [/MHz|oscillator|TCXO/i, 15, ""], [/MPU-?\d|LSM|ICM|BNO/i, 4, ""]];
const RELAY = [[/G5Q/i, 80], [/SRD-|JQC|SLA-/i, 75], [/G6K|EC2|TQ2/i, 25], [/G5V|G5LE|G2R/i, 80]];
const CHARGER = /BQ24\d|BQ25\d|MCP7383|LTC40|MAX77|IP5306/i, LEDV = 2, OPTO = /LTV|PC8\d\d|TLP|EL8\d\d|6N1|G?AQY|AQV|MOC30|CPC1|VO\d{3}/i;

/* Junction or body to board, °C/W, typical for the package. */
function package_(b, i, pads) {
  const f = b.parts[i].fp, tot = {}; let sum = 0; for (const p of pads) if (!p.bare) { const a = p.w * p.h; tot[p.n] = (tot[p.n] || 0) + a; sum += a; }
  const [big, a] = Object.entries(tot).sort((p, q) => q[1] - p[1])[0] || ["", 0], tab = a > 0.35 * sum && Object.keys(tot).length > 2 ? [big] : null;
  const t = /SOT-?223/i.test(f) ? 12 : /TO-?26[38]/i.test(f) ? 2 : /TO-?252|DPAK/i.test(f) ? 3 : /SOT-?89/i.test(f) ? 15 : /SOT-?23|SOT-?353|SC-?70|TSOT|SOT-?5/i.test(f) ? 60 : /D_SMA|SMA\b/i.test(f) ? 25 : /SMB/i.test(f) ? 20 : /SMC/i.test(f) ? 14 : /SOD|0402|0603/i.test(f) ? 60
    : tab && /QFN|DFN|SON|EP|PowerPAD/i.test(f) ? (sum < 4 ? 35 : sum < 15 ? 12 : 5) : /QFP/i.test(f) ? 25 : /TSSOP|MSOP|SSOP/i.test(f) ? 45 : /SOIC|SOP|SO-8/i.test(f) ? 40 : /WROOM|WROVER|MODULE/i.test(f) ? 5 : 15;
  return { theta: t, ...(tab ? { pads: tab } : {}) };
}

function survey(b) {
  const at = b.parts.map(() => []); for (const p of b.pads) if (!p.bare && p.n !== "") at[p.c].push(p);
  const onNet = b.nets.map(() => []); for (const p of b.pads) if (!p.bare && p.n !== "" && p.net) onNet[p.net].push(p);
  const nm = p => { let f = (p.f || "").replace(/[{}]/g, "").replace(/V_CC/, "VCC").replace(/V_DD/, "VDD"); const t = "_" + p.n; return (f.endsWith(t) ? f.slice(0, -t.length) : f).toUpperCase(); };
  const gnd = b.nets.map(isGround), id = p => b.parts[p.c].ref + "." + p.n, netName = p => b.nets[p.net];
  const edges = [], loads = [], conns = [], isRail = b.nets.map((n, k) => k > 0 && !gnd[k] && (onNet[k].some(p => /^power_/.test(p.t || "")) || (voltsInName(n) !== null && onNet[k].length > 1)));
  const pure = new Set(), notes = [];
  b.parts.forEach((part, i) => {
    const P = at[i], v = part.val || "", pre = (/^[A-Z]+/i.exec(part.ref) || [""])[0].toUpperCase(), nets = [...new Set(P.map(p => p.net).filter(n => n && !/^unconnected-/.test(b.nets[n])))]; const plug = /^(J|P|CN|X|CON|USB|BT|B|BAT|TB|BUS|JP|H)$/.test(pre); if ((part.dnp && !plug) || !nets.length || (nets.length < 2 && !plug)) return;
    const live = p => p.net && !gnd[p.net] && !/^unconnected-/.test(netName(p)), by = re => P.filter(p => live(p) && re.test(nm(p)));
    const gp = P.filter(p => p.net && gnd[p.net]), led = pre === "LED" || (pre === "D" && (/LED/i.test(part.fp + v) || /\b(red|green|yellow|blue|white|amber|orange)\b/i.test(v)));
    if (/^(JP|SJ|SW|S|SW_\w*)$/.test(pre) && nets.length === 2 && !gnd[nets[0]] && !gnd[nets[1]]) { const [p, q] = nets.map(n => P.filter(x => x.net === n)); if (p.length && q.length && nets.every(n => !/^unconnected-/.test(b.nets[n]))) edges.push({ i, kind: "J", a: p, z: q, two: true }); return; }
    if (plug && pre !== "JP" && !/MHz/i.test(v)) { if (pre !== "H") conns.push({ i, pads: P }); if (part.dnp || !KNOWN.some(k => k[0].test(v + " " + part.fp)) || pre === "BT" || pre === "B") { for (const n of nets.filter(n => isRail[n])) loads.push({ i, net: n, pins: P.filter(p => p.net === n), gnd: gp, kind: "connector" }); return; } }
    if (led || pre === "C" || /TVS|ESD|SMBJ|SMAJ|P6KE|USBLC|TPD\d|PRTR|varistor/i.test(v) || /^(TP|MH|LOGO|SW|S|Y|FID)$/.test(pre) && !P.some(p => /^power_/.test(p.t || ""))) return;
    if (nets.length === 2 && /^(F|FB|L|R|D|FUSE)$/.test(pre)) {
      const [p, q] = nets.map(n => P.filter(x => x.net === n)); if (pre === "R") { const r = ohms(v); if (r === null || r > 1) return; edges.push({ i, kind: "R", r, a: p, z: q, two: true }); return; }
      if (pre === "D") { const A = P.filter(x => nm(x) === "A" || (!x.f && x.n === "2")), K = P.filter(x => nm(x) === "K" || (!x.f && x.n === "1")); if (A.length && K.length) edges.push({ i, kind: "D", a: A, z: K }); return; }
      if (!gnd[nets[0]] && !gnd[nets[1]]) edges.push({ i, kind: pre === "L" ? "L" : pre === "FB" ? "FB" : "F", a: p, z: q, two: true }); return;
    }
    if (pre === "Q" || pre === "T") { const D = by(/^D\d*$/), S = by(/^S\d*$/); if (D.length && S.length && isRail[D[0].net] && isRail[S[0].net] && D[0].net !== S[0].net) edges.push({ i, kind: "Q", a: S, z: D, two: true }); return; }
    if (pre === "K" || pre === "RL" || pre === "RLY") { if (!OPTO.test(v)) { const c = P.find(p => isRail[p.net]); if (c) { const o = P.filter(p => p.net !== c.net).find(p => onNet[p.net].some(x => x.c !== i && /^(Q|U|T|D)/.test(b.parts[x.c].ref))); loads.push({ i, net: c.net, pins: [c], gnd: [], via: o, kind: "relay" }); } } return; }
    // chips: supplies in, supplies out
    const sw = by(/^(SW|LX|PH|PHASE)\d*$/), minus = P.filter(p => /^-V?OUT/.test(nm(p))), out0 = P.filter(p => live(p) && (p.t === "power_out" || /^\+?(V?OUT|VO|VREG_?VOUT)\d*$/.test(nm(p))) && !minus.includes(p) && !sw.includes(p));
    const named = by(/^\+?(P?V?IN|VI|VREGIN|VREG_IN|PVIN|AVIN|VCC5|VIN[AB]?)\d*$/).concat(P.filter(p => live(p) && nm(p) === "D" && out0.length)), other = P.filter(p => live(p) && p.t === "power_in" && !out0.some(o => o.net === p.net)), inn = named.length ? named : other;
    if (/MHz|oscillator|TCXO/i.test(v + part.fp)) out0.length = 0;
    const heavy = KNOWN.find(k => k[0].test(v + " " + part.fp)); let conv = false;
    if (sw.length) {
      const coil = [...onNet[sw[0].net]].map(p => p.c).find(c => /^L\d/i.test(b.parts[c].ref)), D = onNet[sw[0].net].find(p => /^D\d/i.test(b.parts[p.c].ref) && at[p.c].some(q => gnd[q.net]));
      if (coil !== undefined && inn.length) {
        const far = at[coil].filter(p => p.net !== sw[0].net), boost = far.length && inn.some(p => p.net === far[0].net), dUp = onNet[sw[0].net].map(p => at[p.c]).find((q, k) => /^D\d/i.test(b.parts[onNet[sw[0].net][k].c].ref) && q.some(x => nm(x) === "A" && x.net === sw[0].net));
        const z = boost ? (out0.length ? out0 : dUp ? dUp.filter(x => nm(x) === "K") : []) : far;
        if (z.length) { edges.push({ i, kind: "conv", a: inn, z, sw, coil, near: at[coil].filter(p => p.net === sw[0].net), catch: D, boost, g: gp }); conv = true; }
      }
    }
    const cell = CHARGER.test(v) ? by(/^V?BATT?\d*$/) : [], out = cell.length ? out0.filter(p => p.net !== cell[0].net) : [];
    if (cell.length && inn.length) {                            // a battery charger: the input feeds the system and the battery, and the battery feeds the system when there is no input
      if (out.length) edges.push({ i, kind: "reg", a: inn, z: out, g: gp, minus: [], guess: 4.4 }, { i, kind: "J", a: cell, z: out });
      edges.push({ i, kind: "reg", a: inn, z: cell, g: gp, minus: [], guess: 3.7 }); conv = true;
    }
    const l1 = by(/^L1$/), l2 = by(/^L2$/);
    if (!conv && l1.length && l2.length && out0.length && inn.length) {      // buck-boost with its coil between two pins
      const coil = onNet[l1[0].net].map(p => p.c).find(c => /^L\d/i.test(b.parts[c].ref) && at[c].some(p => p.net === l2[0].net));
      if (coil !== undefined) { edges.push({ i, kind: "conv", a: inn, z: out0, sw: l1, coil, near: [], boost: true, g: gp }); conv = true; }
    }
    if (!conv && out0.length && inn.length) {
      for (const n of new Set(out0.map(p => p.net))) { const z = out0.filter(p => p.net === n), a = inn.filter(p => p.net !== n); for (const m of new Set(a.map(p => p.net))) edges.push({ i, kind: minus.length ? "iso" : "reg", a: a.filter(p => p.net === m), z, g: gp, minus }); }
      conv = P.length <= 12 && !heavy && !/^X|^Y/.test(pre);
    }
    if (conv) { pure.add(i); return; }
    const sup = P.filter(p => live(p) && (p.t ? p.t === "power_in" : /^(A|D|P|IO|USB_?)?V(CC|DD|IO|BUS|S)[A-Z]*\d*$/.test(nm(p))));
    if (!sup.length && gp.length && !P.some(p => p.f || p.t)) sup.push(...P.filter(p => live(p) && isRail[p.net]));      // no pin names at all: go by the nets
    if (!sup.length) return;
    for (const n of new Set(sup.map(p => p.net))) loads.push({ i, net: n, pins: sup.filter(p => p.net === n), gnd: gp, kind: "chip", share: sup.filter(p => p.net === n).length / sup.length });
  });
  return { at, onNet, nm, gnd, id, edges, loads, conns, isRail, notes };
}

/* The nets a supply reaches, in order, with what feeds each one. */
function reach(b, s, supplies, volts = {}) {
  const V = new Map(), feed = new Map(), order = [], vn = k => volts[b.nets[k]] ?? voltsInName(b.nets[k]);
  for (const u of supplies) { const k = b.nets.indexOf(u.net); if (k > 0 && !V.has(k)) { V.set(k, u.volts); order.push(k); } }
  const unknown = new Set();
  for (let q = 0; q < order.length; q++) for (const e of s.edges) for (const back of e.two ? [0, 1] : [0]) {
    const a = back ? e.z : e.a, z = back ? e.a : e.z, k = order[q], t = z[0].net; if (!a.some(p => p.net === k) || V.has(t) || s.gnd[t]) continue;
    if (e.kind === "L" && s.edges.some(c => c.coil === e.i)) continue;                       // the converter's own coil
    const vin = V.get(k); let v = vn(t);
    if (v === null) { if (e.kind === "D") v = vin - 0.5; else if (["R", "F", "FB", "L", "Q", "J"].includes(e.kind)) v = vin; else if (e.guess) { unknown.add(t); v = Math.min(vin, e.guess); } else { v = voltsInValue(b.parts[e.i].val); if (v === null || (v > vin && !e.boost)) { unknown.add(t); v = vin; } } }
    V.set(t, v); feed.set(t, { e, a: a.filter(p => p.net === k), z, from: k }); order.push(t);
  }
  return { V, feed, order, unknown };
}

/* Best guess of where power comes in. */
function guessSupply(b, s) {
  const best = [];
  for (const c of s.conns) {
    const part = b.parts[c.i], text = part.val + " " + part.fp, usb = /USB/i.test(text), seen = new Set();
    for (const p of c.pads) {
      if (!p.net || s.gnd[p.net] || seen.has(p.net) || /^unconnected-/.test(b.nets[p.net])) continue; seen.add(p.net);
      const net = b.nets[p.net], r = reach(b, s, [{ net, volts: 5 }]); if (r.order.length < 2 && !s.isRail[p.net]) continue;
      const fed = s.edges.some(e => e.z.some(q => q.net === p.net) && !e.two && e.kind !== "D"), span = /(\d+)\s*(?:-|–|to|\.\.)\s*(\d+)\s*V/i.exec(part.val), one = /(\d+(?:\.\d+)?)\s*V/i.exec(part.val);
      const volts = voltsInName(net) ?? (span ? (+span[1] <= 24 && +span[2] >= 24 ? 24 : +span[2]) : one ? +one[1] : usb ? 5 : /BAT|cell|JST_PH/i.test(text + net) ? 3.7 : 12), sure = voltsInName(net) !== null || usb || !!one;
      const drawn = s.loads.filter(l => r.V.has(l.net) && l.kind !== "connector").length, hint = /DC|PWR|POWER|JACK|BARREL|V ?IN|SUPPLY|HOST/i.test(text + " " + net) ? 1.5 : 0;
      best.push({ net, pin: s.id(p), volts, sure, score: drawn + r.order.length + hint + (usb ? 1 : 0) - (fed ? 1000 : 0) });
    }
  }
  best.sort((p, q) => q.score - p.score); return best;
}

function build(b, s, plan) {
  const { supplies, volts = {}, amps = {}, looked = {}, eff = 0.88, level = {} } = plan, r = reach(b, s, supplies, volts), { V, feed, order } = r, id = s.id, heat = new Map(), nets = {}, rows = [], need = [];
  const part = i => b.parts[i], put = (i, w, basis, note, chip) => { const h = heat.get(i) || { ref: part(i).ref, i, watts: 0, basis, note, chip }; h.watts += w; if (basis === "a") h.basis = "a"; if (chip) h.chip = chip; heat.set(i, h); };
  const inj = (net, pads, a, tie) => { if (!a || !pads.length) return; const n = nets[b.nets[net]] = nets[b.nets[net]] || {}, ks = [...new Set(pads.map(id))]; if (tie && ks.length > 1) { const ref = part(pads[0].c).ref, k = ref + "." + [...new Set(pads.map(p => p.n))].join("/"); n[k] = (n[k] || 0) + a; } else for (const k of ks) n[k] = (n[k] || 0) + a / ks.length; };
  const I = new Map(), draw = (k, a) => I.set(k, (I.get(k) || 0) + a);
  // which ground a net returns to: the isolated side has its own
  const isoGnd = new Map(); for (const k of order) { const f = feed.get(k); if (f) { if (f.e.kind === "iso") isoGnd.set(k, f.e.minus); else if (isoGnd.has(f.from)) isoGnd.set(k, isoGnd.get(f.from)); } }
  const back = (net, pads, a) => { const g = pads.filter(p => isoGnd.has(net) ? p.net === isoGnd.get(net)[0].net : s.gnd[p.net]); if (g.length) { const n = g[0].net; inj(n, g.filter(p => p.net === n), a, true); } };
  const sink = p => {                 // where a lamp or coil current ends up at ground
    if (!p) return []; const seen = s.onNet[p.net]; if (s.gnd[p.net] || [...isoGnd.values()].some(m => m[0].net === p.net)) return [p];
    for (const q of seen) if (q.c !== p.c && /^(Q|T|U)/.test(part(q.c).ref)) { const g = s.at[q.c].filter(x => s.gnd[x.net]); if (g.length) return g; } return [];
  };
  const row = (o, i, net, pins, a, basis, note, share = 1) => { const key = part(i).ref + "|" + b.nets[net], user = amps[key]; if (user !== undefined) { a = user; basis = looked[key] ? "l" : "u"; note = looked[key] ? tr`Looked up by Claude, check it` : tr`Entered by you`; } const on = { chip: level.chips, relay: level.relays, lamp: level.lamps }[o] ?? 1; a *= on; if (!on) note = tr`Off in this mode`; rows.push({ on, share, key, ref: part(i).ref, val: part(i).val, net: b.nets[net], volts: V.get(net), amps: a, basis, note, kind: o }); draw(net, a); inj(net, pins, -a); return a; };
  // 1. loads
  for (const l of s.loads) {
    if (!V.has(l.net)) continue; const v = V.get(l.net), p = part(l.i), text = p.val + " " + p.fp;
    if (l.kind === "connector") { if (supplies.some(u => u.pin.split(".")[0] === p.ref) || (feed.size && !feed.has(l.net) && s.loads.filter(x => x.net === l.net).length === 1)) continue; const a = row("connector", l.i, l.net, l.pins, 0, "n", tr`Nothing plugged in`); back(l.net, l.gnd, a); continue; }
    if (l.kind === "relay") { const k = RELAY.find(k => k[0].test(text)), a = row("relay", l.i, l.net, l.pins, (k ? k[1] : 40) / 1000, k ? "t" : "g", tr`Coil on`); put(l.i, v * a, "a", tr`Coil on`); if (l.via) { const g = sink(l.via); if (g.length) back(l.net, g, a); if (l.via.net && !s.gnd[l.via.net]) { const q = s.onNet[l.via.net].find(x => x.c !== l.i && /^(Q|T|U)/.test(part(x.c).ref)); if (q) { inj(l.via.net, [l.via], a); inj(l.via.net, [q], -a); } } } continue; }
    const k = KNOWN.find(k => k[0].test(text)), n = s.at[l.i].length, g = n >= 40 ? 60 : n >= 16 ? 20 : 2, a = row("chip", l.i, l.net, l.pins, (k ? k[1] : g) * l.share / 1000, k ? "t" : "g", k ? k[2] ? tr`Typical, ${trs(k[2])}` : tr`Typical` : tr`Guess, part not recognised`, l.share); if (!k && amps[p.ref + "|" + b.nets[l.net]] === undefined) need.push(p.ref);
    put(l.i, v * a, "a", tr`Supply voltage x current`); back(l.net, l.gnd, a);
  }
  // 2. resistors from a rail: to ground, or to a lamp or optocoupler
  b.parts.forEach((p, i) => {
    if (!/^R\d/i.test(p.ref) || p.dnp || s.at[i].length !== 2) return; const R = ohms(p.val); if (!R || R < 5) return;
    for (const [x, y] of [s.at[i], [...s.at[i]].reverse()]) {
      const v = V.get(x.net); if (v === undefined || V.has(y.net)) continue; const gnd = s.gnd[y.net] || (isoGnd.has(x.net) && isoGnd.get(x.net)[0].net === y.net);
      if (gnd) { const a = v / R; if (a * v < 0.002) return; const u = row("resistor", i, x.net, [x], a, "c", tr`Rail to ground through ${p.val}`); put(i, u * u * R, "c", tr`Resistor value`); back(x.net, [y], u); return; }
      const d = s.onNet[y.net].find(q => q.c !== i && ((/^(D|LED)/i.test(part(q.c).ref) && /LED|red|green|yellow|blue|white|amber|orange/i.test(part(q.c).fp + part(q.c).val) && s.nm(q) !== "K") || (OPTO.test(part(q.c).val) && q.n === "1"))); if (!d) continue;
      const vd = OPTO.test(part(d.c).val) ? 1.2 : LEDV, a = Math.max(0, (v - vd) / R); if (a < 2e-4) return; const u = row("lamp", i, x.net, [x], a, "c", tr`Lamp ${part(d.c).ref} on, through ${p.val}`), k = s.at[d.c].find(q => q.net !== d.net && (s.nm(q) === "K" || q.n === "2" || !q.f));
      put(i, u * u * R, "c", tr`Resistor value`); put(d.c, vd * u, "a", tr`Lamp on`); back(x.net, sink(k), u); return;
    }
  });
  // 3. up the tree, from the last net to the first
  const vol = (k, f) => V.get(f ? f.from : k);
  for (const k of [...order].reverse()) {
    const f = feed.get(k), i = I.get(k) || 0; if (!f || !i) continue; const { e } = f, v = V.get(k), vin = vol(k, f); let up = i, src = f.z;
    if (e.kind === "D") put(e.i, 0.5 * i, "a", tr`Assumed 0.5 V drop`, 125); else if (["F", "FB", "L", "J"].includes(e.kind)) put(e.i, 0.08 * i * i, "a", tr`Assumed 0.08 Ω`); else if (e.kind === "R") put(e.i, e.r * i * i, "c", tr`Resistor value`); else if (e.kind === "Q") put(e.i, 0.04 * i * i, "a", tr`Assumed 0.04 Ω`, 125);
    else if (e.kind === "conv" || e.kind === "iso" || v > vin + 0.2) {
      const n = e.kind === "iso" ? 0.78 : eff, loss = v * i * (1 / n - 1); up = v * i / (n * vin); const D = e.catch, note = tr`Assumed ${Math.round(n * 100)} % efficient`;
      if (e.kind === "conv") { put(e.i, loss * (D ? 0.4 : 0.8), "a", note, 125); put(e.coil, loss * 0.2, "a", note); if (D) put(D.c, loss * 0.4, "a", note, 125);
        if (!e.boost) { const duty = Math.min(1, v / vin); inj(e.sw[0].net, e.sw, D ? i * duty : i, true); if (D) inj(e.sw[0].net, [D], i * (1 - duty)); inj(e.sw[0].net, e.near, -i); back(k, D ? s.at[D.c] : e.g, -(i - up)); } else back(k, e.g, -(i - up)); }
      else { put(e.i, loss, "a", note); if (e.kind === "iso") { inj(e.minus[0].net, e.minus, -i); const g = e.g.length ? e.g : s.at[e.i].filter(p => /^-V?IN/.test(s.nm(p))); back(f.from, g, up); } else back(k, e.g, -(i - up)); }
    } else { const drop = vin - v; if (drop > 0.15) put(e.i, drop * i, "c", tr`${drop.toFixed(1)} V drop x ${(i * 1000).toFixed(0)} mA`, 125); else put(e.i, 0.08 * i * i, "a", tr`Assumed 0.08 Ω switch`, 125); }
    draw(f.from, up); inj(k, src, i, true); inj(f.from, f.a, -up, true);
  }
  // 4. supplies and the way back to them
  const issues = [], totals = [];
  for (const u of supplies) {
    const k = b.nets.indexOf(u.net), i = I.get(k) || 0; if (!i || feed.has(k)) continue; totals.push({ ...u, amps: i }); const one = b.pads.filter(p => b.parts[p.c].ref + "." + p.n === u.pin), pad = one.length ? s.at[one[0].c].filter(p => p.net === k) : []; inj(k, pad, i, true);
    const own = pad.length ? s.at[pad[0].c] : [], g = own.filter(p => s.gnd[p.net]);
    if (g.length) { const n = g.find(p => nets[b.nets[p.net]]) || g[0]; inj(n.net, g.filter(p => p.net === n.net), -i, true); }
    else { // a bridge: ground returns through a diode to the connector's other pin
      const other = own.find(p => p.net && p.net !== k && !s.gnd[p.net]), d = other && s.edges.find(e => e.kind === "D" && s.gnd[e.a[0].net] && e.z[0].net === other.net);
      if (d) { inj(d.a[0].net, d.a, -i, true); inj(other.net, d.z, i, true); inj(other.net, [other], -i); put(d.i, 0.5 * i, "a", tr`Assumed 0.5 V drop`, 125); } else issues.push(tr`${u.pin.split(".")[0]} has no ground pin I could find, so the ground return is not calculated.`);
    }
  }
  // 5. keep nets that balance; put a small remainder of a ground net on its supply pin
  const skipped = [];
  for (const n of Object.keys(nets)) {
    const list = nets[n], big = Object.values(list).reduce((a, v) => a + Math.abs(v), 0) / 2; let sum = Object.values(list).reduce((a, v) => a + v, 0);
    if (big < 5e-4) { delete nets[n]; continue; }
    if (Math.abs(sum) > 1e-9) { const neg = Object.entries(list).sort((p, q) => p[1] - q[1])[0], pos = Object.entries(list).sort((p, q) => q[1] - p[1])[0], ground = isGround(n) || [...isoGnd.values()].some(m => b.nets[m[0].net] === n); if (Math.abs(sum) < 0.35 * big && ground) list[neg[1] < 0 ? neg[0] : pos[0]] -= sum; else { skipped.push(n); delete nets[n]; } }
  }
  if (skipped.length) issues.push(skipped.length > 1 ? tr`On ${skipped.join(", ")}, some current leaves by a path I could not trace, so those nets are not in the current map.` : tr`On ${skipped[0]}, some current leaves by a path I could not trace, so that net is not in the current map.`);
  const sources = [...heat.values()].filter(h => h.watts > 1e-5).map(h => ({ ...h, ...package_(b, h.i, s.at[h.i]) }));
  const rails = order.map(k => ({ net: b.nets[k], volts: V.get(k), amps: I.get(k) || 0, from: feed.has(k) ? part(feed.get(k).e.i).ref : null, up: feed.has(k) ? b.nets[feed.get(k).from] : null, unknown: r.unknown.has(k) }));
  const dark = s.isRail.flatMap((v, k) => v && !V.has(k) && s.loads.some(l => l.net === k && l.kind === "chip") ? [b.nets[k]] : []);
  return { sources, nets, rows, rails, issues, dark, totals, need: [...new Set(need)] };
}
if (typeof module !== "undefined") module.exports = { KNOWN, OPTO, last, survey, reach, guessSupply, build, voltsInName, voltsInValue, ohms, isGround };
