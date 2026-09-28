# BD-60: native flowchart proof

PR [#432](https://github.com/brianjmeier/tend/pull/432) merged the code at `030a5ee0`. This evidence uses the synthetic source and exact native operations in [converter-plan.json](converter-plan.json): three separately addressable nodes, two bound arrows, and no opaque Mermaid shape.

| Browser profile | Pointer and visual record | Result |
| --- | --- | --- |
| Desktop, 1440×1000 | [mouse video](desk.webm), [facts](desk.facts.json), [selected](desk--02-node-selected.png), [moved](desk--03-node-moved-edge-followed.png), [edited](desk--05-node-text-edited.png) | Passed: node B selected alone, moved 80 screen px, and changed `Ready?` to `Approved?`; its incoming arrow endpoint followed. |
| iPad landscape width, 1366×1024 | [touch video](ipad-land.webm), [facts](ipad-land.facts.json), [selected](ipad-land--02-node-selected.png), [moved](ipad-land--03-node-moved-edge-followed.png), [edited](ipad-land--05-node-text-edited.png) | The same checks passed with touch pointer events and a browser-delivered double-tap. |

[The agent image](agent-board.png) is the same converter output rendered through `boardToImage`; its [SVG](agent-board.svg) comes from `boardToSvg`. It shows the nodes and connectors rather than a source placeholder. The browser run also saved each initial insertion and open text editor as numbered PNGs beside the linked stills.

## Verification

The browser proof ran from the BD-60 worktree with its dependencies already present. To repeat it from the repository root on this Mac, copy the [temporary runner](proof-runner.ts.txt) into the ignored `.cache` directory, then run:

```sh
mkdir -p .cache
cp backlog/board/evidence/BD-60/proof-runner.ts.txt .cache/bd60-proof.ts
PLAYWRIGHT_BROWSERS_PATH=/Users/brianmeier/Library/Caches/ms-playwright \
TEND_CHROMIUM='/Users/brianmeier/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' \
bun .cache/bd60-proof.ts
```

Both `*.facts.json` files report `ok: true` and no failures. The desktop drag delivered 23 mouse pointer events; the iPad-width drag delivered 22 touch events. Each edit opening delivered one browser double-click. The PNG was generated from `converter-plan.json` with the daemon's `boardToImage` function at 946×184.

The iPad-width run is **Chromium touch emulation**, not a physical iPad or Safari. The visual harness applies the real converter's output to an in-memory board; the action and generic daemon writer are covered by the merged tests, not by these videos. The agent image was produced by the same `boardToImage` function used for image reads, from the initial native output rather than a live daemon read.
