# UPK-352 — A Worker runs Ogidoc on its own board and takes the agent's turns itself; the separate Ogidoc station goes

ID: UPK-352
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-480 (report 276). R-469 (UPK-344) landed a separate Ogidoc station. It ran the
ogidoc server, drew the plan on its own board, and Ogidoc's own claude/pi agent took the
turns. Brian wanted Ogidoc on the Worker's board, with the Worker itself taking the
agent's turns. Ogidoc already runs any agent as `--agent-cmd "<command>"`: it pipes the
prompt into the command and takes the command's stdout as the turn's reply. So the change
needs no Ogidoc release.

## What

- `examples/stations/brian/stations/ogidoc/` and its registration are gone. Its client
  (the HTTP/SSE reader, the snapshot decoder, the pages, board sync and comments) moved
  to `stations/workers/ogidoc/`.
- `actions.workers.ogidocStart({ name?, plan? })` runs
  `ogidoc [name] --detach --port 0 --agent-cmd "sh <state>/ogidoc/bridge.sh <turns>"` in
  the Worker's checkout. It draws the plan on the Worker's own board `ogidoc-<name>`,
  `drawnBy: "ogidoc"`, and the next draw puts back what was changed by hand and says so
  on the turn page. `plan` writes a first `<name>.plan` and refuses to overwrite one. The
  session ↔ Ogidoc binding lives in Workers' state, `ogidoc/sessions.json`.
- The bridge (`turns.ts`) writes each prompt to `turns/<session>/turn-N.prompt` and waits
  for `turn-N.reply`, then prints it and exits 0. On `turn-N.withdrawn`, or when it is
  stopped, it exits 1. It touches only files.
- Each loop, Workers hands the newest waiting prompt to the bound Worker, once, as one
  message: Ogidoc's prompt verbatim, then "take this turn in your checkout, then call
  `actions.workers.ogidocReply({ reply })` … and end your turn".
  `ogidocReply` writes the reply file. A second reply, or a reply to a withdrawn
  prompt, is refused. The turn bar says "The Worker is taking turn N".
- `ogidocStop` withdraws a waiting turn and stops the server. `ogidocHand`,
  `ogidocUndo`, `ogidocFinish`, `ogidocChoose` and `ogidocSettle` reach Ogidoc's
  API. The person names the Worker with `sessionId`. The board edits and comments work
  as before, on the Worker's board. Workers' own Workers are granted all eight. `ogidocFinish` deletes, so it takes a required `sessionId`. A Worker that names another Worker's session is refused.
- Tests: `workers/ogidoc/ogidoc.test.ts` runs a fake Ogidoc server with the real bridge,
  and `ogidoc-live.test.ts` runs the installed `ogidoc` (skipped when it is not installed).
  Between them they cover the start drawing, a hand-over with one message, the reply and
  one commit, a stop mid-turn with a late reply refused, a second reply refused, edits
  reaching `/api/edit`, and a reload that keeps the binding and the waiting turn.
- The run-ogidoc and ogidoc skills say that inside Tend a Worker calls `ogidocStart` and
  takes the turns itself. The tunnel is only for the standalone browser editor.

## Comments

Landed in the commit carrying `R-480 · UPK-352`. A follow-up commit gave `ogidocFinish` a required `sessionId` and named the Lead's exemptions in `ui-actions-agent-callable.test.ts`, which the first commit missed.
