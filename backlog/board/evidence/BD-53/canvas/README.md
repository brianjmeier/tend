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

`bun run test:gate` runs `tooling/visual/mermaid-types.gate.ts`: 98 tests, the harness page served under the phone page's Content-Security-Policy (`PHONE_PAGE_CSP`, the header the daemon sends with the page; the desktop window's policy in `tauri.conf.json` is held to it for what a page may load). Each of the 37 registered types draws in light and dark with no page error and no load aimed outside the page, inside a clipping viewport within its box, with every style rule scoped to `#tend-mmd-<shape>` and nothing that runs, links out or fetches; ZenUML is refused with no script asked for; `getRegisteredDiagramsMetadata()` minus `error` and `---` equals the table's ids; seven hostile sources, each in both appearances — a `javascript:` click with a directive for a loose security level, another theme, the hand-drawn look and HTML labels, and a label that is an `<img>`; a label that closes its tag and opens a script; a `themeCSS` directive whose `url(` is CSS-escaped, with HTML labels by a nested key; front matter that sets the theme, the look, HTML labels, the security level and a stylesheet; a flowchart image node whose picture is an outside beacon; a class diagram whose `style`, and one whose `classDef`, paints a class with an outside `url()` — each parses, nothing on the sheet runs or points outside, what Mermaid starts loading from outside as it draws is exactly what the case names (nothing for the first four; the beacon and the two paints for the last three, which reach the live render room before the cleaner runs) and the page's policy refuses every one of them, so nothing leaves the page, and the secured configuration read back from Mermaid equals a benign render's; a page with no diagram never fetches a Mermaid chunk, a page with one fetches it once, and a page whose only diagram is off screen fetches none until a pan brings it in, then once; the harness's entry, and the desktop's and the phone's own builds (each built by its own Vite config into a scratch directory), hold none of Mermaid and preload none of it, with exactly one Mermaid chunk carrying the pinned version; the phone draws and opens its sheet; the daemon's own code bundles none of Mermaid.

## The review round

What the adversarial review found, and what changed for it:

