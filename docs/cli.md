# `tend` — the daemon from a shell

The catalogue, projected a third time. The daemon already describes every
verb, read, and station action to the agent (as tools) and to the app (as
affordances); `tend` is the same list for a shell — a cron job, an alias,
another agent, a person at a terminal. Nothing in it decides anything: each
command is one call on the user-private socket, and a call without a
credential is the user, by the daemon's own rule. Projections never fork
behavior (Brian's ruling on the Orca learnings, 2026-08-25: "do it").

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
bin/tend send <session> --delivery queue|steer <body…>   mail
bin/tend prompt <session> <message…> [--mode steer|followUp]
bin/tend action <station> <name> [--input <json>] [k=v…]
bin/tend draw <station> --input <json>
bin/tend diagnose [--lines <n>] [--export <file>]  the daemon log's tail; --export adds the trace capture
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
  With a session token every call is that agent's, scoped by the daemon
  exactly as the pi adapter's calls are (`agentMayCall`: its own station's
  actions plus the direct procedures; anything else is refused with the
  daemon's sentence). The CLI adds no permission of its own.
- **The person's comments:** `comments`, `reply` and `resolve` are
  `board.comments.list`, `.reply` and `.resolve` — how an agent answers a
  batch of board comments by id. With a session token its own board's
  session is implied; `--session` names a board it is linked on. A draft —
  the person's unsent comment — is never on any of these, nor on `board` or
  `sessions` read with a token: the daemon serves a credentialed stream
  without drafts.
- **Replay and patience:** `--invocation-id <id>` supplies the replay key
  (a wrapper passes its tool-call id); `--deadline <ms>` lets a parked read
  (`sessions.await`) outlive the flat request bound.
- **Diagnostics:** `diagnose` is the one command that does not need a
  daemon. It prints the last lines (default 100) of `daemon.log` beside the
  socket — the file the shell hands the daemon as stderr and the daemon's
  own sink writes and rotates (`docs/architecture.md` §2) — and, when a
  daemon answers, asks it for `diagnostics.read` (build, pid, log path, the
  bounded TEL-01 trace ring). `--export <file>` writes both as one JSON
  bundle, mode 0600. A dead daemon is a line on stderr; exit 2 only when
  there is neither a log nor a daemon.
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

## The pi tool is this CLI

The pi adapter registers one tool, `tend` `{command, input}`, and runs
`bin/tend call <command> --input <json> --invocation-id <toolCallId>` for
every call, with the session's `TEND_SOCKET` / `TEND_SESSION_TOKEN` in the
environment; its `tools` catalogue comes from `bin/tend tools`. Whatever the
agent can do, a shell with the same token can do — and nothing more: the
daemon scopes both (`docs/chat-surface-decisions.md` D8).
