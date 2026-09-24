# BD-53: every Mermaid diagram type on the board, as one diagram shape

Branch `claude/board-mermaid-diagrams`, stacked on `claude/board-edge-labels-and-ports` (`46d85db6`). Shot at `59e97c31`, with Mermaid 12.0.0, in headless Chromium 1194. The earlier rounds' record (the review rounds, the sizes, and the try-it with a real agent) is in [`../BD-53/`](../BD-53/README.md).

| Folder | What it holds | How it was made |
| --- | --- | --- |
| [`montage-light.png`](montage-light.png), [`montage-dark.png`](montage-dark.png) | Every row of the type table in one sheet per theme: each type's desktop shot cut to its box, labelled with its fixture and header keyword | The `types/` shots, laid out in a grid |
| [`types/`](types/) | One shot per type, per size, per theme: 38 rows × desktop and phone × light and dark = 152 shots. [`types/shots.txt`](types/shots.txt) is the state each page settled in | The Mermaid type harness (`tooling/visual/mermaid-types.html`, built by `tooling/visual/mermaid-harness.vite.ts`). The real `BoardCanvas` draws through the board's one door to Mermaid, `packages/renderer/src/boards/mermaid-render.ts` |
| [`faces/`](faces/) | The error face and the ZenUML refusal, desktop and phone, light and dark | The same harness |
| [`agent-image/`](agent-image/) | The agent's image of a board built only through `boardMermaid`: three labelled placeholders and one native flowchart | The kit's `boardMermaid` against the real decoder, router and text layout, then the daemon's `boardToImage` |
| [`agent-inserts/`](agent-inserts/) | An agent inserts a flowchart, which comes out as native shapes, then an erDiagram, which comes out as one diagram shape, while the person's board is open (video) | The real app: an isolated daemon from this branch and the desktop renderer in a browser tab |
| [`editor/`](editor/) | The person opens the erDiagram's source, edits it, watches it redraw, and commits (video) | The same live app, the same board |

## Every type

Sizes: desktop is 1440×1000 with a 640×400 box. Phone is 390×844 with `companion="phone"` and a 340×300 box. Every row settled `drawn` at both sizes in both themes, except row 18. ZenUML is refused before Mermaid runs, as Brian ruled.

