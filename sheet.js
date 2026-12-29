"use strict";
if (typeof module !== "undefined") { require("./i18n.js"); Object.assign(globalThis, require("./pdf.js"), require("./diagram.js")); }
/* The diagram for a document: sheet() lists its shapes in light colours, sheetSvg() and sheetPdf() write them. Texts are measured as Helvetica, so both files look alike. */
const INKS = ["#c2410c", "#b91c5c", "#1d5fc4", "#0f7a5a", "#7a3fc0", "#8a6a00"], INK = "#161615", GREY = "#5d5c57", EDGE = "#8f8e88";
/* d: diagram, p: its places. say: {refs(parts), rail(net), signals(link), value(part)} in the words of the page. */
function sheet(d, p, { title, note, say }) {
  const list = [], text = (x, y, s, size, o = {}) => list.push({ kind: "text", x, y, s: String(s), size, color: INK, ...o }), fit = (s, size, room, bold) => { s = String(s); if (Pdf.width(s, size, bold) <= room) return s; while (s.length > 1 && Pdf.width(s + "…", size, bold) > room) s = s.slice(0, -1); return s.trimEnd() + "…"; };
  const nets = [...d.rails.keys()], tint = n => nets.includes(n) ? INKS[nets.indexOf(n) % INKS.length] : GREY, M = 28, top = M + 58, X = v => v + M, Y = v => v + top;
  text(M, M + 20, title, 22, { bold: true }); text(M, M + 40, note, 12, { color: GREY }); for (const h of p.heads) text(X(h.x), Y(h.y + 18), trs(h.text), 17, { bold: true });
  for (const q of p.paths) {
    if (q.curve) { list.push({ kind: "curve", pts: q.curve.map((v, i) => i % 2 ? Y(v) : X(v)), color: "#b5b4ae", width: 1.4, dash: [3, 5] }); continue; }
    const pts = q.pts.map(([x, y]) => [X(x), Y(y)]); list.push({ kind: "line", pts, color: q.flow ? tint(q.flow.net) : EDGE, width: q.flow ? 2.4 : 1.5, dash: q.flow && q.flow.other ? [7, 5] : null });
    if (q.flow && q.flow.amps) { const [x, y] = pts[pts.length - 1]; text(x - 6, y - 6, ampText(q.flow.amps), 13, { anchor: "end" }); if (q.flow.volts) text(x - 6, y + 16, wattText(q.flow.amps * q.flow.volts), 12, { anchor: "end", color: GREY }); }
  }
  const via = new Map(); for (const q of p.paths) if (q.link && !q.loop) via.set(q.far, q.link);
  for (const x of d.blocks) {
    const q = p.at.get(x.id); if (!q) continue; const bx = X(q.x), by = Y(q.y), mid = by + q.h / 2, room = q.w - 22, power = x.band === "power", name = say.refs(x.parts), head = fit(name, 15, room, true), vals = [...new Set(x.parts.map(say.value))], rest = vals.length === 1 && vals[0] ? vals[0] : x.parts.length > 1 ? "×" + x.parts.length : "", left = room - Pdf.width(head + " ", 15, true);
    list.push({ kind: "box", x: bx, y: by, w: q.w, h: q.h, fill: q.main ? "#efefec" : "#ffffff", stroke: EDGE, width: q.main ? 2.2 : 1.4 }); text(bx + 12, mid - 17, fit(x.title || trs(x.role), 13, room), 13, { color: GREY }); text(bx + 12, mid + 3, head, 15, { bold: true }); if (left > 24 && rest) text(bx + 12 + Pdf.width(head + " ", 15, true), mid + 3, fit(rest, 15, left), 15);
    const wires = via.has(x.id) ? fit(say.signals(via.get(x.id)), 13, 86) : "", into = power && x.rails.length > 0, outs = power ? [...x.rails.slice(0, 1), ...(x.out || [])].slice(0, 3) : x.rails.slice(0, wires.length > 8 ? 1 : 2), far = bx + q.w - 10 - (wires ? Pdf.width(wires, 13) + 8 : 0); let at = bx + 12;
    outs.forEach((n, k) => { const s = fit(say.rail(n), 13, 66), w = 12 + Pdf.width(s, 13); if (at + w + (power && into && k === 1 ? 18 : 0) > far) return; if (into && k === 1) { list.push({ kind: "line", pts: [[at, mid + 22.5], [at + 10, mid + 22.5]], color: GREY, width: 1.2 }, { kind: "line", pts: [[at + 6, mid + 19.5], [at + 10, mid + 22.5], [at + 6, mid + 25.5]], color: GREY, width: 1.2 }); at += 18; } list.push({ kind: "dot", x: at + 4, y: mid + 22.5, r: 4, color: tint(n) }); text(at + 12, mid + 27, s, 13); at += w + 8; });
    if (wires) text(bx + q.w - 10, mid + 27, wires, 13, { anchor: "end", color: GREY });
  }
  const wide = Math.max(p.w, Pdf.width(title, 22, true), Pdf.width(note, 12), ...p.heads.map(h => h.x + Pdf.width(trs(h.text), 17, true))), curves = list.filter(s => s.kind === "curve").flatMap(s => s.pts.filter((_, i) => i % 2 === 0)); return { w: Math.max(wide + 2 * M, ...curves.map(x => x + 8)), h: p.h + top + M, list, title };
}
const n1 = v => +v.toFixed(1);
function sheetSvg({ w, h, list, title }) {
  const esc = s => s.replace(/[&<>"]/g, c => "&#" + c.charCodeAt() + ";").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""), line = s => `fill="none" stroke="${s.color}" stroke-width="${s.width}" stroke-linejoin="round"${s.dash ? ` stroke-dasharray="${s.dash.join(" ")}"` : ""}`;
  const one = s => s.kind === "text" ? `<text x="${n1(s.x)}" y="${n1(s.y)}" font-size="${s.size}" fill="${s.color}"${s.bold ? ' font-weight="bold"' : ""}${s.anchor ? ` text-anchor="${s.anchor}"` : ""}>${esc(s.s)}</text>` : s.kind === "line" ? `<path d="M${s.pts.map(q => q.map(n1).join(" ")).join("L")}" ${line(s)}/>` : s.kind === "curve" ? `<path d="M${s.pts.slice(0, 2).map(n1).join(" ")}C${s.pts.slice(2).map(n1).join(" ")}" ${line(s)}/>` : s.kind === "dot" ? `<circle cx="${n1(s.x)}" cy="${n1(s.y)}" r="${s.r}" fill="${s.color}"/>` : `<rect x="${n1(s.x)}" y="${n1(s.y)}" width="${s.w}" height="${n1(s.h)}" rx="4" fill="${s.fill}" stroke="${s.stroke}" stroke-width="${s.width}"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w)}" height="${Math.ceil(h)}" viewBox="0 0 ${Math.ceil(w)} ${Math.ceil(h)}" font-family="Helvetica, Arial, sans-serif"><title>${esc(title)}</title><rect width="100%" height="100%" fill="#ffffff"/>\n${list.map(one).join("\n")}\n</svg>\n`;
}
/* One landscape or portrait page: A4 if the texts stay readable on it, else A3 or larger. */
function sheetPdf({ w, h, list, title }, lang) {
  const sizes = [[595, 842], [842, 1191], [1191, 1684], [1684, 2384]].map(([p, q]) => w > h ? [q, p] : [p, q]), k = ([p, q]) => Math.min(1, (p - 24) / w, (q - 24) / h), size = sizes.find(s => k(s) >= 0.55) || sizes[3], f = k(size), d = new Pdf(...size), ox = (size[0] - w * f) / 2, oy = 12, rgb = c => [1, 3, 5].map(i => +(parseInt(c.slice(i, i + 2), 16) / 255).toFixed(3)), X = v => ox + v * f, Y = v => oy + v * f; d.page();
  for (const s of list) {
    if (s.kind === "text") d.put(s.s, X(s.x) - (s.anchor ? Pdf.width(s.s, s.size * f, s.bold) : 0), Y(s.y), +(s.size * f).toFixed(2), { bold: s.bold, color: rgb(s.color) });
    else if (s.kind === "line") d.path(s.pts.map(([x, y]) => [X(x), Y(y)]), { stroke: rgb(s.color), width: s.width * f, dash: s.dash && s.dash.map(v => v * f) }); else if (s.kind === "curve") d.path([[X(s.pts[0]), Y(s.pts[1])], s.pts.slice(2).map((v, i) => i % 2 ? Y(v) : X(v))], { stroke: rgb(s.color), width: s.width * f, dash: s.dash.map(v => v * f) });
    else if (s.kind === "box") d.path([[X(s.x), Y(s.y)], [X(s.x + s.w), Y(s.y)], [X(s.x + s.w), Y(s.y + s.h)], [X(s.x), Y(s.y + s.h)]], { fill: rgb(s.fill), stroke: rgb(s.stroke), width: s.width * f, close: true });
    else { const r = s.r * f, c = r * 0.5523, x = X(s.x), y = Y(s.y); d.path([[x + r, y], [x + r, y + c, x + c, y + r, x, y + r], [x - c, y + r, x - r, y + c, x - r, y], [x - r, y - c, x - c, y - r, x, y - r], [x + c, y - r, x + r, y - c, x + r, y]], { fill: rgb(s.color), close: true }); }
  }
  return d.bytes(title, lang);
}
if (typeof module !== "undefined") module.exports = { sheet, sheetSvg, sheetPdf };
