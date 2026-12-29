"use strict";
/* The board in 3D beside its block diagram. A click in one marks the same part in the other.
   bothViews(on) → {open(board, box, paths, project), plan(survey, tree, supplies, nets, edits), show(state), canSave(yes)}.
   on.change(split) is called when the split changes, on.edit(edits) when a person names or groups blocks, on.save(ending, data) for a file, and on.about() gives {name, mode} for its heading. */
function bothViews(on) {
  const $ = i => document.getElementById(i), esc = s => String(s).replace(/[&<>"']/g, c => "&#" + c.charCodeAt() + ";"), root = $("both"), svg = $("dia"), about = $("about"), NS = "http://www.w3.org/2000/svg";
  let models = null, project = "", ways = [], B = null, box = null, paths = null, loaded = null, D = null, P = null, pick = null, S = { split: "row", ratio: 0.5 }, raw = null, nets = {}, amounts = "", edits = { names: {}, groups: [] }, making = null, cam = { x: 0, y: 0, k: 1 }, fitted = false, solid = null, print = "";
  const ref = i => B.parts[i].ref, refs = l => shortList(l.map(ref)), volt = v => +v.toFixed(2) + " V", RAIL = ["var(--r0)", "var(--r1)", "var(--r2)", "var(--r3)", "var(--r4)", "var(--r5)"];
  const railName = n => { const r = D.rails.get(n), v = r && !r.unknown ? r.volts : voltsInName(B.nets[n]); return v === null || v === undefined || /^-/.test(last(B.nets[n])) ? last(cleanNet(B.nets[n])) : volt(v); };
  const job = x => x.title || trs(x.role), figure = (x, n, sign = 1) => { const a = sign * taken(B, x, n, nets), v = D.rails.get(n); return a > 5e-4 ? ` (${ampText(a)}${v && !v.unknown ? ", " + wattText(a * v.volts) : ""})` : ""; };
  const colour = n => { const i = [...D.rails.keys()].indexOf(n); return i < 0 ? "var(--soft)" : RAIL[i % RAIL.length]; };

  /* ---------- diagram ---------- */
  const cut = (t, n) => t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t, wrap = (t, n) => { const out = [""]; for (const w of t.split(" ")) { const l = out[out.length - 1]; if (l && (l + " " + w).length > n) out.push(w); else out[out.length - 1] = l ? l + " " + w : w; } return out.length > 2 ? [out[0], cut(out.slice(1).join(" "), n)] : out.map(l => cut(l, n)); };
  const ruler = document.createElement("canvas").getContext("2d"), wide = (t, size, bold) => { ruler.font = `${bold ? 600 : 400} ${size}px "Hanken Grotesk",system-ui,sans-serif`; return ruler.measureText(t).width; }, trim = (t, size, room, bold) => { if (wide(t, size, bold) <= room) return t; while (t.length > 1 && wide(t + "…", size, bold) > room) t = t.slice(0, -1); return t.trimEnd() + "…"; };
  const signals = l => { const n = l.rest.length; return [...l.buses, ...(n ? [n > 1 || l.buses.length ? n === 1 ? tr`1 signal` : tr`${n} signals` : l.rest[0].name] : [])].join(" + "); };
  function drawPlan() {
    if (!D) return; const o = [], line = p => "M" + p.map(q => q.map(v => v.toFixed(1)).join(" ")).join("L");
    for (const h of P.heads) o.push(`<text class="head" x="${h.x}" y="${h.y + 18}">${esc(trs(h.text))}</text>`);
    P.paths.forEach((p, i) => {
      const d = p.curve ? `M${p.curve[0]} ${p.curve[1]}C${p.curve.slice(2).join(" ")}` : line(p.pts);
      if (p.flow) { o.push(`<g class="flow${p.flow.other ? " other" : ""}" data-p="${i}"><path d="${d}" style="stroke:${colour(p.flow.net)}"/>${p.flow.amps ? `<text class="amps" x="${p.pts[p.pts.length - 1][0] - 6}" y="${(p.pts[p.pts.length - 1][1] - 6).toFixed(1)}">${ampText(p.flow.amps)}</text>${p.flow.volts ? `<text class="watts" x="${p.pts[p.pts.length - 1][0] - 6}" y="${(p.pts[p.pts.length - 1][1] + 16).toFixed(1)}">${wattText(p.flow.amps * p.flow.volts)}</text>` : ""}` : ""}</g>`); return; }
            o.push(`<g class="wire${p.loop ? " loop" : ""}" data-p="${i}" data-l="${D.links.indexOf(p.link)}"><path class="hit" d="${d}"/><path d="${d}"/></g>`);
    });
    const by = new Map(); for (const p of P.paths) if (p.link && !p.loop) by.set(p.far, p.link);
    for (const x of D.blocks) {
      const q = P.at.get(x.id); if (!q) continue; const v = B.parts[x.parts[0]].val, n = x.parts.length, name = refs(x.parts), same = x.parts.every(i => B.parts[i].val === v), y = q.h / 2, volts = x.band === "power";
      const outs = volts ? [...(x.rails.length ? [x.rails[0]] : []), ...x.out] : x.rails, via = by.has(x.id) ? cut(signals(by.get(x.id)), 13) : "", tag = outs.slice(0, volts ? 3 : via.length > 8 ? 1 : 2).map(r => ({ t: cut(railName(r), 9), c: colour(r) })); let at = 12; const badges = tag.map((b, k) => { const s = `${volts && k === 1 && x.rails.length ? `<text class="to" x="${at}" y="${y + 27}">→</text>` : ""}<circle cx="${at + 4 + (volts && k === 1 && x.rails.length ? 18 : 0)}" cy="${y + 22.5}" r="4" style="fill:${b.c}"/><text class="tag" x="${at + 12 + (volts && k === 1 && x.rails.length ? 18 : 0)}" y="${y + 27}">${esc(b.t)}</text>`; at += 24 + b.t.length * 7 + (volts && k === 1 ? 18 : 0); return s; }).join("");
      const room = q.w - 22, far = wrap(job(x), 17).map(t => trim(t, 18.5, q.w - 8)), role = job(x), title = trim(name, 15, room, true), rest = same && v ? v : n > 1 ? "×" + n : "", space = room - wide(title + " ", 15, true), big = Math.min(26, Math.max(17, 26 * (q.w - 12) / wide(name, 26, true)));
      o.push(`<g class="block${q.main ? " main" : ""}${x.members ? " group" : ""}" data-b="${x.id}" tabindex="0" role="button" aria-label="${esc(name + ", " + role)}" transform="translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})"><rect width="${q.w}" height="${q.h}" rx="4"/><g class="near"><text class="role" x="12" y="${y - 17}">${esc(trim(role, 13, room))}</text><text class="name" x="12" y="${y + 3}"><tspan class="ref">${esc(title)}</tspan>${space > 24 && rest ? " " + esc(trim(rest, 15, space)) : ""}</text>${badges}${via ? `<text class="via" x="${q.w - 10}" y="${y + 27}">${esc(via)}</text>` : ""}</g><g class="far"><text class="big" x="${q.w / 2}" y="${y - (far.length > 1 ? 12 : 3)}" style="font-size:${big.toFixed(1)}px">${esc(trim(name, big, q.w - 10, true))}</text>${far.map((t, k) => `<text class="mid" x="${q.w / 2}" y="${y + (far.length > 1 ? 8 : 20) + k * 18}">${esc(t)}</text>`).join("")}</g></g>`);
    }
    if (!D.blocks.length) o.push(`<text class="head" x="0" y="20">${esc(tr`I found no chips or connectors to draw.`)}</text>`);
    svg.innerHTML = `<g id="dia-in">${o.join("")}</g>`; mark(); place();
  }
  const place = () => { const g = $("dia-in"); if (!g) return; g.setAttribute("transform", `translate(${cam.x.toFixed(1)} ${cam.y.toFixed(1)}) scale(${cam.k.toFixed(4)})`); svg.classList.toggle("away", cam.k < 0.62); };
  function fit() {
    if (!D) return; const w = svg.clientWidth, h = svg.clientHeight; if (!w || !h) return; const top = $("dia-bar").offsetHeight + 18, size = q => Math.min(1.1, (w - 32) / q.w, (h - top - 16) / q.h);
    let best = ways[0]; for (const q of ways) if (size(q) > size(best) * 1.04) best = q; if (best !== P) { P = best; drawPlan(); }
    cam.k = Math.max(0.12, Math.min(1.1, (w - 32) / P.w, (h - top - 16) / P.h)); cam.x = (w - P.w * cam.k) / 2; cam.y = top + Math.max(0, (h - top - 16 - P.h * cam.k) / 2); fitted = true; place();
  }
  function zoom(f, x = svg.clientWidth / 2, y = svg.clientHeight / 2) { const k = Math.max(0.1, Math.min(3, cam.k * f)); f = k / cam.k; cam = { k, x: x - (x - cam.x) * f, y: y - (y - cam.y) * f }; fitted = false; place(); }
  function bring(id) { const q = P.at.get(id); if (!q) return; const w = svg.clientWidth, h = svg.clientHeight, x = q.x * cam.k + cam.x, y = q.y * cam.k + cam.y; if (x < 8 || y < 56 || x + q.w * cam.k > w - 8 || y + Math.min(q.h * cam.k, h - 70) > h - 8) { cam.x = w / 2 - (q.x + q.w / 2) * cam.k; cam.y = (h + 48) / 2 - (q.y + q.h / 2) * cam.k; fitted = false; place(); } }

  /* ---------- what is chosen: {block, part} or {link} ---------- */
  function mark() {
    svg.classList.toggle("making", !!making); $("d-group").setAttribute("aria-pressed", !!making); if (making) { svg.classList.remove("some"); for (const g of svg.querySelectorAll("[data-b]")) { const x = D.blocks[g.dataset.b], on = making.keys.has(x.key); g.classList.toggle("on", on); g.classList.remove("next"); g.classList.toggle("no", !!making.keys.size && x.band !== making.band); g.setAttribute("aria-pressed", on); } for (const g of svg.querySelectorAll("[data-p]")) g.classList.remove("on"); return; }
    const near = new Set(), on = new Set(), lines = new Set(); if (pick && pick.link !== undefined) { const l = D.links[pick.link]; on.add(l.a).add(l.b); lines.add(l); } else if (pick) for (const id of pick.blocks) { on.add(id); for (const l of D.links) if (l.a === id || l.b === id) { near.add(l.a === id ? l.b : l.a); lines.add(l); } for (const f of D.flows) if (f.a === id || f.b === id) { near.add(f.a === id ? f.b : f.a); lines.add(f); } for (const n of D.blocks[id].band === "signal" ? D.blocks[id].rails : []) if (D.makes.has(n)) near.add(D.makes.get(n)); if (D.blocks[id].out) for (const x of D.blocks) if (x.band === "signal" && x.rails.some(n => D.blocks[id].out.includes(n))) near.add(x.id); }
    svg.classList.toggle("some", !!pick); for (const g of svg.querySelectorAll("[data-b]")) { const id = +g.dataset.b; g.classList.toggle("on", on.has(id)); g.classList.toggle("next", near.has(id) && !on.has(id)); } for (const g of svg.querySelectorAll("[data-p]")) { const p = P.paths[g.dataset.p]; g.classList.toggle("on", lines.has(p.link || p.flow)); }
  }
  function choose(p, from) {
    pick = p; mark(); tell(); if (!p) { solid && solid.mark(null); return label(); } let parts, help;
    if (p.link !== undefined) { const l = D.links[p.link]; parts = [...D.blocks[l.a].parts, ...D.blocks[l.b].parts]; help = []; } else if (p.part !== undefined && !(D.of.get(p.part) || []).length) { parts = [p.part]; help = p.blocks.flatMap(b => D.blocks[b].parts); } else { parts = p.part !== undefined ? [p.part] : p.blocks.flatMap(b => D.blocks[b].parts); help = p.blocks.flatMap(b => [...D.blocks[b].parts, ...D.blocks[b].help]); }
    if (solid) { solid.mark({ parts, help, nets: p.link !== undefined ? D.links[p.link].nets : null }); if (from !== "solid") solid.focus(parts); } if (from !== "plan" && p.link === undefined && p.blocks.length) bring(p.blocks[0]); label();
  }
  const chooseBlock = (id, from) => { if (making) return toggle(id); const x = D.blocks[id]; choose({ blocks: [...new Set(x.parts.length === 1 ? D.of.get(x.parts[0]) : [id])] }, from); if (from === "about") bring(id); };
  function choosePart(i, from) { if (making) { const l = D.of.get(i) || []; return l.length ? toggle(l.find(id => D.blocks[id].band === making.band) ?? l[0]) : undefined; } if (i < 0) return choose(null, from); const own = D.of.get(i), h = D.helped.get(i); choose({ blocks: own || (h ? [h.block] : []), part: i }, from); }
  /* The name of what is chosen, over the board. */
  function label() {
    const e = $("s-name"); if (!pick || !solid || pick.link !== undefined) { e.hidden = true; return; } const i = pick.part !== undefined ? pick.part : pick.blocks.length ? D.blocks[pick.blocks[0]].parts[0] : -1; if (i < 0) { e.hidden = true; return; } const [x, y, seen] = solid.screen(i); e.hidden = !seen || x < 0 || y < 20 || x > $("gl").clientWidth || y > $("gl").clientHeight; e.textContent = ref(i); e.style.transform = `translate(${x}px,${y - 12}px) translate(-50%,-100%)`;
  }

  /* ---------- words ---------- */
  const jump = (id, extra = "") => `<button data-go="${id}"><b>${esc(refs(D.blocks[id].parts))}</b> ${esc(job(D.blocks[id]))}${extra}</button>`, chips = l => `<p class="parts">${l.map(i => `<button data-part="${i}" title="${esc(B.parts[i].val)}">${esc(ref(i))}</button>`).join("")}</p>`;
  const rail = n => `<b>${esc(railName(n))}</b>`;
  function helpText(i) {
    const h = D.helped.get(i); if (!h) return ""; const to = esc(ref(h.part)); return h.why === "steady" ? tr`Keeps the supply of ${to} steady.` : h.why === "coil" ? tr`Part of the converter ${to}.` : h.why === "pull" ? tr`Holds or loads a signal of ${to}.` : tr`Belongs to ${to}.`;
  }
  function tell() {
    if (!D) return about.innerHTML = ""; const o = [];
    if (making) return about.innerHTML = `<h2>${tr`Group blocks`}</h2><p>${tr`Click the blocks that belong together. Power blocks and signal blocks can't share a group.`}</p>${chosen().length ? `<div class="go">${chosen().map(x => jump(x.id)).join("")}</div>` : ""}<form id="a-group"><label>${tr`Name of the group`} <input type="text" id="g-name" maxlength="40" value="${esc(making.name)}" autocomplete="off"></label><p class="bad" role="alert">${esc(making.err || "")}</p><p class="row"><button class="btn main"${chosen().length < 2 ? " disabled" : ""}>${tr`Make group`}</button> <button class="btn" type="button" id="g-off">${tr`Cancel`}</button></p></form>`;
    if (!pick) {
      const sup = raw.blocks.filter(x => x.role === "Supply"), alt = raw.blocks.filter(x => x.role === "Other supply"), conv = raw.blocks.filter(x => x.band === "power" && x.out && x.rails.length && /converter|Regulator|supply$|charger|management/i.test(x.role)), main = P.main !== null ? D.blocks[P.main] : null;
      o.push(`<h2>${tr`How this board works`}</h2>`); if (sup.length) o.push(`<p>${tr`Power comes in at ${sup.map(x => `<b>${esc(refs(x.parts))}</b> (${volt(x.volts)})`).join(", ")}.`} ${alt.length ? tr`It can also come in at ${alt.map(x => `<b>${esc(refs(x.parts))}</b> (${volt(x.volts)})`).join(", ")}.` : ""} ${[...conv.reduce((m, x) => { const k = x.out.map(rail).join(", ") + "|" + rail(x.rails[0]) + "|" + (x.role === "Isolated converter"); return m.set(k, [...(m.get(k) || []), x]); }, new Map()).values()].map(l => { const x = l[0], who = `<b>${esc(refs(l.flatMap(x => x.parts)))}</b>`, to = x.out.map(rail).join(", "), up = rail(x.rails[0]); return x.role === "Isolated converter" ? tr`${who}: isolated ${to} from ${up}.` : tr`${who}: ${to} from ${up}.`; }).join(" ")}</p>`); else o.push(`<p>${tr`I could not tell where power comes in. Set it under Power, in the heat and current view.`}</p>`);
      if (main) { const n = D.links.filter(l => l.a === main.id || l.b === main.id).length; o.push(`<p>${tr`${`<b>${esc(refs(main.parts))}</b>`} (${esc(job(main))}) stands at the centre, joined to ${n} other blocks.`}</p>`); }
      o.push(`<p class="soft">${tr`Worked out from part values, pin names and net names, so check what matters. Click a block, a line or a part to follow it.`}</p>`);
    } else if (pick.link !== undefined) {
      const l = D.links[pick.link]; o.push(`<h2>${tr`${esc(refs(D.blocks[l.a].parts))} to ${esc(refs(D.blocks[l.b].parts))}`}</h2><p>${esc(signals(l))}</p><p class="nets">${[...new Set(l.wires.map(w => w.name))].map(esc).join(", ")}</p><p class="soft">${tr`Tracks of these signals on the outer layers are marked in yellow on the board.`}</p><div class="go">${jump(l.a)}${jump(l.b)}</div>`);
    } else {
      const i = pick.part, own = i !== undefined && D.of.has(i); if (i !== undefined && !own) o.push(`<h2>${esc(ref(i))} <span>${esc(B.parts[i].val)}</span></h2><p>${helpText(i) || (B.parts[i].dnp ? tr`Marked “do not populate”.` : tr`Not in the diagram, because nothing on the board shows what it does.`)}</p>`);
      const main = pick.blocks.map(id => D.blocks[id]); if (main.length) {
        const x = main[0], l = D.links.filter(l => pick.blocks.includes(l.a) || pick.blocks.includes(l.b)), help = [...new Set(main.flatMap(x => x.help))], inn = main.find(x => x.band === "power" && x.rails.length), made = main.find(x => x.out && x.out.length), many = x.parts.length > 1 && !x.members, one = i !== undefined && own && x.parts.length > 1, vals = [...new Set(x.parts.map(i => B.parts[i].val))].filter(Boolean).slice(0, x.members ? 0 : 9);
        o.push(i !== undefined && !own ? `<h3>${esc(refs(x.parts))} <span>${esc(vals.join(", "))}</span></h3>` : `<h2>${esc(one ? ref(i) : refs(x.parts))} <span>${esc(one ? B.parts[i].val : vals.join(", "))}</span></h2>`); o.push(`<p>${main.map(x => esc(x.title && !x.members ? `${x.title} (${trs(x.role)})` : job(x))).filter((t, k, a) => a.indexOf(t) === k).join(". ")}. ${one && many ? tr`One of ${x.parts.length} alike: ${esc(refs(x.parts))}.` : ""}</p>`);
        o.push(`<form id="a-name" data-key="${esc(x.key)}"><label>${tr`Name in the diagram`} <input type="text" maxlength="40" value="${esc(x.title || "")}" placeholder="${esc(trs(x.role))}" autocomplete="off"></label><button class="btn">${tr`Save name`}</button>${x.members ? ` <button class="btn" type="button" id="g-split">${tr`Split the group`}</button>` : ""}</form>`);
        if (x.members) o.push(`<h3>${tr`In this group`}</h3><p>${x.members.map(m => `<b>${esc(refs(m.parts))}</b> ${esc(job(m))}`).join(", ")}</p>`);
        const feeds = made ? D.blocks.filter(y => !pick.blocks.includes(y.id) && y.rails.some(n => made.out.includes(n))) : [], from = !made && x.rails.length ? x.rails : []; if (made && inn) o.push(`<p>${tr`Takes ${inn.rails.map(n => rail(n) + figure(inn, n)).join(", ")} and gives ${made.out.map(n => rail(n) + figure(made, n, -1)).join(", ")}.`}</p>`); else if (made) o.push(`<p>${tr`Brings in ${made.out.map(n => rail(n) + figure(made, n, -1)).join(", ")}.`}</p>`);
        if (from.length) o.push(`<p>${tr`Runs from ${from.map(n => { const m = D.makes.get(n); return rail(n) + figure(x, n) + (m !== undefined ? ` (${esc(refs(D.blocks[m].parts))})` : ""); }).join(", ")}.`}</p>`);
        for (const c of D.control.filter(c => pick.blocks.includes(c.power))) o.push(`<p>${tr`Switched by ${esc(ref(c.part))} through ${esc(c.name)}.`}</p>`);
        if (l.length) o.push(`<h3>${tr`Connected to`}</h3><div class="go">${l.map(l => jump(pick.blocks.includes(l.a) ? l.b : l.a, `<small>${esc(signals(l))}</small>`)).join("")}</div>`); if (feeds.length) o.push(`<h3>${tr`Powers`}</h3><div class="go">${feeds.map(y => jump(y.id)).join("")}</div>`); if (help.length) o.push(`<h3>${tr`Parts around it`}</h3>${chips(help)}`);
      }
    }
    about.innerHTML = o.join(""); about.scrollTop = 0;
  }
  /* ---------- names and groups ---------- */
  const chosen = () => D.blocks.filter(x => making.keys.has(x.key)), typed = () => { const e = $("g-name"); if (e) making.name = e.value; };
  function group(yes) { making = yes ? { band: null, keys: new Set(), name: "" } : null; if (yes) { pick = null; if (solid) solid.mark(null); label(); } mark(); tell(); }
  function toggle(id) { const x = D.blocks[id]; typed(); making.err = ""; if (making.keys.size && x.band !== making.band) making.err = tr`Power blocks and signal blocks can't share a group.`; else { making.band = x.band; if (!making.keys.delete(x.key)) making.keys.add(x.key); } mark(); tell(); if (solid) solid.mark(making.keys.size ? { parts: chosen().flatMap(x => x.parts), help: [], nets: null } : null); }
  function edit(e, key) { edits = e; on.edit(e); making = null; build2(); const x = D.blocks.find(x => x.key === key); pick = null; if (x) choose({ blocks: [x.id] }, "about"); else choose(null, "about"); if (x) bring(x.id); }
  function makeGroup() {
    typed(); const l = chosen(), name = making.name.trim(); if (l.length < 2) return; if (!name) { making.err = tr`Give the group a name.`; tell(); return $("g-name").focus(); } if (loops(D, l.map(x => x.id))) { making.err = tr`Power runs from these blocks through another one and back. Add that block to the group too.`; return tell(); }
    const gone = new Set(l.filter(x => x.members).map(x => x.group)), groups = [...edits.groups.filter((_, k) => !gone.has(k)), { name, band: making.band, refs: l.flatMap(x => x.parts).map(ref) }]; edit({ ...edits, groups }, "group:" + (groups.length - 1));
  }
  function rename(key, name) { name = name.trim(); const x = D.blocks.find(x => x.key === key); if (!x || name === (x.title || "")) return; if (x.members) { if (name) edit({ ...edits, groups: edits.groups.map((g, k) => k === x.group ? { ...g, name } : g) }, key); return; } const names = { ...edits.names }; if (name) names[key] = name; else delete names[key]; edit({ ...edits, names }, key); }
  $("d-group").onclick = () => group(!making);
  about.addEventListener("submit", e => { e.preventDefault(); if (e.target.id === "a-group") makeGroup(); else rename(e.target.dataset.key, e.target.querySelector("input").value); });
  /* ---------- files ---------- */
  async function file(ending) {
    const { name, mode } = on.about(), when = new Date().toLocaleDateString(LOCALE[language()], { day: "numeric", month: "long", year: "numeric" }), page = sheet(D, P, { title: tr`How ${name} works`, note: tr`Made from the KiCad board on ${when}. Currents are estimates.` + (mode ? " " + tr`Operating mode: ${mode}.` : ""), say: { refs, rail: railName, signals, value: i => B.parts[i].val } });
    $("d-save").open = false; $("d-err").textContent = ""; try { await on.save(ending, ending === "pdf" ? new Blob([sheetPdf(page, language())], { type: "application/pdf" }) : new Blob([sheetSvg(page)], { type: "image/svg+xml" })); } catch (e) { console.error(e); $("d-err").textContent = tr`The file was not saved. Try again.`; }
  }
  $("d-pdf").onclick = () => file("pdf"); $("d-svg").onclick = () => file("svg");
  about.addEventListener("click", e => { if (e.target.id === "g-off") return group(false); if (e.target.id === "g-split") { const x = D.blocks[pick.blocks[0]]; return edit({ ...edits, groups: edits.groups.filter((_, k) => k !== x.group) }, ""); } const g = e.target.closest("[data-go]"), p = e.target.closest("[data-part]"); if (g) chooseBlock(+g.dataset.go, "about"); else if (p) choosePart(+p.dataset.part, "about"); });

  /* ---------- diagram: pointer and keys ---------- */
  const ptr = new Map(); let dragged = 0, down = null;
  svg.addEventListener("pointerdown", e => { if (!ptr.size) { dragged = 0; down = e.target; } ptr.set(e.pointerId, [e.clientX, e.clientY]); });
  svg.addEventListener("pointermove", e => {
    const was = ptr.get(e.pointerId), now = [e.clientX, e.clientY], r = svg.getBoundingClientRect(); if (!was) return; const dx = now[0] - was[0], dy = now[1] - was[1]; dragged += Math.abs(dx) + Math.abs(dy); ptr.set(e.pointerId, now); if (dragged <= 4) return; if (!svg.hasPointerCapture(e.pointerId)) svg.setPointerCapture(e.pointerId);
    if (ptr.size === 2) { const o = [...ptr].find(p => p[0] !== e.pointerId)[1], d = p => Math.hypot(p[0] - o[0], p[1] - o[1]); zoom(d(now) / Math.max(1, d(was)), o[0] - r.left, o[1] - r.top); } else { cam.x += dx; cam.y += dy; fitted = false; place(); }
  });
  svg.addEventListener("pointerup", e => { const one = ptr.size === 1; ptr.delete(e.pointerId); if (!one || dragged > 4 || e.button) return; const b = down.closest("[data-b]"), l = down.closest("[data-l]"); if (b) chooseBlock(+b.dataset.b, "plan"); else if (making) return; else if (l) choose({ link: +l.dataset.l, blocks: [] }, "plan"); else choose(null, "plan"); }); svg.addEventListener("pointercancel", e => ptr.delete(e.pointerId));
  svg.addEventListener("wheel", e => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  svg.addEventListener("keydown", e => { const b = e.target.closest("[data-b]"); if (b && (e.key === "Enter" || e.key === " ")) { chooseBlock(+b.dataset.b, "plan"); e.preventDefault(); } else if (e.key === "+" || e.key === "=") zoom(1.3); else if (e.key === "-") zoom(1 / 1.3); });
  svg.addEventListener("focusin", e => { const b = e.target.closest("[data-b]"); if (b && b.matches(":focus-visible")) bring(+b.dataset.b); });
  root.addEventListener("keydown", e => { if (e.key === "Escape" && making) group(false); else if (e.key === "Escape" && pick) choose(null, "plan"); });
  $("d-in").onclick = () => zoom(1.35); $("d-out").onclick = () => zoom(1 / 1.35); $("d-fit").onclick = fit;

  /* ---------- board ---------- */
  function ready() {
    if (solid) return; const tip = $("s-tip"); try { solid = solidBoard($("gl"), { drawn: label, pick: i => choosePart(i, "solid"), hover: (i, [x, y]) => { tip.hidden = i < 0 || !!pick && pick.part === i; if (tip.hidden) return; const id = D && D.of.get(i), h = D && D.helped.get(i); tip.textContent = `${ref(i)} ${B.parts[i].val}\n${id ? trs(D.blocks[id[0]].role) : h ? helpText(i) : ""}`.trim(); tip.style.left = Math.max(0, Math.min(x + 14, $("gl").clientWidth - 210)) + "px"; tip.style.top = Math.max(4, y - 58) + "px"; } }); } catch (e) { console.error(e); solid = { ok: false }; }
    if (!solid.ok) { solid = null; $("s-none").hidden = false; }
  }
  for (const w of ["top", "bottom", "angle"]) $("s-" + w).onclick = () => solid && solid.look(w); $("s-in").onclick = () => solid && solid.zoom(1.35); $("s-out").onclick = () => solid && solid.zoom(1 / 1.35);

  /* ---------- 3D models ---------- */
  const say3d = s => {
    const n = B.parts.filter(p => !p.dnp && (p.models || []).length).length, gone = new Set(s.missing), with3d = B.parts.filter(p => !p.dnp && (p.models || []).some(m => !gone.has(m.path))).length; $("m-net").hidden = $("m-net-say").hidden = Models.inClaude; $("m-online").checked = Models.allowed();
    $("m-box").querySelector("summary").textContent = s.busy ? tr`3D models, ${s.done} of ${s.all}` : tr`3D models`;
    $("m-say").textContent = !B.hasModels && !n ? tr`This project was saved before the app could read 3D models. Add it again to see them.` : !n ? tr`This board names no 3D models, so its parts are plain shapes.` : s.busy ? s.now ? tr`Getting ${s.now}` : tr`Looking for the models` : with3d === n ? tr`All ${n} parts that name a 3D model show it.` : tr`${with3d} of ${n} parts have their real model. The others are plain shapes.`;
    const l = s.busy ? [] : [...new Set(B.parts.filter(p => !p.dnp && (p.models || []).every(m => gone.has(m.path))).flatMap(p => p.models || []).map(m => m.path).map(p => p.replace(/\\/g, "/").split("/").pop()))].sort(byRef); $("m-missing").innerHTML = l.length ? `<p>${Models.offline() ? tr`KiCad's library could not be reached. Try again when there is internet.` : ""} ${tr`Not found:`} ${l.slice(0, 40).map(esc).join(", ")}${l.length > 40 ? "…" : ""}</p>` : "";
  };
  function getModels() { if (models) models.stop(); models = null; if (!solid || !B) return; const b = B; models = Models.load(b, project, (name, mesh, ext) => { if (B === b && solid) solid.model(name, mesh, ext); }, s => { if (B === b) say3d(s); }); }
  $("m-online").onchange = e => { Models.allow(e.target.checked); getModels(); }; $("m-dir").onchange = e => { const n = Models.choose([...e.target.files]); e.target.value = ""; if (n) getModels(); else $("m-say").textContent = tr`There are no KiCad models in that folder. Choose the one called 3dmodels.`; };

  /* ---------- split ---------- */
  const col = () => S.split === "col" || innerWidth <= 700, lay = () => { root.classList.toggle("stacked", col()); root.style.setProperty("--part", (S.ratio * 100).toFixed(2) + "%"); $("b-row").setAttribute("aria-pressed", S.split !== "col"); $("b-col").setAttribute("aria-pressed", S.split === "col"); const s = $("split"); s.setAttribute("aria-orientation", col() ? "horizontal" : "vertical"); s.setAttribute("aria-valuenow", Math.round(S.ratio * 100)); };
  const share = v => { S.ratio = Math.max(0.15, Math.min(0.85, v)); lay(); on.change(S); };
  for (const w of ["row", "col"]) $("b-" + w).onclick = () => { S.split = w; lay(); on.change(S); fitted = true; };
  $("split").addEventListener("pointerdown", e => { e.preventDefault(); const s = $("split"); s.focus(); s.setPointerCapture(e.pointerId); const move = e => { const r = root.getBoundingClientRect(); share(col() ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width); }, stop = () => { s.removeEventListener("pointermove", move); }; s.addEventListener("pointermove", move); s.addEventListener("pointerup", stop, { once: true }); s.addEventListener("pointercancel", stop, { once: true }); });
  $("split").addEventListener("keydown", e => { const d = { ArrowLeft: -0.03, ArrowUp: -0.03, ArrowRight: 0.03, ArrowDown: 0.03 }[e.key]; if (d) { share(S.ratio + d); e.preventDefault(); } }); $("split").addEventListener("dblclick", () => share(0.5));
  new ResizeObserver(() => { if (fitted) fit(); }).observe(svg); addEventListener("resize", lay);

  /* The diagram with the names, groups and currents of now, at the places picked before. */
  function build2() { const k = Math.max(0, ways.indexOf(P)); D = carried(edited(raw, B, edits), B, nets); ways = [{}, { pairs: true }, { beside: true }, { beside: true, pairs: true }].map(o => arrange(D, o)); P = ways[k]; drawPlan(); if (fitted) fit(); }

  return {
    canSave(yes) { $("d-save").hidden = !yes; },
    /* A new board. The 3D is built when the view is first shown. */
    open(b, x, p, id) { if (models) models.stop(); models = null; project = id; B = b; box = x; paths = p; loaded = null; pick = null; D = P = raw = null; ways = []; making = null; print = amounts = ""; edits = { names: {}, groups: [] }; svg.innerHTML = ""; about.innerHTML = ""; },
    /* The diagram, again after a change of supplies. */
    plan(survey, tree, supplies, now, own) {
      const key = JSON.stringify([supplies, tree.rails.map(r => [r.net, r.volts, r.up]), language()]), sums = JSON.stringify([Object.entries(now).map(([n, m]) => [n, Object.entries(m).map(([p, a]) => [p, +a.toPrecision(3)])]), own]), same = key === print; if (same && sums === amounts) return; amounts = sums; nets = now; edits = own;
      if (same) { build2(); if (!about.querySelector("input:focus")) tell(); return label(); }                    // only the currents changed
      const was = pick && pick.link === undefined ? pick : null, first = !D; print = key; making = null; raw = diagram(B, survey, tree, supplies); pick = null; build2(); tell(); if (first) fit(); if (models) say3d(models.state); if (was && was.part !== undefined) choosePart(was.part, "solid"); else if (was && solid && loaded === B) solid.mark(null); label();
    },
    show(state) { S = state; lay(); ready(); if (solid && loaded !== B) { loaded = B; solid.load(B, box, paths); getModels(); if (pick) choose(pick, "solid"); } if (fitted || !cam.done) { fit(); cam.done = true; } if (solid) solid.draw(); },
  };
}
