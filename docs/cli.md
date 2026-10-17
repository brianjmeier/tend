# `tend` — the daemon from a shell

This standalone shell interface is for a person or development script. Agent
programs use Tend through their registered MCP server and session-scoped
catalogue. The CLI is a direct view of the daemon's procedures for human and
development use; each command is one call on the user-private socket, and a
call without a credential is the user, by the daemon's rule.

```
bin/tend health                              build and status
bin/tend tools [name]                        the catalogue, or one entry's input schema
bin/tend call <name> [--input <json>] [k=v…] any procedure: a verb, a read, actions.<ctx>.<name>
bin/tend board                               one board snapshot
bin/tend comments [<board>] [--session <id>] [--station <id>] [--state open|resolved|all]
                                             the person's sent comments (open by default)
bin/tend reply <board> <comment> <body…> [--session <id>] [--station <id>]
bin/tend resolve <board> <comment> [--session <id>] [--station <id>]
bin/tend sessions [--station <id>]           every session, flat
bin/tend spawn <station> <name> [--prompt …] [--cwd …] [--model provider/id] [--thinking …]
bin/tend send <session> --delivery queue|steer --when now|running <body…>   mail
bin/tend prompt <session> --delivery queue|steer <message…>
bin/tend action <station> <name> [--input <json>] [k=v…]
bin/tend draw <station> --input <json>
bin/tend diagnose [--lines <n>] [--export <file>]  the daemon log's tail; --export adds the trace capture
bin/tend rollback [--yes]                    return this Mac and its remotes to the build before the last install
```

- **Where it talks:** `--socket <path>`, else `TEND_SOCKET`, else this
  machine's daemon — the app's data directory on macOS, the provisioned
  `/tmp/tend-daemon-<uid>` root elsewhere.
- **Replay safety:** verbs and actions carry a minted `invocationId`, so a
  retried shell command replays the stored answer instead of acting twice;
  reads carry none. Verb-or-read is read from the daemon's `tools` catalogue,
  never guessed.
- **Output:** the daemon's answer as JSON on stdout (pretty on a TTY, one
  line in a pipe). `tools` on a TTY prints a table.
- **Exit status:** 0 ok · 1 the daemon refused (its sentence on stderr) ·
  2 no daemon at the socket · 64 usage.
- **Credential:** `--token`, else `TEND_SESSION_TOKEN`, else none — the user.
  If a caller supplies a session token, the daemon applies that session's
  scope and refuses anything outside it. The CLI adds no permission of its
  own.
- **Catalogue:** With a session token, `tools` returns the same daemon-scoped
  catalogue as that session's MCP server; without one, it returns the human
  catalogue with full declared schemas. Session schemas reflect currently
  available scopes, using field-level enums and patterns where applicable;
  cross-field conditions remain in descriptions and daemon validation. Each
  invocation is checked again by the daemon.
  Discovery does not guarantee that a state-dependent action will succeed.
- **The person's comments:** `comments`, `reply` and `resolve` are
  `board.comments.list`, `.reply` and `.resolve` — how a person works with
  board comments by id. With a session token the caller's own board's
  session is implied; `--session` names a board it is linked on. A draft —
  the person's unsent comment — is never on any of these, nor on `board` or
  `sessions` read with a token: the daemon serves a credentialed stream
  without drafts.
- **Replay and patience:** `--invocation-id <id>` supplies the replay key
  (a wrapper passes its tool-call id); `--deadline <ms>` is how long the
  shell waits for an answer (60 s by default), so a parked read
  (`sessions.await`) or a slow action can outlive it. Past that patience the
  daemon keeps working, and the same command with the printed
  `--invocation-id` waits for the same answer instead of running it again.
  A refusal that asks for a retry (the session's capabilities did not
  settle) keeps nothing under its id, so that retry runs afresh.
- **Diagnostics:** `diagnose` is the one command that does not need a
  daemon. It prints the last lines (default 100) of `daemon.log` beside the
  socket — the file the shell hands the daemon as stderr and the daemon's
  own sink writes and rotates (`docs/architecture.md` §2) — and, when a
  daemon answers, asks it for `diagnostics.read` (build, pid, log path, the
  bounded TEL-01 trace ring). `--export <file>` writes both as one JSON
  bundle, mode 0600. A dead daemon is a line on stderr; exit 2 only when
  there is neither a log nor a daemon.
- **Rollback:** `rollback`, like `diagnose`, needs no daemon and runs only
  on the Mac. Without `--yes` it says what goes back and what is lost (the
  kept document's revision, the time it was kept, each remote that returns)
  and changes nothing. With `--yes` it quits Tend, boots the daemon out and
  waits for launchd to let go, returns the previous app from
  `installs/previous/` (the newer one goes to `installs/rolled-back/`),
  restores the kept `state-document.json.before-<build>` with the newer
  document set aside as `.rolled-back-<build>`, chooses the downgrade of
  every remote that runs a newer build, and opens Tend again. Each step is
  printed as it is done; a step that fails stops there and Tend starts as it
  stands. Run again once the Mac is back, it chooses the downgrade of the
  remotes that are still newer and touches nothing else.
- **Importing an existing pi session** into a conversation is a documented
  sequence of these commands (spawn, archive, copy the JSONL, restore,
  revive): see [`docs/import-pi-session.md`](import-pi-session.md).

## Where `tend` is

- **Beside every daemon.** The daemon's executable answers `--cli` (the
  sidecar entry dispatches it), and at boot the daemon writes a `tend`
  launcher next to its `pi` shim (`<state>/program-adapters-v1/bin/tend`)
  that re-enters itself — the compiled binary on macOS, the shipped Bun
  runtime plus the daemon bundle on Linux. So `tend` exists wherever a
  daemon does, local or devbox, with no checkout and no second artifact.
  The pi adapter reaches it there by path (the pi shim resets PATH).
- **For your shell on macOS.** The bundle also carries a real `tend`
  external binary: `ln -s /Applications/Tend.app/Contents/MacOS/tend
  ~/bin/tend` (or add `Contents/MacOS` to PATH).
- **From a checkout.** `tend/bin/tend` runs `bun src/cli-entry.ts`.

## Agent access

Pi, Claude Code, Codex and OpenCode use Tend's session-scoped MCP server.
The daemon supplies each program with the catalogue for that session, and the
program calls Tend operations through MCP. This shell CLI remains available
for human and development use; it is not the agent integration.
