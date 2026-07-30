# Codex Smoke context

Status: optional example, **not installed and not active**. It only runs if you
copy this directory into a home's contexts directory. On the devbox test home
that is `~/.tend/contexts/codex-smoke/` — the `scripts/devbox-test-setup.sh`
kit installs it there.

This is the smallest end-to-end exercise of the remote-daemon + board work: a
context that runs **locally on a remote home's daemon** (no `sessionExecution`
ssh — that model is retired), starts codex sessions against a single test
clone, and keeps a context board that puts both halves of what survives the
vocabulary — a drawn surface and a typed control — on the canvas.

## What it does

- **`Start codex session`** (presentation action) creates a session whose
  program is `codex`, resolved as `~/.tend/bin/codex` when that exists and is
  executable, otherwise `codex` on the daemon's PATH. Its working directory is
  the configured `repoPath`, so codex runs on the codex subscription, scoped
  to the test clone and nothing else.
- **The context board** (`toolkit.setBoard`) demonstrates what is left of the
  vocabulary:
  - a `canvas` — the handwritten line *"codex smoke — sessions run on the codex
    subscription, scoped to the test clone"*, then one line per running smoke
    session with its id printed in `mono` beside the name (a placeholder line
    when none are running). The board is re-drawn from `sessions.inspect()`
    each time a session starts or is archived. A session id is text here, not a
    live reference — that went with the component vocabulary (board-api.md,
    2026-07-29).
  - a `button` labelled *"all good — wrap up"*, wired via the shared context
    action rail (`WRAP_UP_ACTION_ID`) to the handler that archives every live
    smoke session and refreshes the board. Wrapping up is something code does,
    so it stays a typed control rather than a mark.

Nothing here names a workflow concept; the board is marks and controls over
Tend entities only (board-api.md §0).

## Parameters

`createCodexSmokeContextDefinition({ repoPath, codexBin? })`:

- `repoPath` — working directory for codex sessions. Same repo-path parameter
  pattern as pr-medics' `repository`. Required; the entry file passes
  `join(tend.stateDirectory("codex-smoke"), "repo")`.
- `codexBin` — preferred codex executable, used when it exists and is
  executable. Default `~/.tend/bin/codex` — install layout owned by
  provisioning, deliberately not part of context state.

`tend.context.ts` places the clone inside the context's own state directory;
edit it to point elsewhere.

## Requirements

- On the home: a running Tend daemon (provisioned from Settings → Set up), a
  `codex` binary reachable as above, and the test clone at `repoPath`. The
  devbox kit's `scripts/devbox-test-setup.sh` provisions the clone and binary;
  codex auth (`~/.codex/auth.json`) is the operator's own step.

## Tests

`bun test examples/contexts/codex-smoke/` covers the pure part: what the board
builder draws, its live-vs-empty rendering, and that the daemon compiler accepts
it. The IO paths
(session create/archive, `setBoard`) are exercised live on the devbox per
`docs/devbox-test-plan.md`.
