# Terminal custody ownership — second EFF-04 session slice

This bounded slice advances [EFF-04](../effect-runtime/issues/04-session-and-stream-lifetimes.md)
after the [session polling slice](2026-09-05-session-poll-ownership.md).
EFF-04 and EFF-05 remain open. The approved scope is nine paths: the daemon
runtime, terminal runtime and session host with their tests; this report; and
the two lifecycle acceptance fixture files needed to correct a demonstrated
notification race encountered at the acceptance gate.

## Ownership and ordering

`createTerminalRuntime` now requires its caller's `DaemonScope`. A terminal
scope owns pending operation scopes and the final orphan reconciliation pass.
Each operation's scope and finalizer are installed before calling the foreign
terminal's synchronous `spawn`, so even reentrant root shutdown joins its
eventual acquisition. A short acquisition handoff resolves when that call
returns or throws; it does not remain as a parallel operation lifetime.

Scope closure replaces the pending-spawn lifecycle resolvers, pending-operation
drain set, separate admission flag and cached terminal stop Promise. Explicit
retirement invokes the adapter's admission closure synchronously, then joins
the operation scope's bounded resource cleanup. Reentrant retirement shares
the same closure and does not invoke the adapter twice.

The existing plain domain phases remain explicit. A committing operation waits
for its durable acceptance or refusal. The session writer's publication
callback accepts the operation, releases its reservation and detaches custody;
shutdown does not retire an accepted terminal. Refused publication closes the
starting credential and retires the unaccepted process.

The internal `DaemonScope.child` adapter accepts an optional before-drain gate.
Admission closes immediately, including descendant `accepting` checks, while
that scope's finalizer drain waits for the gate. Explicitly closing a descendant
does not wait for an ancestor's gate. Default child behavior is unchanged;
cached and reentrant close calls still share one Promise. A rejected or throwing
gate still drains children and retains both the gate and cleanup failures.

The session host uses this gate to join its existing polling scope before
shutdown starts pending terminal retirement. The first slice's alive observation,
durable death-write and narration ordering remains intact. Explicit cleanup
for a refused spawn can finish while the shutdown poll gate is held, which is
required by the existing credential-settlement race.

## Resource facts retained

The orphan ledger still records the exact terminal instance and session ID,
capacity reservations, retry count, poll-based backoff, exhaustion, active
cleanup and last failure. These identify resources and enforce cleanup policy;
scope completion cannot substitute for them. Pending operation cleanup finishes
before the terminal owner joins active orphan attempts and runs its final pass.

Adapter calls retain their five-second bounds, orphan attempts retain the
existing concurrency and retry limits, and rejected cleanup remains diagnosed.
An inconclusive retirement without a process identity retains its evidence and
capacity reservation without indefinitely holding shutdown. Its later identity
is still reconciled through the existing bounded path, even after scope closure;
that path neither acquires new scopes nor reopens process admission. A bounded
drain returning does not assert that an unresolved external resource is gone.

## Acceptance fixture correction

The first enabled acceptance run failed the resting-Worker notification check:
after `workers.inspect`, the supervisor mailbox contained zero messages instead
of one. The isolated scenario subsequently passed, so that rerun was not treated
as resolution. A deterministic reproduction used the actual lifecycle fixture
and durable store: the loop persisted `restNotifiedAt`, then waited at mail
delivery; concurrent inspect observed the claim and returned with an empty
mailbox. Releasing the loop's send produced the missing message.

The approved fixture correction serializes reconciliation within each authored
fixture owner. Loop and inspect calls join entered delivery and each queued
call retains its own props. The returned operation preserves its own failure;
the queue can process later calls after rejection. A new fixture owner has its
own queue. The existing mailbox assertions were not changed.

The durable claim semantics remain unchanged. A send failure or restart after
`restNotifiedAt` persists but before mail commits can still suppress that rest
episode's notification. This slice does not introduce a durable delivery
protocol or claim rollback; that separate ambiguity is explicitly retained.

## Evidence and inventory

