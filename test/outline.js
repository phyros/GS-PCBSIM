"use strict";
/* Board outlines of every shape KiCad can draw: the area that the engine reads against the exact one. Most are a 40 x 30 mm board with corners of 5 mm radius. Run: node test/outline.js */
const E = require("../engine.js"); let bad = 0;
const L='(layer "Edge.Cuts")',mk=s=>`(kicad_pcb (version 20240108) (general (thickness 1.6)) (layers (0 "F.Cu" signal) (31 "B.Cu" signal)) ${s})`;
const line=(a,b)=>`(gr_line (start ${a}) (end ${b}) ${L})`;
const R=5,W=40,H=30,rr=W*H-(4-Math.PI)*R*R;
const c=R*(1-Math.SQRT1_2), arcs=[["0 5",`${c} ${c}`,"5 0"],["35 0",`${40-c} ${c}`,"40 5"],["40 25",`${40-c} ${30-c}`,"35 30"],["5 30",`${c} ${30-c}`,"0 25"]], str=[line("5 0","35 0"),line("40 5","40 25"),line("35 30","5 30"),line("0 25","0 5")].join(" ");
const old=[["5 5","0 5",90],["35 5","35 0",90],["35 25","40 25",90],["5 25","5 30",90]].map(([a,b,g])=>`(gr_arc (start ${a}) (end ${b}) (angle ${g}) ${L})`).join(" ");
const fine=[];{const P=[];const add=(cx,cy,t0)=>{for(let i=0;i<=200;i++){const t=(t0+90*i/200)*Math.PI/180;P.push([cx+R*Math.cos(t),cy+R*Math.sin(t)])}};add(5,5,180);add(35,5,270);add(35,25,0);add(5,25,90);for(let i=0;i<P.length;i++)fine.push(line(P[i].join(" "),P[(i+1)%P.length].join(" ")))}
const k=0.5522847498, bez=[["0 5",`0 ${5-5*k}`,`${5-5*k} 0`,"5 0"],["35 0",`${35+5*k} 0`,`40 ${5-5*k}`,"40 5"],["40 25",`40 ${25+5*k}`,`${35+5*k} 30`,"35 30"],["5 30",`${5-5*k} 30`,`0 ${25+5*k}`,"0 25"]].map(p=>`(gr_curve (pts ${p.map(q=>`(xy ${q})`).join(" ")}) ${L})`).join(" ");
const A=arcs.map(([s,m,e])=>`(gr_arc (start ${s}) (mid ${m}) (end ${e}) ${L})`).join(" ");
const cases={
 "arcs with a middle point":[A+str,rr],
 "KiCad 5 arcs by centre and angle":[old+str,rr],
 "rounded rectangle":[`(gr_rect (start 0 0) (end 40 30) (radius 5) ${L})`,rr],
 "Bezier corners":[bez+str,rr],
 "polygon with arcs":[`(gr_poly (pts ${arcs.map(([s,m,e])=>`(arc (start ${s}) (mid ${m}) (end ${e}))`).join(" ")}) ${L})`,rr],
 "circle":[`(gr_circle (center 20 20) (end 20 5) ${L})`,Math.PI*225],
 "two half circles":[`(gr_arc (start 5 20) (mid 20 5) (end 35 20) ${L}) (gr_arc (start 35 20) (mid 20 35) (end 5 20) ${L})`,Math.PI*225],
 "ellipse":[`(gr_ellipse (center 20 20) (major_radius 20) (minor_radius 10) (rotation_angle 30) ${L})`,Math.PI*200],
 "corners of 0.04 mm lines":[fine.join(" "),rr],
 "0.04 mm lines, other order":[fine.map((x,i)=>[(i*7919)%fine.length,x]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join(" "),rr],
 "rounded rectangle in a footprint turned 90":[`(footprint "x" (layer "F.Cu") (at 50 50 90) (fp_rect (start 0 0) (end 40 30) (radius 5) ${L}))`,rr],
 "arcs in a footprint turned 45":[`(footprint "x" (layer "F.Cu") (at 50 50 45) ${(A+str).replace(/gr_/g,"fp_")})`,rr],
 "outline with a gap of 0.2 and a closed cutout":[A+str.replace("(end 35 0)","(end 34.8 0)")+`(gr_circle (center 20 15) (end 22 15) ${L})`,rr-Math.PI*4],
 "outline drawn twice":[A+str+A+str,rr],
};
for (const [n, [s, want]] of Object.entries(cases)) {
  let r; try { const b = E.readBoard(mk(s), "x"), g = E.rasterise(b, 0.5); r = g.mask.reduce((a, v) => a + v, 0) * g.px * g.px; } catch (e) { r = e.message; }
  const ok = typeof r === "number" && Math.abs(r - want) < want * 0.003; if (!ok) bad++; console.log(ok ? "ok   " : "FAIL ", n, typeof r === "number" ? r.toFixed(1) : r, "mm², exact", want.toFixed(1));
}
// an outline with a wide opening must be refused, not replaced by the cutout inside it
{
  let said = "nothing"; try { E.readBoard(mk(A + str.replace("(end 35 0)", "(end 30 0)") + `(gr_circle (center 20 15) (end 22 15) ${L})`), "x"); } catch (e) { said = e.message; }
  const ok = /outline/.test(said); if (!ok) bad++; console.log(ok ? "ok   " : "FAIL ", "an open outline is refused:", said);
}
console.log(bad ? bad + " checks failed" : "all checks passed"); process.exit(bad ? 1 : 0);
