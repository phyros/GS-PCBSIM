"use strict";
if (typeof module !== "undefined") { require("./i18n.js"); Object.assign(globalThis, require("./autoload.js")); }
/* Turns a board into a block diagram: what each larger part is, how power reaches it and which signals join it to the others.
   diagram(b, survey, tree, supplies) returns the blocks and links; arrange(d) gives each block its place. Names, values, pin names and nets are all it goes by. */

/* What a part is, from its value and footprint: [pattern, kind, name]. The first match counts. */
const ROLES = [[/nPM\d|AXP\d|TPS65\d|PMIC/i, "power", "Power management"], [/ESP32|ESP8266|ESP-?12|ESP-?07/i, "control", "Microcontroller with Wi-Fi"], [/nRF5|nRF9|BL54|BL65|BM15|BM20|MDBT|NINA|RAK\d|CC26|CC13|EFR32/i, "control", "Microcontroller with radio"], [/RP2040|RP2350|STM32|STM8|GD32|CH32|CH55|ATSAM|SAMD|ATMEGA|ATTINY|AT90|PIC(1|2|3)\d|DSPIC|MSP430|EFM|MCF5|LPC\d|^MK\d|MIMX|R7FA|Teensy|Arduino|Pico\b/i, "control", "Microcontroller"], [/ICE40|XC[2-9]|EP\dC|10M\d|LFE5|LCMXO|GW\dN|XCR3|XC95/i, "control", "Programmable logic"],
  [/BQ24\d|BQ25\d|MCP7383|TP4056|LTC40|MAX77|IP5306/i, "power", "Battery charger"], [/SIM(7|8)\d\d|BG9\d|EC2\d|A76\d\d/i, "comm", "Cellular modem"], [/NEO-?\w|MAX-M\d|SAM-M\d|L76|L80|GNSS|\bGPS\b/i, "comm", "Satellite positioning"], [/SX12|RFM\d|LLCC68|LoRa|CC1101|NRF24/i, "comm", "Radio"], [/W5500|W5100|LAN8|DP83|KSZ|RTL82|ENC28/i, "comm", "Ethernet controller"], [/USB25|FE1\.1|XR224|GL85|TUSB\d|CH33\dF/i, "comm", "USB hub"], [/CP210|FT23|FT22|FT42|CH34\d|MCP22|PL2303/i, "comm", "USB to serial converter"], [/MAX48|SN65HVD\d|SN75|SP348|THVD|ST3485|ADM2/i, "comm", "RS-485 driver"], [/MCP25[156]|TJA1|82C25|SN65HVD23|TCAN/i, "comm", "CAN bus driver"], [/MAX2?32|MAX202|SP32\d|ICL32/i, "comm", "RS-232 driver"],
  [/micro ?SD|SD[_ -]?card|DM3/i, "memory", "Memory card slot"], [/W25Q|AT25|AT45|MX25|GD25|IS25|S25F|\w29[FL]\w?\d/i, "memory", "Flash memory"], [/AT24|24[LAF]?C|93C|FM24|CAT24|M24C|25LC/i, "memory", "EEPROM"], [/6225\d|IS6\d|AS6C|23LC|SDRAM|MT48|PSRAM|CY7C1/i, "memory", "Memory"],
  [/WS28|SK68|APA10/i, "output", "Addressable light"], [/OLED|SSD13|LCD|TFT|ILI9|ST77|E-?PAPER/i, "output", "Display"], [/DRV8|A49[58]8|TMC\d|L29[38]|TB6612|BTS\d/i, "output", "Motor driver"], [/ULN2|TBD62|TPIC6/i, "output", "Output driver"], [/MAX98|PCM5|PCM1|WM8|ES8[13]|TAS\d|PAM8|TPA\d|LM386|SGTL/i, "output", "Audio"],
  [/SHT\d|BME\d|BMP\d|AHT\d|HDC\d|SI70|DHT|TMP\d|LM75|DS18|MCP98|HTU/i, "sensor", "Temperature or climate sensor"], [/MPU-?\d|LSM\d|ICM-?\d|BNO\d|ADXL|LIS\d|BMI\d|MMA8/i, "sensor", "Motion sensor"], [/INMP|SPH0|ICS-?4|MP34|IM69/i, "sensor", "Microphone"], [/INA2\d|INA3\d|ACS7|HX71|ADS1|MCP3[24]|MCP34|AD7\d|MAX11/i, "sensor", "Measuring converter"], [/VL53|APDS|TSL2|VEML|TCRT|H22|QRE/i, "sensor", "Light or distance sensor"],
  [/DS3231|DS1307|PCF85|RV-?\d|MCP794|BQ32/i, "logic", "Clock"], [/TCA95|PCA95|PCF857|MCP23|TCA64/i, "logic", "Input and output expander"], [/TCA9548|PCA954/i, "logic", "I²C switch"], [/TXU|TXB|TXS|LSF0|74LVC\dT|SN74LV\w?1T|AVC\d?T/i, "logic", "Level shifter"], [/TPS38|MAX80|APX80|MCP1[03]\d|STM809|TLV80|BD48/i, "logic", "Voltage supervisor"], [/LM35[86]|LM324|MCP60|MCP600|OPA\d|TLV9|TL0[678]|AD8\d|NE5532|LMV3|TLC27/i, "logic", "Amplifier"], [/LM393|LM339|LM311|TLV7\d/i, "logic", "Comparator"], [/NE555|LMC555|TLC555/i, "logic", "Timer"], [/3157|CD405|74\w*405|TS5A|SN74CB/i, "logic", "Signal switch"], [/74(HC|LVC|AHC|LV|LS|F|AC|HCT|ALS|S)?\w*\d|SN74|CD40|NC7/i, "logic", "Logic"]];
