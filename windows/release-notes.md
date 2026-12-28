GS-PCBSIM shows how hot a KiCad board gets and how current moves through its copper, and writes a review of dangers and problems as a PDF.

**Download `GS-PCBSIM.exe`** below and start it. It is one file for 64-bit Windows 10 and 11, needs no installation and works without internet. The file is not signed, so Windows may show "Windows protected your PC": choose **More info**, then **Run anyway**.

- Reads a KiCad project folder, a zip or a `.kicad_pcb` file. Your files stay on your computer.
- Finds supplies, regulators and loads, and lets you correct them.
- Shows temperature and current on every copper layer, with the weak spots ranked.
- Works in English and Spanish, including the PDF review. / Funciona en inglés y español, incluida la revisión en PDF.

**New in 1.1.0**

- Spanish, with a language menu at the top right.
- Boards whose pads carry no pin names now simulate, because the names are read from the schematic. Add the whole project folder, and add older projects again.
- Battery chargers and buck-boost converters are followed, and connectors marked "do not populate" count as places where power can come in.
- The page says so when there is nothing to simulate.

Temperatures are estimates. Chip currents are typical figures to check against datasheets, and the review does not replace a safety check by a qualified engineer.

`WebView2-license.txt` is the license of the Microsoft WebView2 library inside the `.exe`.
