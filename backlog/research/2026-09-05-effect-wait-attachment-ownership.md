# Mail wait ownership — first EFF-04 wait/attachment slice

This bounded slice advances [EFF-04](../effect-runtime/issues/04-session-and-stream-lifetimes.md).
It owns only `sessions/session-mail.ts`, its tests, the one constructor argument
in `sessions/session-host.ts`, and this report. EFF-04 and EFF-05 remain open.
The conversation owner retains the ticket and its separate implementation.

## Ownership and preserved behavior

`createSessionMail` requires the caller's existing `DaemonScope`. Its child
scope owns the committed-document subscription; each parked wait owns a child
scope with its timeout handle and abort listener. An answer, cancellation or
timeout chooses the wait's first outcome and closes that same child. Closing
the mail owner instead selects the existing shutdown refusal for outstanding
waits. There is no separate draining flag or manual shutdown iteration over
the waiter registry.

Scope admission closes immediately. Each wait's close callback removes its
predicate from the committed-document index and settles its result synchronously;
registered finalizers clear the actual timer and abort listener. The returned
Promise joins the child's scope drain. The session host still calls mail drain
in its existing synchronous admission callback before terminal retirement; the
polling gate, pending-spawn custody and orphan retirement implementation are
unchanged. The complete `session-host.ts` delta is the `scope` constructor
argument.

The waiter Set remains an index of domain predicates to evaluate against each
committed document. It is not a second resource lifetime: successful completion,
cancellation and owner shutdown all retire through the same scope. The selected
outcome records the first domain event, so a stale callback cannot replace it.
The per-recipient wake Map still coalesces ordinary post-commit revive calls;
this slice does not redefine send, wake, mailbox persistence or terminal custody.

A standing answer still wins before shutdown or an already-aborted caller is
examined and allocates no timer. An unsatisfied wait refuses once its scope
stops accepting. The registration reread remains after the listener is attached,
so it continues to check committed state after admission. Tests preserve all
ordered pairs of message, timeout, abort and drain settlement. Default ten-minute
and maximum two-hour waits, mail body/count/byte bounds and page limits are
unchanged, as are SDK and wire types.

## Timer acquisition and failure

The wait's scope and finalizers are installed before calling the injected timer
adapter. That synchronous foreign call may invoke its callback, abort the caller
or close the owner before returning a handle. Such a wait is already settled;
its late handle is cleared immediately and no abort listener is installed. When
caller cancellation happens inside timer acquisition, the post-registration
signal check observes it rather than parking until the timeout.

A timer-acquisition exception settles the partially admitted wait with that
original error and closes its scope. It leaves neither a parked predicate nor
an active child after drainage. These are explicit timer-boundary regressions,
not process-global spies or replacements of the durable writer. The fixtures
use private state directories, the real state writer and session host, injected
terminal/timer boundaries, and the shared daemon runtime.

## Verification and provenance

`/private/tmp/tend-eff04-mail-waits-20260906a` holds exact before bytes and
SHA-256 values, after bytes, incremental patches and verification logs. The
before manifest includes absence of this new report. Incremental extraction
preserves the previously reviewed session polling and terminal custody changes.
All executions use `/opt/homebrew/bin/bun`, version 1.3.5.

- Baseline mail/session/terminal/runtime: **175 pass, 0 fail, 624 assertions**.
- Red mail run: **46 pass, 5 fail**. Failures prove absent direct root custody,
  late timer cleanup after abort/timeout/shutdown, and a parked predicate left
  after timer acquisition throws.
- Final mail/session/terminal/runtime/procedure checks: **233 pass, 0 fail,
  1,049 assertions**, across five files. This includes twenty owner lifetimes
  and two hundred waits with all timer handles cleared and owner children drained.
- Core, UI and example type checks: pass.
- Dependency boundaries: **322 source modules**, pass.

The churn test proves lifecycle retirement, not heap or performance behavior.
No complete-suite, device, native or cross-platform acceptance claim is made by
this focused handoff. No installed Tend state, dependency installation, real
terminal process, external publication or cleanup pass was used. The frozen
slice returns to root for its one cleanup and independent review.

`docs/rebuild-plan.md` and the daemon runtime ADR were checked. This implements
the existing internal lifecycle boundary and adds no product vocabulary, public
API or architecture decision requiring an amendment.

## Remaining owner inventory

The completed session poll and terminal custody slices remain complete within
their recorded bounds; they are not evidence that the whole EFF-04 ticket is done.
Remaining parts of this owner group are:

- PTY attachment admission/acquisition, device-bound leases, heartbeat lifetime
  and actual attach-client retirement in `sessions/terminal-attachments.ts`,
  plus its `transport/attachment-routes.ts` and server integration. Keep the
  product limits and process cleanup semantics explicit.
- Server stream subscriptions, admitted proxy acquisitions and joined reader
  cancellation in `transport/daemon-server.ts`; actual forwarded-reader
  cancellation and lock release in `transport/daemon-channel-client.ts`.
- Framed answer acquisition and joined cancellation in `transport/answer-frames.ts`
  with deliberately scoped `phone/sealed-door.ts` and `phone/relay-link.ts`
  integration. Synchronous cancellation signaling is not proof of joined cleanup.

Record **EFF-05**, outside this slice, for `sessions/board-presence.ts` birth and
periodic sweep lifetimes and `sessions/inbox.ts` reconciliation subscription/work.
Their existing stop hooks do not constitute completed scoped migration. General
RPC/invocation bookkeeping, remaining phone/device/relay owners and durable-writer
inventory also retain EFF-05's final closure audit. The separate conversation
implementation and shared sidecar/server fixture wiring must be integrated by
one owner; this slice changes none of those files or the EFF-04 ticket.


## Final isolated candidate gates

The candidate on remote-publication parent `859a1eb0` passed its final full
suite: **3,422 passed, 68 skipped, zero failures, 17,133 assertions** across
273 files. Enabled acceptance passed **44 tests / 400 assertions**; all three
type projects, dependency checks, desktop/mobile builds and the sidecar build
passed. Logs use `/private/tmp/tend-mail-waits-candidate-` (`full-final.log`,
`acceptance.log`, `types.log`, `deps.log`, `builds.log`).

The first full run retained two mobile artifact shell-test deadline failures
while native compilation overlapped. They passed in isolation and both later
full runs with native/build work paused. The next full run exposed a separate
dialog-test publication race: the transcript arrived before the durable board
summary. The exact already-reviewed conversation predicate now waits for both,
retaining every original assertion. That fifth candidate path passed 22 host
tests / 93 assertions, core types, and independent delta review before the final
full run. All earlier failure logs remain available; no timeout was loosened
and no failing assertion was removed.

The Worker fixture's existing `bunx` invocation reported downloading two cached
tool packages during verification. This is recorded as a no-install constraint
violation; future runs require a no-install tool invocation before proceeding.
It does not alter the reported test results. This report does not claim any
additional whole-ticket closure, Linux/DevBox, native or physical evidence.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*
