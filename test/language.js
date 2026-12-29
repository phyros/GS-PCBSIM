"use strict";
/* Every text the page can show has a Spanish version with the same values in it. */
const fs = require("fs"), path = require("path"), at = f => path.join(__dirname, "..", f), { ES } = require("../i18n.js");
/* The texts inside tr`...`, with {0}, {1} for the values, as the tag sees them. Values may hold templates of their own. */
function keys(src) {
  const out = []; let i = 0;
  const string = q => { i++; while (src[i] !== q) i += src[i] === "\\" ? 2 : 1; i++; };
  const code = end => { while (i < src.length) { const c = src[i]; if (c === end) { i++; return; } if (c === "`") { const tagged = src.slice(i - 2, i) === "tr"; i++; template(tagged); } else if (c === '"' || c === "'") string(c); else if (c === "{") { i++; code("}"); } else if (src.startsWith("//", i)) { while (i < src.length && src[i] !== "\n") i++; } else if (src.startsWith("/*", i)) i = src.indexOf("*/", i) + 2; else if (c === "/" && /[(,=:?&|!;{]\s*$/.test(src.slice(Math.max(0, i - 3), i))) { i++; let set = false; while (src[i] !== "/" || set) { if (src[i] === "\\") i++; else if (src[i] === "[") set = true; else if (src[i] === "]") set = false; i++; } i++; } else i++; } };
  const template = tagged => { let text = "", n = 0; while (src[i] !== "`") { if (src[i] === "\\") { text += src[i + 1]; i += 2; } else if (src.startsWith("${", i)) { i += 2; code("}"); text += `{${n++}}`; } else text += src[i++]; } i++; if (tagged) out.push(text); };
  code(); return out;
}
const want = new Set(), files = ["app.js", "review.js", "signals.js", "autoload.js", "engine.js", "worker.js", "project.js", "diagram.js", "sheet.js", "models.js", "solid.js", "both.js", "modes.js", "example.js"].filter(f => fs.existsSync(at(f)));
for (const f of files) for (const k of keys(fs.readFileSync(at(f), "utf8"))) want.add(k);
const html = fs.readFileSync(at("index.html"), "utf8").replace(/<select class="lang"[\s\S]*?<\/select>/g, "").replace(/<script[\s\S]*?<\/script>/g, ""), body = html.slice(html.indexOf("<body>"));
for (const m of body.matchAll(/>([^<]*[A-Za-z][^<]*)</g)) want.add(m[1].trim()); for (const m of html.matchAll(/aria-label="([^"]+)"/g)) want.add(m[1]); want.add(/<title>(.*?)<\/title>/.exec(html)[1]);
for (const k of Object.values(require("../review.js").LEVELS)) want.add(k); { const D = require("../diagram.js"); for (const k of [...D.ROLES.map(r => r[2]), ...D.PLUGS.map(r => r[1]), ...D.NAMES]) want.add(k); } for (const k of require("../autoload.js").KNOWN) if (k[2]) want.add(k[2]); for (const k of Object.values(require("../modes.js").MODE_NAMES)) want.add(k); for (const k of ["track", "pour", "via", "copper without a net"]) want.add(k);
let own = {}; if (files.includes("example.js")) own = new Function("ES", fs.readFileSync(at("example.js"), "utf8") + ";return { more: [EXAMPLE_TEXT.air, ...Object.values(BASIS).map(b => b[1]), ...Object.values(CHIP).map(c => c.from)] }")(ES); for (const k of own.more || []) want.add(k);
const holes = s => (s.match(/\{\d\}/g) || []).sort().join(); let bad = 0;
for (const k of want) if (!(k in ES)) { bad++; console.log("no Spanish for:", k); } else if (holes(k) !== holes(ES[k])) { bad++; console.log("other values in:", k); }
for (const k of Object.keys(ES)) if (!want.has(k)) { bad++; console.log("no longer used:", k); }
console.log(want.size + " texts, " + (bad ? bad + " failed" : "all have a Spanish version")); process.exit(bad ? 1 : 0);
