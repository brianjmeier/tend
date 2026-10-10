# BA-12 build report

2026-10-10. **Partial build; the remaining slices need a file-scope ruling.**

## Commits, by slice

| Slice | Commit | Result |
| --- | --- | --- |
| 1 — Doc look | `359620ab261099007704e15c8a772b256c225c09` | Complete. Centred column, heading scale, metadata, wrapping code, full-width tables, rewritten tend-pages, shorter tend skill, and doc fixtures. |
| 2 — Anchored shapes | None | Stopped at the scope conflict in the ticket's Build notes. Decoder, bridge-pick and placement experiments were set aside; no anchored-shape implementation or cap change is committed. |
| 3 — Diagram regions | `6cf9cead8b75ed8bcb23656429814c5651e04de9` | The independent Mermaid palette part is complete. Regions, horizontal scrolling and the phone floor await slice 2. |
| 4 — Label edits and marks | None | Deferred behind the stopped anchor and SDK work. |
| 5 — board.look | None | Deferred; the SDK handle and read wiring need the scope ruling. The rendering route proposed below is not implemented. |

Each implementation commit uses Conventional Commits and ends with the
requested Co-Authored-By trailer. The report and ticket notes have a separate
documentation commit.

## Changed paths

- `packages/renderer/src/boards/HtmlShape.tsx`: lower-specificity body reset so the column can centre and authored CSS wins.
- `packages/renderer/src/boards/page-kit.ts` and its test: doc typography, column, metadata and table defaults.
- `packages/tend/src/agent-guidance.ts` and its test: doc composition and concrete region coordinates; the always-loaded skill is 3,419 characters, with detail in the 6,074-character tend-pages skill.
- `packages/tend/src/catalogue.ts`: document the column and tend-meta.
- `packages/kit/src/board-diagram-theme.ts` and its test: six resolved strokes and paper-composited washes.
- `packages/renderer/src/boards/mermaid-render.ts` and its test: palette class injection, authored-class preservation and original source error lines.
- `tooling/visual/src/visual-fixtures.ts`: light/dark docs at 360, 744 and 1,040 units, and an accent Mermaid node in the existing page-kit fixture.
- `backlog/board-artifacts/issues/12-docs-drawn-on.md`: the conflict and proposed scope resolution.

## Decisions beyond the spec

1. The column is 680 content pixels with 32 px side padding and 32/40 px top/bottom padding. A 744-unit page holds the full column; wider pages centre it. Body type is 16 px at 1.65 line height; headings are 32/24/18 px, and metadata is 13 px. All kit rules retain low specificity.
2. The shell's `body { margin: 0 }` reset also had to become low-specificity. A headed WebKit assertion first observed a 1,040-unit page's body at x=0, then passed with x=148 after the fix.
3. Mermaid class definitions are appended. When definitions are added, render first parses the original source so a malformed source keeps its original error line. Author-defined palette classes, including comma-separated names with spaces, are preserved.
4. Palette text uses the existing diagram ink voice; the named colour supplies the stroke and its `BOARD_WASH_OPACITY` wash supplies the fill.
5. Quadrant diagrams require `color` and `stroke-color` for their point fill and stroke, plus a visible 1 px stroke. Their parser rejects ordinary `fill` and `stroke`. This adapter preserves the requested visual result using the grammar's native properties. See [Mermaid quadrant styles](https://mermaid.js.org/syntax/quadrantChart.html).
6. Tests exercise all supported classDef headers found in the installed Mermaid grammars: flowchart, graph, flowchart-elk, agentflow-beta, classDiagram and its v2 alias, both state headers, ER, both block headers, requirements, quadrants and use cases. Unsupported grammars receive no classDef lines.
7. Mermaid's internal text allowance includes Tend's generated class definitions. The authored source still stops at 50,000 characters. A native browser check first caught the full-size source being replaced by Mermaid's limit diagram; the corrected budget preserves its six coloured nodes.

## Scope conflict and open questions

