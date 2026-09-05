# EFF-03: activation, loop and managed-work lifetimes

2026-09-05. The activation/loop slice was independently reviewed before the
managed-work vertical below. The public authored async/await surface is unchanged;
The shared runtime/activation/managed-work group has since completed its single
Claude cleanup and clean independent final review; see the
[final runtime evidence](2026-09-05-effect-daemon-runtime.md#single-cleanup-pass-and-final-review).
Ticket closure still awaits the assembled PR and its final gates. Historical
entries below retain the state at their original checkpoint.

## Ownership

The bootstrap runtime now supplies internal hosting child scopes. Each hosting
owner owns activation scopes; each activation owns its loop scope/fiber and
starts the existing managed-work retirement before joining loop cleanup.
Synchronous admission, revocation and teardown initiation remain ordinary small
callbacks. Effect scopes own the drains, cancellation and removal of completed
children. No independent context runtime or fallback runtime was introduced.

A child keeps its parent registration until actual resource cleanup completes.
This matters because a repeated raw Effect `Scope.close` does not join an earlier
in-progress close. Successful children detach; failed cleanup remains reachable
through parent disposal. Singleton errors retain their identity; sibling cleanup
failures remain aggregated rather than disappearing through `Cause.squash`.
Fiber custody is registered before synchronous startup can reenter retirement.
Root admission closure applies while earlier dependency layers are still draining.
Ancestor admission closure also applies immediately during synchronous cleanup,
before a descendant's own retirement callback runs.

One loop fiber sequences authored completion, narration and the next delay. The
foreign timer bridge remains injectable for existing deterministic tests; Effect
owns cancellation and scheduler recovery. Both authored runs and queued narration
join their actual Promise when interrupted. The existing backoff, fresh props,
post-publication first turn and no-healthy-snapshot-write behavior remain.

Hosting prepares candidates before persistence, installs at the synchronous
commit handoff, and starts afterward. Failed preparations/publications close
uncommitted candidate scopes. Matching activation graphs retain their resources.
The old hosting retirement Set and bounded failure array are removed; child
scopes preserve replaced generations and their failures. Deferred start after
root admission closes is inert rather than throwing after an accepted commit.

## Changed paths

- `apps/daemon/src/runtime/daemon-runtime.ts` and its test.
- `apps/daemon/src/contexts/context-activation.ts` and its test.
- `apps/daemon/src/contexts/loop-host.ts` and its test.
- `apps/daemon/src/contexts/context-hosting.ts` and its test.
- `examples/contexts/command.test.ts` for explicit runtime ownership.
- This report.

No managed-work changes belonged to the first slice. Neither slice changes the
public SDK, frontend, dependencies or installed configuration.

## Verification

Bun 1.3.5:

- Full scoped activation/loop/hosting/runtime/command group: **123 pass,
  656 assertions**, five files (`/private/tmp/tend-eff03-final-lifetimes.log`).
- Additional interrupted-fiber multi-release proof plus core lifetime group:
  **29 pass, 86 assertions**, three files
  (`/private/tmp/tend-eff03-final-core.log`).
- New runtime admission and synchronous-start reentry tests were observed red
  before repair. Existing cadence, failure narration, failed reload, exact
  publication and managed-retirement unblocking proofs remain in those groups.
- Root disposal preserves dependency ordering; 100 completed child scopes and
  50 completed activations detach. Failed preparation starts no authored loop.
- Dependency check passed across **310 source modules**.

One ordering test now awaits the first fiber entry after explicitly firing its
timer; it still proves subscriber publication and the retained receipt precede
authored execution. Expected retired-loop failures are also asserted at root
disposal, because the root now owns those failures instead of losing them when
hosting has already reported them.

Final ancestor-admission regression was observed red before repair; the final
five-file run passed with **125 tests and 667 assertions**
(`/private/tmp/tend-eff03-ancestor-green.log`). Short
reload checks passed with 4 tests and 19 assertions. Core TypeScript and scoped
diff whitespace checks passed. Independent review of the frozen code found no
remaining substantive issue after the reported fixes. The lead's combined run
passes 3,076 tests, all type/dependency checks and desktop/mobile-web/sidecar
builds; final acceptance passes 33 tests. These are historical source-tree results; assembled checks are in the [candidate verification and historical-evidence distinction](2026-09-05-runtime-candidate-verification.md).
Native/provider evidence and the backend cleanup gate remain outstanding.

## Managed-work vertical

The activation passes its existing daemon scope and a stable retirement error
into managed-work. Each admitted operation registers a child fiber before
calling synchronous author code. Parent shutdown therefore owns even a start
that reenters retirement before returning its teardown. Completed operations
detach from their still-open activation; retirement no longer carries an active
Set, starting counter, start-drain callback or Promise.race timer.

The small synchronous adapter keeps only the result-versus-retirement winner,
returned start slot and exactly-once teardown initiation. The winning callback
starts teardown synchronously. An uninterruptible owned driver joins the bounded
cleanup; its cleanup and clock waits are interruptible so the timeout can discard
the foreign wait. Late rejection remains observed. Production uses Effect's
clock; the existing optional timer seam is a small cancellation adapter for
deterministic tests, avoiding a new runtime API solely to install TestClock.

Fulfilled work still refuses with the sanitized teardown error when cleanup
fails. A rejected result or retirement keeps its exact original error and emits
only the existing secondary diagnostic. Cross-realm Promise assimilation and
synchronous start-shape validation remain. Retirement memoizes its returned
promise before any teardown callback can reenter it.

Drawing-only `makeTendHandle` calls no longer create an unowned managed scope.
They can draw normally and refuse managed operations without starting a resource;
real activation handles always receive an owner. Only tests that actually manage
work needed new owned constructors. Loop-host and session-host test constructors
needed no changes.

Additional changed paths: `contexts/managed-work.ts` and its test;
`sessions/tend-handle.ts` and its test. This vertical also changes the existing
activation injection, command-example test constructor and this report.

Verification on Bun 1.3.5:

- The nine existing managed-work tests passed before implementation; two new
  parent-custody/reentrant-retirement regressions failed before the repair.
- Final focused managed/activation/handle/command group: **57 pass, 266
  assertions** (`/private/tmp/tend-eff03-managed-core.log`).
- Tests prove root shutdown joins until the five-second clock bound, the
  production Effect clock works without the adapter, successful cleanup cancels
  a losing timer, late cleanup rejection remains observed, a throwing reentrant
  start releases custody, ancestor closure blocks later descendants, and 100
  completed jobs detach while their activation stays open.
- Final seven-file caller group: **274 pass, 1,257 assertions**
  (`/private/tmp/tend-eff03-managed-final.log`). Core TypeScript and scoped diff
  whitespace checks passed; dependency boundaries passed across 310 source modules.

No full-suite, native, provider or independent-review result is claimed for this
second vertical by its author.

Independent review found an invalid-start rejection hole: an async start could
return a rejected Promise while the shape refusal left that rejection unobserved.
The repair observes native Promise handles through the built-in `then` method,
including cross-realm handles and malformed own-data result fields, without
awaiting them or executing arbitrary thenables/getters. Original validation
errors remain primary. A fresh-process regression was observed red, then the
four-file group passed **58 tests and 269 assertions**
(`/private/tmp/tend-eff03-managed-invalid-green.log`). Scoped repair TypeScript
and whitespace passed. The concurrent full core-type run encountered only new
CB-02 test imports awaiting their implementations; the lead was notified.
Independent re-review accompanies the handoff.
