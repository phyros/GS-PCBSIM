# GS-PCBSIM: let Claude simulate your KiCad boards

An MCP server that lets Claude read a KiCad board, calculate how hot it gets and how current moves through its copper, and tell you what is wrong or dangerous and how to fix it. You ask in plain words:

> How hot does the board in C:\Boards\Motor get at 50 °C? It runs from 24 V at J1.

> Which tracks are too narrow if the motor on J5 draws 3 A?

> How long can the motor run before a chip gets too hot? Start cold, at 40 °C.

> Compare idle with worst case, then explain how the board works and save its diagram as a PDF.

> Show me the current on the bottom layer, then save the review as a PDF in Spanish.

![Temperature map drawn by the MCP server, with the regulator at 114 °C and the other warm parts labelled](docs/mcp-heat.png)

It runs on your own computer, so board files are not uploaded. The figures, texts and pictures it returns become part of your conversation with Claude.

## Add it to Claude

### Claude Desktop, Windows and macOS

1. Download `GS-PCBSIM.mcpb` from the [latest release](https://github.com/phyros/GS-PCBSIM/releases/latest).
2. Double-click it, or in Claude open **Settings > Extensions > Advanced settings > Install Extension…** and choose it.
3. Choose **Install**, then ask Claude about a board.

Nothing else is needed. To update, install the file from a newer release.

### Claude Code

This needs [Node.js](https://nodejs.org) 18 or later, and Git.

```
claude mcp add --scope user gs-pcbsim -- npx -y github:phyros/GS-PCBSIM
```

On Windows, without WSL, write `cmd /c npx` in place of `npx`.

To update, remove it and add it again with the version you want, then start a new session. You can also ask Claude Code to do this for you.

```
claude mcp remove --scope user gs-pcbsim
claude mcp add --scope user gs-pcbsim -- npx -y github:phyros/GS-PCBSIM#v1.6.0
```

The [releases page](https://github.com/phyros/GS-PCBSIM/releases) lists the versions.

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
| `compare_modes` | Puts operating modes side by side, such as normal, idle and worst case: watts, average, hottest part and chips past their limit |
| `heat_over_time` | Runs a series of modes and tells how fast the board warms up, when a chip passes its limit and for how long. Can draw the heat map of one moment |
| `board_diagram` | Explains how the board works: how power reaches each part, and which chips and connectors are joined by which signals |
| `save_diagram` | Saves that diagram as a PDF or SVG, with your own names and groups. It never replaces a file |
| `save_review_pdf` | Saves the review as a PDF, beside the board unless you name another place. It never replaces a file |

The tools whose names start with `save` write a file, the others only read. You can tell Claude the supply voltage, the current or heat of a part, the air temperature, the layer thicknesses, the operating mode and more. Give it the project folder rather than the board file alone, because the schematic helps to find the loads. The findings and the PDF can be in English or Spanish.

![Current on the top layer drawn by the MCP server, with arrows and the narrowest places in percent of the guideline](docs/mcp-current.png)

### Operating modes and heat over time

Claude can calculate a board when it idles, in normal use and in the worst case, or in modes you describe, such as "motor running, 3 A at J5". Idle takes chips at 10 % of their usual current with relays and lamps off, worst case takes chips at 130 %. Both are starting guesses, so tell Claude the real figures when you know them.

It can also run modes one after the other, starting with a board as warm as the air. For one of KiCad's demo boards, 20 minutes of worst case in 50 °C air and then 20 minutes of idle give this: the regulator VR201 passes its usual limit of 125 °C after about 1 minute, reaches 160 °C, and the board is back within 2 °C of the air at the end. Times are rougher than final temperatures, because the heat stored in each part is taken from its size.

### How a board works

Claude can explain a board from its block diagram, and save the diagram as a PDF or SVG file. This one was saved by the MCP server, without any drawing by hand:

![Block diagram of a KiCad demo board, with the power path and its currents at the top and the microcontroller with everything joined to it below](docs/mcp-diagram.png)

Ask for other names, or for blocks to be joined, such as "call U204 the debug port" or "group U205 and CAN_EN201 as CAN bus".

### Good to know

Large boards take a minute or more. If Claude stops waiting, ask it to try again.

Temperatures are estimates. Currents of chips are typical figures to check against datasheets, and the review does not replace a safety check by a qualified engineer.

## Without Claude

The same calculation also comes as a Windows application and as a website, where you can move around the board and change each value by hand.

### Windows application

`GS-PCBSIM.exe` is one small file for 64-bit Windows 10 and 11. There is nothing to install, and it works without internet, except for 3D models that are not on the computer. It shows the same page in its own window, using the Edge WebView2 that Windows already has. Projects are kept in `%LOCALAPPDATA%\GS-PCBSIM`, apart from those saved in a browser.

From version 1.2.0 it keeps itself up to date: at each start it asks GitHub for the latest release, downloads a newer one, checks its SHA-256 and replaces its own file. A strip in the window then offers a restart. The update check sends nothing about you or your boards. Start it with `--no-update` to turn this off.

[Download the latest release](../../releases/latest). GitHub builds the file and tests it on Windows after every change to the code. To build it yourself, install the .NET 8 SDK and run `dotnet build windows/GS-PCBSIM.csproj -c Release -o build`. The file is not signed, so Windows may warn before the first start.

### Button in KiCad

The Windows application can put a button in the toolbar of KiCad's PCB editor, for KiCad 9 and later:

1. In the application, under **Button in KiCad**, press **Add the button to KiCad**.
2. In KiCad, open **Preferences**, choose **Plugins**, turn on **Enable KiCad API** and restart KiCad.

The button opens the board of the PCB editor, as it was last saved. After that, each time you save the board or its schematic in KiCad, the application reads it again and recalculates. Your loads, modes, block names and groups stay.

![A board opened from KiCad, with a line under its name that says it is read again at each save](docs/kicad-linked.png)

The button is a plugin in `Documents\KiCad\<version>\plugins\gs-pcbsim`. It asks KiCad only which board is open, and changes nothing in it. **Remove the button** takes the folder away. You can also open a board with `GS-PCBSIM.exe "C:\Boards\Motor\motor.kicad_pcb"`.

### Website

Put this folder on any web host. To try it locally, run `python -m http.server` here and open the address it prints. Opening index.html straight from disk does not work, because the page uses a worker.

## What the application and the website show

![Temperature map of a board with the review beside it](docs/temperature-review.png)

### Add a KiCad project

Choose the project folder, a zip or the `.kicad_pcb` file. Projects stay saved in that browser. If the schematic is included, the page compares it with the board.

![First screen, with buttons to add a project and a list of saved projects](docs/add-project.png)

### Find the supplies and loads

The page works out where power comes in, which regulators feed which nets and what each part draws, from pin names, net names and part values. Every voltage and current can be corrected, and guesses are marked.

![Power tab with the supply pin, its voltage and the current of each chip](docs/power.png)

### Show the temperature

Heat spreads through the board's own tracks, pours, planes and vias, and leaves by still air and radiation. The picture at the start of this section shows the result, with the hottest parts labelled. Air temperature, mounting and copper thickness can be changed.

### Follow the current through every layer

Colour shows how hard the copper works and arrows show the direction. The narrowest places are ranked against the IPC-2221 guideline for a 10 °C rise, with the voltage lost on each net below them.

![Current spreading through an inner power plane, with weak spots ranked](docs/current.png)

### Compare operating modes and follow the heat over time

![An hour of work and a pause, with the heat of three parts over time and the moment chosen on the map](docs/heat-over-time.png)

Under **Modes**, keep several sets of loads for one board, such as normal, idle and worst case, and see the watts, the average and the hottest part of each side by side. Each mode has its own currents, supplies and air temperature. Idle starts with chips at 10 % of their usual current and relays and lamps off, worst case with chips at 130 %; change both to suit your board.

**Heat over time** starts with a board as warm as the air and runs a series of modes, such as 30 minutes of normal work and 10 of idle, repeated. It shows how fast the board warms up, when a chip passes its limit and for how long, and any moment of it on the heat map.

The heat stored in copper and board is calculated from their volume. That of each part comes from the size of a plain body, so the times are rougher than the final temperatures.

### See the board in 3D beside a diagram of how it works

**3D and diagram**, at the top, splits the window: the board in 3D on one side, a block diagram on the other, side by side or stacked. Click a block to light up its parts on the board, click a part on the board to find its block, or click a line to see its tracks.

![The board in 3D beside its block diagram, with the serial driver chosen in both](docs/3d-diagram.png)

The diagram is worked out from part values, pin names and net names. Each power line shows its current and power for the loads set, or for the operating mode chosen. Click a block to give it your own name, or press **Group blocks** to join several into one. Names and groups stay with the project. **Export** saves the diagram as a PDF or SVG file for your documentation.

![The exported diagram of a board, with the current and power on each power line](docs/diagram-export.png)

The view needs WebGL 2, which current browsers have.

Each part's 3D model is looked for in this order: in the project (its folder, or embedded in the board), in the KiCad installed on the computer, and in KiCad's library on gitlab.com. A part without a model anywhere gets a simple shape chosen by its footprint. Models are converted once and then kept.

- The Windows application finds KiCad by itself. In a browser, choose the `3dmodels` folder under **3D models**, or let the page download them.
- Only models missing on the computer are downloaded. GitLab then sees the names of those library models, nothing else about the board. Untick **Download missing models from KiCad's library** to turn that off.
- Inside Claude the page can't download, so there the folder is the only way.
- STEP and VRML (`.wrl`) models are read.

### Review the board and save it as a PDF

Fixed rules look for parts past their limits, copper that is too narrow, missing protection, capacitors and resistors near their ratings, and relay contacts too close to other copper for mains. Each finding says what is wrong, why it matters and what to do.

It also reads four things from the layout alone:

- USB and Ethernet pairs whose two tracks differ in length. The limit is 1.27 mm, as TI asks for USB at 480 Mbit/s, or 25 mm for USB chips known to run at 12 Mbit/s.
- Chip supplies with no capacitor, or with the nearest one more than 6 mm from the pin.
- I²C lines without a pull-up resistor, or with too strong a one.
- USB, Ethernet, clock and data tracks that cross a gap in the plane beside them, when the return current must go 5 mm further around it (10 mm for clock and data).

Pairs, buses and clocks are recognised by net and pin names. Impedance is not checked.

![Two pages of the PDF review](docs/review-pdf.png)

The pictures on this page show `kit-dev-coldfire-xilinx_5213`, a demo board that comes with KiCad, with loads found automatically and an assumed 12 V supply.

### Use it in English or Spanish

A menu at the top right switches the page, the review and the PDF between English and Spanish. At first it follows the language of the browser or of Windows.

## Files

- mcp/: the MCP server for Claude. [How it is built](mcp/README.md).
- index.html, app.css, app.js: the page. Projects are added on the first screen and kept in the browser.
- project.js: reads a KiCad folder, zip or board file, and saves projects in the browser (IndexedDB).
- autoload.js: finds supplies, regulators and loads from pin names, values and net names. Its table of typical currents is general knowledge, so the page shows each as a value to check.
- engine.js, worker.js: read .kicad_pcb and .kicad_sch, rasterise copper, solve heat and current.
- diagram.js: finds the blocks of a board, how power reaches them and which signals join them, and gives each a place.
- sheet.js: writes the diagram as SVG and PDF.
- modes.js: what an operating mode holds, and the chart of heat over time.
- models.js: finds and keeps the 3D models. model-worker.js: turns STEP and VRML files into triangles, with the libraries in vendor/. windows/KiCad.cs: finds the KiCad on the computer.
- windows/KicadButton.cs, KicadApi.cs: the button in KiCad, and the question it asks KiCad. Linked.cs, Handover.cs: follow a board that was opened that way, and pass it to the open window.
- solid.js: the board in 3D, with WebGL and no library. both.js: the split view, and what a click in one half does in the other.
- signals.js: measures pairs, distances to capacitors, pull-ups and gaps in planes.
- review.js, pdf.js: turn the result into a list of dangers, problems and points to check with fixed rules, and write it as a PDF.
- example.js, board.json, sample.png: an optional example board with loads reviewed part by part. They are kept out of this public repository, and the page works without them.
- i18n.js: the Spanish version of every text, and the language switch.
- windows/: the Windows application, and the tests that drive it. test_kicad.py presses the button with a stand-in for KiCad.
- test/check.js: the solver against known answers. test/auto.js: automatic loads against the reviewed ones, and pin names read from the schematic. test/diagram.js: the blocks and links of a small board. test/language.js: every text has a Spanish version. test/mcp.js: the MCP server as a client sees it.

"Look up with Claude" appears only when the page runs inside Claude.

## Tests

Run the tests with `node test/check.js`, `node test/outline.js`, `node test/auto.js`, `node test/diagram.js`, `node test/signals.js`, `node test/models.js`, `node test/time.js`, `node test/language.js` and `node test/mcp.js`. There is nothing to install or build.

## License

[MIT](LICENSE). The Windows application also contains Microsoft's WebView2 library, which has its own license, included with each release. Reading 3D models uses occt-import-js and Open CASCADE (LGPL-2.1) and fzstd (MIT), unchanged, with their licenses in [vendor/](vendor/README.md). KiCad's 3D models are not part of this repository; KiCad shares them under CC-BY-SA 4.0.