| Row | Header keyword | Mermaid id | Shots | State |
| --- | --- | --- | --- | --- |
| 01 | `flowchart` | `flowchart-v2` | [desktop light](types/01-flowchart-v2-desktop-light.png) · [dark](types/01-flowchart-v2-desktop-dark.png) · [phone light](types/01-flowchart-v2-phone-light.png) · [dark](types/01-flowchart-v2-phone-dark.png) | drawn |
| 02 | `flowchart-elk` | `flowchart-elk` | [desktop light](types/02-flowchart-elk-desktop-light.png) · [dark](types/02-flowchart-elk-desktop-dark.png) · [phone light](types/02-flowchart-elk-phone-light.png) · [dark](types/02-flowchart-elk-phone-dark.png) | drawn |
| 03 | `swimlane-beta` | `swimlane` | [desktop light](types/03-swimlane-desktop-light.png) · [dark](types/03-swimlane-desktop-dark.png) · [phone light](types/03-swimlane-phone-light.png) · [dark](types/03-swimlane-phone-dark.png) | drawn |
| 04 | `sequenceDiagram` | `sequence` | [desktop light](types/04-sequence-desktop-light.png) · [dark](types/04-sequence-desktop-dark.png) · [phone light](types/04-sequence-phone-light.png) · [dark](types/04-sequence-phone-dark.png) | drawn |
| 05 | `classDiagram` | `classDiagram` | [desktop light](types/05-classDiagram-desktop-light.png) · [dark](types/05-classDiagram-desktop-dark.png) · [phone light](types/05-classDiagram-phone-light.png) · [dark](types/05-classDiagram-phone-dark.png) | drawn |
| 06 | `stateDiagram-v2` | `stateDiagram` | [desktop light](types/06-stateDiagram-desktop-light.png) · [dark](types/06-stateDiagram-desktop-dark.png) · [phone light](types/06-stateDiagram-phone-light.png) · [dark](types/06-stateDiagram-phone-dark.png) | drawn |
| 07 | `erDiagram` | `er` | [desktop light](types/07-er-desktop-light.png) · [dark](types/07-er-desktop-dark.png) · [phone light](types/07-er-phone-light.png) · [dark](types/07-er-phone-dark.png) | drawn |
| 08 | `journey` | `journey` | [desktop light](types/08-journey-desktop-light.png) · [dark](types/08-journey-desktop-dark.png) · [phone light](types/08-journey-phone-light.png) · [dark](types/08-journey-phone-dark.png) | drawn |
| 09 | `gantt` | `gantt` | [desktop light](types/09-gantt-desktop-light.png) · [dark](types/09-gantt-desktop-dark.png) · [phone light](types/09-gantt-phone-light.png) · [dark](types/09-gantt-phone-dark.png) | drawn |
| 10 | `pie` | `pie` | [desktop light](types/10-pie-desktop-light.png) · [dark](types/10-pie-desktop-dark.png) · [phone light](types/10-pie-phone-light.png) · [dark](types/10-pie-phone-dark.png) | drawn |
| 11 | `quadrantChart` | `quadrantChart` | [desktop light](types/11-quadrantChart-desktop-light.png) · [dark](types/11-quadrantChart-desktop-dark.png) · [phone light](types/11-quadrantChart-phone-light.png) · [dark](types/11-quadrantChart-phone-dark.png) | drawn |
| 12 | `requirementDiagram` | `requirement` | [desktop light](types/12-requirement-desktop-light.png) · [dark](types/12-requirement-desktop-dark.png) · [phone light](types/12-requirement-phone-light.png) · [dark](types/12-requirement-phone-dark.png) | drawn |
| 13 | `usecase-beta` | `usecase` | [desktop light](types/13-usecase-desktop-light.png) · [dark](types/13-usecase-desktop-dark.png) · [phone light](types/13-usecase-phone-light.png) · [dark](types/13-usecase-phone-dark.png) | drawn |
| 14 | `gitGraph` | `gitGraph` | [desktop light](types/14-gitGraph-desktop-light.png) · [dark](types/14-gitGraph-desktop-dark.png) · [phone light](types/14-gitGraph-phone-light.png) · [dark](types/14-gitGraph-phone-dark.png) | drawn |
| 15 | `C4Context` | `c4` | [desktop light](types/15-c4-desktop-light.png) · [dark](types/15-c4-desktop-dark.png) · [phone light](types/15-c4-phone-light.png) · [dark](types/15-c4-phone-dark.png) | drawn |
| 16 | `mindmap` | `mindmap` | [desktop light](types/16-mindmap-desktop-light.png) · [dark](types/16-mindmap-desktop-dark.png) · [phone light](types/16-mindmap-phone-light.png) · [dark](types/16-mindmap-phone-dark.png) | drawn |
| 17 | `timeline` | `timeline` | [desktop light](types/17-timeline-desktop-light.png) · [dark](types/17-timeline-desktop-dark.png) · [phone light](types/17-timeline-phone-light.png) · [dark](types/17-timeline-phone-dark.png) | drawn |
| 18 | `zenuml` | `zenuml` | [desktop light](types/18-zenuml-desktop-light.png) · [dark](types/18-zenuml-desktop-dark.png) · [phone light](types/18-zenuml-phone-light.png) · [dark](types/18-zenuml-phone-dark.png) | refused: "ZenUML is not supported on the board" |
| 19 | `sankey` | `sankey` | [desktop light](types/19-sankey-desktop-light.png) · [dark](types/19-sankey-desktop-dark.png) · [phone light](types/19-sankey-phone-light.png) · [dark](types/19-sankey-phone-dark.png) | drawn |
| 20 | `xychart` | `xychart` | [desktop light](types/20-xychart-desktop-light.png) · [dark](types/20-xychart-desktop-dark.png) · [phone light](types/20-xychart-phone-light.png) · [dark](types/20-xychart-phone-dark.png) | drawn |
| 21 | `block` | `block` | [desktop light](types/21-block-desktop-light.png) · [dark](types/21-block-desktop-dark.png) · [phone light](types/21-block-phone-light.png) · [dark](types/21-block-phone-dark.png) | drawn |
| 22 | `packet` | `packet` | [desktop light](types/22-packet-desktop-light.png) · [dark](types/22-packet-desktop-dark.png) · [phone light](types/22-packet-phone-light.png) · [dark](types/22-packet-phone-dark.png) | drawn |
| 23 | `kanban` | `kanban` | [desktop light](types/23-kanban-desktop-light.png) · [dark](types/23-kanban-desktop-dark.png) · [phone light](types/23-kanban-phone-light.png) · [dark](types/23-kanban-phone-dark.png) | drawn |
| 24 | `architecture-beta` | `architecture` | [desktop light](types/24-architecture-desktop-light.png) · [dark](types/24-architecture-desktop-dark.png) · [phone light](types/24-architecture-phone-light.png) · [dark](types/24-architecture-phone-dark.png) | drawn |
| 25 | `radar-beta` | `radar` | [desktop light](types/25-radar-desktop-light.png) · [dark](types/25-radar-desktop-dark.png) · [phone light](types/25-radar-phone-light.png) · [dark](types/25-radar-phone-dark.png) | drawn |
| 26 | `eventmodeling` | `eventmodeling` | [desktop light](types/26-eventmodeling-desktop-light.png) · [dark](types/26-eventmodeling-desktop-dark.png) · [phone light](types/26-eventmodeling-phone-light.png) · [dark](types/26-eventmodeling-phone-dark.png) | drawn |
| 27 | `treemap-beta` | `treemap` | [desktop light](types/27-treemap-desktop-light.png) · [dark](types/27-treemap-desktop-dark.png) · [phone light](types/27-treemap-phone-light.png) · [dark](types/27-treemap-phone-dark.png) | drawn |
| 28 | `venn-beta` | `venn` | [desktop light](types/28-venn-desktop-light.png) · [dark](types/28-venn-desktop-dark.png) · [phone light](types/28-venn-phone-light.png) · [dark](types/28-venn-phone-dark.png) | drawn |
| 29 | `ishikawa-beta` | `ishikawa` | [desktop light](types/29-ishikawa-desktop-light.png) · [dark](types/29-ishikawa-desktop-dark.png) · [phone light](types/29-ishikawa-phone-light.png) · [dark](types/29-ishikawa-phone-dark.png) | drawn |
| 30 | `wardley-beta` | `wardley` | [desktop light](types/30-wardley-desktop-light.png) · [dark](types/30-wardley-desktop-dark.png) · [phone light](types/30-wardley-phone-light.png) · [dark](types/30-wardley-phone-dark.png) | drawn |
| 31 | `cynefin-beta` | `cynefin` | [desktop light](types/31-cynefin-desktop-light.png) · [dark](types/31-cynefin-desktop-dark.png) · [phone light](types/31-cynefin-phone-light.png) · [dark](types/31-cynefin-phone-dark.png) | drawn |
| 32 | `treeView-beta` | `treeView` | [desktop light](types/32-treeView-desktop-light.png) · [dark](types/32-treeView-desktop-dark.png) · [phone light](types/32-treeView-phone-light.png) · [dark](types/32-treeView-phone-dark.png) | drawn |
| 33 | `agentflow-beta` | `agentflow` | [desktop light](types/33-agentflow-desktop-light.png) · [dark](types/33-agentflow-desktop-dark.png) · [phone light](types/33-agentflow-phone-light.png) · [dark](types/33-agentflow-phone-dark.png) | drawn |
| 34 | `railroad-ebnf-beta` | `railroadEbnf` | [desktop light](types/34-railroadEbnf-desktop-light.png) · [dark](types/34-railroadEbnf-desktop-dark.png) · [phone light](types/34-railroadEbnf-phone-light.png) · [dark](types/34-railroadEbnf-phone-dark.png) | drawn |
| 35 | `railroad-abnf-beta` | `railroadAbnf` | [desktop light](types/35-railroadAbnf-desktop-light.png) · [dark](types/35-railroadAbnf-desktop-dark.png) · [phone light](types/35-railroadAbnf-phone-light.png) · [dark](types/35-railroadAbnf-phone-dark.png) | drawn |
| 36 | `railroad-peg-beta` | `railroadPeg` | [desktop light](types/36-railroadPeg-desktop-light.png) · [dark](types/36-railroadPeg-desktop-dark.png) · [phone light](types/36-railroadPeg-phone-light.png) · [dark](types/36-railroadPeg-phone-dark.png) | drawn |
| 37 | `railroad-beta` | `railroad` | [desktop light](types/37-railroad-desktop-light.png) · [dark](types/37-railroad-desktop-dark.png) · [phone light](types/37-railroad-phone-light.png) · [dark](types/37-railroad-phone-dark.png) | drawn |
| 38 | `info` | `info` | [desktop light](types/38-info-desktop-light.png) · [dark](types/38-info-desktop-dark.png) · [phone light](types/38-info-phone-light.png) · [dark](types/38-info-phone-dark.png) | drawn |

