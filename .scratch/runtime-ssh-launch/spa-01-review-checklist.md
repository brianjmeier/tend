# SPA-01 independent implementation review checklist

Review against the approved protocol and current source base `72bc83ff`.
This file records review targets, not pass claims. Sol owns product implementation;
parent Astra reviews the actual diff and execution evidence before PR publication.

## Current stage: human-approved registration and lifecycle integration

Brian approved first-contact owner registration. The final section of
`spa-01-protocol.md` specifies the dedicated non-RPC socket path and peer-only
transition. The first-contact protocol hold is resolved. Sol owns implementation
across reserved paths; parent audits storage, routing and integrated acceptance.

Latest independently executed storage suite: 37 pass / 1,789 expectations.
Both parent malformed-intent temp reproductions now preserve evidence. One
remaining read/hash-to-inode race in sync/temp helpers is being corrected.
No completed integration, final storage approval or PR claim yet.

Latest targeted integration review confirms coordinator gate lifetime and shutdown
ownership, global unknown canonical-journal refusal, capacity/reconnect cache
invalidation, and missing-gate refusal. Remaining concrete findings sent to Sol:
hosting references need exact credential scoping after global validation; unknown
origin-custody grant IDs must refuse rather than disappear during filtering; and
removal/remote-only reference release needs a reconciliation trigger without
unchanged-poll durable writes. The actual two-daemon 260-generation driver now
uses production activation rather than staging alone; its final passing evidence
and post-loop replay/session checks are still pending.

## Historical separate-storage stage (superseded by approval above)

Coordinator selected the bounded peer/pending layout; parent finalized and
independently verified its exact schema, size bounds and crash matrix in
`spa-01-protocol.md`. Sol may implement it without another human checkpoint.
Storage/recovery implementation evidence is the next parent review stage before
broader lifecycle integration. The historical contract hold below is superseded.

Compact codec corrections do not establish universal recovery capacity. Parent
and independent reviewer found the per-peer retained inventory cannot always fit
one 1 MiB authority; see `plan-evidence.md` for the executed two-owner cap
counterexample and raw-digest lower bound. Sol removed the accidental aggregate
limit and stopped. The proposed separate permanent metadata and pending owner
records at the end of `spa-01-protocol.md` require coordinator amendment.
Do not resume broad integration or publish this draft before that decision.

After the decision, correct overstated headroom test names, prove the actual
encoder/storage bounds, then return to the lifecycle checklist below. Pending
integration findings include the coordinator gate's missing `await` before its
`finally`, per-peer filtering of canonical journal references, and joining the
gate during shutdown. No runtime or two-daemon acceptance claim is established.

## Integration regressions to require after storage review

- Maximum legacy wire reply must fit unchanged 128 KiB. Expanded request-plus-
  proof is 134,699 bytes; emit the specified 33,802-byte compact reply and verify
  reconstruction against the exact prepared request, including changed echoes,
  omitted protected IDs, wrong digest and unknown fields.

- Delay coordinator gate callback; attempt sync/activate during the delay and
  assert admission refuses. Current `return run(...)` inside try/finally clears
  the flag early; `return await` plus owned shutdown join is required.
- Put canonical admissions on two machines. Reconcile each using only its exact
  issued grant identities; current union of every journal ID makes the request
  fail subset validation. Unknown references still fail closed.
- Host contexts from two publication owners, and legacy same-owner distinct
  credentials. Gate inventory must attribute references through actual accepted
  provisions, not refuse merely because another known authenticated triple owns
  a different context. A reference with no explained authority still refuses.
- Restore a full authority while the machine client is not established. Capacity
  recovery must be reachable before issuing the blocked replacement; current
  sync calls issuePublication before resolveMachine. Avoid gate self-deadlock
  when the blocked sync is itself an admitted coordinator operation.
- Explicitly resolve first-contact legacy recovery: a full local issued inventory
  may never have delivered any provision to that remote, so the remote has no
  publication owner credential and rejects reconciliation. Establishing a client
  alone does not solve authentication. Current host.activate accepts a provision
  only after matching a synced/active manifest. Do not silently grant owner
  authentication from an untrusted reconciliation request or count refusal as a
  successful recovery proof. Determine an authorized existing hosting bootstrap
  path, or report the exact protocol gap before adding a new private operation.
- Shutdown during a held gate and RPC: admission closes immediately, RPC aborts,
  callback settles and joins before authority/ledger teardown. No owner writes
  after shutdown returns.
- A lost proof response followed by restart gates old candidates before journal
  restore/hosting. Protected replay remains possible; candidate issue reuse and
  load verification refuse while the prepared intent is unresolved.
- Resume an existing prepared retirement before pulling new canonical work from
  that peer. An origin request unknown to local prepare may be added to the remote
  retained union. If its proof reply is lost, the next poll's current list/read/
  verify-first order rejects that gated grant and never reaches reconciliation.
  Regression: remote-only pending reference, lost proof, reconnect, exact proof
  replay/commit, then ordinary canonical admission succeeds.
