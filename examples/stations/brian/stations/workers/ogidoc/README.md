# Ogidoc on a Worker's board

[Ogidoc](https://github.com/brianjmeier/ogidoc) has a person and an agent take
turns on one pseudocode plan. Here the Worker is that agent. Workers runs
Ogidoc in the Worker's checkout and draws the plan on the Worker's own board.
When the person hands over, Workers gives the Worker the turn. Ogidoc does the
rest, unchanged: its server keeps the plan file, checks each reply, commits
each turn and undoes one. Workers talks to that server over its local HTTP API.
It adds no npm dependency and needs no tunnel.

## Use it

1. Install Ogidoc on the machine that holds the checkout: `npm install -g ogidoc`.
2. The Worker calls `actions.workers.ogidocStart { name?, plan? }`. Ogidoc
   starts in its checkout and the plan is drawn on its board `ogidoc-<name>`.
   `plan` writes a first `<name>.plan`. Leave it out to open the plan that is
   already there.
3. On the board, the person:
   - **edits a plan line** in place. Workers sends the edit to Ogidoc as the
     person's edit, with no commit.
   - **comments on a line.** The comment opens an Ogidoc thread on that line.
     Replies and resolves reach the thread, and the Worker's answers come back
     as replies under the comment.
4. **Hand to the agent** (`ogidocHand`) ends the person's turn. Ogidoc runs
   the bridge, and Workers sends the Worker Ogidoc's prompt as one message.
   The Worker takes the turn in its checkout and calls
   `ogidocReply { reply }`. Ogidoc commits the turn once and the board
   redraws. While the turn runs, the turn bar says the Worker is taking it.
   **Undo last turn** (`ogidocUndo`) reverts that commit. **Finish**
   (`ogidocFinish`, naming the Worker) removes a built plan in one commit. `ogidocChoose` and
   `ogidocSettle` answer the choices in the plan. The person names the Worker
   with `sessionId`. A Worker acts on its own session.

## The bridge

Ogidoc runs `--agent-cmd` once for each prompt. Workers passes
`sh <state>/ogidoc/bridge.sh <state>/ogidoc/turns/<session>`. The script
comes from `turns.ts`. It writes the prompt to `turn-N.prompt` and waits for
`turn-N.reply`, then prints the reply and exits 0. A turn is withdrawn when
`turn-N.withdrawn` appears or the bridge is stopped, and then the bridge exits 1.
It touches only files. Workers' loop hands the newest waiting prompt to the
Worker once. `ogidocReply` writes the reply file, and a second reply to the same
prompt is refused. When Ogidoc rejects a reply, it sends another prompt in the
same turn. The Worker gets that one too.

## What it draws

Every page is an HTML page marked `drawnBy: "ogidoc"`: **Turn** (whose turn,
the last turn's commit and summary, what is happening), **the plan**, one page
per **box**, and **Comments**. Only pages that changed are redrawn. The board
stays the Worker's, as
[the ADR](../../../../../../docs/adr/2026-10-15-a-tool-draws-for-its-agent.md)
says. Workers reads edits back before every redraw. When Ogidoc refuses an edit,
Workers draws the line back and says why on the turn page. A page deleted by
hand that Ogidoc still holds is drawn back with a note. Pages colour their text only with
Tend's page theme variables (`var(--tend-muted)`, `var(--tend-red)` and the
like), never fixed colours, so they read in light and dark alike.

## Stopping and reloads

`ogidocStop` withdraws a waiting turn, stops the server, and leaves the plan,
its commits and the board in place. `ogidocStart` starts it again on the same
board. If Ogidoc's event stream drops, Workers reconnects with backoff. If the
server stays down, the turn page says **Ogidoc stopped**.

The bindings live in Workers' state, `<state>/ogidoc/sessions.json`. Each one
holds the Worker, the session's name, checkout, port, board, the comment-to-thread
links, and the last prompt handed over. A reload re-attaches to every session whose
server still answers, and marks the others stopped. A prompt that waits on the
Worker stays on disk, so a reload neither loses it nor sends it twice.

## Tests

`ogidoc.test.ts` runs against a fake server that answers Ogidoc's API and runs
the real bridge for each turn. `ogidoc-live.test.ts` runs against the installed
`ogidoc` CLI in a temporary Git repository, with the test taking the Worker's
turn. That suite is skipped when `ogidoc` is not installed.