/* The other names a block can have. */
const NAMES = ["Connector", "Battery", "Lamp", "Button", "Rotary knob", "Switch", "Solid-state relay", "Relay", "Speaker or buzzer", "Motor", "Antenna", "Microphone", "Transformer", "Isolator", "Chip", "Supply", "Other supply", "Protection", "Jumper or switch", "Power switch", "Power selector", "Filter", "Isolated converter", "Negative supply", "Step-up converter", "Step-down converter", "Regulator", "Power", "Signals", "Powered, with no signal to another block"];
const PLUGS = [[/USB/i, "USB connector"], [/RJ-?45|HR911|HY951|Ethernet|MagJack/i, "Ethernet connector"], [/micro ?SD|SD[_ -]?card|DM3/i, "Memory card slot"], [/JTAG|SWD|ISP|ICSP|program|BDM|debug|TagConnect/i, "Programming connector"], [/HDMI|DisplayPort|DVI/i, "Video connector"], [/Battery|BAT|CR\d{4}|18650|coin/i, "Battery"], [/SMA|U\.?FL|antenna|coax|BNC/i, "Antenna connector"], [/barrel|DC-?jack|jack-?DC/i, "Power socket"], [/audio|3\.5 ?mm|jack/i, "Audio connector"], [/D-?SUB|DB-?(9|15|25|37)|DE-?9/i, "D-sub connector"], [/OLED|LCD|TFT|display/i, "Display connector"], [/screw|terminal|KF\d|XY\d|Phoenix|MKDS|WAGO|P5\.08|P3\.81|P3\.5/i, "Terminal"], [/PinHeader|PinSocket|header/i, "Pin header"]];
/* What a group of signals is, from the names of their nets and pins. */
const BUS = [["USB", /(^|[^A-Z])(USB|U?DP?\d?|HD|D)_?[PNM+-]$|USB_?D[PNM+-]?\d?$|(^|_)D[PM]\d?$|DP_?UP/], ["I²C", /SDA|SCL(?!K)/], ["Ethernet", /(^|[^A-Z])(TX|RX|TD|RD|TRX?D?\d?|MDI\d?|TP[IO]|ETH_[TR]X)_?[PN+-]$|TXO?[PN]$|RXI?[PN]$/], ["RMII", /RMII|REF_?CLK|CRS_?DV|MDIO|MDC$/], ["SD", /(^|_)SD_?(DAT|CMD|CLK|D\d)|(^|_)DAT\d|(^|_)CMD$/], ["SPI", /MOSI|MISO|SCLK|SPI|COPI|CIPO|(^|_)(SDI|SDO|SCK|SI|SO)$/], ["CAN", /CAN_?[HL]|CAN_?[TR]X/], ["RS-485", /485/], ["I²S", /I2S|BCLK|LRC|LRCK/], ["JTAG", /(^|_)(TCK|TMS|TDI|TDO|TRST)/], ["SWD", /SWDIO|SWCLK|SWO/], ["UART", /UART|(^|_|\d)(TXD?|RXD?)\d?(_|$)/]];

const cleanNet = n => { const m = /^Net-\((.+)\)$/.exec(n); if (!m) return last(n); const k = m[1].indexOf("-"), f = k < 0 ? m[1] : m[1].slice(k + 1).replace(/^Pad/, ""); return f || m[1]; };
const plainName = n => cleanNet(n).replace(/[{}~]/g, "").toUpperCase();
const byRef = (p, q) => p.localeCompare(q, "en", { numeric: true });
/* R1, R2, R3, R7 as "R1–R3, R7" */
function shortList(refs) {
  const out = []; for (const r of [...refs].sort(byRef)) { const m = /^(.*?)(\d+)$/.exec(r), l = out[out.length - 1]; if (m && l && l.pre === m[1] && +m[2] === l.to + 1) { l.to++; l.end = r; } else out.push({ pre: m ? m[1] : null, to: m ? +m[2] : 0, start: r, end: r }); }
  return out.map(l => l.start === l.end ? l.start : l.to - +/\d+$/.exec(l.start)[0] === 1 ? l.start + ", " + l.end : l.start + "–" + l.end).join(", ");
}

