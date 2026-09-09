# CB-02: hosting admission and complete claims checkpoint

This is the host-only prerequisite for canonical source publication. It adds no
publisher, journal transition, SDK surface, bootstrap wiring or native change.
Canonical create/replace and recovery remain unimplemented.

## Decisions

The existing hosting lifetime now owns one serialized admission chain for
reconciliation, explicit reload (including retained already-active receipts),
and machine-pin release. Polls still coalesce through their existing single
flight; a release runs its own reconciliation inside its admitted operation,
rather than joining an older poll or enqueuing behind itself. Explicit stop and
root disposal close admission and join accepted work. Stop settles the pass,
admission drain and activation cleanup before selecting failures.

Declaration collection is separated from activation, remote sync and retirement.
A queued reload refreshes the complete discovery set and durable remote claims
before checking its captured target. Evaluation no longer removes activation
pins; ordinary reconciliation owns that step. Removed directories are rejected
as reload targets; their existing removal publication behavior remains intact.

One claim collector is used by reconciliation, world projection and reload
validation. It unions current declarations, durable remote source claims,
retained active/restored generations, current delegated identity, and the exact
captured reload target when there is one. Evidence for the same source name is
one claimant. A pending rename or failed evaluation cannot erase the last-good
identity, even with zero sessions. Absent stale delegated directory metadata is
not a discovered declaration; real remote custody remains an independent durable
claim. This distinction preserves ordinary directory renames.

Reload retains its originally captured config, identity, controller/view pair,
and transport. A later declaration informs collision checks and later discovery;
it does not substitute its transport or erase the captured target's own claim.
Both the current and destination identities must be unambiguous.

These are internal hosting changes under the existing duplicate/last-good and
exact-reload contract in `docs/rebuild-plan.md`. That domain/architecture impact
was checked. A canonical publication/recovery decision and its contract amendment
remain for the next integration slice, not established by this checkpoint.

## Behavior evidence

The unmodified hosting baseline passed **89 tests, 595 assertions** with packaged
Bun 1.3.5. New tests first reproduced these missing invariants:

- a queued reload ignored a new durable competing claim without another poll;
- an active zero-session identity could escape its collision through a pending
  rename;
- pin release overtook a held coalesced poll;
- fresh source with an SSH transport displaced a captured local reload pair;
- a captured intermediate identity disappeared from the claim union after a
  newer on-disk rename, allowing a durable competitor.

Additional checks cover failed-source last-good identity, root-disposal joining,
and release-owned reconciliation with and without shutdown. Existing concurrent
reload, removal, receipt and resource-drain tests remain.

Three existing queued-reload tests previously waited for the new view to build
*before* releasing a held writer: newer passing pair, cross-directory ID claim,
and newer ID change. That ordering contradicts serialized admission. They now
assert the newer view is not yet available before releasing the writer. Their
final exact receipt, active identity/title, pending version, and duplicate refusal
assertions are unchanged. The original remote-directory rename assertion exposed
an over-broad absent delegated claim during development; that implementation was
corrected, and the test was not weakened.

## Verification

Final results are recorded below after the frozen-source run. Logs:

- `/private/tmp/tend-host-admission-baseline.log`
- `/private/tmp/tend-host-admission-red.log`
- `/private/tmp/tend-host-admission-transport-{red,green}.log`
- `/private/tmp/tend-host-admission-captured-claim-red.log`
- `/private/tmp/tend-host-admission-final.log`
- `/private/tmp/tend-host-admission-final-types.log`
- `/private/tmp/tend-host-admission-deps.log`
- `/private/tmp/tend-host-admission-adjacent.log`

The adjacent remote-hosting and daemon-boot group passed **37 tests, 144
assertions** before the final captured-target projection refinements. Dependency
boundaries passed across **315 modules**. No installed configuration, external
machine, UI, full acceptance suite or native build was used.

Owned paths are `apps/daemon/src/contexts/context-hosting.ts`, its colocated test,
and this report. Independent review and the integration owner's combined gates
remain required. Future canonical publication still needs destination custody,
bounded durable replacement/recovery and boot-before-discovery wiring. This
admission chain coordinates Tend operations; it is not a filesystem lock against
arbitrary external editors.

Frozen-source packaged Bun 1.3.5: **97 hosting tests pass, zero failures, 525
assertions**. Final core types, dependency boundaries (315 modules), and owned-path
whitespace checks pass. The smaller assertion total versus the baseline reflects
removing repeated assertions inside the three polling waits, not deleted final
behavior assertions. Independent review is pending; this is an implementation
checkpoint, not CB-02 completion.

## Independent review correction

Review found a stranded boot milestone: root disposal closes runtime admission
before the hosting phase begins. With services cleanup held, `stopped` was still
false, so `reconcileBeforeServing` created its milestone while `runSingleFlight`
refused to execute the callback that settles it. A regression holds services
cleanup and calls reconciliation immediately after root disposal; it reproduced
the unsettled promise before the fix.

`reconcileBeforeServing` now checks the hosting scope's admission before creating
that promise. The focused boot/root shutdown group passes (2 tests). Logs:
`/private/tmp/tend-host-admission-review-red.log` and
`/private/tmp/tend-host-admission-review-green.log`. The full post-review run is
`/private/tmp/tend-host-admission-review-final.log` and core types are recorded in
`/private/tmp/tend-host-admission-review-types.log`.

Post-review packaged Bun 1.3.5: **98 hosting tests pass, zero failures, 530
assertions**. Independent review is clean after the boot guard. The post-review
core type check reports only a concurrent acceptance-fixture error outside this
checkpoint: `tests/acceptance/fixtures/idle-process.ts:2`, TS1375 (top-level await
in a file without a module declaration). The integration owner was notified;
this error is not a clean combined type gate. Source is frozen for the required
single cleanup pass and subsequent integration verification.

## Single cleanup and final coordinator verification

The authorized one-pass Claude cleanup completed. Independent delta review
preserved one fresh remote-ownership read after awaited pin inspection and
immediately before collision/reconciliation snapshots. The earlier redundant
refresh was removed; queued reload checks, discovery order, shutdown joins and
exact captured generations remain intact. The cleanup's background test process
did not supply the final verification; the coordinator ran the final code.

Packaged Bun 1.3.5: **149 pass, 0 fail, 749 assertions** across hosting, remote
hosting, boot-revive and the captured-generation proof; adjacent daemon-boot
adds **2 pass, 0 fail, 4 assertions**. Core types and **315** dependency
boundaries pass. Logs: `/private/tmp/tend-host-cleanup-root-combined.log`,
`/private/tmp/tend-host-cleanup-root-boot.log`,
`/private/tmp/tend-host-cleanup-root-types.log`, and
`/private/tmp/tend-host-cleanup-root-deps.log`. Independent review is clean.
