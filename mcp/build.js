"use strict";
/* Packs the server as build/GS-PCBSIM.mcpb, which Claude Desktop installs with a double click. Run: node mcp/build.js
   Only the files listed in package.json go in, and the version is that of the Windows application. */
const fs = require("fs"), path = require("path"), { execSync } = require("child_process"), ROOT = path.join(__dirname, ".."), at = (...p) => path.join(ROOT, ...p), read = f => fs.readFileSync(at(f), "utf8");
const own = JSON.parse(read("package.json")), manifest = JSON.parse(read("mcp/manifest.json")), stage = at("build", "mcpb"), out = at("build", "GS-PCBSIM.mcpb");
own.version = manifest.version = /<Version>(.*?)<\/Version>/.exec(read("windows/GS-PCBSIM.csproj"))[1]; manifest.tools = require("./tools.js").TOOLS.map(t => ({ name: t.name, description: t.description }));
fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(path.join(stage, "mcp"), { recursive: true });
for (const f of own.files) for (const g of f === "mcp/*.js" ? fs.readdirSync(at("mcp")).filter(n => n.endsWith(".js") && n !== "build.js").map(n => "mcp/" + n) : [f]) fs.copyFileSync(at(g), path.join(stage, g));
fs.copyFileSync(at("LICENSE"), path.join(stage, "LICENSE")); fs.copyFileSync(at("mcp/icon.png"), path.join(stage, "icon.png")); fs.writeFileSync(path.join(stage, "manifest.json"), JSON.stringify(manifest, null, 2)); fs.writeFileSync(path.join(stage, "package.json"), JSON.stringify(own, null, 2));
execSync(`npx -y @anthropic-ai/mcpb@2.1.2 pack "${stage}" "${out}"`, { stdio: "inherit" });
