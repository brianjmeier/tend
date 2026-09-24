# BD-53 part A: the diagram on the canvas

Branch `claude/board-mermaid-canvas`, stacked on part B (`claude/board-mermaid-diagrams`), which stands on `claude/board-edge-labels-and-ports` (`46d85db6`).

Every shot is the Mermaid type harness (`tooling/visual/mermaid-types.html`, built by `tooling/visual/mermaid-harness.vite.ts`) in headless Chromium, drawn by the real Mermaid 12.0.0 through the board's one door, `packages/renderer/src/boards/mermaid-render.ts`. The script that took them is scratch (`.cache/evidence.ts`, not committed): it serves the built harness and the type table's fixtures, and takes each page once the diagram's state is no longer `drawing`.

## Every type, four shots

`NN-<id>-desktop-light.png`, `NN-<id>-desktop-dark.png` at 1440×1000 in a 640×400 box; `NN-<id>-phone-light.png`, `NN-<id>-phone-dark.png` at 390×844 with `companion="phone"` in a 340×300 box. `shots.log` is the state each page settled in: every row `drawn`, both sizes, both appearances — except `18-zenuml`, whose four shots are the refusal face.

## The faces and the editors

| File | What it shows |
| --- | --- |
| `face-broken-desktop-light.png`, `face-broken-desktop-dark.png` | A sequence diagram with a line missing its colon: the box keeps its size in a brick frame, "Mermaid could not draw this", then `line 3: Expecting 'TXT', got 'NEWLINE'` clipped to the box (whole in the `<title>`). |
| `face-zenuml-desktop-light.png`, `face-zenuml-desktop-dark.png` | ZenUML refused before Mermaid runs: "ZenUML is not supported on the board". |
| `editor-desktop-panel-light.png`, `editor-desktop-panel-dark.png` | The source editor beside the shape, opened by a double-click, with a draft typed: the shape redraws once the draft rests 300 ms, and the panel's line under the textarea says where a broken draft is broken. |
| `editor-phone-sheet-light.png`, `editor-phone-sheet-dark.png` | The phone: a sheet at the foot with Apply and Cancel, the camera panned so the shape sits in the upper half, the tool strip giving the sheet its foot. |
| `ipad-tap-move-double-tap-edit-commit.webm` | An iPad-profile recording (1180×820, touch): a tap picks the diagram, a drag moves it (the drawing rides the transform, never redrawn), a double-tap opens the source, a note is typed and Ctrl+Enter commits the one `set`. |

The agent's image of three placeholders is part B's `../agent-image-placeholders.png`: the image never depends on what a screen drew.

## The gate

`bun run test:gate` runs `tooling/visual/mermaid-types.gate.ts`: 83 tests. Each of the 37 registered types draws in light and dark with no page error, inside a clipping viewport within its box, with every style rule scoped to `#tend-mmd-<shape>` and nothing that runs, links out or fetches; ZenUML is refused with no script asked for; `getRegisteredDiagramsMetadata()` minus `error` and `---` equals the table's ids; three hostile sources (a `javascript:` click and a loose-security directive, a label that closes its tag and opens a script, a style that reaches outside) leave nothing on the sheet; a page with no diagram never fetches a Mermaid chunk and a page with one fetches it once; the entry chunk holds none of Mermaid and preloads none of it; the phone draws and opens its sheet; the daemon's bundle holds none of Mermaid.

## Sizes

The desktop and phone builds cut Mermaid (and its parser) into a chunk of its own behind the lazy import, with Vite's preload helper in a chunk of its own so the entry never imports Mermaid's chunk to reach it (`tooling/build/vite-chunks.ts`):

| Build | Entry | Mermaid chunk |
| --- | --- | --- |
| desktop | `index-*.js` 902 kB (268 kB gzip), no Mermaid | `mermaid-*.js` 4,877 kB (1,379 kB gzip) |
| phone | `index-*.js` 1,551 kB (489 kB gzip), no Mermaid | `mermaid-*.js` 4,879 kB (1,379 kB gzip) |

`bun run build:sidecar`, this branch against the base `46d85db6` (same machine, same Bun 1.4.2):

| Artifact | Base | This branch | Change |
| --- | --- | --- | --- |
| `tend-daemon-x86_64-unknown-linux-gnu` | 87,209,440 B | 88,651,232 B | +1,441,792 B, +1.65 % |
| `tend-daemon-linux-x64.mjs` (bound 8 MiB = 8,388,608 B) | 5,881,611 B | 7,323,419 B | +1,441,808 B, +24.5 %; 1,065,189 B of headroom left |
| `tend-x86_64-unknown-linux-gnu` (the CLI) | 81,409,504 B | 81,409,504 B | unchanged |
| `tend-bun-linux-x64.gz` (the runtime) | 36,426,247 B | 36,426,247 B | unchanged |

The whole growth is the phone app embedded in the daemon: its `dist/` goes from 3.21 MB to 8.38 MB, brotli-compressed and base64-encoded into the bundle (about 1.4 MB). The plan's line was 1 %; the native daemon lands at 1.65 %, and the Linux daemon bundle keeps 1.0 MB under its 8 MiB bound. Nothing else in the daemon changed: `mermaid-types.gate.ts` proves the daemon's own bundle holds none of Mermaid.