function diagram(b, s, tree, supplies) {
  const part = i => b.parts[i], pre = i => (/^[A-Z]+/i.exec(part(i).ref) || [""])[0].toUpperCase(), text = i => part(i).val + " " + part(i).fp, live = n => n && !s.gnd[n] && !/^unconnected-/.test(b.nets[n]);
  const rails = new Map(tree.rails.map(r => [b.nets.indexOf(r.net), r])), isRail = n => rails.has(n) || s.isRail[n];
  const netsOf = i => [...new Set(s.at[i].map(p => p.net).filter(live))], pinName = (i, n) => { const p = s.at[i].find(p => p.net === n && p.f); return p ? s.nm(p) : ""; };
  const isLed = i => /^(LED|D)$/.test(pre(i)) && (/LED/i.test(text(i)) || /\b(red|green|yellow|blue|white|amber|orange)\b/i.test(part(i).val)) && !/WS28|SK68|APA10/i.test(text(i));
  const guard = i => /TVS|ESD|SMBJ|SMAJ|P6KE|USBLC|TPD\d|PRTR|SRV05|varistor/i.test(text(i)), crystal = i => /^(Y|X|XTAL)$/.test(pre(i)) || /MHz|kHz|TCXO|oscillator/i.test(text(i));
  const plugs = new Set(s.conns.map(c => c.i).filter(i => !crystal(i)));

  // 1. which parts are blocks of their own, and what they are
  const what = i => {
    if (part(i).dnp && !plugs.has(i) || !netsOf(i).length || guard(i) || crystal(i)) return null; const t = text(i), p = pre(i);
    if (plugs.has(i)) { const m = PLUGS.find(r => r[0].test(t)); return ["plug", m ? m[1] : /^(BT|B|BAT)$/.test(p) ? "Battery" : "Connector"]; }
    if (isLed(i)) return ["output", "Lamp"]; if (/^(SW|S|BTN|PB)$/.test(p)) return ["input", /BOOT|RESET|RST|push|tact|button|4P-L/i.test(t) ? "Button" : /PEC\d|EC11|encoder/i.test(t) ? "Rotary knob" : "Switch"];
    if (/^(K|RL|RLY)$/.test(p)) return ["output", OPTO.test(t) ? "Solid-state relay" : "Relay"]; if (/^(BZ|LS|SPK)$/.test(p)) return ["output", "Speaker or buzzer"]; if (/^(M|MOT)$/.test(p)) return ["output", "Motor"]; if (/^(ANT|AE|E)$/.test(p) && s.at[i].length) return ["comm", "Antenna"]; if (/^MK$|^MIC$/.test(p)) return ["sensor", "Microphone"];
    if (/^T$|^TR$/.test(p) && s.at[i].length >= 4 && !/SOT|TO-/i.test(t)) return ["other", "Transformer"];
    if (OPTO.test(t)) return ["logic", "Isolator"];
    if (/^(RN|RA|RP|RR|CN)$/.test(p) || /R_Array|\d+x\d+[kKmMR]?$/.test(t)) return null; if (!/^(U|IC)$/.test(p) && s.at[i].length > 1 && /CONN|header|socket|receptacle|DB-?\d+/i.test(t)) { const m = PLUGS.find(r => r[0].test(t)); return ["plug", m ? m[1] : "Connector"]; }
    const chip = /^(U|IC|A|MOD|M|N|Z)$/.test(p) || s.at[i].length > 6 && !/^(R|C|L|D|Q|RN|RA|RP|CN|FL|TP|H|MH|JP|SJ|NT|F|FB)$/.test(p), m = ROLES.find(r => r[0].test(t)); if (!chip) return m && /^D$|^LED$/.test(p) && s.at[i].length > 2 ? m.slice(1) : null; return m ? m.slice(1) : ["other", "Chip"];
  };
  const kinds = b.parts.map((_, i) => what(i));

  // 2. signals that run on through small parts count as one
  const up = b.nets.map((_, n) => n), root = n => { while (up[n] !== n) n = up[n] = up[up[n]]; return n; }, signal = n => live(n) && !isRail(n), tie = (m, n) => { if (signal(m) && signal(n)) up[root(m)] = root(n); };
  const inPower = new Set(s.edges.flatMap(e => [e.i, ...(e.coil !== undefined ? [e.coil] : []), ...(e.catch ? [e.catch.c] : [])])), converts = new Set(s.edges.filter(e => ["conv", "reg", "iso"].includes(e.kind)).map(e => e.i).filter(i => !kinds[i] || /^(power|logic|other)$/.test(kinds[i][0])));
  const inner = new Set(s.edges.filter(e => e.sw).map(e => root(e.sw[0].net)));                                        // the switching node of a converter is no signal
  b.parts.forEach((p, i) => {
    if (kinds[i] || p.dnp) return; const P = s.at[i], N = netsOf(i), k = pre(i); if (guard(i) || crystal(i) || inPower.has(i) && k !== "D") return;
    if (/^(R|FB|L|C|D|JP|SJ|NT|F|FL)$/.test(k) && N.length === 2 && P.length <= 3) { if (!N.some(n => inner.has(n))) tie(N[0], N[1]); }
    else if (/^(RN|RA|RP|RR|CN|FL|L|T|CM)$/.test(k) && P.length % 2 === 0 && P.every(p => signal(p.net) || /^unconnected-/.test(b.nets[p.net]))) for (let j = 1; j <= P.length / 2; j++) { const x = P.find(q => q.n === String(j)), y = P.find(q => q.n === String(k === "L" || k === "FL" ? j + P.length / 2 : P.length + 1 - j)); if (x && y) tie(x.net, y.net); }
    else if (/^(Q|T)$/.test(k)) { const f = N.filter(signal); for (const n of f.slice(1)) tie(f[0], n); }
  });
  const nodes = new Map();                                  // signal → {nets, at: part → nets}
  b.nets.forEach((_, n) => { if (!signal(n) || inner.has(root(n))) return; const k = root(n), c = nodes.get(k) || { nets: [], at: new Map() }; c.nets.push(n); for (const p of s.onNet[n]) if (kinds[p.c]) c.at.set(p.c, [...new Set([...(c.at.get(p.c) || []), n])]); nodes.set(k, c); });

  // 3. links between blocks. A signal with several takers spreads from the controller, or else from the largest of them.
  const weight = i => (kinds[i][0] === "control" ? 1e4 : 0) + (kinds[i][0] === "plug" ? -500 : 0) + (kinds[i][0] === "input" || kinds[i][0] === "output" ? -800 : 0) + s.at[i].length, wires = new Map(), key = (p, q) => p < q ? p + "-" + q : q + "-" + p;
  for (const c of nodes.values()) {
    if (c.at.size < 2) continue; const all = [...c.at.keys()].sort((p, q) => weight(q) - weight(p)), hub = all[0], named = c.nets.map(n => b.nets[n]).filter(n => !/^Net-/.test(n)), name = named.sort((p, q) => last(p).length - last(q).length)[0];
    for (const i of all.slice(1)) { const k = key(hub, i), w = wires.get(k) || { a: hub, b: i, wires: [] }; w.wires.push({ name: name ? last(name).replace(/[{}~]/g, "") : pinName(hub, c.at.get(hub)[0]) || pinName(i, c.at.get(i)[0]) || cleanNet(b.nets[c.nets[0]]), nets: c.nets, hint: [...[c.at.get(i), c.at.get(hub), c.nets].map(l => l.filter(n => !/^Net-/.test(b.nets[n])).map(n => plainName(b.nets[n]))), [...c.at.get(i).map(n => pinName(i, n)), ...c.at.get(hub).map(n => pinName(hub, n))]] }); wires.set(k, w); }
  }
  const label = w => {
    const got = new Map(), rest = []; for (const x of w.wires) { const t = x.hint.map(h => BUS.find(([, re]) => h.some(y => re.test(y)))).filter(Boolean).map(x => x[0]); if (t.length) got.set(t[0], [...(got.get(t[0]) || []), x]); else rest.push(x); }
    const role = i => kinds[i][1], ends = role(w.a) + role(w.b);
    for (const [k, l] of [...got]) if ((k === "I²C" || k === "SPI" || k === "USB") && l.length < 2 && w.wires.length > 1 || k === "USB" && !/USB|Micro|Prog/i.test(ends) || k === "Ethernet" && !/Ethernet|Transformer|Micro|Chip/.test(ends)) { got.delete(k); rest.push(...l); }
    if (got.has("SPI") && got.has("SD")) got.delete("SPI"); return { buses: [...got.keys()], rest };
  };

  // 4. blocks. Parts of one kind that do the same job share one.
  const railOf = i => [...new Set([...s.loads.filter(l => l.i === i && l.kind !== "connector").map(l => l.net), ...netsOf(i).filter(n => rails.has(n))])].filter(n => rails.has(n) || s.isRail[n]);
  const blocks = [], of = new Map(), joined = new Map(); for (const w of wires.values()) for (const [i, j] of [[w.a, w.b], [w.b, w.a]]) joined.set(i, [...(joined.get(i) || []), j]);
  const add = (list, o) => { const id = blocks.length, i = list[0]; blocks.push({ id, parts: list, kind: kinds[i] ? kinds[i][0] : "power", role: kinds[i] ? kinds[i][1] : "Protection", rails: railOf(i), help: [], ...o }); for (const i of list) of.set(i, [...(of.get(i) || []), id]); return id; };
  const same = new Map(); kinds.forEach((k, i) => {
    if (!k) return; const n = joined.get(i) || [], lamp = k[1] === "Lamp"; if (!n.length && (converts.has(i) || lamp || inPower.has(i))) return;
    if (converts.has(i) && !n.some(j => label(wires.get(key(i, j))).buses.length)) return;                              // only switched on or off: that is told with the converter
    if (!n.length && plugs.has(i)) return;
    const g = k[0] === "control" ? "#" + i : [k[1], lamp || k[0] === "input" ? "" : k[0] === "plug" ? part(i).val.replace(/\d+\s*[–-]\s*\d+|\d+$/, "") : part(i).val, pre(i)].join("|"); same.set(g, [...(same.get(g) || []), i]);
  });
  // parts of one group must have the same groups as neighbours, so split until that holds
  for (let before = 0; before !== same.size;) {
    before = same.size; const group = new Map(), next = new Map(); let k = 0; for (const l of same.values()) { k++; for (const i of l) group.set(i, k); }
    for (const [i, g] of group) { const h = g + "|" + [...new Set((joined.get(i) || []).map(j => group.get(j) || 0))].sort().join("+"); next.set(h, [...(next.get(h) || []), i]); } same.clear(); for (const [g, l] of next) same.set(g, l);
  }
  // connectors on one and the same chip each have their own job
  for (const [g, l] of [...same]) if (l.length > 1 && kinds[l[0]][0] === "plug" && new Set(l.flatMap(i => joined.get(i) || [])).size < l.length) { same.delete(g); for (const i of l) same.set(g + "#" + i, [i]); }
  for (const l of same.values()) add(l.sort((p, q) => byRef(part(p).ref, part(q).ref)), { band: "signal" });
  const links = new Map(); for (const w of wires.values()) { const p = of.get(w.a), q = of.get(w.b); if (!p || !q || p[0] === q[0]) continue; const k = key(p[0], q[0]), l = links.get(k) || { a: p[0], b: q[0], wires: [] }; l.wires.push(...w.wires.map(x => ({ ...x, a: w.a, b: w.b }))); links.set(k, l); }
  const L = [...links.values()].map(l => { const seen = new Set(); let t = null; for (const w of wires.values()) if ((of.get(w.a) || [])[0] === l.a && (of.get(w.b) || [])[0] === l.b || (of.get(w.a) || [])[0] === l.b && (of.get(w.b) || [])[0] === l.a) { const x = label(w); t = t || { buses: [], rest: [] }; t.buses.push(...x.buses); t.rest.push(...x.rest); } l.wires = l.wires.filter(x => { const k = x.nets[0]; return !seen.has(k) && seen.add(k); }); return { ...l, buses: [...new Set(t.buses)], rest: [...new Map(t.rest.map(x => [x.nets[0], x])).values()], nets: [...new Set(l.wires.flatMap(x => x.nets))] }; });

  // 5. power: from the supply through fuses, diodes and switches to each converter, and to connectors that pass it on
  const makes = new Map(), flows = [];                      // rail → block that feeds it
  for (const u of supplies) { const n = b.nets.indexOf(u.net), i = b.parts.findIndex(p => p.ref === u.pin.slice(0, u.pin.lastIndexOf("."))); if (n < 1 || i < 0 || makes.has(n) || rails.has(n) && rails.get(n).from) continue; makes.set(n, add([i], { band: "power", kind: "power", role: "Supply", rails: [], out: [n], volts: u.volts })); }
  const steps = tree.rails.filter(r => r.from).map(r => ({ n: b.nets.indexOf(r.net), up: b.nets.indexOf(r.up), i: b.parts.findIndex(p => p.ref === r.from), r }));
  const used = n => s.loads.some(l => l.net === n && l.kind === "chip" && kinds[l.i]) || steps.some(t => t.up === n && converts.has(t.i));
  for (const t of steps) {
    const from = makes.get(t.up); if (from === undefined || !converts.has(t.i) && kinds[t.i] && /^(control|comm|memory|sensor|output)$/.test(kinds[t.i][0])) continue; const f = blocks[from], conv = converts.has(t.i), twin = blocks.find(x => x.band === "power" && x.parts.includes(t.i)); if (twin) { makes.set(t.n, twin.id); twin.out.push(t.n); continue; }
    const e = s.edges.find(e => e.i === t.i && e.z.concat(e.two ? e.a : []).some(p => p.net === t.n)), kind = e ? e.kind : "", way = { J: "Jumper or switch", Q: "Power switch", FB: "Filter", L: "Filter" }[kind] || "Protection", v0 = rails.get(t.up).volts;
    if (!conv && /^(Protection|Filter)$/.test(f.role) && /^(Protection|Filter)$/.test(way) && steps.filter(x => x.up === t.up).length === 1) { f.parts.push(t.i); of.set(t.i, [from]); f.out = [t.n]; makes.set(t.n, from); continue; }
    if (!conv && !used(t.n) && !steps.some(x => x.up === t.n)) continue;
    const role = !conv ? way : /charger|management/.test((kinds[t.i] || [])[1]) ? kinds[t.i][1] : kind === "iso" ? "Isolated converter" : /^-/.test(last(t.r.net)) ? "Negative supply" : t.r.volts > v0 + 0.05 ? "Step-up converter" : t.r.volts > v0 - 0.05 ? "Power switch" : kind === "conv" ? "Step-down converter" : "Regulator";
    const id = add([t.i], { band: "power", kind: "power", role, rails: [t.up], out: [t.n], volts: t.r.volts }); flows.push({ a: from, b: id, net: t.up }); makes.set(t.n, id);
  }
  for (const g of guessSupply(b, s).filter(g => g.score > 0)) {       // another way in, such as USB beside the main input
    const n0 = b.nets.indexOf(g.net), i0 = b.parts.findIndex(p => p.ref === g.pin.slice(0, g.pin.lastIndexOf("."))); if (makes.has(n0) || rails.has(n0) || blocks.some(x => x.band === "power" && x.parts.includes(i0))) continue;
    const r = reach(b, s, [{ net: g.net, volts: g.volts }]), way = []; let to = null; for (const n of r.order) { const f = r.feed.get(n); if (f && makes.has(n)) { for (let k = n; r.feed.has(k); k = r.feed.get(k).from) way.unshift({ n: k, up: r.feed.get(k).from, e: r.feed.get(k).e }); to = n; break; } } if (to === null) continue;
    let from = add([i0], { band: "power", kind: "power", role: "Other supply", rails: [], out: [n0], volts: g.volts }); makes.set(n0, from); rails.set(n0, { net: g.net, volts: g.volts, amps: 0, from: null });
    for (const w of way) { const end = w.n === to, join = blocks[makes.get(to)]; if (end && join.parts.includes(w.e.i)) { flows.push({ a: from, b: join.id, net: w.up, other: true }); if (join.role === "Power switch") join.role = "Power selector"; join.rails.push(w.up); break; }
      const id = add([w.e.i], { band: "power", kind: "power", role: w.e.kind === "J" ? "Jumper or switch" : w.e.kind === "D" || w.e.kind === "F" ? "Protection" : "Power switch", rails: [w.up], out: [w.n], volts: r.V.get(w.n) }); flows.push({ a: from, b: id, net: w.up, other: true }); from = id; if (!end) { makes.set(w.n, id); rails.set(w.n, { net: b.nets[w.n], volts: r.V.get(w.n), amps: 0, from: b.parts[w.e.i].ref }); } else for (const f of flows.filter(f => f.a === makes.get(to)).slice(0, 3)) flows.push({ a: id, b: f.b, net: to, other: true }); }
  }
  for (const i of plugs) { if (of.has(i)) continue; const n = netsOf(i).filter(n => makes.has(n)).sort((p, q) => rails.get(p).volts - rails.get(q).volts).pop(); if (n !== undefined && pre(i) !== "H") { const id = add([i], { band: "power", rails: [n], out: [] }); flows.push({ a: makes.get(n), b: id, net: n }); } }
  for (const f of flows) f.net = (blocks[f.a].out.includes(f.net) ? f.net : blocks[f.a].out[0]);

  // 6. every other part helps one block
  const near = (i, l) => { const p = part(i); let best = null, d = 1e9; for (const j of l) { const q = s.at[j].reduce((m, x) => Math.min(m, Math.hypot(x.x - p.x, x.y - p.y)), 1e9); if (q < d) { d = q; best = j; } } return best; };
  const helped = new Map(), isBlock = [...of.keys()], put = (i, j, why) => { const id = of.get(j)[0]; helped.set(i, { block: id, part: j, why }); blocks[id].help.push(i); }, onNet = n => s.onNet[n].map(p => p.c), left = new Set(b.parts.map((_, i) => i).filter(i => !of.has(i) && netsOf(i).length));
  for (const e of s.edges) if (of.has(e.i)) for (const i of [e.coil, e.catch && e.catch.c]) if (i !== undefined && left.delete(i)) put(i, e.i, "coil");
  for (let round = 0; round < 6 && left.size; round++) for (const i of [...left]) {      // first along signals, then to the nearest part on the same supply
    const N = netsOf(i), sig = N.filter(n => !isRail(n)), hits = sig.flatMap(n => onNet(n)).filter(j => j !== i), direct = hits.filter(j => of.has(j)), via = hits.filter(j => helped.has(j)); let j = null;
    if (direct.length) { const count = new Map(); for (const x of direct) count.set(x, (count.get(x) || 0) + 1); const top = Math.max(...count.values()); j = near(i, [...count].filter(x => x[1] === top).map(x => x[0])); } else if (via.length && round) j = helped.get(near(i, via)).part; else if (!sig.length || round > 3) j = near(i, N.flatMap(onNet).filter(x => of.has(x)));
    if (j === null) continue; left.delete(i); put(i, j, !sig.length && /^C/i.test(part(i).ref) ? "steady" : /^R/i.test(part(i).ref) && sig.length === 1 && N.length === 2 ? "pull" : "");
  }
  for (const x of blocks) x.help.sort((p, q) => byRef(part(p).ref, part(q).ref));

  // 7. converters that a chip switches on and off
  const control = []; for (const w of wires.values()) for (const [i, j] of [[w.a, w.b], [w.b, w.a]]) if (converts.has(i) && of.has(i) && of.has(j) && blocks[of.get(i)[0]].band === "power" && kinds[j][0] !== "plug" && kinds[j][1] !== "Lamp" && !converts.has(j)) control.push({ power: of.get(i)[0], by: of.get(j)[0], part: j, name: w.wires[0].name });
  for (const x of blocks) x.key = x.band + ":" + part(x.parts[0]).ref; return { blocks, links: L, flows, makes, of, helped, control, rails, name: b.name };
}

