# #308 on current main: Select, tool keys and Shift resize

Captured from code head `f42a029b7`, the local linear copy of #308 above
#305's evidence head `5a2709624`, #303's evidence head `2019c8bc7`, and main
`3ca9c46348a5372ea28297d4085ab7889339de7f`. This folder is an
evidence-only commit above that code. Full source-matched output remains in
the isolated checkout's ignored `.cache/board-proof/`.

Each directory contains the unedited `run.log`, a facts JSON document per
profile, a video, and selected frames from
`bun tooling/visual/board-proof.mjs --scenario <name>`:

- `letter-key/`: desk, mouse. With rank selected, **R** chooses Rectangle
  without opening the editor or replacing rank's text; the drag adds a
  160×80 rectangle. The selected frames show R pressed and the new shape.
- `shift-resize/`: desk, mouse. A 228×103 box becomes 268×120 under Shift,
  preserving its own ratio and opposite corner. The group keeps ratio 3.560.
- `opens-in-select/`: desk and both iPad-sized profiles. The strip opens with
  **V** pressed; a mouse or finger picks, a double-click edits, and pen taps
  in Pencil add three dots without selection or an editor. The selected frames
  show the editor, finger pick and zoomed pen dots.

Every scenario exited zero at this code head. The iPad-sized runs use Chromium
with CDP touch and pen input; they do not prove Safari or a real Apple Pencil.
The full proof run made no change to the installed Tend configuration.
