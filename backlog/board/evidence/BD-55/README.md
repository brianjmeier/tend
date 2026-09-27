# BD-55 native class diagram proof

`fixture.mmd` is one six-class inheritance tree with two associations. `bun backlog/board/evidence/BD-55/generate.ts` converts it into native boxes and arrows, applies the ordinary Board patch, scores the stored geometry and writes the agent-image PNGs. The score gate requires six nodes, seven edges and `through: 0`.

`bun backlog/board/evidence/BD-55/capture.ts` builds the isolated BoardCanvas harness and captures Chrome desktop and iPad-size, touch-enabled viewport screenshots after Fit. The comparison images show the native shapes beside the same source stored as a BD-53 Mermaid diagram shape. The harness does not install or alter Tend.

- `agent-native.png`, `agent-comparison.png`: the Board image render; its legacy shape is shown as a source placeholder because the agent image renderer does not execute Mermaid.
- `desktop-native-fit.png`, `ipad-native-fit.png`: the editable native class drawing.
- `desktop-compare-fit.png`, `ipad-compare-fit.png`: native classes beside the Mermaid-rendered legacy block.
- `desktop-diagram-fit.png`, `ipad-diagram-fit.png`: the legacy block on its own after Mermaid finished rendering.
- `score.json`: the stored Board score.

A physical iPad Safari/Pencil check remains a human device gate. The local iPad screenshots use Chrome's tablet-sized touch viewport.
