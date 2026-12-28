GS-PCBSIM shows how hot a KiCad board gets and how current moves through its copper, and writes a review of dangers and problems as a PDF.

**Download `GS-PCBSIM.exe`** below and start it. It is one file for 64-bit Windows 10 and 11, needs no installation and works without internet. The file is not signed, so Windows may show "Windows protected your PC": choose **More info**, then **Run anyway**.

- Reads a KiCad project folder, a zip or a `.kicad_pcb` file. Your files stay on your computer.
- Finds supplies, regulators and loads, and lets you correct them.
- Shows temperature and current on every copper layer, with the weak spots ranked.
- Works in English and Spanish, including the PDF review. / Funciona en inglés y español, incluida la revisión en PDF.

**New in 1.4.0**

- A new view, **3D and diagram**, at the top of the window. One half shows the board in 3D, the other a block diagram of how it works, made from the board itself: where power comes in, what each regulator makes, and which chips and connectors are joined by which signals.
- Click a block and its parts light up in 3D. Click a part in 3D and its block lights up in the diagram. Click a line to see its tracks.
- The halves stand side by side or stacked, and the divider between them can be dragged.
- Parts are drawn with simple bodies chosen by footprint, not with KiCad's own 3D models.

**New in 1.3.1**

- Boards with rounded edges: rounded rectangles, Bezier curves, ellipses, polygons with arcs and the arcs of older KiCad versions are now read with their true shape. Some of these were drawn with square corners or refused before.
- Outlines with small gaps, lines drawn twice or many tiny lines are read too.
- The temperature picture no longer has dark smudges along curved edges.
- A project saved in the app keeps the shape it was read with, so add it again if its outline was wrong.

**New in 1.3.0**

- Claude can now simulate your boards. Download `GS-PCBSIM.mcpb` and open it with Claude Desktop, then ask in plain words. It runs on your own computer. [How to add it](https://github.com/phyros/GS-PCBSIM#add-it-to-claude), also for Claude Code.
- Versions 1.0.0 and 1.1.0 of the Windows app don't update themselves: download this one by hand a last time and replace the old file.

Temperatures are estimates. Chip currents are typical figures to check against datasheets, and the review does not replace a safety check by a qualified engineer.

`WebView2-license.txt` is the license of the Microsoft WebView2 library inside the `.exe`.