- An unchanged poll after successful reconciliation causes no disk writes. A
  reconnection or changed protected inventory retriggers safely; the cached
  digest must not hide newly retained remote work or machine changes.

## Storage review after 22-test milestone (fixes in progress)

Parent and independent review sent these concrete findings to Sol; no pass claim
until fixed and regression-tested:

- Grant-before/peer-after recovery must compare the grant manifest's before hash
  separately from the already replaced peer's after hash.
- Validate complete request/provision, nextPeer proof/retained set/revision/floor
  and role before selecting either recovery branch. Strictly validate the final
  after record before clearing intent; recovery-only decode bypass cannot escape.
- Initial-peer extra file must be absent or exact after-image, not blindly
  overwritten. Invalid/duplicate legacy identities and role must refuse before
  any migration write.
- New peer creation cannot overwrite an outstanding prepared transaction.
  Missing grant authority with peer/pending evidence cannot bootstrap fresh.
- Capture and guard the peer directory's identity as well as the root. Bound
  streamed directory inventories and root+peer temporary files before writes;
  synchronize proved target bytes before identity-checked temporary cleanup.
- Write only changed peer metadata, not every retained peer on each grant write.
  Remove the abandoned codec and satisfy actual scope ownership, not merely an
  unclassified pending-owner report from the runtime checker.

## Early draft feedback (not final findings)

Sent to the sole implementation owner while the authority draft is incomplete:

- Reconciliation must carry descriptors, not credential-bearing full provisions;
  otherwise valid maximum-size authority may exceed its own recovery RPC cap.
- Bind remote proof to authenticated owner explicitly; do not infer from the first
  matching grant or first peer record.
- Local authority may have several machines under one ownerId; peer record keys
  must permit that while preserving strict remote owner separation.
- Legacy provisions not yet delivered must remain acceptable before the first
  coordinated retirement. Floor zero alone is not proof of legacy retirement.
- Omit optional transaction structurally on commit; an own undefined key is not
  equivalent to absence for exact durable-record decoding.
- Same-revision retry and final commit must compare all prepared fields, including
  cutoff and protected IDs, not just the issued-inventory digest.
- Preserve received context/generation uniqueness and reject cross-owner claims.
- Expand dense state-machine code into readable named checks before final review.

These are implementation review feedback within the approved design. They are
not acceptance failures of a finished slice and do not authorize scope expansion.

## Final review targets

- Verify the union covers settled/rejected journal entries and origin requests,
  not just pending work. Journals still call `verifyPublication` on restart.
- Verify canonical load's asynchronous preflight/journal-opening interval is
  pinned before a retirement snapshot can declare its grant unreferenced.
- Verify remote capture cannot pass lease validation, await capture, then write
  a request after the peer's authority retirement proof.
- Verify callbacks do not deadlock: local `issuePublication` currently occurs
  before remote machine client resolution; full capacity must recover without
  requiring a new grant or the blocked activation to finish first.
- Verify remote hosting serialization covers active, staged and rollback paths,
  including a context waiting in `hosting.tick` and retained activation answers.
- A durably prepared local transaction must restore gates before discovery and
  loads. An uncertain owner-file replacement cannot release capacity in memory.
- Exact remote proof retry must remain possible after the last received grant is
  gone; owner authentication must survive separately without granting new work.
- Treat identical source fingerprint as source identity, not issuance identity.
  Stale pre-retirement messages cannot reopen permission; a new deliberate
  activation after reclaim obtains a new ordinal/grant identity.
- Check swapped ordinal, grant digest, context, owner and peer input; malformed
  legacy/version combinations and duplicate retained identities must refuse.
- Verify future/out-of-order retained provisions remain acceptable through the
  exact retained digest while omitted older provisions stay refused.
- Bound counts, bytes, counters and transaction metadata independently. Reserve
  proof space before capacity exhaustion; no limit inflation or unbounded history.
- No file/network IO under StateWriter lock; shutdown aborts and joins actual
  admitted RPC/file operations through daemon runtime ownership.
- Lost reply after peer proof and failure after local rename/fsync must produce
  retryable custody, never falsely report both machines reclaimed authority.
- Old private files migrate without changing owner/credential; legacy request
  keys, completed receipts, sessions and archives remain exact.
- The new private procedure stays socket-only, validates authentication before
  work, and cannot inherit caller-controlled forwarded-agent scope. Existing
  list/read/settle request budgets remain unchanged.
- Actual >256-generation proof must use production host/load paths and record
  bounded authority sizes, not merely call an authority helper in a tight loop.
- Check errors preserve last-good source and clearly identify recovery/capacity,
  rather than becoming generic compilation errors.
- Dependency inventory says none added if unchanged; no manifest/lock drift.
  Shared documentation changes are proposed patches only. No installed QA.
