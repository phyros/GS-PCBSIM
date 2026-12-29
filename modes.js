"use strict";
/* Operating modes and heat over time: what a mode holds, and the chart of a board that warms up and cools down.
   A mode is {id, kind, name, set}. The values of the mode in use stand in the page's state itself; `set` keeps those of the others. */
const MODE_NAMES = { normal: "Normal", idle: "Idle", worst: "Worst case", off: "Everything off" };
const FULL = { chips: 100, relays: "1", lamps: "1" };
const Modes = {
  name: m => m.name || trs(MODE_NAMES[m.kind] || MODE_NAMES.normal),
  /* What belongs to a mode. Voltages, efficiency, layers and mounting belong to the board. */
  keys: extra => ["ambient", "supplies", "amps", "looked", "watts", "flows", "level", ...extra],
  take: (S, keys) => structuredClone(Object.fromEntries(keys.map(k => [k, S[k]]))),
  level: l => ({ chips: l.chips / 100, relays: +l.relays, lamps: +l.lamps }),
};
/* A time in seconds, in the unit that suits it. */
const span = s => s < 100 ? tr`${s < 10 ? +s.toFixed(1) : Math.round(s)} s` : s < 7200 ? tr`${s < 600 ? +(s / 60).toFixed(1) : Math.round(s / 60)} min` : tr`${+(s / 3600).toFixed(1)} h`;
/* When a line first passes a value, in seconds, or null. */
function passes(ts, vs, limit) { for (let i = 0; i < vs.length; i++) if (vs[i] >= limit) return i ? ts[i - 1] + (ts[i] - ts[i - 1]) * (limit - vs[i - 1]) / (vs[i] - vs[i - 1]) : ts[0]; return null; }
/* How long a line stays above a value, in seconds. */
function above(ts, vs, limit) { let s = 0; for (let i = 1; i < vs.length; i++) { const a = vs[i - 1] - limit, b = vs[i] - limit, d = ts[i] - ts[i - 1]; s += a >= 0 && b >= 0 ? d : a < 0 && b < 0 ? 0 : d * Math.max(a, b) / Math.abs(a - b); } return s; }
const ticks = (lo, hi, n, steps) => { const w = (hi - lo) / n, s = steps.find(x => x >= w) || Math.ceil(w / steps[steps.length - 1]) * steps[steps.length - 1], out = []; for (let v = Math.ceil(lo / s - 1e-9) * s; v <= hi + 1e-9; v += s) out.push(v); return out; };
/* data: {ts, lines: [{name, vs, main}], bands: [{from, to, name}], limit, stops: moments that the arrow keys go to}. pick(seconds) is called for a click, a drag or the arrow keys. Returns {at(seconds)}. */
function timeChart(box, data, pick) {
  const NS = "http://www.w3.org/2000/svg", w = Math.max(260, box.clientWidth), h = 250, L = 40, R = 10, T = 24, B = 26, { ts, lines, bands, limit } = data, end = ts[ts.length - 1], all = lines.flatMap(l => l.vs);
  let lo = Math.floor(Math.min(...all) / 10) * 10, hi = Math.ceil((Math.max(...all) + 1) / 10) * 10; const mark = limit && limit <= hi + 0.35 * (hi - lo); if (mark) hi = Math.max(hi, limit + 5);
  const X = t => L + (w - L - R) * t / end, Y = v => T + (h - T - B) * (hi - v) / (hi - lo), tag = (n, a, text) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (text !== undefined) e.textContent = text; return e; };
  const svg = tag("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, tabindex: 0, role: "slider", "aria-label": tr`Moment to show`, "aria-valuemin": 0, "aria-valuemax": Math.round(end) }), add = (...a) => svg.append(tag(...a));
  bands.forEach((b, i) => { const a = X(b.from), c = X(b.to) - a; if (i % 2 === 0) add("rect", { x: a, y: T, width: c, height: h - T - B, class: "band" }); if (c > 7.2 * b.name.length + 6) add("text", { x: a + 5, y: 16 }, b.name); });
  for (const v of ticks(lo, hi, 5, [5, 10, 20, 25, 50, 100])) { add("line", { x1: L, x2: w - R, y1: Y(v), y2: Y(v), class: "grid" }); add("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end" }, v + "°"); }
  const unit = end < 100 ? 1 : end < 7200 ? 60 : 3600, name = { 1: "s", 60: "min", 3600: "h" }[unit], tx = ticks(0, end / unit, Math.min(6, w / 75), [1, 2, 5, 10, 15, 20, 30, 60, 100]); tx.forEach((v, i) => add("text", { x: X(v * unit), y: h - 8, "text-anchor": i ? X(v * unit) > w - 30 ? "end" : "middle" : "start" }, i === tx.length - 1 || !i ? v + " " + name : v));
  if (mark) { add("line", { x1: L, x2: w - R, y1: Y(limit), y2: Y(limit), class: "limit" }); add("text", { x: w - R, y: Y(limit) + (lines.some(l => l.vs[l.vs.length - 1] > limit) ? 16 : -5), "text-anchor": "end" }, tr`limit ${limit} °C`); }
  lines.forEach((l, i) => add("polyline", { points: ts.map((t, k) => X(t).toFixed(1) + "," + Y(l.vs[k]).toFixed(1)).join(" "), class: "line l" + (l.main ? "m" : i) }));
  const cross = tag("line", { y1: T, y2: h - B, class: "cross" }), dots = lines.map((l, i) => tag("circle", { r: 4.5, class: "dot l" + (l.main ? "m" : i) })); svg.append(cross, ...dots);
  const key = document.createElement("div"); key.className = "key"; const heads = lines.map((l, i) => { const e = document.createElement("span"), k = document.createElement("i"), b = document.createElement("b"); k.className = "l" + (l.main ? "m" : i); e.append(k, l.name + " ", b); key.append(e); return b; }), when = document.createElement("span"); when.className = "now"; key.prepend(when);
  box.replaceChildren(key, svg); let now = end;
  const value = (vs, t) => { let i = ts.findIndex(x => x >= t - 1e-9); if (i < 0) i = ts.length - 1; return i ? vs[i - 1] + (vs[i] - vs[i - 1]) * (t - ts[i - 1]) / (ts[i] - ts[i - 1]) : vs[0]; };
  const show = t => { const x = X(t); cross.setAttribute("x1", x); cross.setAttribute("x2", x); lines.forEach((l, i) => { const v = value(l.vs, t); dots[i].setAttribute("cx", x); dots[i].setAttribute("cy", Y(v)); heads[i].textContent = v.toFixed(0) + " °C"; }); const b = bands.find(b => t <= b.to + 1e-6) || bands[bands.length - 1]; when.textContent = tr`After ${span(t)}, ${b.name}`; svg.setAttribute("aria-valuenow", Math.round(t)); svg.setAttribute("aria-valuetext", when.textContent); };
  const time = e => { const r = svg.getBoundingClientRect(); return Math.max(0, Math.min(end, ((e.clientX - r.left) * w / r.width - L) / (w - L - R) * end)); }; let held = false;
  svg.onpointerdown = e => { held = true; svg.setPointerCapture(e.pointerId); pick(now = time(e)); }; svg.onpointermove = e => { const t = time(e); if (held) pick(now = t); else show(t); }; svg.onpointerup = svg.onpointercancel = () => { held = false; }; svg.onpointerleave = () => show(now);
  svg.onkeydown = e => { const s = data.stops, t = { ArrowLeft: [...s].reverse().find(x => x < now - 1e-6) ?? 0, ArrowRight: s.find(x => x > now + 1e-6) ?? end, Home: 0, End: end }[e.key]; if (t === undefined) return; e.preventDefault(); pick(now = t); };
  show(now); return { at(t) { now = t ?? end; show(now); } };
}
if (typeof module !== "undefined") module.exports = { MODE_NAMES, FULL, Modes, passes, above, ticks };
