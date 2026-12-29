"use strict";
/* The board in 3D, drawn with WebGL 2 and no library. A part without a 3D model (see models.js) gets a plain body,
   chosen by its footprint name and sized by its outline.
   solidBoard(canvas, on) → {load, model, mark, look, focus, zoom, turn, pick, screen, draw, ok} */

/* A part's body as simple shapes in its own axes, in mm: boxes {box: [u0, v0, z0, u1, v1, z1], c, in} and cylinders {can: [u, v, r, z0, z1], c}. */
function partBody(p, pads) {
  const out = [], t = p.fp + " " + p.val, pre = (/^[A-Z]+/i.exec(p.ref) || [""])[0].toUpperCase(), through = pads.some(q => q.drill && !q.bare), box = (u0, v0, z0, u1, v1, z1, c, inn = 0) => out.push({ box: [u0, v0, z0, u1, v1, z1], c, in: inn }), can = (u, v, r, z0, z1, c) => out.push({ can: [u, v, r, z0, z1], c });
  if (p.dnp || !pads.some(q => !q.bare) || /^(H|MH|TP|LOGO|FID|G|NT|JP|SJ)$/.test(pre) && !/Header|JUMPER|SMA/i.test(t) || /TestPoint|MountingHole(?!s)|Fiducial|SolderJumper|NetTie|logo/i.test(p.fp)) return out;
  let [a, b, d, e] = p.box; const P = pads.filter(q => !q.bare), pu = P.flatMap(q => [q.u - q.hu, q.u + q.hu]), pv = P.flatMap(q => [q.v - q.hv, q.v + q.hv]), pa = Math.min(...pu), pb = Math.min(...pv), pd = Math.max(...pu), pe = Math.max(...pv);
  if (Math.min(d - a, e - b) < 0.25 * Math.min(pd - pa, pe - pb) || Math.min(d - a, e - b) < 0.9 && through) { a = Math.min(a, pa); b = Math.min(b, pb); d = Math.max(d, pd); e = Math.max(e, pe); }
  const w = d - a, h = e - b, m = Math.min(w, h), mu = (a + d) / 2, mv = (b + e) / 2, told = /_H(\d+(?:\.\d+)?)/.exec(p.fp), tall = v => told ? +told[1] : v;
  const BLACK = 0x26262a, METAL = 0xb9bcc0, GOLD = 0xd8b75a, PIN = 0xc9ccd0, WHITE = 0xe6e3da;
  const legs = z => { for (const q of P) { if (q.drill) continue; const u = Math.max(a, Math.min(d, q.u)), v = Math.max(b, Math.min(e, q.v)); if (Math.abs(q.u - u) < 0.05 && Math.abs(q.v - v) < 0.05) continue; const flat = Math.abs(q.u - u) > Math.abs(q.v - v), k = Math.min(flat ? q.hv : q.hu, 1.6) * 0.75, s = flat ? Math.sign(q.u - u) : Math.sign(q.v - v), far = (flat ? q.u + s * q.hu * 0.5 : q.v + s * q.hv * 0.5), mid = flat ? u + s * Math.min(0.45, Math.abs(far - u) / 2) : v + s * Math.min(0.45, Math.abs(far - v) / 2); const bar = (x0, x1, z0, z1) => flat ? box(Math.min(x0, x1), q.v - k, z0, Math.max(x0, x1), q.v + k, z1, PIN) : box(q.u - k, Math.min(x0, x1), z0, q.u + k, Math.max(x0, x1), z1, PIN); bar(mid, far, 0, 0.16); bar(flat ? u : v, mid + s * 0.12, 0.02, Math.max(0.2, z)); } };
  const pins = (z0, z1, r, c) => { for (const q of P) if (q.drill) box(q.u - r, q.v - r, z0, q.u + r, q.v + r, z1, c); };
  const ends = (z, c, tip = PIN) => { const long = w >= h, k = (long ? w : h) * 0.2; if (long) { box(a, b, 0, a + k, e, z, tip); box(d - k, b, 0, d, e, z, tip); box(a + k, b, 0, d - k, e, z * 0.99, c); } else { box(a, b, 0, d, b + k, z, tip); box(a, e - k, 0, d, e, z, tip); box(a, b + k, 0, d, e - k, z * 0.99, c); } };
  if (through) pins(-2.6, 0.3, 0.3, PIN);                  // legs that show on the other side
  if (/WROOM|WROVER|MINI-1|NINA|RAK|ESP-?12|E73|MDBT|BM1\d|BL5\dL|MODULE/i.test(t) && m > 7) {   // a radio module: a small board, a metal lid and bare aerial at the side without pads
    box(a, b, 0, d, e, 0.8, 0x2b2f33); const gap = [pa - a, pb - b, d - pd, e - pe], g = gap.indexOf(Math.max(...gap)), k = Math.max(1, Math.min(7, gap[g])), i = 0.9; box(a + (g === 0 ? k : i), b + (g === 1 ? k : i), 0.8, d - (g === 2 ? k : i), e - (g === 3 ? k : i), 3.1, METAL, 0.15); return out;
  }
  if (/^(J|P|CN|X|CON|USB|TB|BUS|BT|B|BAT|JP|SJ|H|ANT|AE)$/.test(pre) && !/MHz|crystal/i.test(t) || /RJ-?45|USB_[ABC]|PinHeader|PinSocket|TerminalBlock|D-?Sub/i.test(p.fp)) {
    if (/RJ-?45|HR911|HY951/i.test(t)) { box(a, b, 0, d, e, tall(13.4), METAL, 0.2); if (/vert/i.test(t)) box(mu - w * 0.33, mv - h * 0.33, tall(13.4), mu + w * 0.33, mv + h * 0.33, tall(13.4) + 0.05, 0x17181a); }
    else if (/USB/i.test(t)) { const v = /vert/i.test(t), z = tall(v ? 9.5 : /USB_?A|_A_/i.test(p.fp) ? 6.8 : 3.2); box(a, b, 0, d, e, z, METAL, 0.25); if (v) box(mu - w * 0.38, mv - h * 0.28, z, mu + w * 0.38, mv + h * 0.28, z + 0.05, 0x17181a); legs(0.4); }
    else if (/micro ?SD|SD[_ -]?card|DM3|SIM/i.test(t)) { box(a, b, 0, d, e, 1.9, METAL, 0.1); }
    else if (/battery|MS\d{3}|CR\d{4}|18650|2032/i.test(t) && !/JST|conn_/i.test(t)) { const r = m / 2, long = Math.max(w, h) / m > 2; if (long) box(a, b, 0, d, e, 18, BLACK, 1); else { can(a + (pre === "BT" ? w / 2 : r), mv, r, 0.2, m > 15 ? 5 : 2.4, METAL); legs(0.4); } }
    else if (/barrel|DC-?jack|JACK/i.test(t)) box(a, b, 0, d, e, 11, BLACK, 0.4);
    else if (/PinSocket|socket_1x|socket_2x/i.test(p.fp)) { box(a, b, 0, d, e, 8.5, BLACK, 0.1); for (const q of P) box(q.u - 0.4, q.v - 0.4, 8.5, q.u + 0.4, q.v + 0.4, 8.53, 0x0b0b0c); }
    else if (/header|PIN_?ARRAY|HDR/i.test(p.fp) || /^JP$|^SJ$|^P$/.test(pre) && !/D-?Sub|DB-?\d|BNC|terminal|bornier|supp/i.test(t)) { const near = P.slice(1).reduce((x, q) => Math.min(x, Math.hypot(q.u - P[0].u, q.v - P[0].v)), 9), k = Math.max(0.5, Math.min(1.27, near / 2)); for (const q of P) { box(q.u - k * 0.98, q.v - k * 0.98, 0, q.u + k * 0.98, q.v + k * 0.98, k * 2, BLACK); box(q.u - k * 0.25, q.v - k * 0.25, k * 2, q.u + k * 0.25, q.v + k * 0.25, k * 6.7, GOLD); } }
    else if (/BNC|SMA|coax/i.test(t) && !/D_SMA/.test(t)) { box(a, b, 0, d, e, 5, METAL, 0.3); can(mu, mv, m * 0.3, 5, 11, GOLD); }
    else if (/D-?SUB|DB-?\d+|DE-?9/i.test(t)) box(a, b, 0, d, e, 12.5, METAL, 0.4);
    else if (/terminal|KF\d|XY\d|Phoenix|MKDS|bornier|P5\.0|P3\.81|P3\.5/i.test(t)) { const long = w >= h; if (long && h < 7.5) { b = mv - 4; e = mv + 4; } else if (!long && w < 7.5) { a = mu - 4; d = mu + 4; } box(a, b, 0, d, e, tall(10), 0x3f8f5a, 0.5); for (const q of P) { if (long) can(q.u, (b + e) / 2, 1.7, tall(10), tall(10) + 0.06, PIN); else can((a + d) / 2, q.v, 1.7, tall(10), tall(10) + 0.06, PIN); } }
    else { box(a, b, 0, d, e, tall(through ? Math.min(8, 2.5 + m * 0.6) : Math.min(5, 1 + m * 0.4)), WHITE, 0.2); legs(0.4); } return out;
  }
  if (/^(SW|S|BTN|PB)$/.test(pre)) {
    if (/PEC\d|EC11|encoder/i.test(t)) { box(a, b, 0, d, e, 6.5, METAL, 0.2); can(mu, mv, 3.4, 6.5, 13, METAL); can(mu, mv, 3, 13, 20, 0x8d9094); }
    else if (/DIP|DSHP|DSIC|x0\d/i.test(t)) { box(a, b, 0, d, e, 2.6, 0x2f5fa8, 0.1); const long = w >= h, n = Math.max(1, Math.round(P.length / 2)), s = (long ? w : h) / n; for (let i = 0; i < n; i++) { const c = (long ? a : b) + (i + 0.5) * s; if (long) box(c - s * 0.22, mv - h * 0.22, 2.6, c + s * 0.22, mv + h * 0.05, 3, WHITE); else box(mu - w * 0.22, c - s * 0.22, 2.6, mu + w * 0.05, c + s * 0.22, 3, WHITE); } legs(1); }
    else { const z = tall(through ? 3.6 : 1.8); box(a, b, 0, d, e, z, METAL, 0.1); can(mu, mv, m * 0.3, z, z + 0.9, BLACK); legs(0.5); } return out;
  }
  if (/^(Y|XTAL)$/.test(pre) || /crystal|oscillator|HC-?49/i.test(p.fp)) { box(a, b, 0, d, e, /HC-?49/i.test(t) ? through && !/horizontal/i.test(t) ? 13 : 4 : 0.9, METAL, Math.min(0.25, m * 0.1)); return out; }
  if (pre === "C" || pre === "CP") {
    const dia = /(?:_D|Elec_|D)(\d+(?:\.\d+)?)/.exec(p.fp), size = /Elec_[\d.]+x([\d.]+)/i.exec(p.fp);
    if (/CP|Elec|CAP-SMD|polar/i.test(p.fp) && Math.min(w, h) > 2.5 && !/tantal|EIA/i.test(p.fp)) { const r = Math.min(m / 2, dia ? +dia[1] / 2 : 99) * 0.98; if (through) can(mu, mv, r, 0, tall(Math.max(7, r * 2.6)), 0x2b3550); else { box(a, b, 0, d, e, 0.8, BLACK); can(mu, mv, r * 0.96, 0.8, size ? +size[1] : tall(r * 2 + 1), METAL); } }
    else if (through) box(a, b, 0.4, d, e, tall(Math.max(4, Math.max(w, h) * 0.8)), 0xc98a3c, 0.3); else if (/tantal|EIA/i.test(p.fp)) { box(a, b, 0, d, e, 1.8, 0xd9a441, 0.1); legs(0.6); } else ends(Math.min(m * 0.9, 2.2), 0xb08d62); return out;
  }
  if (/^(R|RN|RA|RP|RR|FB|F|RV|POT|NTC|TH)$/.test(pre) || /^(R|L|Fuse|R_Array\w*)_\d{4}/.test(p.fp)) {
    if (through) { if (/RV|POT/.test(pre)) box(a, b, 0, d, e, 7, 0x2f5fa8, 0.2); else { const long = w >= h; box(a + (long ? w * 0.2 : 0), b + (long ? 0 : h * 0.2), 0.3, d - (long ? w * 0.2 : 0), e - (long ? 0 : h * 0.2), 0.3 + Math.min(m, 3), 0xcdb38a, 0.3); } return out; }
    if (/Array/i.test(p.fp)) { box(a, b, 0, d, e, 0.55, BLACK); legs(0.3); } else ends(pre === "F" ? Math.min(1.2, m * 0.5) : Math.min(m * 0.45, 0.75), pre === "FB" ? 0x4a4b50 : pre === "F" ? 0x4c7a55 : 0x1d1d20); return out;
  }
  if (pre === "L" || pre === "FL") { if (through) can(mu, mv, m / 2, 0, m * 0.7, 0x34353a); else if (m < 2) ends(m * 0.7, 0x4a4b50); else { box(a, b, 0, d, e, tall(Math.min(m * 0.5, 5)), 0x47484d, m * 0.06); legs(0.6); } return out; }
  if (/LED/i.test(pre + t) && /^(D|LED|DS)/.test(pre)) { const c = /green/i.test(t) ? 0x4bd06a : /yellow|amber|orange/i.test(t) ? 0xf0b32e : /blue/i.test(t) ? 0x4a8cf0 : /white/i.test(t) ? 0xf5f3e6 : 0xe5483d; if (through) { const r = Math.min(m / 2, 2.5); can(mu, mv, r, 0.5, 6, c); can(mu, mv, r * 0.6, 6, 7.4, c); } else { box(a, b, 0, d, e, 0.35, WHITE); box(a + w * 0.18, b + h * 0.08, 0.35, d - w * 0.18, e - h * 0.08, Math.min(0.9, m), c, 0.05); } return out; }
  if (/^(BZ|LS|SPK)$/.test(pre)) { can(mu, mv, m / 2, 0, tall(8), BLACK); return out; }
  if (/^(K|RL|RLY)$/.test(pre) && through) { box(a, b, 0.2, d, e, tall(m > 12 ? 17 : 15), m > 12 ? 0x2f5fa8 : 0x2a2c30, 0.2); return out; }
  // chips, diodes and transistors
  const thin = /QFN|DFN|SON|BGA|LGA|CSP|QFP(?!.*PLCC)|USON|WLP/i.test(p.fp), z = tall(through ? (/TO-?220|TO-?247/i.test(t) && !/horiz/i.test(t) ? 15 : /SIP|PWRM|TO-?92/i.test(t) ? 9.5 : 4.2) : /BGA|QFN|DFN|SON|LGA|CSP|WLP/i.test(p.fp) ? 0.8 : /SMD?IP/i.test(p.fp) ? 3.5 : /SOT-?(23|3|5)|SC-?70|SOD/i.test(p.fp) ? 1 : /TO-?26|TO-?25|DPAK/i.test(p.fp) ? 2.4 : /D_SM/i.test(p.fp) ? 2.2 : /QFP|TSSOP|MSOP/i.test(p.fp) ? 1.2 : Math.max(0.8, Math.min(1.7, m * 0.4))), lift = through ? 0.4 : 0.06;
  box(a, b, lift, d, e, z + lift, BLACK, Math.min(0.12, m * 0.05)); if (!through) legs(z * 0.5);
  if (pre === "D") { const k = P.find(q => q.n === "1" || q.n === "K") || P[0]; if (P.length === 2) { if (w >= h) { const x = k.u < mu ? a + w * 0.12 : d - w * 0.22; box(x, b + h * 0.03, z + lift, x + w * 0.1, e - h * 0.03, z + lift + 0.02, WHITE); } else { const x = k.v < mv ? b + h * 0.12 : e - h * 0.22; box(a + w * 0.03, x, z + lift, d - w * 0.03, x + h * 0.1, z + lift + 0.02, WHITE); } } }
  else if (m > 1.3 && P.length > 3) { const k = P.find(q => q.n === "1" || q.n === "A1"); if (k) { const r = Math.min(0.6, m * 0.07), s = 0.14; can(k.u < mu ? a + Math.max(w * s, r * 1.8) : d - Math.max(w * s, r * 1.8), k.v < mv ? b + Math.max(h * s, r * 1.8) : e - Math.max(h * s, r * 1.8), r, z + lift, z + lift + 0.02, 0x8b8c92); } }
  return out;
}

