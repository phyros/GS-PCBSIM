"use strict";
/* The MCP server as a client sees it: both generations of the protocol, and a small board whose heat is known. Run: node test/mcp.js [server.js] */
const fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-pcbsim-")), file = path.join(dir, "small board.kicad_pcb");
let bad = 0; const is = (what, ok, got = "") => { if (!ok) bad++; console.log(ok ? "ok   " : "FAIL ", what, ok ? "" : got); };

// 5 V enters at J1, a linear regulator makes 3.3 V, and U2 draws 200 mA: 1 W in all, 0.34 W of it in the regulator
const NET = { GND: 1, "+5V": 2, "+3V3": 3 }, net = n => `(net ${NET[n]} "${n}")`, pad = (n, x, y, w, h, k, f) => `(pad "${n}" smd rect (at ${x} ${y}) (size ${w} ${h}) (layers "F.Cu") ${net(k)} (pinfunction "${f[0]}") (pintype "${f[1]}"))`;
const part = (ref, val, fp, x, y, pads) => `(footprint "x:${fp}" (layer "F.Cu") (at ${x} ${y}) (property "Reference" "${ref}") (property "Value" "${val}") ${pads.join(" ")})`, seg = (x, y, u, v, k) => `(segment (start ${x} ${y}) (end ${u} ${v}) (width 0.5) (layer "F.Cu") (net ${NET[k]}))`;
fs.writeFileSync(file, `(kicad_pcb (version 20240108) (general (thickness 1.6)) (layers (0 "F.Cu" signal) (31 "B.Cu" signal)) (net 0 "") ${Object.keys(NET).map(net).join(" ")}
${part("J1", "5V input", "Conn", 5, 10, [pad(1, 0, -3, 2, 2, "+5V", ["Pin_1", "passive"]), pad(2, 0, 3, 2, 2, "GND", ["Pin_2", "passive"])])}
${part("U1", "AMS1117-3.3", "SOT-223", 18, 10, [pad(3, -3, -3, 1.5, 1, "+5V", ["VI", "power_in"]), pad(1, -3, 3, 1.5, 1, "GND", ["GND", "power_in"]), pad(2, 3, -3, 2, 3.5, "+3V3", ["VO", "power_out"])])}
${part("U2", "MYSTERY9", "QFN", 33, 10, [pad(1, -3, -3, 1, 1, "+3V3", ["VDD", "power_in"]), pad(2, -3, 3, 1, 1, "GND", ["GND", "power_in"])])}
${seg(5, 7, 15, 7, "+5V")} ${seg(21, 7, 30, 7, "+3V3")} ${seg(5, 13, 15, 13, "GND")} ${seg(15, 13, 30, 13, "GND")} (gr_rect (start 0 0) (end 40 20) (layer "Edge.Cuts")))`);

