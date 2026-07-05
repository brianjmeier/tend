---
name: tend-sessions
description: Coordinate with sibling Tend sessions from inside one. Read the board, wait for another session to finish or block, and send prompts — via the `tend` CLI against the shared session store. Use when running inside a Tend-managed session (TEND_SESSION_ID is set) and the task involves other sessions' progress or output.
allowed-tools: bash,read
---

# tend-sessions — coordinate with sibling sessions

Before using this skill, check that `TEND_SESSION_ID` is set. If it is not, you
are not running inside a Tend-managed session — say so and stop. Do not drive
other people's sessions from outside Tend.

You are one session on a Tend board. Other sessions (reviewers, babysitters,
builders) run in parallel under the same manager. The `tend` CLI reads and
mutates the shared session store, so you can see the fleet, wait on a sibling,
and hand work between sessions.

`TEND_SESSION_ID` is your own session id. Never `close`/`archive` your own
session, and never send prompts to yourself.

## See the fleet

```bash
tend board --json
```

Each session row carries `id`, `contextId`, `status`, `activity`
(`turn` | `idle` | `blocked`), and `name`. Session ids accept unique prefixes in
every command below.

## Wait for a sibling

Block until a session reaches an attention state:

```bash
tend wait <session> --state done --timeout 120000
```

States: `working` (running) · `blocked` (needs a human or hit an unrecovered
provider failure) · `done` (finished and not yet reviewed) · `idle` · `waiting`
· `focused` · `paused`. Comma-separate to accept several:

```bash
tend wait <session> --state done,blocked --timeout 300000
```

Or wait for output in the session's RPC log (regex, ANSI stripped):

```bash
tend wait <session> --match "tests? passed" --timeout 180000
```

Prints JSON on success (`matched: "state"` or `"output"`, plus the state and
any `activityMessage`). Exits `1` on timeout — always pass a `--timeout` you
actually mean, and handle the nonzero exit.

## Read what happened

The journal is the causal record of the whole board:

```bash
tend journal --limit 50
```

## Send work to a sibling

```bash
tend send <session> "the reviewer approved — please rebase and push"
```

`send` prompts an already-running session. To start one that is waiting:

```bash
tend start <session> "begin the review"
```

## Recipes

Wait for a reviewer session, then act on its verdict:

```bash
tend wait review-pr-2681 --state done,blocked --timeout 600000
tend journal --limit 30   # find its review_decided / feedback records
```

Fan out, then join: start two sessions, wait for both, combine results.

```bash
tend wait builder-a --state done --timeout 900000 && \
tend wait builder-b --state done --timeout 900000
```

## Rules

- Waits observe semantic state, not wall-clock guesses — prefer `tend wait`
  over polling `tend board` in a sleep loop.
- A `blocked` sibling needs Brian, not you. Report it; do not try to answer
  approvals on its behalf.
- Do not start new sessions as a default workflow; only when the task calls
  for parallel work the manager has not already arranged.
