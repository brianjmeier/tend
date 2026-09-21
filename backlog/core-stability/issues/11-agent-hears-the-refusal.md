# CS-11 — An agent hears the daemon's sentence, not "Tend's agent tools are unavailable."

ID: CS-11
Status: done
Type: bug
Priority: unprioritized
Created: 2026-09-21
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

A Worker on daemon `0.0.1-alpha.42` defined an eight-node workflow (`actions.workers.define`
×2, OK) and then called `actions.workers.lock {}` seven times over ten minutes. Every call
answered exactly `Tend's agent tools are unavailable.` — no reason, no structure — while
`define`, `listMonitors`, `delegate`, `newFolder`, `fileWorker`, `archive`, `board.read`
and `sessions.send` kept working in between, `inspect` answered "unavailable" once and was
fine a minute later, and `delegate { node }` / `enter { node }` refused correctly with
`Node "perf-gate" is not running: call lock {}.` The catalogue, the skill and the daemon's
own `next` lines all point at `lock {}`; the verb reads like an unserved route.

## Root cause

Two rules in the Pi adapter (`apps/daemon/src/agents/pi-extension.ts`) turn a real answer
into the opaque sentence:

1. **A refusal that is not one short line is dropped.** `runProcedure`
   (`transport/daemon-server.ts`) relays a thrown action error verbatim, and the adapter's
   `readRefusalMessage` refuses any message over 512 characters or containing a control
   character as a malformed body. `lock` throws
   `These nodes did not build — <id>: <reason>; …` where the reason is `buildOwned`'s error
   — multi-line, often long — so one node that fails to build makes the whole answer
   "unavailable". `define`'s and `inspect`'s sentences are short one-liners and pass.
2. **The CLI's "still running" is unavailable too.** `tend call` gives up after 60 s
   (`EXIT_STILL_RUNNING`, exit 3, `still running — the daemon is working on <name> after
   60s; read the board for its answer (invocation <id>)`) while the daemon keeps the
   invocation running and answers a replay of the same id from its in-flight table. The
   adapter maps exit 3 to `unavailable()`; only exit 2 ("no daemon") is a member of the
   replayable class, so the retry loop that exists for exactly this boundary never runs.
   Hosting eight nodes serially can exceed a minute, and a daemon busy building is also why
   a read like `inspect` flapped once.

## Outcome

An agent always hears the daemon's own sentence. A station's refusal reaches the model as
one line (control characters collapse to a space, the sentence ends within the bound with
an ellipsis), and a call the daemon is still working on is replayed under its invocation id
until the answer arrives — an action joins the in-flight run; a read hears the CLI's
"still running" sentence.

## Acceptance criteria

- [x] `speakable` in `daemon-server.ts` shapes every procedure error into one bounded line
  (`refusalSentenceOf` in `packages/protocol/src/refusal-sentence.ts`, bound
  `REFUSAL_SENTENCE_MAX_CHARS = 512`); a test throws a multi-line 600-character error and
  reads one line of at most 512 characters ending in `…`, kept as the failed launch's message.
- [x] The adapter's bound is the protocol's: `REFUSAL_SENTENCE_MAX_CHARS` exported from
  `pi-extension.ts` and pinned to the protocol's in the contract test, the way
  `LAST_REPLY_STATUS_KEY` is.
- [x] Exit 3 from the CLI is replayable for an action (same argv, same invocation id) and is
  spoken for a read; a test with a fake `tend` that exits 3 once and answers on the replay
  proves the action's result arrives and the invocation id did not change.
- [x] `apps/daemon` types and the adapter, server and CLI suites pass.

## Comments

- 2026-09-21 — Filed from a Worker's failure report on alpha.42; fixed on
  `claude/cs-11-agent-tools-unavailable`.
- 2026-09-21 — Merged as #275 (main `11876d37`); ships with alpha.43.