/* The diagram with a person's own names and groups: edits = {names: {key: text}, groups: [{name, band, refs}]}. A group's blocks become one block, which keeps them in `members`.
   Power and signals stay apart, and a group that would feed itself through a block outside it is left out. */
function edited(d, b, edits) {
  let out = { ...d, blocks: d.blocks.map(x => ({ ...x, ...(edits.names[x.key] ? { title: edits.names[x.key] } : {}) })) };
  edits.groups.forEach((g, k) => { const refs = new Set(g.refs), ids = out.blocks.filter(x => x.band === g.band && !x.members && x.parts.some(i => refs.has(b.parts[i].ref))).map(x => x.id); if (ids.length > 1 && !loops(out, ids)) out = merged(out, ids, { title: g.name, group: k }); });
  return out;
}
/* Whether power that leaves these blocks comes back to them through another one. */
function loops(d, ids) { const own = new Set(ids), seen = new Set(), todo = d.flows.filter(f => own.has(f.a) && !own.has(f.b)).map(f => f.b); while (todo.length) { const i = todo.pop(); if (own.has(i)) return true; if (seen.has(i)) continue; seen.add(i); for (const f of d.flows) if (f.a === i) todo.push(f.b); } return false; }
function merged(d, ids, more) {
  const own = new Set(ids), list = ids.map(i => d.blocks[i]), rest = d.blocks.filter(x => !own.has(x.id)), all = k => [...new Set(list.flatMap(x => x[k] || []))], out = all("out"), role = ["Supply", "Other supply"].find(r => list.some(x => x.role === r)) || list[0].role, volts = (list.find(x => x.role === role) || {}).volts;
  const one = { ...list[0], parts: all("parts"), help: all("help"), rails: all("rails").filter(n => !out.includes(n)), role, volts, kind: list.some(x => x.kind === "control") ? "control" : list[0].kind, members: list, key: "group:" + more.group, ...more }; if (list.some(x => x.out)) one.out = out;
  const blocks = [...rest, one].map((x, id) => ({ ...x, id })), to = new Map(rest.map((x, i) => [x.id, i])); for (const i of ids) to.set(i, blocks.length - 1);
  const links = new Map(); for (const l of d.links) { const p = to.get(l.a), q = to.get(l.b); if (p === q) continue; const k = Math.min(p, q) + "-" + Math.max(p, q), m = links.get(k); if (!m) { links.set(k, { ...l, a: p, b: q }); continue; } const only = (l, f) => [...new Map(l.map(x => [f(x), x])).values()]; m.wires = only([...m.wires, ...l.wires], x => x.nets[0]); m.rest = only([...m.rest, ...l.rest], x => x.nets[0]); m.buses = [...new Set([...m.buses, ...l.buses])]; m.nets = [...new Set([...m.nets, ...l.nets])]; }
  const flows = new Map(); for (const f of d.flows) { const p = to.get(f.a), q = to.get(f.b), k = p + "-" + q + "-" + f.net; if (p !== q && !(flows.has(k) && f.other)) flows.set(k, { ...f, a: p, b: q }); }
  return { ...d, blocks, links: [...links.values()], flows: [...flows.values()], makes: new Map([...d.makes].map(([n, i]) => [n, to.get(i)])), of: new Map([...d.of].map(([i, l]) => [i, [...new Set(l.map(x => to.get(x)))]])), helped: new Map([...d.helped].map(([i, h]) => [i, { ...h, block: to.get(h.block) }])), control: d.control.map(c => ({ ...c, power: to.get(c.power), by: to.get(c.by) })) };
}
/* The current that enters a block on a net, from the currents at its pins, {"/VCC": {"U1.3": -0.2}}: what a pin takes is negative. */
function taken(b, x, net, nets) { const own = new Set(x.parts.map(i => b.parts[i].ref)); let a = 0; for (const [pin, v] of Object.entries(nets[b.nets[net]] || {})) if (own.has(pin.slice(0, pin.lastIndexOf(".")))) a -= v; return a; }
/* Adds {amps, volts} to every power line that carries a current. */
function carried(d, b, nets) { return { ...d, flows: d.flows.map(f => { const { amps, volts, ...rest } = f, a = f.other ? 0 : taken(b, d.blocks[f.b], f.net, nets), r = d.rails.get(f.net); return a > 5e-4 ? { ...rest, amps: a, volts: r && !r.unknown ? r.volts : null } : rest; }) }; }
const ampText = a => a < 0.0995 ? (a * 1000).toFixed(0) + " mA" : a.toFixed(2) + " A", wattText = w => w < 0.0995 ? (w * 1000).toFixed(0) + " mW" : w < 9.95 ? w.toFixed(1) + " W" : w.toFixed(0) + " W";

