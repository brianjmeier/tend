# Conversation ownership — EFF-04 bounded pass

Date: 2026-09-05
Status: independently reviewed; integrated candidate verification pending

This pass covers the conversation host, Pi child adapter, correlated RPC waits,
stdout/stderr readers, stdin flushes, transcript reconciliation, summary work,
and host subscriptions. It consumes the daemon's existing `DaemonScope`; it does
not change the authoring SDK, wire envelopes, renderer state, transport ownership,
session terminal custody, mail waits, or PTY attachment ownership. EFF-04 remains
open for those other owners and final integrated verification.

## Ownership decisions

The daemon service scope owns one conversation feature scope. Its children own
admitted public operations, process incarnations, and subscriptions. An incarnation
is acquired before entering the foreign spawn boundary and before probing Pi.
Spawn rejection, seeding rejection, explicit rest, natural death, and daemon
shutdown all retire the same incarnation scope.

`PiRpcClient.exited` remains a death notification. It settles before fabricated
negative answers for correlated requests. `closed` and `close()` represent joined
process/IO retirement, including reader cancellation and lock release, stdin end,
and every admitted flush. Shutdown sends TERM and retains the existing two-second
KILL escalation. A request timeout retires only that wait; its late response still
falls through as an event. Actual process death remains required for custody;
signal delivery alone cannot report successful cleanup.

The per-session FIFO remains plain domain ordering. Admitted operations enter it
with their original synchronous ordering; after an earlier operation drains, a
queued operation rechecks shutdown admission. Prompt, abort, and dialog response
retain their existing bypasses. Scope jobs join the already-admitted asynchronous
work. They do not create a second dispatcher or impose one global session queue.

Transcript epoch and reconciliation-generation checks remain plain TypeScript.
Summary/reconciliation/exit jobs and event subscriptions now belong to their
incarnation. Session subscriptions belong to the feature so they survive rest and
revive. Cancellation removes a registration immediately; deletion sends `end`
before closing registrations. Daemon shutdown removes subscriptions without
inventing a conversation-deletion event.

The feature closes admission and retires children before publishing daemon-rested
records while the writer remains available. Failed custody remains a failed
shutdown and prevents that clean-rest publication. Other children are still
drained. Existing source-file retention on uncertain commits and retryable
post-kill cleanup are preserved.

## Completion map and evidence

| Owner / invariant | Evidence |
| --- | --- |
| Pending spawn and first probe | Root shutdown during a held probe removes the unadopted record and joins the actual process; reentrant shutdown inside the spawn callback still takes custody. |
| TERM/KILL escalation | A private TERM-resistant child refuses its probe; refusal returns only after escalation and actual exit. |
| Process death vs. joined IO | Held stdin flush permits death and negative request answers while `close()` remains pending; both native readers are unlocked after release. |
| Failure propagation | Reader-cancel failure, ordered write/end failures, and failed exit observation remain failed child/root closes. Host failure retains the uncertain record while draining its other child. |
| Correlated requests | Timeout does not kill the process and a late response remains an event. Existing fake-Pi request behavior stays green. |
| Stream framing | LF/CRLF, Unicode separators inside JSON, malformed lines, final unterminated bytes, and a line exceeding 32 MiB are exercised against a real private child. |
| Control ordering | Held compaction preserves per-session FIFO; another session and abort proceed; shutdown refuses queued controls and joins active compaction. |
| Reconciliation | A deliberately late older message read cannot replace the newer whole transcript. |
| Subscriptions and epochs | Repeated unsubscribe is harmless; cancelled listeners stop receiving events; standing listeners follow revive epochs; root retirement releases feature children. |
| Relay and coalescing | Existing coalescing tests remain green; cancellation discards pending epoch paint; real temporary Unix-socket relay covers cancellation, reconnect, revive, and `end` before EOF. |
| Repeated retirement | Eight real child cycles release native reader locks and return the parent scope's active child count to zero. This is lifecycle evidence, not a heap or throughput benchmark. |
| Daemon integration | Sidecar, boot-revive, and acceptance lifecycle tests exercise the required service-scope wiring. |

Verification used Bun 1.3.5. The focused run passed 65 tests with 268 assertions;
the real-Pi test was explicitly excluded. The relay/bootstrap/lifecycle run passed
27 tests with 149 assertions using private temporary Unix sockets. Core, UI, and
examples TypeScript checks, dependency boundaries, and the sidecar build passed.
No installed Pi, model service, daily-driver
configuration, global process replacement, or external deployment was used.

The test-only process boundary wraps actual Bun subprocesses to hold or reject
foreign IO/exit observations. It does not replace the RPC client or mutate global
process APIs. Private lifecycle control directories are removed after their owned
children are joined.

## Remaining work

Independent review and the parent's cleanup pass precede acceptance. Terminal,
mail, PTY, and transport-reader owners remain tracked in EFF-04; broader performance
fixtures and integrated lifecycle sweeps remain separate evidence gates. This pass
does not close the entire ticket.


The single internal cleanup found no worthwhile changes. Independent correctness
review then identified an unrelated-scope assertion in the subscription-churn
test. The fixture now returns the actual host owner, proves it is populated, and
checks its retirement after both host stop and root close. The old unrelated-owner
variant failed the meaningful assertion; both corrected variants passed with
12 assertions, and core types passed again. The reviewer verified the exact
corrected test hash and the other twelve unchanged files, and closed the finding.
Final reviewed source is frozen at
`/private/tmp/tend-eff04-conversation-after-review`. Isolated assembly must include
the previously reviewed guidance-file prerequisite before claiming integrated
verification. No additional cleanup was performed.


Integrated verification completed on 2026-09-06 in the isolated Conversation
candidate, based on guidance foundation commit
`0b4a33141493208cedd37aff9534de96e6f0087d`. Independent assembly review confirmed
the thirteen-path projection and retained foundation changes. Fresh core, UI and
examples type checks, dependency boundaries, and desktop, mobile and sidecar
builds passed. Enabled acceptance passed 44 tests with 400 assertions. The full
suite passed 3,452 tests, skipped 68, and failed none, with 17,288 assertions
across 275 files in 733.66 seconds. Both runs used Bun 1.3.5 with
`TEND_TEST_NO_INSTALL=1`; the full suite had `TEND_ACCEPTANCE` unset. All thirteen
reviewed hashes remained unchanged through verification; only this final evidence
paragraph was appended afterward. Fresh gate logs and manifests are retained in
`/private/tmp/tend-conversation-ownership-gates-20260906a` and
`/private/tmp/tend-conversation-ownership-full-20260906a`. No additional cleanup
was performed. Remaining PTY and transport-reader work continues separately under
EFF-04; this verified conversation slice does not close the whole ticket.
