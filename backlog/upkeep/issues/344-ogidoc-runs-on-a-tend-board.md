# UPK-344 — Ogidoc runs on a Tend board: a station drives Ogidoc's own server, and the board replaces its browser editor

ID: UPK-344
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-469 (report 191). Ogidoc has a person and a plan agent take turns on one pseudocode plan. Until now the person used Ogidoc's browser editor, which a Tend tunnel brought to the Mac, and Tend had no Ogidoc code. The first spec imported Ogidoc's engine, but ogidoc 0.2.1 is not a library: it has no exports or types, and it looks up its own package.json when it loads. Brian chose to have a station drive the installed Ogidoc server over its local HTTP API (`/api/state`, `/api/events`, and the person's POSTs). That needs no new dependency, no Ogidoc release and no tunnel.

## What

- New station `examples/stations/brian/stations/ogidoc/`. Nothing under `apps/` or `packages/` changes, and it adds no npm dependency.
- `start({ repo, name?, agent?, conversation? })` runs `ogidoc <name> --detach --port 0` in the repository through injected process IO, reads the port Ogidoc prints, and draws on the board `ogidoc-<name>` of the calling conversation (or the one named). If the `ogidoc` command is missing, start refuses and says how to install it. Each binding `{ name, repo, agent, port, owner, board, standing, drawn pages, comment↔thread links }` is kept in `~/.local/state/tend/ogidoc/sessions.json`. Other actions: `list`, `stop` (`ogidoc stop <name>`), `startAgain`, `handToAgent` (`/api/pass`; a 409 reads "The agent's turn is running."), `undo`, `finish`, and `choose`/`settle` for the agent's choices. The station's page shows each session's turn and these as buttons.
- One follower per running session reads `/api/events`. Each snapshot is drawn as HTML pages marked `drawnBy: "ogidoc"`: a turn page (whose turn, the turn number, the last commit and summary, the agent's activity), the plan (one editable leaf per line, with choices under their lines), one page per box, and the threads. Only pages that changed are patched. A dropped stream reconnects with backoff. A server that stays down marks the turn page "Ogidoc stopped" and offers Start again. A reload re-attaches to recorded sessions whose `/api/state` answers, and marks the others stopped.
- Person edits flow back, as the ADR says (the board stays the person's). Before every redraw the station reads the board. A plan or box line the person edited becomes `/api/edit` with Ogidoc's own body (`{ text }` / `{ boxes }`). An edit Ogidoc refuses is drawn back with the reason. A page the person deleted is drawn back with a note. A sent board comment opens an Ogidoc thread on its line (`/api/comment`). The person's replies and resolves reach `/api/reply` and `/api/resolve`, and the agent's answers come back as station replies under the comment. A sent label-edit comment is answered "This edit is in the plan." and resolved.
- `stop` stops the server without `/api/finish`. Finish removes a built plan and refuses an unfinished one, so it stays its own action.
- The `run-ogidoc` skill in the setup now says to use the station inside Tend, and that the tunnel is only for the standalone browser editor. The `ogidoc` chat skill is Ogidoc's own installed file (its package's `agent/chat/SKILL.md`, which is gitignored in the setup), so changing it needs an Ogidoc release.

Tests: `stations/ogidoc/ogidoc.test.ts` uses a fake server on Ogidoc's API to cover drawing, edits, refusals, drawn-back pages, comments, a 409, drop-out and reloads. `stations/ogidoc/ogidoc-live.test.ts` uses the installed CLI with `--agent mock --script` in a temporary Git repository to cover start, a board edit with no commit, one commit per agent turn, undo, a killed server and a reload; it is skipped when `ogidoc` is not installed. `stations/ogidoc/tend.view.test.tsx` covers the buttons.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