- **A source's `themeCSS` fetched from outside.** `themeCSS` was not in the secured keys, so a `%%{init: {"themeCSS": ".node rect { mask-image: url(https://evil.example/tcp.svg) }"}}%%` reached Mermaid, which writes that stylesheet into the drawing as it draws, in a live `div` in the document — before `cleanMermaidSvg` runs. Reproduced in the harness in headless Chromium: with `themeCSS` unsecured the page requested `https://evil.example/tcp.svg` (and the CSS-escaped `u\72l(` form, and front matter, the same); with it secured, no request leaves the page. `themeCSS` is now in `SECURED_KEYS` (`mermaid-render.ts`), and the gate asserts the network for every fixture and every hostile source, and compares Mermaid's secured configuration after a hostile render with a benign one's (`tooling/visual/src/secured-config.ts`, behind a lazy import so the entry chunk names none of Mermaid's API).
- **The gate's third hostile source did not parse**, so it proved nothing and the test accepted `broken`. Every hostile source now draws, and the test says so.
- **`cleanMermaidSvg` read `url(` literally.** A CSS escape (`u\72l(`) is `url(` to the browser; the cleaner now reads declarations, paints and rules with their escapes resolved (`board-mermaid.ts`), and `image(` and `cross-fade(` are dropped with `image-set(`.
- **`check-deps` covered `mermaid` only**; `@mermaid-js/*` (Mermaid's parser and the rest of its scope) is Mermaid too and is refused everywhere but the door.
- **An evicted drawing stayed on the "drawing" placeholder.** A face now keeps the entry it drew (`useDiagram`), so the cache letting a drawing go — it is bounded at 64 — neither blanks the shape nor asks again; only a new mount of a forgotten source asks. Proved with a cache of one and two diagrams.
- **The editor's textarea never wrapped**, hiding the start of every line past forty characters; it wraps now, the value untouched. The line under it describes the textarea (`aria-describedby`) and is a live region, so a screen reader hears where a draft broke. The Retry pill is in the tab order and Enter or Space presses it.
- **A draft the daemon would refuse was dropped**: an emptied source, or one over 50,000 characters that still fits the 64 KiB wire, closed the editor and lost the draft to a toast. Both are refused in the editor, in words, with the draft kept.
- **Sankey** paints its nodes and links from d3's own scale and reads no theme variable, so the theme's contract and the design-system AA rule do not cover it (`19-sankey-*.png` show Mermaid's hues). `board-diagram-theme.ts` and `design-system.test.ts` say so; Tend does not restyle one diagram type.
- The daemon size criterion is not met and is not changed by this round: see Sizes.
- The try-it with a real agent is done: see `../README.md` and `../try-it/`.

Merge note for the direct-manipulation stack (#303 → … → #321): this round touches `BoardCanvas.tsx` again (imports and `commitEditor` only) and `BoardDiagrams.test.tsx`; the rest is in the BD-53 files.

## The second review round

What the second adversarial review found, and what changed for it:

- **A source could still make the page fetch from outside while Mermaid drew** — the class of round one's `themeCSS` leak, by two other doors. A flowchart image node (`A@{ img: "https://…" }`) is loaded by Mermaid's own `new Image()` and decoded before the drawing has a DOM; a class diagram's `style A fill:url(https://…)` or `classDef … fill:url(https://…)` is written onto the node in the live render room and the browser resolves the paint as it lays out. Both reach the network before `cleanMermaidSvg` sees the drawing, and neither is the renderer's to stop: Mermaid needs a live document to measure text, and the loads are the browser's. The desktop window's CSP (`img-src 'self' data:`) already refused them; the phone and iPad page the daemon serves sent no policy. The phone page now carries `PHONE_PAGE_CSP` (`apps/daemon/src/phone/phone-app.ts`, the header sent by `phone-gateway.ts`): the desktop's policy with the daemon in place of Tauri's IPC — scripts, styles, images and fonts only from the page's own origin (a `data:` image or font, an inline style, a `blob:` module for a context view), connections only back to where the page came from. The gate serves the harness under that policy and holds the desktop's to it directive by directive; the three sources are in the hostile corpus, the gate records what each makes Mermaid attempt (the beacon URL, the two paint URLs) and that the policy refused every attempt — a refused load never leaves the page — and the docstring and this file no longer claim more than that. Probed first in Chromium 1194 in a scratch page: without a policy all three loads went to the network; under the policy all three were refused before it (Playwright reports them as failed with `csp`). The phone's own build, served from scratch under the policy and opened in Chromium at a phone's size, printed no refusal, no page error and no failed load, and the gate draws all 37 types under it.
- **The render token and the mount id shared one namespace.** A shape named `src-<first 8 hex of another source's digest>` mounted as `tend-mmd-src-…`, the very id that other source was drawn under, and Mermaid — which finds its drawing with a document-wide `[id="…"]` selector — drew that source into the shape's `<g>` on the sheet, past the cleaner. The token is now `tend-mmd_src_<digest8>`, a mount id `tend-mmd-<shape>`: the two part at their ninth character whatever the shape is called, so no shape id reaches a token (`diagram-cache.ts`, with a unit test over every spelling a shape id could take, and a canvas test that while a source draws nothing on the sheet answers to its token).
- **Mermaid loaded and drew for a diagram outside the camera.** Every painted shape drew from the same surface, whatever the camera showed. The canvas now hands a diagram whose box does not touch the camera's view (`on-screen.ts`: the sheet's `viewBox` against the shape's box) a surface with `onScreen: false`, and `useDiagram` asks the cache for nothing on such a surface — it shows what it holds, and asks the moment the shape comes in, mid-pan included. So a board whose only diagram lies off screen never loads Mermaid, as Brian's ruling says; proved with an injected renderer on the canvas (`BoardDiagrams.test.tsx`) and with the real Mermaid in the gate (`far=1`: no chunk until a middle-button pan brings the diagram in, then one).
- **`BoardTouch.test.tsx`'s first double-tap test rendered the canvas without `diagrams`**, so the unit suite loaded the real Mermaid into happy-dom and the render ran on past the test. It takes the recording renderer like its sibling.

Merge note for the direct-manipulation stack: this round touches `BoardCanvas.tsx` in three places — the `on-screen` import, `diagramSurface`/`offScreenSurface`/`surfaceFor` beside `diagramSurface`, and the two `<Shape … diagram={surfaceFor(shape)} />` sites in the paint loop — plus one line in `DiagramSourceEditor`; `BoardDiagrams.test.tsx` and `BoardTouch.test.tsx` too. The rest is in the BD-53 files and the phone's `phone-app.ts`, `phone-gateway.ts` and their tests.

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

The whole growth is the phone app embedded in the daemon: its `dist/` goes from 3.21 MB to 8.38 MB, brotli-compressed and base64-encoded into the bundle (about 1.4 MB). Nothing else in the daemon changed: `mermaid-types.gate.ts` proves the daemon's own code holds none of Mermaid, and `check-deps` refuses an import of `mermaid` or `@mermaid-js/*` anywhere but the renderer's door.

**The ticket's Lazy-loading criterion — "the daemon bundle's size is unchanged, within 1 %" — is not met, and this branch does not change it.** The ticket's own outcome has the daemon serve the phone's Mermaid chunks ("the daemon serves them like the rest of the page"), and the phone page the daemon serves is the `dist/` embedded in its bundle, so the criterion and the outcome cannot both hold while a phone draws diagrams from the daemon. The bound that stands in code, 8 MiB on the Linux daemon bundle, holds with 1,065,189 B to spare, and no limit was loosened. Meeting the 1 % line is a ruling, not a build change: either the criterion is amended to the 8 MiB bound plus "the daemon's own code holds none of Mermaid" (which the gate proves), or the phone fetches Mermaid from somewhere other than the daemon, a design the ticket does not have. **Open for Brian.**

2026-09-25 follow-up: Brian accepted the measured size exception and retained
the embedded phone assets. The final combined board replay measures 1.652%
growth (87,537,120 → 88,983,008 B); see
[current-board-replay](../current-board-replay/README.md). The figures above
remain the historical measurement for this earlier branch.
