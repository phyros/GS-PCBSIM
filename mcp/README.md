# Use GS-PCBSIM from Claude

This MCP server lets Claude read a KiCad board, simulate its heat and currents, draw the result and save the review as a PDF. You ask in plain words, such as:

> How hot does the board in C:\Boards\Motor get at 50 °C? It runs from 24 V at J1.

It runs on your own computer with the same calculation as the page. Board files are read there and are not uploaded. The figures, texts and pictures it returns become part of your conversation with Claude.

## Add it to Claude

### Claude Desktop, Windows and macOS

1. Download `GS-PCBSIM.mcpb` from the [latest release](https://github.com/phyros/GS-PCBSIM/releases/latest).
2. Double-click it, or in Claude open **Settings > Extensions > Advanced settings > Install Extension…** and choose it.
3. Choose **Install**.

Nothing else is needed. To update, install the file from a newer release.

### Claude Code

This needs [Node.js](https://nodejs.org) 18 or later, and Git.

```
claude mcp add --scope user gs-pcbsim -- npx -y github:phyros/GS-PCBSIM
```

On Windows, without WSL, write `cmd /c npx` in place of `npx`.

### Other MCP clients

Run `npx -y github:phyros/GS-PCBSIM`, or `node mcp/server.js` in a copy of this repository, as a stdio server.

The server can't be added to Claude on the web or on a phone, because those reach only servers on the internet.

## What Claude can do with it

| Tool | What it does |
| - | - |
| `find_boards` | Lists the KiCad boards in a folder |
| `inspect_board` | Reads supplies, rails and loads, and says which figures are guesses |
| `simulate_board` | Calculates temperatures and copper currents, and lists dangers and problems with their fixes |
| `board_picture` | Draws one copper layer, coloured by heat or by current |
| `save_review_pdf` | Saves the review as a PDF, beside the board unless you name another place. It never replaces a file |

Every tool but the last only reads. Supply voltages, part currents, part heat, air temperature, stackup and more can be set in words, and the findings and the PDF can be in English or Spanish.

Large boards take a minute or more. If Claude stops waiting, ask it to try again.

Temperatures are estimates. Currents of chips are typical figures to check against datasheets, and the review does not replace a safety check by a qualified engineer.

## For developers

- server.js speaks the protocol, tools.js describes the tools and forms their answers, simulator.js runs the page's own files in Node, and picture.js draws without a browser. There are no dependencies.
- `node test/mcp.js` tests the server. `node mcp/build.js` packs `build/GS-PCBSIM.mcpb`, with the version in windows/GS-PCBSIM.csproj.
- When a version tag is released, GitHub tests the packed file and adds it to the release.
