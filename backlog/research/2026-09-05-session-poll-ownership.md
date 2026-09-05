# Session poll ownership — first EFF-04 session slice

This bounded slice advances [EFF-04](../effect-runtime/issues/04-session-and-stream-lifetimes.md).
EFF-04 and EFF-05 remain open. Terminal-operation/orphan custody, conversation
ownership, mail/attachment/stream owners and the final runtime inventory retain
their separately scoped work.

## Decision and behavior

`createSessionHost` now requires the caller's `DaemonScope`. The host owns a
polling child scope whose Effect fiber sequences the initial two-second wait,
the alive pass and the next two-second wait. Repeated `startPolling` calls do
not create additional pollers. A foreign-timer adapter clears its timer on
interruption; the active-poll adapter's finalizer joins the actual Promise,
including adapter observations, durable state mutation and ordered narration.
There is no parallel pending-poll Promise/timer shutdown registry.

Both root disposal and `host.stop()` close the same host scope. Admission and
parked mail close synchronously; result-phase starting identities settle;
presence stops. Terminal retirement starts after the polling scope drains.
Every stop caller, including a reentrant call from a foreign cleanup callback,
receives that scope's same cached Promise. Terminal retirement still runs if
the poll drain fails.

The existing global concurrency limit of eight, five-second adapter deadlines,
incarnation checks, context-ordered narration and terminal-operation custody
algorithms remain in place. The explicit boot `pollOnce` remains awaited by
`reconcileBeforeServing`; the scheduled poll is the migrated owner. The public
SDK and its plain async/await contract are unchanged. `docs/rebuild-plan.md`
was checked; this adds no product vocabulary or public architecture decision.

## Construction and test ownership

All 42 existing constructor calls in the 14 inventoried caller files now pass
an explicit scope. Bootstrap preserves the existing local `services` versus
remote `sessions` phase. Manual root registration of `sessions.stop` was removed
where the scoped constructor replaces it. Existing runtime fixtures are reused.
The four previously unowned fixture files (session host, session mail, procedures,
phone gateway arm) have test runtimes and joined teardown before writer closure.
Template cleanup also stops sessions before closing its writer.

Two old session test fakes needed honest retirement now that fixture teardown
owns every host: the silent startup uses the existing cancellable gate fixture,
and the held failed-revive cleanup has an explicit release in `finally`.
No new spies or process-global replacements were introduced.

The new tests cover root disposal before the first poll, repeated start,
stale timer callbacks, synchronous parked-mail drain, reentrant stop identity,
a held alive result followed by a held state commit, and pending terminal
retirement waiting behind that commit. Existing timeout-wave and terminal
custody tests remain the behavior guardrail.

## Verification and provenance

Before-file SHA-256 values, source copies, per-file incremental diffs and command
logs are captured under `/private/tmp/tend-session-poll-ownership-20260905a`.
Those incremental diffs preserve unrelated unmerged configuration/public work
already present in the shared checkout.

- Baseline session/mail/runtime: **161 pass, 0 fail, 505 assertions**.
- New ownership checks failed first for duplicate polling and premature root
  disposal, then passed after implementation.
- Final session/mail/runtime: **163 pass, 0 fail, 519 assertions**.
- Local acceptance: **40 pass, 0 fail, 335 assertions** across 12 files.
- Core, UI and example type checks: pass.
- Dependency boundaries: **319 modules**, pass.
- Broad constructor/boot caller verification: **349 pass, 0 fail, 2,721 assertions** across 10 files.

The first socket-dependent runs encountered sandbox `EPERM` on temporary local
listeners. They are environmental failures; authorized reruns use local Unix
socket/loopback access. Acceptance and the complete caller suite passed on those reruns. No installed Tend state,
authentication, native build, simulator, browser, dependency install, release or
external publication was used for this slice.

The preceding results describe the author handoff. Subsequent coordinator
verification and the acceptance correction are recorded below; the larger
runtime migration remains open.


## Final candidate and completion-recovery correction

The coordinator assembled the 16 session-scope files on merged main `c2540d5b`
from verified before/after hashes. An enabled acceptance run then failed in
`file-authoring.test.ts`: both obsolete and fresh completion calls returned 400.
An isolated real-LSP/managed-work reproducer traced this to process-group
`SIGTERM` returning `EPERM` after the leader exited. The acceptance world does
not start scheduled polling; this was a separate managed-cleanup failure exposed
by the final gate, not evidence of a polling-fiber failure.

The authored TypeScript helper now captures its immutable positive PID and
retires its group within the existing two-second cleanup budget. `EPERM` remains
unresolved, suppresses further termination signals, and only eventual `ESRCH`
permits recovery. Persistent permission ambiguity retains the original error.
Normal live descendants still receive TERM/KILL escalation, and successful
retirement joins the child exit and both stream drains. The two helper files
and diagnostic-only acceptance assertion change are included in this candidate.

Real zombie-group regressions failed against the original cleanup, then passed
with the correction. The final helper suite passes **8 tests, 37 assertions**,
including persistent ambiguity and a live descendant ignoring TERM. The earlier
timing probe repeated zero-gap requests because Bun reset its module counter;
it is not varied-gap coverage. The deterministic process fixtures are the
regression proof.

One scoped Claude cleanup pass removed an unused child field and duplicate test
fixture helpers without changing retirement behavior. Independent review cleared
the final three-file correction and verified the original 16 session files stayed
unchanged. No repeated cleanup was performed.

Final combined candidate evidence:

- Plain Bun 1.3.5 suite: **3,346 pass, 68 opt-in skips, zero failures**,
  16,423 assertions across 268 files, 617.09 seconds.
- Enabled acceptance: **40 pass, zero failures, 335 assertions** across 12 files,
  72.05 seconds, including newest-version completion recovery.
- Core, UI and example type checks: pass.
- Final 310 dependency boundaries and desktop/mobile/sidecar builds: pass.

Logs are `/private/tmp/tend-session-poll-candidate-final-full-tests.log`,
`/private/tmp/tend-session-poll-candidate-enabled-corrected.log` and
`/private/tmp/tend-session-poll-candidate-final-types.log`. The exact correction
is retained in `/private/tmp/tend-completion-final-after-cleanup`. EFF-04 and
EFF-05 remain open; this does not establish native or complete runtime coverage.
