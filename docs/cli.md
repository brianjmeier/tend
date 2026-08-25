# `tend` — the daemon from a shell

The catalogue, projected a third time. The daemon already describes every
verb, read, and context action to the agent (as tools) and to the app (as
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
bin/tend sessions [--context <id>]           every session, flat
bin/tend spawn <context> <name> [--prompt …] [--cwd …] [--model provider/id] [--thinking …]
bin/tend send <session> <body…>              mail
bin/tend prompt <session> <message…> [--mode steer|followUp]
bin/tend action <context> <name> [--input <json>] [k=v…]
bin/tend draw <context> --input <json>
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
- **Credential:** none — the user. An agent inside a Tend session already has
  its tools; the CLI is the outside caller.

Install: put `tend/bin` on `PATH`, or `ln -s "$PWD/tend/bin/tend" ~/bin/tend`.
It runs `bun src/cli-entry.ts` from the checkout; a compiled binary inside the
app bundle (so the devbox daemon can be driven the same way) is the next step,
not this one.
