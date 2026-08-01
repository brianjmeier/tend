# 10 — Watcher durability + visibility

Type: task
Status: resolved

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

## Answer

Both halves shipped, and the renderer needed nothing — `6cd3b760` (core +
`supervisedLoop`), `b698af9e` (the three watchers + package surface).
871 bun / 0 fail, `check-types` clean across core, ui and examples. No Rust
touched.

**A failure now arrives with a sentence.** `toolkit.run(effect, { label })`
takes the author's name for the job; a run that fails offers
`{ detail }` on the queue — the cause's *first* line via `Cause.squash`,
composed `label: line`, clamped to the longest leading slice
`isContextIssueDetail` will carry. `runtimeFailedIds` is a `Map` now, and
`contextRuntimeFailedIssue(detail?)` mirrors the reload issue. A real region
line: **`poll pull requests: gh auth token expired`**. Teardown is unchanged,
and the first offer per sweep wins — the queue is FIFO, and anything behind
the first raced the teardown that the first one caused.

Three judgment calls the spec left open, none of them reversible-looking:

- **A label with nothing to say still says the label.** When the cause's first
  line is empty, the detail is the bare label rather than `label:` with a
  dangling colon. Which job died is the actionable half either way.
- **The clamp truncates rather than drops.** A detail the wire refuses renders
  as *nothing*, so a 400-character stack line would otherwise cost the reader
  the short label in front of it. Longest-accepted-prefix, no ellipsis (the
  reload rail sets no precedent for one).
- **`SupervisedLoopHealth` carries the last `error`.** The spec named only the
  count. The error rides along because the userland half is the soft-failure
  mirror of the core half, and without it no author can write "poll failing
  ×2: rate limited" without rebuilding the tracking the loop already does.

**A watcher can now survive weather without buying silence.**
`supervisedLoop(pass, { interval, report?, giveUpAfter? })` on the `tend`
surface (and on `src/index.ts`, because a context's own tests reach it by
relative path through the same typecheck). `Effect.either` so defects escape
on the spot; backoff doubles per consecutive failure to eight intervals *or*
five minutes, whichever binds first, never under the interval, reset on
success; `report` fires only when the count changes and its own failures —
typed *and* defects — are swallowed, because a status that cannot be
delivered is not a reason to stop watching. `giveUpAfter` fails the run with
the **last** error, which is the only path by which core ever gets to speak.
No knobs. Health is in memory; a restart is an honest fresh start.

**The proof is the three watchers.** All three had written the same escape.
pr-medics had also hand-rolled the counting *beside* the `catchAll` eating
what it counted, so `nextSnapshotFailureCount` is gone and `shouldWakeTriage`
now reads the loop's number — still exactly once, at the threshold.

Tests: 12 on `TestClock` in `supervised-loop.test.ts` (spacing, doubling, both
ceilings, the floor, reset, dedupe, report failure *and* report defect, defect
escape, `giveUpAfter` × 2, interruption); four in `runtime.test.ts` (labelled
detail, the bounded line, the invalid label landing on the setup-failure path,
and a **bundled** context importing `supervisedLoop` from `tend` and giving up
— the injection list and the failure rail proven together rather than believed
separately); one driven-loop test per adopted context. The two "private runtime
details" fixtures now say `the worker queue is unreachable`, and the first
asserts the detail that used to go nowhere.

Still owed, and untestable: the manual token-break check in the installed app.