/* Places. Power runs left to right along the top. Below it the controller stands in the middle, with what it talks to on both sides and what those talk to further out. */
const BOX = { w: 172, h: 70, gap: 11, lane: 48, feed: 92 };
/* `beside` puts the signals to the right of the power, `pairs` stands blocks without followers two by two. */
function arrange(d, { beside = false, pairs = false } = {}) {
  const { blocks, links, flows } = d, at = new Map(), paths = [], heads = []; let y0 = 0;
  // power: a tree from each supply. What another supply brings in runs along a row below and joins from there.
  let main1 = flows.filter(f => !f.other); const feeds = new Map(), others = blocks.filter(x => x.band === "power" && x.role === "Other supply" && !main1.some(f => f.a === x.id || f.b === x.id)), late = new Set(); { const todo = others.map(x => x.id); while (todo.length) { const i = todo.pop(); if (late.has(i)) continue; late.add(i); for (const f of flows) if (f.other && f.a === i && !main1.some(g => g.a === f.b || g.b === f.b)) todo.push(f.b); } }
  main1 = flows.filter(f => !f.other || !late.has(f.a)); for (const f of main1) feeds.set(f.a, [...(feeds.get(f.a) || []), f]);           // a group can hold both supplies
  const tops = blocks.filter(x => x.band === "power" && !late.has(x.id) && !main1.some(f => f.b === x.id));
  const placed = new Set(), lay = (id, x, y) => { const c = (feeds.get(id) || []).filter(f => !placed.has(f.b)); for (const f of c) placed.add(f.b); let h = 0; for (const f of c) h += lay(f.b, x + BOX.w + BOX.feed, y + h) + BOX.gap; h = Math.max(BOX.h, h - BOX.gap); at.set(id, { x, y: c.length ? (at.get(c[0].b).y + at.get(c[c.length - 1].b).y) / 2 : y, w: BOX.w, h: BOX.h }); return h; };
  if (tops.length || others.length) { heads.push({ x: 0, y: 0, text: "Power" }); let y = 30; for (const t of tops) y += lay(t.id, 0, y) + BOX.gap;
    for (const t of others) { let i = t.id, x = 0; const free = [...at.values()]; while (i !== undefined && late.has(i) && !at.has(i)) { at.set(i, { x, y, w: BOX.w, h: BOX.h }); x += BOX.w + BOX.feed; const f = flows.find(f => f.other && f.a === i); i = f && f.b; } const mine = [...at.values()].slice(free.length); while (y > 30 && !free.some(p => mine.some(q => p.x < q.x + q.w + 10 && p.x + p.w + 10 > q.x && p.y < q.y - 4 + q.h + 6 && p.y + p.h + 6 > q.y - 4))) { y -= 4; for (const q of mine) q.y -= 4; } y = Math.max(...[...at.values()].map(p => p.y + p.h)) + BOX.gap; }
    y0 = y + 22; }
  for (const f of flows) { const p = at.get(f.a), q = at.get(f.b); if (p && q) paths.push({ flow: f, pts: elbow(p.x + p.w, p.y + p.h / 2, q.x, q.y + q.h / 2, BOX.feed - 16) }); }
  let x0 = 0; if (beside && at.size) { x0 = Math.max(...[...at.values()].map(p => p.x + p.w)) + 90; y0 = 0; }
  // signals: a tree from the best connected block
  const S = blocks.filter(x => x.band === "signal"), near = new Map(S.map(x => [x.id, []])); for (const l of links) { near.get(l.a)?.push(l); near.get(l.b)?.push(l); }
  const other = (l, i) => l.a === i ? l.b : l.a, seen = new Set(), used = new Set(), rank = x => (x.kind === "control" ? 1e4 : 0) + near.get(x.id).reduce((a, l) => a + l.wires.length, 0) + near.get(x.id).length * 3, alone = [];
  if (S.length) heads.push({ x: x0, y: y0, text: "Signals" }); let y = y0 + 30, main = null;
  for (const top of [...S].sort((p, q) => rank(q) - rank(p))) {
    if (seen.has(top.id)) continue; seen.add(top.id); if (!near.get(top.id).length) { alone.push(top.id); continue; } if (main === null) main = top.id;
    const kids = new Map(), queue = [top.id], depth = new Map([[top.id, 0]]); while (queue.length) { const i = queue.shift(); for (const l of [...near.get(i)].sort((p, q) => q.wires.length - p.wires.length)) { const j = other(l, i); if (seen.has(j)) continue; seen.add(j); used.add(l); depth.set(j, depth.get(i) + 1); kids.set(i, [...(kids.get(i) || []), { id: j, l }]); queue.push(j); } }
    const size = i => { const k = kids.get(i) || []; return Math.max(BOX.h, k.reduce((a, c) => a + size(c.id) + BOX.gap, -BOX.gap)); };
    const order = { plug: 0, comm: 1, memory: 2, control: 3, logic: 4, sensor: 5, input: 6, output: 7, other: 8 }, own = [...(kids.get(top.id) || [])], sides = [[], []], tall = [0, 0]; own.sort((p, q) => size(q.id) - size(p.id));
    const rows = []; { const leaf = own.filter(c => !kids.has(c.id)), lone = own.filter(c => kids.has(c.id)); rows.push(...lone.map(c => [c])); leaf.sort((p, q) => order[blocks[p.id].kind] - order[blocks[q.id].kind]); if (pairs && own.length > 7) while (leaf.length) rows.push(leaf.splice(0, 2)); else rows.push(...leaf.map(c => [c])); rows.sort((p, q) => size(q[0].id) - size(p[0].id)); }
    for (const c of rows) { const k = tall[0] <= tall[1] ? 0 : 1; sides[k].push(c); tall[k] += size(c[0].id) + BOX.gap; }
    const H = Math.max(BOX.h + 14, ...tall.map(t => t - BOX.gap)), step = BOX.w + BOX.lane, deep = k => { let m = 0; const go = (i, n) => { m = Math.max(m, n); for (const c of kids.get(i) || []) go(c.id, n + 1); }; for (const c of sides[k]) { go(c[0].id, 1); if (c[1]) go(c[1].id, 2); } return m; }, X = x0 + deep(0) * step, W = BOX.w + 20;
    if (pairs) y += 6; at.set(top.id, { x: X, y, w: W, h: H, main: true });
    sides.forEach((side, k) => {
      const go = (list, parent, x, y) => { for (const c of list) { const h = size(c.id), p = { x, y: y + (h - BOX.h) / 2, w: BOX.w, h: BOX.h }, q = at.get(parent); at.set(c.id, p); const ye = p.y + BOX.h / 2, xs = k ? q.x + q.w : q.x, xe = k ? p.x : p.x + p.w; paths.push({ link: c.l, far: c.id, pts: parent === top.id ? [[xs, ye], [xe, ye]] : elbow(xs, q.y + q.h / 2, xe, ye), side: k }); go(kids.get(c.id) || [], c.id, k ? x + step : x - step, y); y += h + BOX.gap; } };
      side.sort((p, q) => order[blocks[p[0].id].kind] - order[blocks[q[0].id].kind] || p[0].id - q[0].id); let v = y + (H - (tall[k] - BOX.gap)) / 2; const x = k ? X + W + BOX.lane : X - step;
      for (const [c, far] of side) { go([c], top.id, x, v); if (far) { const p = { x: k ? x + step : x - step, y: v, w: BOX.w, h: BOX.h }, xs = k ? X + W : X, xe = k ? p.x : p.x + p.w, m = k ? xe - 22 : xe + 22, over = v - BOX.gap / 2; at.set(far.id, p); paths.push({ link: far.l, far: far.id, pts: [[xs, over], [m, over], [m, v + BOX.h / 2], [xe, v + BOX.h / 2]] }); } v += size(c.id) + BOX.gap; }
    });
    y += H + 30;
  }
  const wide = Math.max(4 * (BOX.w + 20), ...[...at.values()].map(p => p.x + p.w)); let x = x0; if (alone.length) { heads.push({ x: x0, y: y - 6, text: "Powered, with no signal to another block" }); y += 28; }
  for (const i of alone) { if (x + BOX.w > wide && x > x0) { x = x0; y += BOX.h + BOX.gap; } at.set(i, { x, y, w: BOX.w, h: BOX.h }); x += BOX.w + 20; }
  // links that close a loop run as curves
  for (const l of links) { if (used.has(l) || !at.has(l.a) || !at.has(l.b)) continue; const p = at.get(l.a), q = at.get(l.b), [u, v] = p.x <= q.x ? [p, q] : [q, p], flat = Math.abs(u.x - v.x) < 40; paths.push({ link: l, loop: true, curve: flat ? [u.x + u.w, u.y + u.h * 0.7, u.x + u.w + 60, u.y + u.h * 0.7, v.x + v.w + 60, v.y + v.h * 0.3, v.x + v.w, v.y + v.h * 0.3] : [u.x + u.w, u.y + u.h * 0.75, u.x + u.w + 70, u.y + u.h * 0.75, v.x - 70, v.y + v.h * 0.75, v.x, v.y + v.h * 0.75] }); }
  const all = [...at.values()]; return { at, paths, heads, main, w: Math.max(0, ...all.map(p => p.x + p.w)), h: Math.max(0, ...all.map(p => p.y + p.h)) };
}
function elbow(x0, y0, x1, y1, end = 22) { if (Math.abs(y0 - y1) < 1) return [[x0, y0], [x1, y1]]; const m = x1 > x0 ? x1 - end : x1 + end; return [[x0, y0], [m, y0], [m, y1], [x1, y1]]; }
/* The words of a diagram: a list of parts, a rail, the signals of a link and the value of a part. */
function words(d, b) {
  return {
    refs: l => shortList(l.map(i => b.parts[i].ref)), value: i => b.parts[i].val,
    rail: n => { const r = d.rails.get(n), v = r && !r.unknown ? r.volts : voltsInName(b.nets[n]); return v === null || v === undefined || /^-/.test(last(b.nets[n])) ? last(cleanNet(b.nets[n])) : +v.toFixed(2) + " V"; },
    signals: l => { const n = l.rest.length; return [...l.buses, ...(n ? [n > 1 || l.buses.length ? n === 1 ? tr`1 signal` : tr`${n} signals` : l.rest[0].name] : [])].join(" + "); },
  };
}
if (typeof module !== "undefined") module.exports = { words, diagram, edited, loops, carried, taken, ampText, wattText, arrange, shortList, ROLES, PLUGS, NAMES };
