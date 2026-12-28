# The MCP server

[How to add it to Claude](../README.md#add-it-to-claude) and [what it can do](../README.md#what-claude-can-do-with-it) are on the main page. This page is for developers.

- server.js speaks the protocol, both the 2026-07-28 version and the earlier ones that start with a handshake.
- tools.js describes the tools and forms their answers.
- simulator.js runs the page's own files in Node, so a board gives the same figures here and on the page.
- picture.js draws the board without a browser.

There are no dependencies. `node test/mcp.js` tests the server. `node mcp/build.js` packs `build/GS-PCBSIM.mcpb`, with the version in windows/GS-PCBSIM.csproj. When a version tag is released, GitHub tests the packed file and adds it to the release.
