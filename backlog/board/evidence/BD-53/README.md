# BD-53 part B: the agent's image of Mermaid diagrams

Branch `claude/board-mermaid-diagrams`, stacked on `claude/board-edge-labels-and-ports` (`46d85db6`).

| File | What it shows |
| --- | --- |
| `agent-image-placeholders.png` | The daemon's `boardToImage` of a board built only through `boardMermaid`: a sequence diagram of the board's patch flow, the ER and pie fixtures of the type table, and a flowchart. The three diagrams are dashed placeholders naming the type, the title and "read its source with board.read"; the flowchart is native boxes and arrows. |
| `agent-image-board.json` | That board as stored: each diagram shape holds its source whole. |

The four calls answered `kept: "diagram"` three times (`patchflow` at 0,0; `orders` right of it; `pets` below it, 400×260) and `kept: "native"` once (`steps`, right of `pets`), each with the note that Tend cannot check Mermaid syntax.

Part A (`claude/board-mermaid-canvas`) is under `canvas/`: every type drawn on the canvas at desktop and phone sizes in both appearances, the faces, the desktop panel and the phone sheet, the iPad recording, the gate and the sizes — see `canvas/README.md`.

## The try-it with a real agent

Under `try-it/`, on `claude/board-mermaid-canvas`: an isolated daemon from the worktree (no `~/.config/tend`), a station `board-live` whose program is Tend's `pi()` with the kit's `boardActions` spread and no board guidance of its own, and on that daemon's `PATH` a `pi` that is a bridge to the claude CLI — every `--skill` Tend hands pi is appended to the CLI's system prompt, and it may run only `tend` commands. The person opened Board 1, then sent: *"Draw a sequence diagram of the board's patch flow: an agent's board.patch, through the daemon, to the person's screen. Then read the board back and tell me what it holds."*

| File | What it shows |
| --- | --- |
| `transcript.txt` | The agent's commands in order, from the bridge log: it listed `tend tools`, called `actions.board-live.boardMermaid` once with a `sequenceDiagram` source (answer `kept: "diagram"`, revision 2, with the note that Tend cannot check Mermaid syntax), then `board.read`, and told the person what the board holds. No Mermaid fence in chat. |
| `board.json` | The board read as the person after the turn: one `mermaid` shape, `patchflow` at 40,40 640×400, its source whole. |
| `agent-image.png` | `board.read` with `as: "image"`: the labelled placeholder, "Mermaid sequenceDiagram — read its source with board.read". |
| `board-before.png`, `canvas-sent.png`, `canvas-settled.png` | The desktop renderer against that daemon: the empty board, the message sent, and the diagram drawn by Mermaid on the canvas beside the agent's reply. |
| `turn.webm` | The turn, recorded. |

What it does not prove: the bridge is not Tend's Claude Code adapter, so the run on that adapter is open, as it was for WB-10.
