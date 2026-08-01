# 10 — Watcher durability + visibility

Type: task
Status: open

## Question

Make a failing or wedged context watcher visible on the region — honouring "no
background magic you can't track" — without making "watcher" a Tend concept.

## Spec

Ground truth: `toolkit.run` failure already tears the context down and shows
"Context behavior stopped unexpectedly." — but drops the cause
(`runtimeFailures` is `Queue<void>`, `src/runtime.ts:1057`); authors'
`catchAll(() => Effect.void)` exists to dodge that mute death and is what makes
errors invisible. The issue `detail` rail already exists end-to-end (schema
`model.ts:136-147`, bound `wire-vocabulary.ts:86-92`, renderer
`ui/src/App.tsx:924-928`) — **zero renderer changes needed**.

- **Core half:** `toolkit.run(effect, {label?})` — `ContextRunOptions` in
  `src/context.ts` (label trimmed, ≤64 chars, single line; invalid label throws
  synchronously like `stateDirectory` offences). Runtime (`runtime.ts`):
  `runtimeFailures` becomes `Queue<{detail?: string}>` carrying the cause's
  first line (composed `label: line`, clamped to `isContextIssueDetail`;
  `failureLineOf` via `Cause.squash`); `runtimeFailedIds` Set →
  `Map<id, detail>`; `contextRuntimeFailedIssue(detail?)` mirrors
  `contextReloadFailedIssue`. Region then says *"poll pull requests: rate
  limited"*. Teardown semantics **kept** — a half-alive region with a stale
  positive status is the invisibility bug reborn. Keep the *first* offered
  failure per sweep (later ones raced the teardown).
- **Userland half:** new `supervisedLoop(pass, {interval, report?, giveUpAfter?})`
  in `src/supervised-loop.ts`, exported from the `tend` surface
  (`src/context-surface.ts`; the bundler injection list is `Object.keys` and
  picks up new value exports automatically). Behavior: `Effect.either(pass)` so
  **defects escape immediately** (a bug is not weather); fixed backoff on
  failure (double per consecutive failure, cap 8×interval and 5 min, never
  below interval, reset on success — **no policy knobs**);
  transition-deduped `report` callback (never fires twice with equal contents;
  its own failures swallowed) for wiring straight to `setPresentation`;
  `giveUpAfter: N` → fail the run with the last error so core surfaces it.
  Health is in-memory only — restart = honest fresh start.
- **Adoption (the proof):** pr-babysitters (:433-461), pr-fleet (:737-749),
  pr-medics (~:1160-1170) switch their bare
  `poll.pipe(catchAll, repeat(spaced))` loops to labeled
  `run(supervisedLoop(...), {label: "poll pull requests"})` with a
  warning/critical presentation status on consecutive failures.

## Tests

runtime.test.ts: labeled/unlabeled failure → detail on the issue; long
multi-line defect → single bounded line; invalid label → setup-failure path.
(Rename the two "private runtime details" fixtures — never-plumbed, not
decided-private; the action-RPC non-leak test at :5073 is a different channel
and stays.) New `src/supervised-loop.test.ts` on TestClock: spacing, backoff
doubling + cap, transition dedupe, report-failure survival, defect escape,
giveUpAfter, interruption. One failing-poll-shows-warning test per adopted
context.

Manual: break a watcher's token → region shows the labeled failure line;
fixing the context clears it (fingerprint-change reactivation).
