"use strict";
/* A small PDF writer: A4 pages, Helvetica text, lines, boxes and pictures, as JPEG or as deflated RGB pixels. y counts down from the top of the page, in points. */
const PDF_WIDTHS = [[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500], [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556]];     // Helvetica and Helvetica-Bold, characters 32 to 255
class Pdf {
  constructor() { this.w = 595; this.h = 842; this.pages = []; this.images = []; }
  static text(s) {                 // to the PDF's Western character set
    const more = { "€": 128, "…": 133, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151, "™": 153 }, swap = { "Ω": " ohm", "Ω": " ohm", "→": "->", "−": "-", "≥": ">=", "≤": "<=", "μ": "µ", "\u00a0": " " }; const out = [];
    for (const c of String(s).replace(/[ΩΩ→−≥≤μ\u00a0]/g, c => swap[c])) { const n = c.codePointAt(0); out.push(more[c] || ((n >= 32 && n < 127) || (n > 160 && n < 256) ? n : 63)); } return out;
  }
  static width(s, size, bold) { let t = 0; for (const c of Pdf.text(s)) t += PDF_WIDTHS[bold ? 1 : 0][c - 32]; return t * size / 1000; }
  static wrap(s, size, bold, max) {
    const out = []; let line = ""; const fits = t => Pdf.width(t, size, bold) <= max;
    for (let word of String(s).split(/\s+/)) { while (!fits(word)) { let n = word.length - 1; while (n > 1 && !fits(word.slice(0, n))) n--; if (line) { out.push(line); line = ""; } out.push(word.slice(0, n)); word = word.slice(n); } const t = line ? line + " " + word : word; if (fits(t)) line = t; else { out.push(line); line = word; } }
    if (line) out.push(line); return out;
  }
  page() { this.pages.push([]); this.at = this.pages[this.pages.length - 1]; }
  put(s, x, y, size, { bold = false, color = [0.09, 0.09, 0.08] } = {}) { this.at.push(`BT /F${bold ? 2 : 1} ${size} Tf ${color.join(" ")} rg ${x.toFixed(2)} ${(this.h - y).toFixed(2)} Td <${Pdf.text(s).map(c => c.toString(16).padStart(2, "0")).join("")}> Tj ET`); }
  box(x, y, w, h, color) { this.at.push(`${color.join(" ")} rg ${x.toFixed(2)} ${(this.h - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`); }
  picture(data, pw, ph, x, y, w, h, filter = "DCTDecode") { this.images.push({ data, pw, ph, filter }); this.at.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(this.h - y - h).toFixed(2)} cm /I${this.images.length} Do Q`); }
  bytes(title, lang = "en") {
    const enc = new TextEncoder(), parts = [], at = []; let n = 0; const add = p => { const b = typeof p === "string" ? enc.encode(p) : p; parts.push(b); n += b.length; }, obj = (i, ...body) => { at[i] = n; add(i + " 0 obj\n"); body.forEach(add); add("\nendobj\n"); };
    const I = 6, P = I + this.images.length, hex = s => "<feff" + [...Array(s.length)].map((_, i) => s.charCodeAt(i).toString(16).padStart(4, "0")).join("") + ">";
    add("%PDF-1.4\n"); add(new Uint8Array([37, 226, 227, 207, 211, 10])); obj(1, `<</Type/Catalog/Pages 2 0 R/Lang(${lang})/ViewerPreferences<</DisplayDocTitle true>>>>`); obj(2, `<</Type/Pages/Count ${this.pages.length}/Kids[${this.pages.map((_, i) => P + 2 * i + " 0 R").join(" ")}]>>`);
    obj(3, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>"); obj(4, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>"); obj(5, `<</Title ${hex(title)}>>`);
    this.images.forEach((m, i) => obj(I + i, `<</Type/XObject/Subtype/Image/Width ${m.pw}/Height ${m.ph}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/${m.filter}/Length ${m.data.length}>>stream\n`, m.data, "\nendstream"));
    this.pages.forEach((c, i) => { const s = c.join("\n"); obj(P + 2 * i, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${this.w} ${this.h}]/Contents ${P + 2 * i + 1} 0 R/Resources<</Font<</F1 3 0 R/F2 4 0 R>>/XObject<<${this.images.map((_, k) => `/I${k + 1} ${I + k} 0 R`).join("")}>>>>>>`); obj(P + 2 * i + 1, `<</Length ${s.length}>>stream\n${s}\nendstream`); });
    const from = n, count = P + 2 * this.pages.length; add(`xref\n0 ${count}\n0000000000 65535 f \n`); for (let i = 1; i < count; i++) add(String(at[i]).padStart(10, "0") + " 00000 n \n"); add(`trailer<</Size ${count}/Root 1 0 R/Info 5 0 R>>\nstartxref\n${from}\n%%EOF`);
    const out = new Uint8Array(n); let k = 0; for (const p of parts) { out.set(p, k); k += p.length; } return out;
  }
}
if (typeof module !== "undefined") module.exports = { Pdf };
