# BD-57 mindmap evidence

`fixture.mmd` has one root, four branches and twelve leaves. `bun backlog/board/evidence/BD-57/generate.ts` converts it with the mindmap helper, applies the ordinary Board patch, scores the stored geometry and produces the agent image. `score.json` reports `through: 0` for sixteen bound lines. The scorecard's `nodes: 5` counts only the five bounded root/branch shapes; the twelve bare-text leaves are native `text` shapes, and the generator separately asserts all seventeen nodes.

The legacy comparison is the exact `patchflow` Mermaid shape stored in [the BD-53 agent-image Board snapshot](../BD-53/agent-image-board.json): its original id, geometry and sequence source are loaded directly from that record. The screenshot combines that stored sequence block with the new native mindmap; the BD-53 snapshot did not contain a stored mindmap block. No legacy Mermaid shape is synthesized for this proof.

`bun backlog/board/evidence/BD-57/capture.ts` builds an isolated BoardCanvas harness and uses headless Chrome to press Fit and capture native, stored legacy Mermaid, and side-by-side views at desktop (1440 × 1000) and iPad portrait (1024 × 1366) viewport sizes. The iPad context has touch enabled. The harness loads built assets through Playwright's route handler, without launching or changing an installed Tend daemon.

- `agent-native.png` and `agent-comparison.png`: the Board image returned for an agent. The comparison loads the persisted BD-53 `patchflow` shape; the agent image shows its Mermaid placeholder while Chrome renders that same stored shape on the canvas.
- `desktop-native-fit.png`, `ipad-native-fit.png`: native shapes after Fit.
- `desktop-compare-fit.png`, `ipad-compare-fit.png`: native shapes beside the same source as a legacy diagram after Fit.
- `desktop-diagram-fit.png`, `ipad-diagram-fit.png`: the legacy diagram alone after rendering and Fit.

These browser captures are iPad-sized Chrome evidence, not a physical iPad Safari run. Physical iPad proof remains open.
