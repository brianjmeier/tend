# Checkpoint prerequisite review — 5a2d6a35

The original review below is preserved. The current-source reconciliation at the
end resolves its findings without approving an assembled PR for merge.

2026-09-05. Independent Astra Medium static review. **Changes requested; not
approved for merge.** The reviewed commit predates the delivery checkpoint and
supplies authored reload used by the retained configuration/context work.
These are findings to reproduce against current code before applying fixes.

## Required fixes

- **P1, suspended-machine restart:** remote-context-ownership.ts restores a
  suspended entry to the ledger/merger but skips machine-owner creation. With no
  other active declaration, retained remote sessions cannot recover through
  machine routing. Prove history-only recovery without delaying local startup or
  reactivating suspended context authority.
- **P1, duplicate arbitration:** context-hosting.ts suspends before collecting
  global claims. Prove that an SSH-to-local source edit plus a new same-ID
  declaration freezes the existing claimant before any suspension side effect.
- **P1, ordinary removed-owner custody:** snapshot-merge.ts relaxes ambiguity
  for any context-unavailable remote record, beyond the explicitly approved
  suspension exception. Restore fail-closed custody for ordinary removed remote
  contexts with retained sessions; test both the ordinary and explicit cases.
- **P2, suspended removal/relocation:** remote-contexts.ts reconciles active
  ownership only. Prove deletion or relocation retires suspended remote resource
  custody and its ledger through the normal retirement rules, with safe retry.
- Correct the stale profile-selection paragraph in the authored-context-reload
  ADR; its linked decision now rejects fixed instances/navigation scopes.

## Scope and evidence

Opaque configuration-key application and presenter observation fit CFG/context
scope and reuse the existing public async interface. The ENOTDIR import fix and
synchronized build-version bookkeeping are related. Ordinary removed-owner
custody must not be relaxed as an incidental change.

Reviewer: independent `/root/runtime_decision_review`, Astra Medium. Reviewed
exact commit versus its parent; no files changed or tests executed by reviewer.
The lead's host test baseline passes (2,952 passed, 65 skipped, zero failures),
but those tests do not prove the missing scenarios above. Required behavior must
be added and verified before /simplify, final independent review and merge.

## Current-source reconciliation — 2026-09-05

Independent bounded review by `/root/board_review` rechecked the four reported
invariants and the ADR against the current working tree. All five findings are
resolved in that source. This is not a new review of the entire prerequisite or
an approval of the still-unassembled PR.

- **Suspended-machine restart — resolved.** Ownership restoration keeps suspended
  entries outside active declarations. The coordinator creates their existing
  machine supervisors before resolving readiness, while canonical lookup and
  connection continue in the background. The test `suspended-only restart
  recovers session routing without awaiting lookup or restoring authority` in
  [remote-contexts.test.ts](../../apps/daemon/src/machines/remote-contexts.test.ts)
  holds lookup across readiness, then checks session routing, attachment, absent
  context authority, and zero controller RPCs.
- **Duplicate arbitration — resolved.** Hosting refreshes durable claims and
  computes/freezes collisions before its suspension loop. The test `an
  SSH-to-local edit with a simultaneous duplicate freezes its durable remote
  owner before suspension` in
  [context-hosting.test.ts](../../apps/daemon/src/contexts/context-hosting.test.ts)
  requires no suspension/removal during the collision and exactly one suspension
  once the competing source disappears.
- **Ordinary removed-owner custody — resolved.** The merger's historical-record
  exception requires explicit remote suspension; ordinary unavailable remote
  records retain their claim. The tests `an ordinarily removed remote context
  remains a claimant until its retained sessions disappear` and `ordinary removed
  remote custody conflicts with a distinct remote declaration` in
  [snapshot-merge.test.ts](../../apps/daemon/src/state/snapshot-merge.test.ts)
  cover local and remote competitors, ambiguous routing, and the distinct
  explicit-suspension outcome.
- **Suspended removal/relocation — resolved.** Reconciliation includes suspended
  sources removed from disk or replaced by a different local identity. Remote
  relocation retires the previous suspended generation before publishing its
  replacement. The delete/relocate/local-identity-change cases in
  [remote-contexts.test.ts](../../apps/daemon/src/machines/remote-contexts.test.ts)
  cover offline retention, restart, failed remote retirement, failed durable
  removal, and retry without repeating an already completed tombstone. The
  hosting test `pre-wire reconciliation activates a local replacement while
  remote ownership is suspended` also checks forwarding a later local identity
  change while its last-good activation remains.
- **Profile-selection ADR — resolved in the source reconciliation.** That
  frontend contract and its ADRs are excluded from this backend candidate;
  this assembly does not claim renderer configuration-key application. The
  backend suspension contract remains in `docs/rebuild-plan.md`.

The [bounded repair report](../../backlog/research/2026-09-05-suspended-owner-repair.md)
records red/green evidence and the passing Bun 1.3.5 groups: 172 tests / 834
assertions for the supervisor and remote/merger/routing group, and 89 tests / 560
assertions for hosting, plus core types and dependency checks. Those are the
report's historical results, not new runs by this reviewer. Later runtime and
hosting changes were inspected only where they affect these findings.

Before merge, the lead must assemble the actual prerequisite/PR base, complete
its required cleanup and independent final review gates, and run the appropriate
checks on that assembled source. Reconcile ticket and PR evidence with that final
revision; this document does not substitute earlier passing groups for it.
