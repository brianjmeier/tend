# Closing proof — claude/close-gaps-desk, 2026-09-23

**Live** frames come from the real app. The daemon was started from this branch after the
`origin/main` merge, the renderer ran in a browser tab through the live harness, and the Worker
ran on the scripted fake `pi`, at 1440×900. `live-desk-gaps.webm` records the whole live run.
`live-drive.log` is the driver's own log, including the DOM readings quoted below.

**Harness** frames come from `visual.html` (`tooling/visual`) on this branch, with the fixture
views rebuilt.

| File | Item | What it shows |
|---|---|---|
| `live-01-first-open.png` | — | A fresh Worker's desk: the conversation alone; the board door is plain (`absent`). |
| `live-02-dk08-door-waiting.png` | DK-08 | `board.patch` put a rect on the session's board while its region was shut. The door wears the dot, with the label "Open the board · B — a drawing is waiting". No region opened. |
| `live-03-dk09-session-menu.png`, `live-04-dk09-open-board-landed.png` | DK-09 | The sidebar row's ⋯ → **Open board** opens the Worker desk's own board region (`board 681 · chat 510`). On main this did nothing. |
| `live-09-dk09-nodesk-probe.png`, `live-10-dk09-nodesk-stage-open-lands.png` | DK-09 | A view with no `Desk` calls `stage.open("session:<id>")`. The tabs go from `[nodesk-probe]` to `[d:nodesk-probe/session:…, nodesk-probe]`, with no console warning. On main it was refused. |
| `live-05-dk01-chat-tucked-quiet.png`, `live-06-dk01-rail-dot.png` | DK-01 | The conversation is dragged past its floor onto the rail, and its stub has no dot. The agent then answers (`sessions.prompt`), and the stub wears the `unread` dot. |
| `live-07-dk01-ctrl-j-from-sidebar.png` | DK-01 | Ctrl+J is pressed with the focus on the sidebar, outside the desk. The conversation comes back (`board 911 · chat 280`) and the focus is in its composer (`TEXTAREA` inside `[data-desk-chat]`). |
| `live-08-dk03-bubble-clear.png` | DK-03 | Lines 8–15 of `queue.ts` are selected with the pointer. The bubble spans y 246–280 and the selection y 288–438, so the bubble covers none of it. |
| `harness-dk-08-drawing-waiting.png` | DK-08 | The same door in the harness (`state=desk-workers`). |
| `harness-dk-12-card-not-on-disk.png`, `harness-dk-12-cards-arrived.png` | DK-12 | The board's card, pressed before its file is on disk, is drawn dashed as `not on disk`. After the desk's next git poll it is openable again (`state=desk-cards-arrival`). |
| `harness-dk-12-cards-light.png`, `harness-dk-12-cards-dark.png` | DK-12 | The standing card board in both appearances. |
