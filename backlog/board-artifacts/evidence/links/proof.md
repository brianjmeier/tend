# BA-07 proof — the calls

Recorded 2026-10-09 on `claude/worker-board-artifact-view-3d0767`.

## Daemon, through the catalogue

`TEND_ACCEPTANCE=1 env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH" bun test tests/acceptance/board-links.test.ts`
→ 1 pass, 25 expect() calls.

A real daemon world, the workers station, one lead and seven explainer
conversations, each holding `board.patch`/`board.read` grants over all eight.

1. Each worker, with its own credential: `board.patch {session: <worker>, board: "explainer", create: true, ops: [rename "Explainer N", add html "page" whose <p> carries data-board-link="index" data-board-session=<lead>]}`.
2. Lead: `board.patch {session: <lead>, board: "index", create: true, ops: [rename "Index"]}`, `board.read`, then the kit's `boardTable` plan (3 columns × 22 rows) sent as one `board.patch`.
3. Lead: one `board.patch` of 22 `link {id: <last-column cell>, to: {session: <worker row%7>, board: "explainer"}}` ops, rows 1–2 with `shape: "page"`. `board.read` returns each `to` as stored.
4. Each worker: `board.read {session: <lead>, board: "index"}` and `board.patch … clear` refuse with `"<worker>" is neither for "index"`; the lead's `board.read {session: <worker>, board: "explainer"}` refuses with `"<lead>" is neither for "explainer"`.
5. `sessions.archive {id: <worker 7>}`; the existing link stays on its cell; a new `link` to that board refuses with `no live board "explainer" on the session "<worker 7>" to link to.`

## Renderer, across workers and back

`env -u CLAUDECODE PATH="/opt/homebrew/bin:$PATH" bun test packages/renderer/src/shell/Shell.board-links.test.tsx`
→ 3 pass. The whole app (`TendApp`) on a fake client:

- Press "Go to Explainer" on the lead's index → the pane shows `d:workers/session:w2` with its Explainer board; no `select` op reached the client.
- ⌥← → `d:workers/session:w1` on Index; ⌥→ → w2 on Explainer.
- "Go to Queue" (a station board) → the lead's pane draws the station's Queue in place; ⌥← back to Index, ⌥→ to Queue.
- ⌘ on "Go to Explainer" → one window opened for `{sessionId: "w2", boardId: "explainer"}`; the pane stays on the lead.