function start() {
  const p = spawn(process.execPath, [path.resolve(process.argv[2] || path.join(__dirname, "../mcp/server.js"))], { stdio: ["pipe", "pipe", "inherit"] }), wait = new Map(), notes = []; let rest = "", n = 0;
  p.stdout.on("data", d => { rest += d; for (let k; (k = rest.indexOf("\n")) >= 0; rest = rest.slice(k + 1)) { const m = JSON.parse(rest.slice(0, k)); if (m.method) notes.push(m); else if (wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } } });
  const send = m => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"), ask = (method, params) => new Promise(ok => { wait.set(++n, ok); send({ id: n, method, params }); });
  return { p, notes, send, ask, last: () => n, call: async (name, args, meta) => { const r = (await ask("tools/call", { name, arguments: args, ...(meta ? { _meta: meta } : {}) })).result; return { r, text: (r.content.find(c => c.type === "text") || {}).text, json: () => JSON.parse(r.content[0].text) }; } };
}
(async () => {
  const s = start(); let a = await s.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } }); s.send({ method: "notifications/initialized" });
  is("an earlier client gets its version", a.result.protocolVersion === "2025-06-18" && !!a.result.capabilities.tools, JSON.stringify(a));
  a = await s.ask("tools/list"); is("five tools", a.result.tools.length === 5 && a.result.tools.every(t => t.inputSchema.type === "object" && t.annotations && !("run" in t)) && !("resultType" in a.result), JSON.stringify(a).slice(0, 300));
  let c = await s.call("find_boards", { folder: dir }); is("finds the board in a folder", c.json().boards.length === 1 && c.json().boards[0].path === file, c.text);
  c = await s.call("inspect_board", { path: dir }); let j = c.json(); is("supply is J1.1 at 5 V", j.supplies[0].pin === "J1.1" && j.supplies[0].volts === 5, c.text); is("an unknown chip is called a guess", /guess/.test(j.loads.find(l => l.part === "U2").basis), c.text);
  const set = { path: file, part_currents: [{ part: "U2", mA: 200 }], ambient: 40 };
  c = await s.call("simulate_board", set, { progressToken: "p" }); j = c.json(); is("1 W on the board", Math.abs(j.heat.watts - 1) < 0.01, c.text);
  const u1 = j.parts.find(p => p.part === "U1"); is("0.34 W in the regulator", Math.abs(u1.watts - 0.34) < 0.005 && u1.chip_C > j.heat.board_average_C && j.heat.board_average_C > 40, JSON.stringify(u1)); is("no fuse is a finding", j.findings.some(f => /fuse/i.test(f.title)), c.text);
  is("progress is reported and rises", s.notes.length > 2 && s.notes.every((m, i) => m.params.progressToken === "p" && m.params.progress === i + 1), JSON.stringify(s.notes));
  c = await s.call("simulate_board", { ...set, language: "es" }); is("findings in Spanish", c.json().findings.some(f => /fusible/i.test(f.title)), c.text);
  c = await s.call("simulate_board", { ...set, supplies: [{ pin: "J1.1", volts: 9 }] }); is("another supply voltage changes the heat", Math.abs(c.json().heat.watts - 1.8) < 0.02, c.text);
  for (const show of ["heat", "current"]) { c = await s.call("board_picture", { ...set, show }); const d = Buffer.from(c.r.content[0].data, "base64"); is(`picture of ${show}`, d.subarray(1, 4).toString() === "PNG" && d.readUInt32BE(16) > 300, c.text); }
  const pdfs = []; for (let i = 0; i < 2; i++) { c = await s.call("save_review_pdf", set); pdfs.push(c.json().saved); } is("two PDFs, none replaced", pdfs[0] !== pdfs[1] && pdfs.every(f => fs.readFileSync(f).subarray(0, 5).toString() === "%PDF-"), pdfs.join());
  for (const [what, tool, args, say] of [["a missing file", "inspect_board", { path: path.join(dir, "none.kicad_pcb") }, /no file or folder/], ["an unknown pin", "simulate_board", { path: file, supplies: [{ pin: "J9.1", volts: 5 }] }, /J9\.1/], ["an unknown setting", "simulate_board", { path: file, ambiant: 3 }, /ambiant/], ["a wrong type", "simulate_board", { path: file, ambient: "hot" }, /ambient must be a number/], ["an output that is no PDF", "save_review_pdf", { path: file, output: file }, /\.pdf/]]) { c = await s.call(tool, args); is(`${what} is explained`, c.r.isError && say.test(c.text), JSON.stringify(c.r).slice(0, 300)); }
  is("the board is unchanged", fs.readFileSync(file, "utf8").startsWith("(kicad_pcb (version 20240108)"));
  a = await s.ask("nothing/here"); is("unknown method", a.error && a.error.code === -32601, JSON.stringify(a));
  let late = false; s.ask("tools/call", { name: "simulate_board", arguments: { ...set, ambient: 41 } }).then(() => { late = true; }); s.send({ method: "notifications/cancelled", params: { requestId: s.last() } }); c = await s.call("simulate_board", { ...set, ambient: 42 }); is("a cancelled call stays silent and the next one works", !late && c.json().settings.ambient_C === 42, c.text);
  const end = new Promise(ok => s.p.on("exit", ok)); s.p.stdin.end(); is("ends with its input", await end === 0);

  const m = start(), meta = v => ({ _meta: { "io.modelcontextprotocol/protocolVersion": v, "io.modelcontextprotocol/clientCapabilities": {} } });
  a = await m.ask("server/discover", meta("2026-07-28")); is("a new client discovers the server", a.result.supportedVersions.includes("2026-07-28") && a.result.resultType === "complete" && a.result.ttlMs > 0, JSON.stringify(a));
  a = await m.ask("tools/call", { name: "inspect_board", arguments: { path: file }, ...meta("2026-07-28") }); is("and calls a tool without a handshake", a.result.resultType === "complete" && !a.result.isError, JSON.stringify(a).slice(0, 300));
  a = await m.ask("tools/list", meta("2099-01-01")); is("an unknown version is refused", a.error && a.error.code === -32022 && a.error.data.supported.length > 0, JSON.stringify(a)); m.p.stdin.end();
  fs.rmSync(dir, { recursive: true, force: true }); console.log(bad ? bad + " failed" : "all checks passed"); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