The fixtures are the first example on each type's docs page at the `mermaid@12.0.0` tag (`packages/boards/src/board-mermaid-fixtures/`). The block row prints `&nbsp;&nbsp;&nbsp;` in its arrow because the docs example writes it that way and the board draws labels as SVG text (`htmlLabels: false`).

What the dark shots show, which the theme does not cover:
- **Sankey** (row 19) paints from d3's own scale, as the earlier round recorded.
- **Event modeling** (row 26) keeps its near-white lane fills in dark while its labels take the light ink. The lane titles and `CartUI` nearly vanish: [`types/26-eventmodeling-desktop-dark.png`](types/26-eventmodeling-desktop-dark.png).
- **Kanban** (row 23) puts its light card text on the amber column fill: [`types/23-kanban-desktop-dark.png`](types/23-kanban-desktop-dark.png).
- **Venn** (row 28) draws its set labels faint and its circles in black: [`types/28-venn-desktop-dark.png`](types/28-venn-desktop-dark.png).

These are open. See the PR.

## The faces

| File | What it shows |
| --- | --- |
| [`faces/error-face-desktop-light.png`](faces/error-face-desktop-light.png), [`…-dark`](faces/error-face-desktop-dark.png), [`faces/error-face-phone-light.png`](faces/error-face-phone-light.png), [`…-dark`](faces/error-face-phone-dark.png) | A sequence diagram with a line missing its colon. The box keeps its size in a brick frame and reads "Mermaid could not draw this", then `line 3: Expecting 'TXT', got 'NEWLINE'` |
| [`faces/zenuml-refused-desktop-light.png`](faces/zenuml-refused-desktop-light.png), [`…-dark`](faces/zenuml-refused-desktop-dark.png), [`faces/zenuml-refused-phone-light.png`](faces/zenuml-refused-phone-light.png), [`…-dark`](faces/zenuml-refused-phone-dark.png) | A ZenUML source reads "ZenUML is not supported on the board", and no ZenUML package is fetched |

