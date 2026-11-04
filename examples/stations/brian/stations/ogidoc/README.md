# Ogidoc

[Ogidoc](https://github.com/brianjmeier/ogidoc) has a person and a plan agent
take turns on one pseudocode plan. This station puts Ogidoc's plan on a Tend
board, so the board replaces Ogidoc's browser editor. Ogidoc itself does the
rest, unchanged: its server keeps the plan file, runs the agent's turns,
commits each turn and undoes one. The station talks to that server over its
local HTTP API. It adds no npm dependency and needs no tunnel.

## Use it

1. Install Ogidoc on the machine that holds the repository: `npm install -g ogidoc`.
2. From a conversation, call **Start an Ogidoc session** (`actions.ogidoc.start`)
   with the repository's absolute path, and optionally a `name` (the plan is
   `<name>.plan`) and an `agent` (`claude` or `pi`). The plan is drawn on that
   conversation's board, `ogidoc-<name>`. If you press it yourself, name the
   conversation whose board shows it.
3. On the board:
   - **Edit a plan line** in place. The station sends the
     edit to Ogidoc as your edit. Ogidoc makes no commit for it.
   - **Comment on a line.** When you send the comment, it opens an Ogidoc
     thread on that line. Your replies and resolves reach the thread, and the
     agent's answers come back as replies under your comment.
4. Press **Hand to the agent** to end your turn. The turn bar shows the agent
   working. When it is done the board shows its changes, and the turn is one
   commit in the repository. **Undo last turn** reverts that commit and puts
   the plan back. **Finish** removes a built plan in one commit. **Show
   another option** and **Keep the option shown** answer the choices the
   agent offers. The station's page has all of these as buttons.

## What it draws

Every page is an HTML page marked `drawnBy: "ogidoc"`:

- **Turn** shows whose turn it is, the turn number, the last turn's commit and
  summary, and what a working agent is doing.
- **The plan** has one line per plan line, with the agent's choices under
  their lines.
- **Boxes** get one page each.
- **Comments** shows Ogidoc's threads.

Only pages that changed are redrawn. The board stays yours, as
[the ADR](../../../../../docs/adr/2026-10-15-a-tool-draws-for-its-agent.md)
says. The station reads your edits back before every redraw. When Ogidoc
refuses an edit (during the agent's turn), the station draws the line back and
says why on the turn page. A page you delete that Ogidoc still holds is drawn
back with a note.

## When the server stops

If Ogidoc's event stream drops, the station reconnects with backoff. If the
server stays down, the turn page says **Ogidoc stopped** and the station
offers **Start again**, which restarts it on the same plan and board.

The station keeps each binding in `~/.local/state/tend/ogidoc/sessions.json`:
the session's name, repository, port, the conversation and board, and the
comment-to-thread links. A reload re-attaches to every recorded session whose
server still answers, and marks the others stopped. **Stop** stops the server
and leaves the plan and the board in place.

## Ogidoc's own editor

Ogidoc's standalone server and browser editor keep working. This station
neither starts nor needs them. Use the `run-ogidoc` skill and a tunnel only to
open that browser editor from another machine.

## Tests

`ogidoc.test.ts` runs the station against a fake server that answers Ogidoc's
API: drawing, edits, comments, refusals, drop-outs and reloads.
`ogidoc-live.test.ts` runs it against the installed `ogidoc` CLI with its mock
agent in a temporary Git repository: start, a board edit with no commit, a
turn that lands as one commit, undo, a killed server, and a reload. That suite
is skipped when `ogidoc` is not installed.