The bundle at `/private/tmp/tend-terminal-custody-20260905a` holds before-file
hashes and copies, incremental diffs, deterministic reproduction and test logs.
The first six source/test files were captured before editing; the two fixture
files were captured separately when their scope was approved. The report was
new. Incremental extraction preserves unrelated work in the shared checkout.

The baseline session/mail/runtime suite passed 163 tests and 519 assertions.
That initial shell resolved Bun 1.3.2; its baseline and early red logs are
supplemental. Final gates use the installed Bun 1.3.5 executable at
`/opt/homebrew/bin/bun`, as required by the repository.

- Three runtime gate tests failed before implementation, then the runtime suite
  passed 17 tests and 59 assertions.
- Three direct terminal custody tests first failed because root disposal did
  not own terminal retirement or the committing decision.
- The new fixture held-send test failed before serialization; all six fixture
  tests then passed. They cover queued snapshots, failure recovery and owner
  isolation as well as the existing store, Git workspace and program behavior.
- Final runtime/session/mail/terminal/fixture checks: **181 pass, 0 fail,
  655 assertions**, across five files.
- Broad constructor and hosting callers: **337 pass, 0 fail, 2,652 assertions**,
  across ten files.
- Core, UI and example type checks: pass. Dependency boundaries: **322 source
  modules**, pass.
- Final shared-tree enabled acceptance: **43 pass, 1 fail, 375 assertions**,
  across thirteen files. The original scenarios, the corrected resting-Worker
  check and the new fixture tests passed. The concurrently added remote-source
  publication scenario failed at its line 155 after retries with `Publication
  custody is busy; retry the same request.` Its separate implementation owner
  has the failure and log; this is not a green full acceptance gate. Root's
  isolated terminal candidate establishes this frozen slice's own result below.
- Twenty terminal-owner cycles exercise 200 accepted/refused operations with
  capacity one. Drained owner scopes detach, reservations remain reusable, and
  the 100 accepted terminal identities remain live after root disposal. This is
  behavioral resource evidence, not a performance or retained-heap benchmark.

The first broad sandbox run encountered `EPERM` at a temporary Unix listener
and was stopped. Authorized local-socket reruns use Bun 1.3.5. No installed Tend
state, installation, external publication, dependency change or native build
was used.

This removes the terminal pending-operation lifetime registry and places final
orphan draining under the shared owner. The ledger, commit decision and foreign
deadline/late-result adapters remain explicit. Conversation ownership,
mail/attachment/stream owners, other handle/lifecycle orchestration and the
remaining full runtime inventory keep their separately scoped work.

`docs/rebuild-plan.md` and both runtime ownership ADRs were checked. This
implements their existing ownership boundary; it adds no domain vocabulary,
SDK/wire capability or new source of truth. The scoped report records the
internal sequencing adapter; no product contract or ADR amendment is needed.

## Final isolated candidate verification

The candidate at `/private/tmp/tend-terminal-custody-candidate` starts from the
reviewed session-polling PR commit `03c56d7ff60f459a8c9af4412be0bc9f3657b6f5`.
All nine before hashes matched that base, and the copied implementation/test
files match the frozen after hashes. The single Claude cleanup made no changes;
independent Astra Medium review found no substantive source blocker.

- Plain Bun 1.3.5 suite: **3,361 pass, 68 platform/opt-in skips, 0 fail**,
  16,543 assertions across 269 files, 736.99 seconds. Log:
  `/private/tmp/tend-terminal-custody-candidate-full.log`.
- Enabled acceptance: **43 pass, 0 fail**, 349 assertions across 12 files,
  90.73 seconds. Log: `/private/tmp/tend-terminal-custody-candidate-acceptance.log`.
- All three type projects, dependency boundaries, desktop/mobile and sidecar
  builds pass on that isolated candidate.

The shared-tree remote publication failure above was not removed or skipped to
obtain this result; that separate unfinished slice is absent from this candidate.
The candidate evidence proves this bounded ownership change, not completion of
the remaining EFF-04/EFF-05 inventory or integrated device acceptance. PR
integration remains pending and must use the approved rebase workflow.
