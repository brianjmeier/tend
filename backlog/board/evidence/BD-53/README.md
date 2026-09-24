# BD-53 part B: the agent's image of Mermaid diagrams

Branch `claude/board-mermaid-diagrams`, stacked on `claude/board-edge-labels-and-ports` (`46d85db6`).

| File | What it shows |
| --- | --- |
| `agent-image-placeholders.png` | The daemon's `boardToImage` of a board built only through `boardMermaid`: a sequence diagram of the board's patch flow, the ER and pie fixtures of the type table, and a flowchart. The three diagrams are dashed placeholders naming the type, the title and "read its source with board.read"; the flowchart is native boxes and arrows. |
| `agent-image-board.json` | That board as stored: each diagram shape holds its source whole. |

The four calls answered `kept: "diagram"` three times (`patchflow` at 0,0; `orders` right of it; `pets` below it, 400×260) and `kept: "native"` once (`steps`, right of `pets`), each with the note that Tend cannot check Mermaid syntax.

Part A (`claude/board-mermaid-canvas`) is under `canvas/`: every type drawn on the canvas at desktop and phone sizes in both appearances, the faces, the desktop panel and the phone sheet, the iPad recording, the gate and the sizes — see `canvas/README.md`. The try-it with a real agent is still to run.
