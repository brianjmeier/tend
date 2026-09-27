# BD-56 native state diagram proof

`fixture.mmd` has six ordinary states, a choice, a fork, a join and a loop back. `bun backlog/board/evidence/BD-56/generate.ts` converts it to native Board shapes, applies the ordinary patch, scores the stored board and writes the agent images. `score.json` records 11 nodes, 12 arrows and zero `through`, crossings, stray labels and label overlaps.

`bun backlog/board/evidence/BD-56/capture.ts` builds the isolated BoardCanvas harness, opens it in Chrome, presses Fit on both boards and captures desktop and 1024 × 1366 touch tablet viewports. The harness does not install Tend or change the daily driver.

The comparison uses one exact source in both panels: [fixture.mmd](fixture.mmd). The left BoardCanvas reads the generated native [board.json](board.json). The right BoardCanvas decodes and reads [legacy-restored-board.json](legacy-restored-board.json), a **static, constructed legacy BoardRecord fixture** containing one Mermaid shape with that identical source. It is an example of loading an existing saved record, not historical user data. No current `board.patch` call creates that shape; [the fixture test](../../../../packages/kit/src/board-authoring/mermaid-state-legacy-evidence.test.ts) proves the decoder accepts it and the current writer refuses a new Mermaid-shape add. Both panels are captured after Fit.

Historical BD-53 provenance remains separate: its committed [state source](../../../../packages/boards/src/board-mermaid-fixtures/06-stateDiagram.mmd) (SHA-256 `fc35188de9f919aa10f7bb302574c3bcdc2fc74a54434a5bc4ee33c57cff8d64`) and [BoardCanvas screenshot](../BD-53/canvas/06-stateDiagram-desktop-light.png) (SHA-256 `9b277e3d447b68584bc42164c19dff24eda7d1dfc79f2ddf7d759bda16926c07`). Its front-matter title is diagram-only. It is not the source of the exact-source comparison above.

| Agent and score | Desktop after Fit | iPad-size after Fit |
| --- | --- | --- |
| [Native agent image](agent-native.png) | [Native](desktop-native-fit.png) | [Native](ipad-native-fit.png) |
| [Score](score.json), [static restored legacy board](legacy-restored-board.json) | [Exact-source comparison](desktop-comparison-fit.png) | [Exact-source comparison](ipad-comparison-fit.png) |

The iPad-size captures use Chrome touch emulation. A physical iPad Safari check remains a device gate.