AGENTS.md says **“Own only the paths named in the task prompt.”** The required
anchor union changes assignability for existing factories that return a union
of shape kinds. The type gate names supporting factories and tests outside the
prompt's file list. `packages/tend/src/handle.ts` also owns BoardPatchAnswer and
the Tend.board interface, which must carry the anchor answer and board.look.
The exact paths and proposed narrowing of the factories are in
[the ticket's Build notes](../issues/12-docs-drawn-on.md#build-notes).

The scope clarification was requested and remains unanswered. No supporting
production file outside the supplied list was edited. The slice 2 experiment
is retained locally in `.cache/ba12/slice-2-in-progress.patch` and
`.cache/ba12/BoardCanvas.anchors.test.tsx`; it is not a completed implementation.

The slice 1 skill describes the diagram API required by the binding slice
order. That API becomes usable only after the deferred anchor and region work.
The committed cap remains 500. **The 2,000-shape WebKit frame proof was not
run, and no frame-time number or increased cap is claimed.** Headed WebKit
itself was available and used for the doc and palette checks.

## Proposed honest rendering route for board.look

The daemon's current `board-image.ts` rasterizes `boardToSvg` through resvg.
For an HTML shape, that SVG contains an “HTML: … (view on board)” placeholder;
it does not render the page's CSS, document or diagrams.

The proposed route is an injected page-rendering port backed by one persistent,
daemon-owned browser, rendering the actual shared board/page renderer in light
theme. Each request uses an isolated page/context and the committed board
snapshot; the daemon scope owns cancellation and shutdown. The browser takes
the PNG and measures drawn labels and the column from the rendered document.
The existing placeholder image path cannot honestly satisfy decision 10.
This route also needs renderer-asset and SDK/procedure wiring within the
expanded scope; it has not been built or treated as a passing look tool.

## Exact gate results

The doc changes had clean gates before their commit. After the palette budget
correction, all required gates were run again before amending its commit.
The table records the final successful runs on the committed application code.
Package UI runs explicitly loaded the repository's existing DOM preload:
plain `bun test` from a package directory did not load the root bunfig preload
in this environment. Socket-bearing tests ran with sandbox escalation using
their own temporary state and listeners.

| Gate | Successful command / location | Exit | Result |
| --- | --- | --- | --- |
| Types | `bun run check-types`, root | 0 | Core, renderer and examples all pass. |
| Dependencies | `bun run check-deps`, root | 0 | 1,192 source modules; runtime ownership passes across 229 daemon modules. |
| Renderer | `bun test --preload ../../packages/renderer/test-support/test-dom.ts`, packages/renderer | 0 | 2,268 pass, 0 fail; 146 files; 29.66 s. |
| Kit | same preload command, packages/kit | 0 | 779 pass, 0 fail; 62 files; 5.12 s. |
| Boards | `bun test`, packages/boards | 0 | 396 pass, 18 todo, 0 fail; 11 files; 389 ms. |
| Protocol | `bun test`, packages/protocol | 0 | 296 pass, 0 fail; 32 files; 299 ms. |
| Tend | `bun test`, packages/tend | 0 | 497 pass, 0 fail; 19 files; 2.31 s. |
| Daemon | `bun test --timeout 30000`, apps/daemon | 0 | 4,377 pass, 157 skip, 0 fail; 222 files; 498.47 s. |
| Acceptance | `bun test tests/acceptance`, root | 0 | 103 pass, 15 skip, 0 fail; 31 files; 148.37 s. |

Additional checks: desktop and mobile production builds both exit 0 (1.24 s
and 1.07 s), with the existing large-chunk warning. The CLI's preserved
codemode-guidance examples pass all 19 MCP tests. The final palette module
checks pass 17 tests with 514 assertions.

### Failed attempts and reruns

- Initial literal package runs: renderer 2,262 pass / 3 fail (the permitted spent-ladder timeout and two sandbox-denied mobile streaming sockets); kit 774 pass / 4 fail from missing initial DOM setup; Tend 495 pass / 2 fail from denied tmux sockets. Initial acceptance: 51 pass / 15 skip / 45 fail from denied local listeners. These were rerun with the existing DOM preload and/or socket access; all have clean runs above.
- A `bun test --config ../../bunfig.toml` attempt selected an unmatched file filter and exited 1 with no tests. It was replaced with the supported DOM preload and was not counted as verification.
- Initial daemon runs were terminated after sandbox/timeout failures and have no complete summary. An unchanged 2,000-call journal test exceeded the default five-second timeout; the complete serial rerun used the explicit 30-second per-test bound.
- One complete daemon attempt had 4,373 pass / 157 skip / 4 fail because its declaration installer read the in-progress anchor experiment. That experiment was restored out of the working tree. The complete installer recheck passed all 9 tests.
- A parallel daemon attempt had 4,374 pass / 157 skip / 3 fail in native restart and durable systemd-unit tests. Parallel mode was abandoned; the successful full gate is serial.
- A later serial daemon attempt had 4,376 pass / 157 skip / 1 fail: “a live sealed pipe retires its native listener and drains siblings.” Its entire gateway-arm module recheck passed 24 tests, and the final complete daemon run passed with zero failures.
- After the budget correction, the renderer appearance-flip case missed its observer delivery in one complete run (2,267 pass / 1 fail). Its whole BoardDiagrams module passed 20 tests, and the final complete renderer gate passed 2,268 with zero failures.
- The renderer's permitted “a spent ladder stands failed with its reason; Retry walks it again under the same id” timeout occurred in intermediate runs. The final renderer run has zero failures.
- The tooling rules-engine SWI tests are outside these requested gate commands and were not run; no SWI result is claimed.

Raw logs and verification scripts remain locally under `.cache/ba12/`.

## Visual evidence and remaining human checks

Headed WebKit, using the isolated visual fixtures and their existing client
port, verified:

- A 744-unit page has a 680 px table/column; a 360-unit page has a 296 px column.
- A 1,040-unit page centres its 744 px body at x=148 in both themes.
- All six Mermaid node strokes and 12 percent washes are drawn in both themes. Accent is `rgb(91, 99, 201)` over `rgb(235, 236, 249)` in light and `rgb(163, 169, 242)` over `rgb(48, 48, 59)` in dark.
- A valid 50,000-character source with normal labels and internal whitespace padding renders its six coloured nodes. The unit check also verifies the internal allowance and rejects a 50,001-character authored source.

An extreme single-label stress check timed out waiting for a visible SVG after
30 seconds. Its layout was not isolated further; the successful source-budget
proof uses ordinary labels and internal whitespace padding.

The observed screenshots are `.cache/ba12/docs.png`, `docs-dark.png`,
`palette-docs.png` and `palette-docs-dark.png`. Browser processes were closed;
the fixture server is stopped. These checks prove renderer appearance through
the fixture port, not native-shell or daemon persistence behaviour.

Remaining work needs the scope ruling, then the full anchor/revision/mark/edit
acceptance story, the 2,000-shape frame probe, region scrolling and phone-floor
proofs, and the implemented board.look PNG/overlap read. Real trackpad momentum,
shift-wheel handoff, phone/Pencil input and the native preview still need human
checks after those features exist.
