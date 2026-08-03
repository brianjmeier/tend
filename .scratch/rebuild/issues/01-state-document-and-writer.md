# 01 — The state document and its one writer

Status: resolved
Plan: §5 (one writer owns the state document), §7 (snapshot shape), §12
(state directory keeps 0.1.7's paths)

The daemon's heart, built first because every verb becomes a message to
it: one complete, immutable state document; a single serialized writer
applying every write in order; monotonic revisions; write-through
persistence to the daemon's state directory; restore at boot.

## What must be true

- The document is the §7 snapshot shape: `revision`, `contexts[]` with
  `id`, `title`, `draw`, `view`, `sessions[]`, `frame`.
- Every write goes through one writer, applied in order; concurrent
  callers cannot interleave.
- Revisions increase by one per applied write; snapshots are immutable
  values — a subscriber's copy never mutates under it.
- Draws are last-write-wins on their slot; drawing `null` clears; all
  slots start `null`.
- The document persists through to the state directory and a fresh
  writer restores it — the canvas survives retirement, draws included.
- State-directory path constants salvaged from the archive
  (`claude/two-props-daily-driver`) so the cutover handshake can retire
  the installed daemon. Tests run against a temp dir; `~/.config/tend`
  is never touched.

## Notes

Plain TypeScript unless Effect earns its way in — the writer is a
promise queue, not a framework.

## Answer

Landed as `src/state-document.ts` + `src/state-writer.ts`, 31 tests.
Builder decisions, all inside the law:

- **Two shapes, one document.** The persisted document holds what the
  wire must never see (launches, tokens, the terminal's own session
  name) plus the active frame *conditions*; `projectSnapshot` derives
  the §7 wire shape, `frame` computed from conditions by the pinned
  `FRAME_KINDS` order — storing conditions is what makes "when one
  ends, the earliest stands" honest.
- **The writer bumps revisions itself** — an update cannot fake one;
  updates are synchronous pure functions queued FIFO; accept = the
  applied document renamed into place on disk (tmp + atomic rename).
- **Documents are deep-frozen**; the verb layer owns copying payloads
  at its boundary (03).
- **A corrupt state file refuses to open, speakably** — same posture as
  wire decode refusal; silently starting empty would discard sessions.
- Invocation answers live in the document as
  `{outcome: "result"|"error", …}` — the §6 stored-answer store rides
  the same writer (02/09).
- `FRAME_KINDS` (the §7 closed list, order load-bearing) joined
  `wire-vocabulary.ts`; the old-world tables stay until 06 deletes
  their readers.

Gates: 363 bun / 0 fail · tsc clean · builds untouched · cargo
untouched.
