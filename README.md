# GS-PCBSIM: KiCad board heat and current analyser

A static website. Add a KiCad project (folder, zip or `.kicad_pcb`) and see how hot the board gets, how current moves through its copper, and a review of dangers and problems that can be saved as a PDF. Files are read in the browser and are not uploaded.

Put this folder on any web host. To try it locally, run `python -m http.server` here and open the address it prints. Opening index.html straight from disk does not work, because the page uses a worker.

- index.html, app.css, app.js: the page. Projects are added on the first screen and kept in the browser.
- project.js: reads a KiCad folder, zip or board file, and saves projects in the browser (IndexedDB).
- autoload.js: finds supplies, regulators and loads from pin names, values and net names. Its table of typical currents is general knowledge, so the page shows each as a value to check.
- engine.js, worker.js: read .kicad_pcb and .kicad_sch, rasterise copper, solve heat and current.
- review.js, pdf.js: turn the result into a list of dangers, problems and points to check with fixed rules, and write it as a PDF.
- example.js, board.json, sample.png: an optional example board with loads reviewed part by part. They are kept out of this public repository, and the page works without them.
- test/check.js: the solver against known answers. test/auto.js: automatic loads against the reviewed ones.

"Look up with Claude" appears only when the page runs inside Claude.

Run the tests with `node test/check.js` and `node test/auto.js`. There is nothing to install or build.

Temperatures are estimates. Currents of chips are typical figures to check against datasheets, and the review does not replace a safety check by a qualified engineer.
