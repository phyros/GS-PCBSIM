# GS-PCBSIM: KiCad board heat and current analyser

A static website. Add a KiCad project (folder, zip or `.kicad_pcb`) and see how hot the board gets, how current moves through its copper, and a review of dangers and problems that can be saved as a PDF. Files are read in the browser and are not uploaded.

![Temperature map of a board with the review beside it](docs/temperature-review.png)

## What it does

### Add a KiCad project

Choose the project folder, a zip or the `.kicad_pcb` file. Projects stay saved in that browser. If the schematic is included, the page compares it with the board.

![First screen, with buttons to add a project and a list of saved projects](docs/add-project.png)

### Find the supplies and loads

The page works out where power comes in, which regulators feed which nets and what each part draws, from pin names, net names and part values. Every voltage and current can be corrected, and guesses are marked.

![Power tab with the supply pin, its voltage and the current of each chip](docs/power.png)

### Show the temperature

Heat spreads through the board's own tracks, pours, planes and vias, and leaves by still air and radiation. The picture at the top shows the result, with the hottest parts labelled. Air temperature, mounting and copper thickness can be changed.

### Follow the current through every layer

Colour shows how hard the copper works and arrows show the direction. The narrowest places are ranked against the IPC-2221 guideline for a 10 °C rise, with the voltage lost on each net below them.

![Current spreading through an inner power plane, with weak spots ranked](docs/current.png)

### Review the board and save it as a PDF

Fixed rules look for parts past their limits, copper that is too narrow, missing protection, capacitors and resistors near their ratings, and relay contacts too close to other copper for mains. Each finding says what is wrong, why it matters and what to do.

![Two pages of the PDF review](docs/review-pdf.png)

The pictures show `kit-dev-coldfire-xilinx_5213`, a demo board that comes with KiCad, with loads found automatically and an assumed 12 V supply.

### Use it in English or Spanish

A menu at the top right switches the page, the review and the PDF between English and Spanish. At first it follows the language of the browser or of Windows.

## Run it

### Windows application

`GS-PCBSIM.exe` is one small file for 64-bit Windows 10 and 11. There is nothing to install, and it works without internet. It shows the same page in its own window, using the Edge WebView2 that Windows already has. Projects are kept in `%LOCALAPPDATA%\GS-PCBSIM`, apart from those saved in a browser.

From version 1.2.0 it keeps itself up to date: at each start it asks GitHub for the latest release, downloads a newer one, checks its SHA-256 and replaces its own file. A strip in the window then offers a restart. It sends nothing about you or your boards. Start it with `--no-update` to turn this off.

[Download the latest release](../../releases/latest). GitHub builds the file and tests it on Windows after every change to the code. To build it yourself, install the .NET 8 SDK and run `dotnet build windows/GS-PCBSIM.csproj -c Release -o build`. The file is not signed, so Windows may warn before the first start.

### In Claude

An MCP server lets Claude simulate your boards when you ask in plain words. It runs on your own computer, and Claude Desktop installs it from one file. See [how to add it](mcp/README.md).

### Website

Put this folder on any web host. To try it locally, run `python -m http.server` here and open the address it prints. Opening index.html straight from disk does not work, because the page uses a worker.

## Files

- index.html, app.css, app.js: the page. Projects are added on the first screen and kept in the browser.
- project.js: reads a KiCad folder, zip or board file, and saves projects in the browser (IndexedDB).
- autoload.js: finds supplies, regulators and loads from pin names, values and net names. Its table of typical currents is general knowledge, so the page shows each as a value to check.
- engine.js, worker.js: read .kicad_pcb and .kicad_sch, rasterise copper, solve heat and current.
- review.js, pdf.js: turn the result into a list of dangers, problems and points to check with fixed rules, and write it as a PDF.
- example.js, board.json, sample.png: an optional example board with loads reviewed part by part. They are kept out of this public repository, and the page works without them.
- i18n.js: the Spanish version of every text, and the language switch.
- windows/: the Windows application, and the test that drives it.
- mcp/: the MCP server for Claude.
- test/check.js: the solver against known answers. test/auto.js: automatic loads against the reviewed ones, and pin names read from the schematic. test/language.js: every text has a Spanish version. test/mcp.js: the MCP server as a client sees it.

"Look up with Claude" appears only when the page runs inside Claude.

## Tests and limits

Run the tests with `node test/check.js`, `node test/auto.js`, `node test/language.js` and `node test/mcp.js`. There is nothing to install or build.

Temperatures are estimates. Currents of chips are typical figures to check against datasheets, and the review does not replace a safety check by a qualified engineer.

## License

[MIT](LICENSE). The Windows application also contains Microsoft's WebView2 library, which has its own license, included with each release.