/* The pads of a part in its own axes: u to the right, v down. */
function nearPads(p, list) { const c = Math.cos(p.a * Math.PI / 180), s = Math.sin(p.a * Math.PI / 180), out = list.map(q => { const x = q.x - p.x, y = q.y - p.y, r = (q.a - p.a) * Math.PI / 180, k = Math.abs(Math.cos(r)), l = Math.abs(Math.sin(r)); return { n: q.n, bare: q.bare, drill: q.drill, u: x * c - y * s, v: x * s + y * c, hu: (q.w * k + q.h * l) / 2, hv: (q.w * l + q.h * k) / 2 }; }); return out; }
/* Heat each part stores, in J/K, from the size of its plain body. Tall ones such as relays and connectors are partly hollow. */
function partMass(b) { const at = b.parts.map(() => []); for (const p of b.pads) at[p.c].push(p); return b.parts.map((p, i) => { let m = 0; for (const o of partBody(p, nearPads(p, at[i]))) { const [z0, z1, area] = o.box ? [o.box[2], o.box[5], (o.box[3] - o.box[0]) * (o.box[4] - o.box[1])] : [o.can[3], o.can[4], Math.PI * o.can[2] ** 2]; m += area * (z1 - z0) * 1e-9 * (z1 - z0 > 3.5 ? 1e6 : 2e6); } return m; }); }
function solidBoard(canvas, on) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false }); if (!gl) return { ok: false };
  const HEAD = "#version 300 es\nprecision highp float;", make = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, HEAD + s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); } gl.linkProgram(p); return p; };
  const LIGHT = "vec3 lit(vec3 c,vec3 n,vec3 v,float shine){n=normalize(n);v=normalize(v);if(dot(n,v)<0.)n=-n;vec3 l=normalize(v+vec3(-.35,.45,.5)*1.1);float d=.42+.62*max(0.,dot(n,l)),s=pow(max(0.,dot(n,normalize(l+v))),40.)*shine;return c*d+s;}";
  let solid, face, line, real;
  const programs = () => {
    const SHOW = "in vec3 N,C,P;flat in float s;uniform vec3 eye;uniform float dim;out vec4 o;" + LIGHT + "void main(){vec3 c=C;if(s==1.)c=mix(c,vec3(1.,.86,0.),.88);else if(s==2.)c=mix(c,vec3(.95,.78,.1),.5);else if(dim>0.)c=mix(c,vec3(.17,.19,.18),.62);if(s==4.)c=mix(c,vec3(1.),.35);o=vec4(lit(c,N,eye-P,s==1.?.12:.22),1);}", STATE = "s=id<0.?-1.:floor(texelFetch(st,ivec2(int(id)%1024,int(id)/1024),0).r*255.+.5);";
    solid = make("layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec3 c;layout(location=3)in float id;uniform mat4 M;uniform sampler2D st;out vec3 N,C,P;flat out float s;void main(){gl_Position=M*vec4(p,1);N=n;C=c;P=p;" + STATE + "}", SHOW);
    real = make("layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec3 c;uniform mat4 M,T;uniform float id;uniform sampler2D st;out vec3 N,C,P;flat out float s;void main(){vec4 q=T*vec4(p,1);gl_Position=M*q;N=transpose(inverse(mat3(T)))*n;C=c;P=q.xyz;" + STATE + "}", SHOW);
    face = make("layout(location=0)in vec3 p;layout(location=1)in vec2 t;uniform mat4 M;out vec2 T;out vec3 P;void main(){gl_Position=M*vec4(p,1);T=t;P=p;}", "in vec2 T;in vec3 P;uniform sampler2D tx;uniform vec3 eye;uniform float dim;out vec4 o;" + LIGHT + "void main(){vec4 c=texture(tx,T);if(c.a<.5)discard;vec3 k=c.rgb/c.a;if(dim>0.)k=mix(k,vec3(.08,.12,.1),.5);o=vec4(lit(k,vec3(0,0,1),eye-P,.06),1);}");
    line = make("layout(location=0)in vec3 p;uniform mat4 M;void main(){gl_Position=M*vec4(p,1);}", "out vec4 o;void main(){o=vec4(1.,.9,0.,1);}");
  };
  let B = null, half = 0.8, mid = [0, 0], size = [10, 10], bodies = [], meshes = {}, whole = true, marks = null, hover = -1, paths = null, moving = 0, top = 5;
  const shapes3d = new Map(); let placed = [], late = 0;   // models by name, and {i, m, T} for each one on the board
  const cam = { yaw: 0, pitch: 1, dist: 100, at: [0, 0, 0] }, FOV = 0.5, home = { yaw: -0.45, pitch: 0.85 };
  const flat = (x, y, z) => [x - mid[0], mid[1] - y, z];

  /* ---------- shapes to triangles ---------- */
  function build() {
    const V = [], push = (q, n, c, id) => { for (const k of q) V.push(...k, ...n, (c >> 16) / 255, (c >> 8 & 255) / 255, (c & 255) / 255, id); }, quad = (p, q, r, s, n, c, id) => push([p, q, r, p, r, s], n, c, id);
    const at = B.parts.map(() => []); for (const p of B.pads) at[p.c].push(p); bodies = []; const own = place();
    B.parts.forEach((p, i) => {
      const c = Math.cos(p.a * Math.PI / 180), s = Math.sin(p.a * Math.PI / 180), pads = nearPads(p, at[i]);;
      const shapes = own.has(i) ? [] : partBody(p, pads), body = own.get(i); if (!shapes.length && !body) return; const up = p.back ? -1 : 1, W = (u, v, z) => flat(p.x + u * c + v * s, p.y - u * s + v * c, up * (half + 0.02 + z)), D = (u, v, z) => [u * c + v * s, u * s - v * c, up * z]; let lim = body || [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      const grow = (u0, v0, z0, u1, v1, z1) => { if (z1 < 0.2) return; lim = [Math.min(lim[0], u0), Math.min(lim[1], v0), 0, Math.max(lim[3], u1), Math.max(lim[4], v1), Math.max(lim[5], z1)]; };
      for (const o of shapes) if (o.box) {
        const [u0, v0, z0, u1, v1, z1] = o.box, k = o.in, zb = z1 - k; grow(...o.box); const side = (ua, va, ub, vb, n) => quad(W(ua, va, z0), W(ub, vb, z0), W(ub, vb, zb), W(ua, va, zb), D(...n), o.c, i); side(u0, v0, u1, v0, [0, -1, 0]); side(u1, v0, u1, v1, [1, 0, 0]); side(u1, v1, u0, v1, [0, 1, 0]); side(u0, v1, u0, v0, [-1, 0, 0]);
        if (k) { const slope = (a, b, d, e, n) => quad(W(...a, zb), W(...b, zb), W(...d, z1), W(...e, z1), D(...n), o.c, i), A = [u0, v0], Q = [u1, v0], R = [u1, v1], S = [u0, v1], a = [u0 + k, v0 + k], q = [u1 - k, v0 + k], r = [u1 - k, v1 - k], t = [u0 + k, v1 - k]; slope(A, Q, q, a, [0, -0.7, 0.7]); slope(Q, R, r, q, [0.7, 0, 0.7]); slope(R, S, t, r, [0, 0.7, 0.7]); slope(S, A, a, t, [-0.7, 0, 0.7]); }
        quad(W(u0 + k, v0 + k, z1), W(u1 - k, v0 + k, z1), W(u1 - k, v1 - k, z1), W(u0 + k, v1 - k, z1), D(0, 0, 1), o.c, i); quad(W(u0, v0, z0), W(u1, v0, z0), W(u1, v1, z0), W(u0, v1, z0), D(0, 0, -1), o.c, i);
      } else { const [u, v, r, z0, z1] = o.can, n = 28; grow(u - r, v - r, z0, u + r, v + r, z1); for (let k = 0; k < n; k++) { const [e, f] = [k, k + 1].map(j => [Math.cos(j / n * 2 * Math.PI), Math.sin(j / n * 2 * Math.PI)]), q = (x, z) => W(u + x[0] * r, v + x[1] * r, z), ne = D(...e, 0), nf = D(...f, 0); push([q(e, z0)], ne, o.c, i); push([q(f, z0)], nf, o.c, i); push([q(f, z1)], nf, o.c, i); push([q(e, z0)], ne, o.c, i); push([q(f, z1)], nf, o.c, i); push([q(e, z1)], ne, o.c, i); push([W(u, v, z1), q(e, z1), q(f, z1)], D(0, 0, 1), o.c, i); } }
      if (lim[5] > 0) bodies.push({ i, p, c, s, up, lim });
    });
    top = Math.max(2, ...bodies.map(q => q.lim[5]));
    const wall = (l, c) => { for (let i = 0, n = l.length; i < n; i += 2) { const a = l[i], b = l[i + 1], x = l[(i + 2) % n], y = l[(i + 3) % n], k = Math.hypot(x - a, y - b) || 1; quad(flat(a, b, -half), flat(x, y, -half), flat(x, y, half), flat(a, b, half), [(y - b) / k, (x - a) / k, 0], c, -1); } };
    for (const l of B.outline) wall(l, 0xa9a066); for (const p of B.pads) if (p.bare && p.drill) wall(Array.from({ length: 24 }, (_, k) => [p.x + Math.cos(k / 12 * Math.PI) * p.drill[0] / 2, p.y + Math.sin(k / 12 * Math.PI) * p.drill[0] / 2]).flat(), 0xa9a066);
    return new Float32Array(V);
  }
  const times = (A, B) => { const C = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) C[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return C; }, rows = (...m) => Float32Array.from({ length: 16 }, (_, i) => m[i % 4 * 4 + (i >> 2)]);
  /* Where every loaded model stands. Returns the room each part takes, in its own axes: u to the right, v down, z away from the board. */
  function place() {
    placed = []; const own = new Map(); B.parts.forEach((p, i) => {
      if (p.dnp) return; for (const o of p.models || []) {
        const m = shapes3d.get(o.path); if (!m) continue; const k = m.ext === ".step" && /\.wrl$/i.test(o.path) && Math.abs(o.scale[0] - 0.3937) < 0.001 ? [1, 1, 1] : o.scale, spin = (axis, deg) => { const a = -deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return axis === 0 ? rows(1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1) : axis === 1 ? rows(c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1) : rows(c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1); };
        const L = [rows(1, 0, 0, o.at[0], 0, 1, 0, o.at[1], 0, 0, 1, o.at[2], 0, 0, 0, 1), spin(2, o.turn[2]), spin(1, o.turn[1]), spin(0, o.turn[0]), rows(k[0], 0, 0, 0, 0, k[1], 0, 0, 0, 0, k[2], 0, 0, 0, 0, 1)].reduce(times), a = p.a * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), w = p.back ? -1 : 1, at = flat(p.x, p.y, w * (half + 0.02));
        placed.push({ i, m, T: times(rows(c, -s * w, 0, at[0], s, c * w, 0, at[1], 0, 0, w, at[2], 0, 0, 0, 1), L) });
        const lim = own.get(i) || [1e9, 1e9, 0, -1e9, -1e9, 0.2]; for (let q = 0; q < 8; q++) { const v = [0, 1, 2].map(j => m.box[j + (q >> j & 1) * 3]), r = [0, 1, 2].map(j => L[j] * v[0] + L[4 + j] * v[1] + L[8 + j] * v[2] + L[12 + j]), V = -r[1] * w; lim[0] = Math.min(lim[0], r[0]); lim[1] = Math.min(lim[1], V); lim[3] = Math.max(lim[3], r[0]); lim[4] = Math.max(lim[4], V); lim[5] = Math.max(lim[5], r[2]); } own.set(i, lim);
      }
    }); return own;
  }
  /* One side of the bare board as a picture: solder mask, copper, pads and names. Outside the edge it is clear. */
  function skin(back) {
    const most = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096), k = Math.min(40, most / Math.max(...size)), c = document.createElement("canvas"), x = c.getContext("2d"), l = back ? B.layers.length - 1 : 0; c.width = Math.max(2, Math.round(size[0] * k)); c.height = Math.max(2, Math.round(size[1] * k));
    x.setTransform(c.width / size[0], 0, 0, c.height / size[1], -(mid[0] - size[0] / 2) * c.width / size[0], -(mid[1] - size[1] / 2) * c.height / size[1]); x.save(); x.clip(paths.edge, "evenodd"); x.fillStyle = "#14523a"; x.fill(paths.edge, "evenodd");
    x.fillStyle = x.strokeStyle = "#1d6b4b"; x.lineCap = "round"; x.fill(paths.cu[l]); for (const [w, p] of paths.tr[l]) { x.lineWidth = w; x.stroke(p); } x.fillStyle = "#d3c392"; x.fill(paths.pads[l]);
    x.fillStyle = "#0b2219"; x.fill(paths.holes); x.fillStyle = x.strokeStyle = "#e9ece6"; x.textAlign = "center"; x.textBaseline = "middle";
    for (const p of B.parts) if (p.back === (back ? 1 : 0) && Math.min(p.box[2] - p.box[0], p.box[3] - p.box[1]) > 1.4 && !/^(H|LOGO|G)/.test(p.ref)) { const a = p.a * Math.PI / 180, q = Math.cos(a), s = Math.sin(a), mu = (p.box[0] + p.box[2]) / 2, mv = (p.box[1] + p.box[3]) / 2, X = p.x + mu * q + mv * s, w = p.box[2] - p.box[0], h = p.box[3] - p.box[1], high = (Math.abs(w * s) + Math.abs(h * q)) / 2; x.save(); x.translate(X, p.y - mu * s + mv * q - high - 0.95); if (back) x.scale(-1, 1); x.font = '600 1.1px "Hanken Grotesk",system-ui,sans-serif'; x.fillText(p.ref, 0, 0); x.restore(); }
    x.globalCompositeOperation = "destination-out"; x.fill(paths.big); x.restore(); return c;
  }
  const texture = (c, old) => { const t = old || gl.createTexture(), a = gl.getExtension("EXT_texture_filter_anisotropic"); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); if (a) gl.texParameterf(gl.TEXTURE_2D, a.TEXTURE_MAX_ANISOTROPY_EXT, 8); return t; };
  const mesh = (data, parts) => { const a = gl.createVertexArray(), b = gl.createBuffer(), step = parts.reduce((x, y) => x + y, 0); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); let o = 0; parts.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, step * 4, o * 4); o += n; }); return { a, b, n: data.length / step }; };
  const drop = m => { if (m) { gl.deleteVertexArray(m.a); gl.deleteBuffer(m.b); } };
  function upload() {
    for (const m of ["solid", "front", "back", "wire"]) drop(meshes[m]); const [w, h] = [size[0] / 2, size[1] / 2], side = z => new Float32Array([[-w, h, 0, 0], [w, h, 1, 0], [w, -h, 1, 1], [-w, h, 0, 0], [w, -h, 1, 1], [-w, -h, 0, 1]].flatMap(([x, y, u, v]) => [x, y, z, u, v]));
    meshes = { solid: mesh(build(), [3, 3, 3, 1]), front: mesh(side(half), [3, 2]), back: mesh(side(-half), [3, 2]), wire: null, skins: [texture(skin(false), meshes.skins && meshes.skins[0]), texture(skin(true), meshes.skins && meshes.skins[1])], st: meshes.st || gl.createTexture() }; paint();
  }
  function paint() {                                        // which parts stand out: 1 the block itself, 2 what helps it, 4 under the pointer
    const n = Math.ceil(B.parts.length / 1024) || 1, d = new Uint8Array(1024 * n); if (marks) { for (const i of marks.help || []) d[i] = 2; for (const i of marks.parts || []) d[i] = 1; } if (hover >= 0 && !d[hover]) d[hover] = 4;
    gl.bindTexture(gl.TEXTURE_2D, meshes.st); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1024, n, 0, gl.RED, gl.UNSIGNED_BYTE, d); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); draw();
  }
  function toCard(m) {                                     // a model's triangles, once however many parts share it
    const a = gl.createVertexArray(), b = []; gl.bindVertexArray(a); [[m.pos, gl.FLOAT, false], [m.nor, gl.FLOAT, false], [m.col, gl.UNSIGNED_BYTE, true]].forEach(([d, t, n], i) => { const q = gl.createBuffer(); b.push(q); gl.bindBuffer(gl.ARRAY_BUFFER, q); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, t, n, 0, 0); }); const q = gl.createBuffer(); b.push(q); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW); gl.bindVertexArray(null); m.card = { a, b, n: m.idx.length };
  }
  const again = () => { clearTimeout(late); late = setTimeout(() => { if (!B) return; drop(meshes.solid); meshes.solid = mesh(build(), [3, 3, 3, 1]); draw(); on.drawn(); }, 200); };      // models arrive one by one, so the plain bodies are rebuilt a little later
  function wires(nets) {
    drop(meshes.wire); meshes.wire = null; const on = new Set(nets || []), V = []; if (!on.size) return; const last = B.layers.length - 1;
    for (const [l, a, b, c, d, w, n] of B.segs) { if (!on.has(n) || l && l !== last) continue; const z = (l ? -1 : 1) * (half + 0.035), k = Math.hypot(c - a, d - b) || 1, r = w / 2 + 0.06, x = (c - a) / k * r, y = (d - b) / k * r, P = [[a - x + y, b - y - x], [c + x + y, d + y - x], [c + x - y, d + y + x], [a - x - y, b - y + x]].map(q => flat(q[0], q[1], z)); for (const i of [0, 1, 2, 0, 2, 3]) V.push(...P[i]); }
    if (V.length) meshes.wire = mesh(new Float32Array(V), [3]);
  }

  /* ---------- camera ---------- */
  const basis = () => { const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), out = [sy * cp, -cy * cp, sp], r = [cy, sy, 0], u = [-sy * sp, cy * sp, cp]; return { r, u, out, eye: cam.at.map((v, i) => v + out[i] * cam.dist) }; };
  const aspect = () => Math.max(0.05, canvas.clientWidth / Math.max(1, canvas.clientHeight));
  function matrix({ r, u, out, eye }) {
    const f = 1 / Math.tan(FOV / 2), n = Math.max(0.2, cam.dist * 0.02), far = cam.dist * 3 + 400, dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], X = f / aspect(), z = (far + n) / (n - far), y = 2 * far * n / (n - far), tz = -dot(out, eye);
    return new Float32Array([X * r[0], f * u[0], z * out[0], -out[0], X * r[1], f * u[1], z * out[1], -out[1], X * r[2], f * u[2], z * out[2], -out[2], -X * dot(r, eye), -f * dot(u, eye), z * tz + y, -tz]);
  }
  const reach = () => { const { r, u, out } = basis(), t = Math.tan(FOV / 2) * 0.93, dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; let far = 0; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-half, half + Math.min(top, 8)]) { const v = [x * size[0] / 2, y * size[1] / 2, z]; far = Math.max(far, Math.abs(dot(v, r)) / t / aspect() + dot(v, out), Math.abs(dot(v, u)) / t / 0.92 + dot(v, out)); } return far; };
  let queued = false; const draw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; render(); }); } };
  function render() {
    if (!B || gl.isContextLost() || !canvas.clientWidth) return; const R = devicePixelRatio || 1, w = Math.round(canvas.clientWidth * R), h = Math.round(canvas.clientHeight * R); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0.105, 0.108, 0.106, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); const b = basis(), M = matrix(b), dim = marks ? 1 : 0, set = p => { gl.useProgram(p); gl.uniformMatrix4fv(gl.getUniformLocation(p, "M"), false, M); gl.uniform3fv(gl.getUniformLocation(p, "eye"), b.eye); gl.uniform1f(gl.getUniformLocation(p, "dim"), dim); }, show = m => { gl.bindVertexArray(m.a); gl.drawArrays(gl.TRIANGLES, 0, m.n); };
    set(face); for (const [m, t] of [[meshes.front, 0], [meshes.back, 1]]) { gl.bindTexture(gl.TEXTURE_2D, meshes.skins[t]); show(m); } if (meshes.wire) { gl.useProgram(line); gl.uniformMatrix4fv(gl.getUniformLocation(line, "M"), false, M); show(meshes.wire); } set(solid); gl.bindTexture(gl.TEXTURE_2D, meshes.st); show(meshes.solid);
    if (placed.length) { set(real); const T = gl.getUniformLocation(real, "T"), id = gl.getUniformLocation(real, "id"); let was = null; for (const q of placed) { if (!q.m.card) toCard(q.m); if (was !== q.m) { was = q.m; gl.bindVertexArray(q.m.card.a); } gl.uniformMatrix4fv(T, false, q.T); gl.uniform1f(id, q.i); gl.drawElements(gl.TRIANGLES, q.m.card.n, gl.UNSIGNED_INT, 0); } } gl.bindVertexArray(null); on.drawn();
  }
  function fly(to, ms = 380) {
    const from = { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, at: cam.at.slice() }, t0 = performance.now(), id = ++moving; if (to.yaw !== undefined) { const d = to.yaw - from.yaw; to.yaw = from.yaw + Math.atan2(Math.sin(d), Math.cos(d)); } if (matchMedia("(prefers-reduced-motion: reduce)").matches) ms = 1;
    const step = now => { if (id !== moving) return; const t = Math.min(1, (now - t0) / ms), e = t * t * (3 - 2 * t); for (const k of ["yaw", "pitch", "dist"]) if (to[k] !== undefined) cam[k] = from[k] + (to[k] - from[k]) * e; if (to.at) cam.at = from.at.map((v, i) => v + (to.at[i] - v) * e); draw(); if (t < 1) requestAnimationFrame(step); }; requestAnimationFrame(step);
  }
  const ray = (x, y) => { const b = basis(), t = Math.tan(FOV / 2), p = (x / canvas.clientWidth * 2 - 1) * t * aspect(), q = (1 - y / canvas.clientHeight * 2) * t; return { o: b.eye, d: [0, 1, 2].map(i => b.r[i] * p + b.u[i] * q - b.out[i]) }; };
  /* The part under a point of the canvas, or -1. */
  function pick(x, y) {
    if (!B) return -1; const { o, d } = ray(x, y); let best = 1e9, hit = -1;
    for (const { i, p, c, s, up, lim } of bodies) {
      const X = o[0] + mid[0] - p.x, Y = mid[1] - o[1] - p.y, O = [X * c - Y * s, X * s + Y * c, up * o[2] - half], D = [d[0] * c + d[1] * s, d[0] * s - d[1] * c, up * d[2]]; let a = 0, b = 1e9; for (let k = 0; k < 3; k++) { const lo = lim[k] - 0.1, hi = lim[k + 3] + 0.05, u = (lo - O[k]) / (D[k] || 1e-9), v = (hi - O[k]) / (D[k] || 1e-9); a = Math.max(a, Math.min(u, v)); b = Math.min(b, Math.max(u, v)); } if (a <= b && a < best) { best = a; hit = i; }
    }
    const up = o[2] > 0 ? 1 : -1, t = (up * half - o[2]) / d[2]; if (Math.abs(o[2]) > half && t > 0 && t < best - 0.3) {          // the bare board is nearer: a part without a body there, such as a test point
      const X = o[0] + d[0] * t + mid[0], Y = mid[1] - o[1] - d[1] * t; if (Math.abs(X - mid[0]) > size[0] / 2 || Math.abs(Y - mid[1]) > size[1] / 2) return hit; hit = -1; let small = 1e9; B.parts.forEach((p, i) => { if ((p.back ? -1 : 1) !== up) return; const c = Math.cos(p.a * Math.PI / 180), s = Math.sin(p.a * Math.PI / 180), u = (X - p.x) * c - (Y - p.y) * s, v = (X - p.x) * s + (Y - p.y) * c, A = (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]); if (u > p.box[0] && u < p.box[2] && v > p.box[1] && v < p.box[3] && A < small) { small = A; hit = i; } });
    } return hit;
  }
  /* Where a part's top is on the canvas: [x, y, faces the viewer]. */
  const middle = p => { const c = Math.cos(p.a * Math.PI / 180), s = Math.sin(p.a * Math.PI / 180), u = (p.box[0] + p.box[2]) / 2, v = (p.box[1] + p.box[3]) / 2; return [p.x + u * c + v * s, p.y - u * s + v * c]; };
  function screen(i) { const p = B.parts[i], q = bodies.find(q => q.i === i), v = flat(...middle(p), (p.back ? -1 : 1) * (half + (q ? q.lim[5] : 0))), b = basis(), M = matrix(b), w = M[3] * v[0] + M[7] * v[1] + M[11] * v[2] + M[15]; return [((M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12]) / w + 1) / 2 * canvas.clientWidth, (1 - (M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13]) / w) / 2 * canvas.clientHeight, w > 0 && (b.eye[2] > 0) === !p.back]; }
  const pan = (dx, dy) => { whole = false; const b = basis(), k = 2 * Math.tan(FOV / 2) * cam.dist / canvas.clientHeight; cam.at = cam.at.map((v, i) => v - b.r[i] * dx * k + b.u[i] * dy * k); const m = Math.max(...size); cam.at = cam.at.map(v => Math.max(-m, Math.min(m, v))); draw(); };
  const turn = (dx, dy) => { cam.yaw -= dx * (cam.pitch < 0 ? -1 : 1); cam.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, cam.pitch + dy)); draw(); };
  function zoom(f, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) { moving++; whole = false; const old = cam.dist; cam.dist = Math.max(4, Math.min(Math.max(...size) * 8, cam.dist / f)); const g = 1 - cam.dist / old, b = basis(), k = 2 * Math.tan(FOV / 2) * old / canvas.clientHeight, X = (x - canvas.clientWidth / 2) * k * g, Y = (canvas.clientHeight / 2 - y) * k * g; cam.at = cam.at.map((v, i) => v + b.r[i] * X + b.u[i] * Y); draw(); }

  /* ---------- pointer and keys: drag turns, right button or Shift moves, two fingers move and zoom ---------- */
  const ptr = new Map(); let dragged = 0;
  canvas.addEventListener("pointerdown", e => { canvas.focus({ preventScroll: true }); canvas.setPointerCapture(e.pointerId); if (!ptr.size) dragged = 0; ptr.set(e.pointerId, [e.offsetX, e.offsetY]); moving++; });
  canvas.addEventListener("pointermove", e => {
    const was = ptr.get(e.pointerId), now = [e.offsetX, e.offsetY]; if (!was) { const i = pick(...now); if (i !== hover) { hover = i; if (B) paint(); } on.hover(i, now); return; } const dx = now[0] - was[0], dy = now[1] - was[1]; dragged += Math.abs(dx) + Math.abs(dy);
    if (ptr.size === 2) { const o = [...ptr].find(p => p[0] !== e.pointerId)[1], d = p => Math.hypot(p[0] - o[0], p[1] - o[1]); zoom(d(now) / Math.max(1, d(was)), (now[0] + o[0]) / 2, (now[1] + o[1]) / 2); pan(dx / 2, dy / 2); } else if (dragged > 4) { on.hover(-1, now); if (e.buttons & 6 || e.shiftKey || e.ctrlKey) pan(dx, dy); else turn(dx * 0.008, dy * 0.008); } ptr.set(e.pointerId, now);
  });
  canvas.addEventListener("pointerup", e => { const one = ptr.size === 1; ptr.delete(e.pointerId); if (one && dragged <= 4 && e.button === 0) on.pick(pick(e.offsetX, e.offsetY)); }); canvas.addEventListener("pointercancel", e => { ptr.delete(e.pointerId); dragged = 99; });
  canvas.addEventListener("pointerleave", () => { if (hover >= 0) { hover = -1; if (B) paint(); } on.hover(-1, [0, 0]); }); canvas.addEventListener("contextmenu", e => e.preventDefault());
  canvas.addEventListener("wheel", e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
  canvas.addEventListener("keydown", e => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (m) { moving++; if (e.shiftKey) pan(-m[0] * 40, -m[1] * 40); else turn(m[0] * 0.12, m[1] * 0.12); } else if (e.key === "+" || e.key === "=") zoom(1.3); else if (e.key === "-") zoom(1 / 1.3); else return; e.preventDefault(); });
  canvas.addEventListener("webglcontextlost", e => e.preventDefault()); canvas.addEventListener("webglcontextrestored", () => { programs(); meshes = {}; for (const m of shapes3d.values()) m.card = null; if (B) { upload(); wires(marks && marks.nets); } });
  new ResizeObserver(() => { if (B && whole && canvas.clientWidth) { moving++; cam.dist = reach(); } draw(); }).observe(canvas); programs();

  return {
    ok: true, draw, zoom, pick, screen, turn, pan,
    /* The 3D model of all parts that name it, as soon as it is there. */
    model(name, m, ext) { shapes3d.set(name, { ...m, ext }); again(); },
    load(board, box, p) { for (const m of shapes3d.values()) if (m.card) { gl.deleteVertexArray(m.card.a); for (const b of m.card.b) gl.deleteBuffer(b); } shapes3d.clear(); placed = []; B = board; paths = p; half = (B.copper.reduce((a, v) => a + v, 0) + B.gap.reduce((a, v) => a + v, 0)) / 2 || 0.8; mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]; size = [box[2] - box[0], box[3] - box[1]]; marks = null; hover = -1; upload(); Object.assign(cam, home, { at: [0, 0, 0] }); cam.dist = reach(); whole = true; draw(); },
    mark(m) { marks = m; wires(m && m.nets); paint(); },
    look(way) { const to = way === "top" ? { yaw: 0, pitch: Math.PI / 2 } : way === "bottom" ? { yaw: Math.PI, pitch: -Math.PI / 2 } : { ...home }, was = { ...cam }; Object.assign(cam, to); const dist = reach(); Object.assign(cam, was); whole = true; fly({ ...to, dist, at: [0, 0, 0] }); },
    /* Turns the board over or moves it only when the parts can't be seen as it stands. */
    focus(list) { if (!list.length) return; const S = list.map(screen), W = canvas.clientWidth, H = canvas.clientHeight, side = list.filter(i => B.parts[i].back).length * 2 > list.length, to = {}; if ((Math.sin(cam.pitch) < 0) !== side) { to.pitch = -(Math.abs(cam.pitch) < 0.4 ? 0.85 : cam.pitch); if (Math.sign(to.pitch) !== (side ? -1 : 1)) to.pitch = side ? -0.85 : 0.85; } if (S.some(q => q[0] < 20 || q[1] < 60 || q[0] > W - 20 || q[1] > H - 20)) { const c = list.map(i => middle(B.parts[i])), x = c.map(q => q[0]), y = c.map(q => q[1]); whole = false; to.at = flat((Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2, 0); const span = Math.max(Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)); to.dist = Math.max(cam.dist, Math.min(reach(), span * 2.6 + 20)); } if (Object.keys(to).length) fly(to); },
  };
}
if (typeof module !== "undefined") module.exports = { partBody, partMass };