## The agent's image

[`agent-image/agent-image-placeholders.png`](agent-image/agent-image-placeholders.png) is the daemon's `boardToImage` of a board built by four `boardMermaid` calls:
- A sequence diagram of the board's patch flow at 0,0 answered `kept: "diagram"`.
- The ER fixture to its right answered `kept: "diagram"`.
- The pie fixture below it, at 400×260, answered `kept: "diagram"`.
- A flowchart to the pie's right answered `kept: "native"`.

Each diagram is a dashed box that names its type and title and says "read its source with board.read". This is the placeholder Brian ruled for, and no screen sends anything back. [`agent-image-board.json`](agent-image/agent-image-board.json) is the board as stored, with each source whole. [`agent-image-placeholders.svg`](agent-image/agent-image-placeholders.svg) is the SVG before rasterizing.

## An agent inserts a flowchart and an erDiagram

[`agent-inserts/agent-inserts-flowchart-and-erdiagram.webm`](agent-inserts/agent-inserts-flowchart-and-erdiagram.webm) (1600×1000) was recorded against an isolated daemon started from this branch, with no `~/.config/tend`. A station `board-live` spreads the kit's `boardActions`. Its conversation's program is `pi()`, and on that daemon's `PATH` `pi` is the acceptance suite's scripted pi.

The person opens the conversation and its Board 1. The agent then calls `actions.board-live.boardMermaid` twice through its own CLI, with the session token its pi holds, so each call runs as the agent:
1. `flowchart LR` with four nodes and a decision answers `kept: "native"`. Four native boxes and three arrows appear, with the edge labels `yes` and `no`.
2. The ER fixture, anchored below the flowchart's first node, answers `kept: "diagram"`, with `id: "orders"` at 60,276 and 480×320. Mermaid draws it in the box.

Both answers carry the note "Tend cannot check Mermaid syntax. It draws on the person's screen, where an error shows on the shape."

| File | What it shows |
| --- | --- |
| `01-board-open.png` | The empty board beside the conversation |
| `02-flowchart-native.png` | The flowchart as native shapes |
| `03-erdiagram-diagram-shape.png`, `04-fit.png` | The erDiagram drawn as one diagram shape under it |
| `board-after-insert.json` | `board.read` afterwards: the native flowchart's shapes, and one `mermaid` shape holding the ER source byte for byte |
| `agent-image-after-insert.png` | `board.read` with `as: "image"`: the native flowchart and the ER placeholder |
| `run.txt` | The driver's log: each call and its answer |

## The source editor

[`editor/editor-open-edit-redraw-commit.webm`](editor/editor-open-edit-redraw-commit.webm) (1600×1000) runs on the same live board:
1. With the select tool, a double-click on the erDiagram opens the Mermaid source panel beside it on the exact source (`02-editor-open.png`).
2. A new relationship, `CUSTOMER ||--o{ INVOICE : receives`, is typed at the end. Once the draft rests, the shape redraws with an `INVOICE` entity (`03-draft-redrawn.png`, "Draws as you type.").
3. Ctrl+Enter commits one `set {id: "orders", fields: {source}}`. The panel closes and the drawing stays (`04-committed.png`).

`board-after-edit.json` is the board read back from the daemon, and the `orders` source now ends with the new line.

`04-committed.png` also shows this round's fix. The selection island over a lone diagram has no colour swatches. A diagram carries no colour on the wire, and before `59e97c31` a swatch sent `set {color}`, which the daemon refused for the whole patch.
