# BD-54 native ER proof

`fixture.mmd` is one `erDiagram` with five entities, six relationships, one self-relationship and one non-identifying relationship. `bun backlog/board/evidence/BD-54/generate.ts` converts it into native shapes, applies the ordinary Board patch, scores the stored geometry and writes the two agent-image PNGs.

`bun backlog/board/evidence/BD-54/capture.ts` builds the isolated BoardCanvas harness and captures Chrome desktop and iPad-size, touch-enabled viewport screenshots after pressing Fit. It records Select-tool drags of ORDER and CUSTOMER, checking that bound relationships follow ORDER and CUSTOMER's hand-routed self-loop points translate with it. The harness calls the pure converter directly and uses the shipped BoardCanvas gesture path; it does not install or alter Tend.

- `agent-native.png`: the native Board image.
- `agent-comparison.png`: native shapes beside the same source in a legacy BD-53 diagram shape, for visual comparison only.
- `score.json`: the stored Board score; `through`, `strays`, `labelOverlaps` and `crossings` must all be zero.
- `desktop-native-fit.png`, `ipad-native-fit.png`: native ER at Fit.
- `desktop-compare-fit.png`, `ipad-compare-fit.png`: native ER beside the same source in a legacy diagram shape.
- `desktop-diagram-fit.png`, `ipad-diagram-fit.png`: the legacy diagram on its own after it has finished rendering.
- `entity-drag.webm`, `desktop-drag-after.png`: ORDER's native relationships and CUSTOMER's self-loop follow their entity drags.

A physical iPad Safari/Pencil check remains a human device gate. The local iPad screenshots use Chrome's tablet-sized touch viewport.
