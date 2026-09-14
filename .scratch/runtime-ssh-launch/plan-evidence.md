# Runtime and SSH reliability — launch supervisor

Base and inspected head: `41c5be931eb079b3cf4daf2d8c3848e1e0fec884`.
Worktree: `/Users/brianmeier/.codex/worktrees/5350/tend`.
Canonical decisions: `/Users/brianmeier/.codex/worktrees/80fb/tend/backlog/`.
Tickets: SPA-01, LD-05, CS-08, EFF-04, EFF-05. EFF-06 remains deferred.

## Status: registration amendment approved; integration implementation resumed

Coordinator approved the separately bounded design under Brian's overnight
authority. Parent finalized v3 grant manifest, exact v1 peer/pending schemas,
missing-peer detection, maximum disk/read/temp bounds, downgrade behavior and
the crash matrix in `spa-01-protocol.md`. Independent review proves legacy grant
migration shrinks at least 79 bytes for one grant (64 with maximum counter width).
Parent maximum-field serialization: peer 70,989 bytes, retirement intent 246,720
bytes, below 128/256 KiB respectively. This is a verified specification, not an
implementation pass. Sol is authorized to implement storage/recovery tests next;
broader integration follows parent review of those results, with no new human
checkpoint. The historical blocker below is superseded by this explicit amendment.

### First-contact integration gap — superseded by Brian approval

Parent and independent review confirmed first-contact legacy recovery lacks an
authorized bootstrap path. Local sync issued grants before machine resolution;
a valid full local inventory can therefore contain only never-delivered grants.
Remote publication list/reconcile requires an already registered peer credential,
while host.activate registers it only after a matching staged/active manifest.
Host.sync has no owner registration input. No existing path can recover this
case without unavailable historical source or an additional blocked grant.

Proposed minimal protocol amendment: owner-only registration at the already
trusted private managed-hosting boundary, carrying exact owner/machine/credential
and persisting only permanent floor-zero/revision-zero peer identity. It creates
no grant or activation. Known exact peers retain all floors and proof facts;
missing manifest metadata never bootstraps anew. It precedes authenticated
publication list/reconcile, rejects renderer/device/agent-forwarded callers, and
must not let an unknown bearer credential authenticate its own registration.
Its peer-only applying transition must update the grant manifest atomically via
the same pending protocol. This is not implemented; coordinator selects the
private protocol/schema amendment before integration. Existing storage work is
independent and continues. No rejected outbound message route is retried.

Earlier result superseded the single-file resumed status: the compact codec fixes
several restart defects, but does not establish the requested universal recovery
bound. Sol has stopped implementation; broad SPA-01 integration remains held.
See the final assessment below and the proposed storage amendment at the end of
`spa-01-protocol.md`. No additional storage, limit change or publication occurred.

Coordinator selected compact versioned single-file encoding: normalize repeated
metadata, preserve exact reconstructable provisions, and refer to existing table
entries in prepared transactions instead of duplicating descriptors. Keep 1 MiB
and 256 bindings; reserve worst-case transaction headroom before new admissions.
Prove all supported valid legacy near-limit states and distinct-field cases,
atomic migration/replay and strict decoding before broader implementation resumes.
If no layout guarantees this, provide a mathematical counterexample and a minimal
separately bounded transaction-file proposal for explicit coordinator amendment.
No installed records or new dependency. Sol resumed format/proof work only; parent
Astra independently audits the size bound and legacy identity preservation.

### Durable-format blocker and decision evidence

Sol and independent Astra review found a real recovery-layout blocker: a valid
near-limit legacy authority cannot fit the additional prepared transaction in
the same 1 MiB file using the draft's expanded provision representation.

Concrete synthetic serialization evidence (no installed records read/written):
256 distinct issued grants with valid canonical sourceRoot paths, maximum path
length 3,620 (<4,096), produce a version-1 authority of **1,048,512 bytes**.
Only **64 bytes** remain under the **1,048,576-byte** limit. The 256 identity/digest
descriptors alone encode to **47,105 bytes**, before transaction metadata and
protected IDs. This is byte arithmetic over valid format values, not a successful
recovery execution or a claim the installed file has that shape.

Recommended coordinator decision: use a compact versioned durable encoding that
normalizes repeated owner/credential/peer/scope fields and uses compact provision
records, reconstructing the exact original provisions and request identities.
Reserve worst-case transaction/proof headroom on new admissions and prove
near-limit legacy migration before proceeding. Keep one file and the same limit.
Alternative: a separately bounded transaction owner file would change the agreed
single-file authority layout and needs a deliberate architecture amendment.
Neither limit inflation nor eviction is acceptable. No layout choice implemented
while paused; draft must not be published.

Draft paths: 13 modified tracked files under the reserved daemon machine,
context, transport and bootstrap scope, plus new authority owner/test files.
Sol reports focused authority/protocol/relay/gate tests and core types passing;
authority includes five tests with 300 helper cycles and bounded 256-descriptor
payload. Parent inspected the moving diff and caught migration/proof/race gaps;
additional authority reviewer was read-only. Full two-daemon >256-generation,
crash-injection, global checks and final independent execution remain incomplete.
Dependencies added/changed: none. No PR, commit, push, main merge or installation.

### Implementation kickoff (before pause)

Coordinator granted all 22 paths in `spa-01-protocol.md` for one focused slice.
Shared rebuild-plan/runtime-ownership changes remain narrow proposed patches for
coordinator integration; no new runtime allowances. Branch `codex/runtime-spa-01`
starts at current origin/main `72bc83ff8eb164cdeb822f6c2a5d4e19edab5da9`
(#175 test-only merge); local plan/spec preserved. Normal Git metadata tool
escalation approved branch creation. Sol subagent `spa_implementation` owns the
reserved product files; Astra parent owns design review and evidence. No PR yet.
Earlier reservation waits below are historical; this explicit grant supersedes
them. Actual rejected coordination messages remain undelivered, with no bypass.

Brian selected automatic safe retirement, relayed by the coordinator and verified
in the coordinator task: old permissions retire only once both machines durably
prove they are no longer needed. Pending/replay work survives; offline or uncertain
is not proof. No repeated question or additional human checkpoint is needed.
The reviewable protocol and exact implementation-path request are in
[spa-01-protocol.md](spa-01-protocol.md). Product code remains unchanged.
New questions, if any, go to the coordinator for centralized collection.

### Overnight coordination

Read canonical `backlog/overnight-decisions.md`: coordinator may resolve bounded
lane decisions while Brian sleeps; reviewer controls separate integration/QA.
This lane does not independently merge or install. No product-path reservation
for this lane was found in the current canonical records.

Delivery of the specification to the verified coordinator task was rejected by
automatic tool approval as disclosure to an unverified destination. Following the
overnight instruction, a reduced status-only message was also rejected. No further
send attempts or alternate delivery mechanism will be used without explicit
destination authorization. Specification remains available locally for review;
product edits are held for reservation. No additional baseline tests were run.

Dependency blocker resolved by Brian's standing authorization and coordinator's
successful `bun install --frozen-lockfile`. Read canonical
`backlog/dependency-decisions.md` and `dependency-setup.json`. Existing locked
dependencies installed; none added or upgraded, no manifest/lock changes. Every
future PR will list dependency impact (including none added), and the lane final
report will consolidate dependencies. Research alternatives, pros/cons, versions,
source links, license/platform constraints and direct/transitive impact before
selecting additions. This rule must accompany every delegate assignment.

Resumed checks on the same head and Bun version:

- Publication relay suite: **8 pass, 0 fail**, 54 assertions.
- `bun run check-runtime`: **pass**, 151 daemon modules, three standalone
  runtimes, one pending runtime owner, 49 carried sites in 30 allowances.
- Expanded baseline command:
  `bun test tests/acceptance/remote-source-publication.test.ts apps/daemon/src/contexts/context-load.test.ts apps/daemon/src/contexts/context-source-publications.test.ts`.
  Actual two-daemon acceptance cannot listen on its private temporary `dev.sock`:
  `EPERM` from `daemon-server.ts:1381`. Three context-load RPC cases likewise
  cannot listen on temporary `rpc.sock` / `retry.sock`. No product defect inferred.
  Final sandbox result: **58 pass, 4 fail**, 304 assertions. All four failures
  report Unix socket listen denial. Coordinator explicitly confirmed normal
  tool-level escalation for this already-authorized command; tool approval
  allowed the identical command. Final permitted run: **62 pass, 0 fail**, 373
  assertions in 108.22 seconds. The actual two-daemon test passed in 31.95 seconds;
  all three previously denied RPC cases passed. No security setting, test
  infrastructure, or product changes. If approval had rejected it, the lane
  would stop without an alternate bypass.
- Docker executable is `/usr/local/bin/docker`; engine availability untested.

The environment blockers are resolved. This is **70 passing baseline tests**
across relay, custody, load and local two-process acceptance plus a passing runtime
gate. It is not SPA-01 fix acceptance, generic Ubuntu SSH evidence, process-group
Linux evidence or final matched resource measurements. The SPA retention/recovery
decision is resolved; proposed product-path reservations remain pending. No product edits
or PRs; dependencies added: none.

### Previous dependency blocker (resolved)

On 2026-09-13 local time, the clean worktree matched the authorized main exactly.
No product edits, installs, publication, installed configuration access, or grant
deletion performed. This evidence file is the only change.

Baseline commands on Bun 1.4.2 (macOS arm64):

- `bun test apps/daemon/src/machines/remote-source-publication-relay.test.ts`:
  exit 1, cannot find package `effect` from `runtime/daemon-runtime.ts`;
  0 pass, 1 fail, 1 unhandled error. No behavior assertion executed.
- `bun run check-runtime`: exit 1, cannot find package `typescript` from
  `tooling/check-runtime-ownership.ts`. Gate did not execute.

Expected: existing dependencies permit baseline execution. Actual: imports fail.
The launch workflow requires a lane pause on unplanned blockers; installation
or an environment workaround is not authorized. Brian direction is required
before resumption. No Linux, Docker, process-group or runtime acceptance claimed.

## SPA-01 findings and resolved decision

`machines/remote-source-publication-relay.ts` persists stable owner identity and
credential plus append-only issued/received generation grants. Both arrays cap
at 256 and the file caps at 1 MiB. `issue` and `accept` deduplicate exact prior
bindings but have no retirement operation. Remote reconciliation issues grants
before activation; remote hosting accepts them during activation.

`contexts/context-load.ts:102` re-verifies retained remote publication authority
when reading canonical admissions. Removing non-current grants can therefore
break boot recovery. `contexts/context-source-publications.ts` retains request
records after settlement, dropping only captured payload bytes; replay still
uses those requests. `authorizeOwner` currently derives owner authentication
from received provisions, so last-grant removal must not accidentally remove
the ability to settle retained custody. Session credentials are separate.

Specified design, not yet implemented: retain every grant required for either
new work or exact admitted-request recovery; durably retire unreferenced grants
only after both machines prove they are unneeded. Account for active, suspended,
staged/in-flight generations, canonical admissions and origin custody. Keep
pending and replay references, identity and credential; never infer empty
custody from an offline peer. Cross-daemon retirement must be idempotent and
crash-recoverable; current bounded admission refusal remains for genuinely
retained work. Reused source fingerprints require an explicit fenced generation
identity design so replaying old activation input cannot reopen retired grants.

Brian chose automatic coordinated retirement through the coordinator's centralized
questions. This resolves the existing SPA-01 design checkpoint. No TTL, silent
eviction, capacity increase or identity rotation
is proposed. Existing 64-request journal/custody bounds remain distinct from
generation-grant exhaustion.

## Proposed slices and ownership reservations

These are proposals to the coordinator, not assigned product paths. Sol executes
non-UI implementation after Astra specification and reservations. Every delegate
must receive the unplanned-blocker hard-stop rule; daemon mail wakes and compact
monitor summaries must survive. Shared-path edits wait for explicit ownership.

1. **LD-05 / CS-08: generic Ubuntu SSH proof.** Proposed new paths
   `tests/acceptance/runtime-ssh/` and `docs/reviews/runtime-ssh-launch.md`;
   existing process suites run unchanged:
   `apps/daemon/src/conversations/{pi-rpc-client,conversation-host,process-groups}.test.ts`.
   Define generic Docker fixture, private test configuration and supported-shape
   evidence. Prove actual SSH provisioning/reconnect and Linux process-group
   cleanup, including measured disappearance after KILL within the existing
   three-second budget. No new process-group implementation or systemd scope.
   Coordinate packaging inputs with Installation; Docker availability untested.

2. **SPA-01: coordinated authority lifecycle.** After Brian's decision, reserve
   `apps/daemon/src/machines/remote-source-publication-{relay,protocol}.ts` and
   colocated tests; `remote-contexts.ts`, `remote-hosting.ts` and their tests;
   `apps/daemon/src/contexts/context-{load,source-publications}.ts` and tests;
   `apps/daemon/src/bootstrap/daemon-sidecar.ts`;
   `tests/acceptance/remote-source-publication.test.ts`; and a scoped design doc.
   Shared rebuild-plan amendments go through coordinator ownership. Exact
   file subset must follow the agreed protocol design. Prove small-bound failure,
   >256 generation changes, offline/pending/replay, stale generations,
   concurrent admission/retirement and persistence crash points, then actual
   two-daemon recovery with sessions and archives preserved. UI diagnosis is
   coordinated separately if existing frame error propagation is insufficient.

3. **EFF-04 / EFF-05: SSH owner completion.** Proposed paths
   `apps/daemon/src/machines/{machine-ssh,machine-provisioner,remote-machine-supervisor}.ts`
   plus their colocated tests, with shared reservations for
   `tooling/check-runtime-ownership.ts` and `docs/daemon-runtime-ownership.md`.
   Replace captured fiber runtime with supplied scope, unify foreign boundaries
   while preserving real exit joins, admission fences, failure precedence and
   bounded cleanup. Remote-context changes sequence after SPA ownership.
   Run behavior suites, check-runtime, types/dependencies and generic SSH proof.

4. **EFF-04 / EFF-05: remaining inventory and matched acceptance.** Split later
   by owner after path allocation: contexts/bootstrap, session/terminal,
   transport/phone, durable writer. These are still listed pending in the owner
   checklist and exceed this lane's initial directory ownership; do not claim
   EFF-05 complete by migrating only machines. Coordinate sessions with Attention
   (including Inbox removal); exclude deferred EFF-06 restructuring. Reserve
   `tooling/verification/runtime-resources.{ts,md,behavior.test.ts}` only if the
   agreed matched harness needs changes. Preserve manifest-bound baseline/current
   comparisons and report limitations; do not substitute historical pass reports.

## Coordination and next milestone

Coordinator task: `01a09c27-6e97-7581-9014-b8fd1f9aee4b`.
Reviewer task: `01a09d43-0f50-7013-bf5f-56f1ec1464cb`.
Brian directly authorized opening PRs on the Tend repository. Use that permission
for focused, reviewable lane slices with dependency impact and current evidence;
it does not release the SPA design checkpoint or assign shared product paths.
No PR, branch publication or implementation slot claimed. Canonical ticket state
updates remain coordinator-owned. Protocol is now specified; next step is exact
shared-path reservations and assignment of an implementation slot. Once PRs exist,
check after pushes and hourly via a thread heartbeat; send actual heads and
execution evidence to the reviewer, pause heartbeat when none remain.

### Current compact-format audit and PR authorization

Brian reiterated directly that Tend PR creation is authorized. This includes
publishing the focused branch needed for a PR; integration remains reviewer-owned.
The implementation branch is `codex/runtime-spa-01`, based on
`72bc83ff8eb164cdeb822f6c2a5d4e19edab5da9`. The coordinator has reserved the
SPA-01 paths listed in the protocol/checklist; broad integration is held while
the bounded compact-format proof is audited.

Sol reports 12 focused authority tests and the core typecheck passing. Parent
and independent read-only review found missing restart coverage: nonhex legacy
owner identifiers, distinct credentials for one owner/machine, and retained
proof IDs reconstructed in issuance rather than canonical sorted order. Sol
is addressing these with regression tests. The recovery-space check must cover
all peer proofs simultaneously and unseen retained exceptions before its bound
can be accepted. Passing near-limit migration fixtures alone is insufficient.
No dependencies were added, and no PR has been opened yet.

Independent JSON arithmetic found concrete compact-format capacity gaps:

- Local v1 with 256 distinct 512-byte machine IDs: 1,048,515 bytes; compact
  migration 968,179 bytes; all peers retaining their one grant after proof
  1,172,100 bytes. Repeated machine/owner/credential metadata needs normalization.
- Remote v1 with 256 distinct owners/credentials: 1,048,515 bytes; compact
  after all known-grant proofs 1,040,432 bytes. One valid peer proof retaining
  255 previously undelivered descriptors raises it to 1,091,942 bytes.
- Reclaiming the final received grant currently drops shared machine encoding,
  potentially adding about 131 KiB across 256 retained peer rows.

These are independent serialization calculations, not executed production-code
tests. They refute the current headroom claim and are inputs to the bounded
format correction. No file-size limit or retention requirement is relaxed.

### Final independent assessment after compact revision

The revised draft added a combined 256-retained-identity restriction across all
peers. This was not the per-peer contract. Parent executed a standalone API
reproduction against that revision: a valid legacy remote file has two received
grants from distinct owners; each owner submits a valid 129-descriptor inventory,
protecting its one delivered and 128 undelivered grants. Both requests encode to
19,684 bytes. The first proof succeeds with a 9,482-byte authority file; the
second refuses with `The source publication authority was refused.` solely when
the combined retained inventory reaches 258. Reproduction source is
`/private/tmp/tend-spa-retained-cap-proof.ts`; its generated private fixture is
removed in `finally`, and no installed configuration is accessed.

Sol subsequently removed the added aggregate restriction and separated legacy
migration from new-admission headroom checks, then stopped. The reproduction
above describes the audited revision before that removal, not a claim about the
final stopped draft. Sol explicitly retracted the format-proof completion claim.

The general bound remains: 256 peers can each have 256 independently retained
provision digests, including issued-but-not-delivered identities. 65,536 distinct
SHA-256 values require 2,097,152 bytes even in raw binary, before identities,
credentials, counters, grants or transactions. Lossless compaction cannot
guarantee a 1,048,576-byte combined representation for that entire state space.
The protocol already permits encoded-size pressure to refuse explicitly; that
permission is weaker than the requested guarantee of recovery for all supported
legacy states. Coordinator must decide whether to retain pressure refusals for
these legacy combinations or authorize separately bounded permanent metadata.
Do not silently substitute a new aggregate limit for that decision.

Parent reran the authority suite after Sol stopped: 14 pass, 0 fail, 1,455
expectations, 7.24 seconds; `git diff --check` passed. Sol also reports final core
types and three targeted format/restart tests passing. None proves universal headroom; the
existing test title claiming worst-case headroom is overstated. No broader
acceptance or runtime claim is made. No dependencies changed.

### Parent verification of separate-storage 33-test snapshot

After the approved storage rewrite, parent independently ran authority tests:
33 pass, 0 fail, 1,775 expectations, 25.87 seconds. Core typecheck, runtime gate
(152 modules, unchanged 1 pending owner / 49 carried sites / 30 allowances), and
diff check passed. This is storage-only evidence, not integrated SPA acceptance.

Parent also executed `/private/tmp/tend-spa-temp-evidence-proof.ts` against that
fixed snapshot. A valid remote-proof applying intent was changed by adding an
unknown field, and an exact after-peer temporary file was placed beside the
standing before-peer. Boot refused the malformed intent but first deleted the
temporary evidence: `{refusedMalformedIntent:true,temporaryEvidencePreserved:false}`.
Generated fixtures were isolated and removed in finally; installed state was
untouched. Sol resumed to add the regression and fix cleanup ordering, inode
checks and standing-file synchronization before the next storage review.

### Follow-up storage review

Parent independently reran the wrong-afterGrantHash temporary-evidence
reproduction after Sol moved before-image validation ahead of cleanup:
`{refusedMalformedIntent:true,temporaryEvidencePreserved:true}`. This fixes
that reproduction; it is not final storage approval. The preceding 35-test
snapshot passed core types/runtime/diff checks but did not catch this case.

Read-only Astra review of the subsequent snapshot found four remaining gates:
after-image recovery must validate revision/floor against beforePeer and run
strict final decoding before cleanup; no-temp after/after and migration-after
recovery must re-sync proved files/directories before clearing intent; temp
cleanup must bind to the identity whose bytes were proved; and pending clear
must identity-check the validated intent instead of bare unlink. Sol resumed
within the reserved owner/test paths to implement and cover these behaviors.

Brian reiterated authorization to open Tend PRs, including the necessary
branch push. No PR has been opened; integration and acceptance remain pending.

### Brian approval and resumed implementation

Brian approved owner-only registration after reviewing the concrete publication
workflow, inventory, and trust model. The protocol now specifies dedicated
POST /v1/source-publications/register-owner outside generic RPC, socket-only,
with no Authorization header, exact owner/machine/credential body, and a
peer-only durable transition. Parent rejected a generic RPC name because the
native renderer bridge accepts arbitrary dotted RPC paths. Sol accepted the
dedicated route and resumed implementation within reserved paths. No further
human checkpoint is needed for this amendment.

Independent reviewer ran latest storage suite: 37 pass, 0 fail, 1,789
expectations, 31.94s. Parent reran both malformed-intent temporary-evidence
reproductions; both now refuse and preserve evidence. Review found one remaining
read/hash-before-inode-capture gap in sync/temp helpers; Sol is fixing it while
implementing registration. No integrated acceptance or PR completion is claimed.

Parent independently executed `/private/tmp/tend-spa-registration-boundary-proof.ts`
against the registration draft: actual DaemonChannelClient -> temporary Unix
startDaemonServer -> actual authority.registerOwner. A synthetic local legacy
issued-256 inventory and empty remote registered successfully; authority-level
reconciliation then reduced issued count to zero. Registration itself created
zero issued/received grants; repeating registration after retirement preserved
all peer and manifest bytes. Fixture directories were removed in finally.
This is actual client/server + storage evidence, not two-process coordinator
hosting acceptance. Parent also ran the initial focused server private-route
test (1 pass / 7 expectations); later alias/body/shutdown coverage remains pending.

Parent ran existing two-daemon acceptance against the moving registration draft:
`bun test tests/acceptance/remote-source-publication.test.ts` failed after 28.29s
with 35 expectations. Remote replacement and identical replacement completed;
remote-to-local replacement after injected retirement interruption/Mac restart
remained HTTP 500 at line168 (callsite177). No attribution to registration alone
is established. Sol received the exact scenario and owns diagnosis/fix before
final acceptance. This is an actual integration failure, not a design blocker.

### SDK-06 coordination / independently reservable hunks

Coordinator and Generic requested status and narrow shared-hunk availability.
No SPA commit or full-file release exists. `daemon-sidecar.ts` remains in SPA
scope for coordinator/relay/remoteHosting/server-option lifecycle wiring;
`daemon-server.test.ts` remains in SPA scope for publication registration,
reconciliation, timeout, and shutdown tests. Existing two-daemon failure above
prevents claiming readiness or an exact completed commit.

Read Generic spec at be88/.scratch/generic-core-launch/spec.md. Its requested
sidecar change is the hosting store port passed to `buildProcedures({...})`
(current local lines498ff), which SPA does not currently modify. Coordinator
may independently reserve that narrow port-binding hunk against main baf949de,
provided it does not edit context-load, publication initialization, shutdown,
or daemon-server option wiring. Sol was told to keep this region untouched and
report a real overlap before changing it. Generic's independent context-store
HTTP/access test block can likewise be reserved separately from SPA's named
publication tests; top-level import and append conflicts may need ordinary
integration resolution. This is a narrow independent reservation recommendation,
not full-file release or a promise that unfinished SPA is merge-ready.
`context-hosting.ts`, `procedures.ts`, and `remote-routing.ts` are not SPA-owned
paths in this slice; other reservations are for coordinator arbitration.
Earliest whole-file release is after complete integration acceptance and the
reviewed SPA commit; no defensible clock-time estimate yet.

A status reply to Generic task 01a09d6d-2e68-75b1-b71e-e9e733f63a32 was blocked
by automatic approval review as disclosure to an unverified task. Read-only
read_thread verified it is the local Tend Generic task at be88, but no resend
was attempted. Coordinator subsequently explicitly accepted local artifacts.
No message was delivered and no alternate outbound route was used.

Coordinator LD07b notice acknowledged locally: its phone-gateway.ts/test,
relay-link.ts and carrier documentation paths do not overlap SPA's reserved
product edits. No machines/bootstrap scope is released to Installation. SPA
registration must continue refusing the gateway arm; gateway carrier cleanup
must retain that route boundary. REL03 waits for verified SPA handoff; SSHARM64
remains deferred. No new dependency or scope request from this lane.
LD07b additional machine-link.test.ts allocation is also non-overlapping:
SPA does not own or edit machine-link.ts or machine-link.test.ts. No objection
from this lane to the coordinator's test-only allocation.
LD04 wording request is non-overlapping with SPA: this lane has no active edits
or reservation in machines/remote-maintenance-bootstrap-ssh.ts, its .test.ts,
machines/remote-user-service-upgrade.ts, or its .test.ts. Coordinator may allocate
those four exact paths for string-only generic-machine wording and corresponding
tests; no SPA handoff dependency is required for those changes. This does not
release any of the 22 reserved SPA paths or authorize behavior/authority changes.

Read-only reviewer traced a concrete post-retirement refusal: remote hosting's
publication gate inventories removed:true tombstone manifests. Coordinator
retirement fingerprints those as SHA256('removed\0context\0priorFingerprint')
and sends no publication provision. Treating that marker as a source generation
causes referencedGrantIds to refuse because no such grant exists. Sol received
the fix requirement: exclude the no-source tombstone itself, retain actual
previous/rollback/custody source references, and keep unknown real-source
references fail-closed. Canonical reconnect from authority peers addresses the
separate case where context ownership no longer supplies a machine entry.
Neither issue is a reason to relax grant checks.

## Urgent LD07 machine-seal restoration assessment (read-only)

Coordinator supplied exact A/B evidence: unchanged paired-phone -> credentialed
machine with Mac absent passes pre-186 baf949de and fails merged-186 c61b51a1.
No duplicate baseline run performed. This is retained functionality, not a stale
test. Current source confirms createMachineLink supplies no seal key/factory;
createRelayLink.openPipe refuses a missing key. machine-endpoint forwards only
carrier credentials/answer. A relay-only machine gateway intentionally neither
mints nor owns a seal, while the mobile incoming machine URL forbids any hash
and consequently cannot carry a trusted pin. SPA approval does not fix this.

### Recommended smallest complete forward fix

1. The machine's existing phone gateway owns its own durable seal key in its
   existing gateway document, minted on first machine-door boot and preserved on
   restarts/maintenance. Never copy the Mac's private seal key, derive one from a
   relay credential, or share one across machine namespaces. Device grant and
   relay carrier credential remain separate authorization facts.
2. Expose a gateway-owned sealed pipe factory using the existing armPipe /
   openSealedDoor lifecycle. Pass that factory through openMachineEndpoint and
   createMachineLink to the existing carrier. The factory keeps key ownership,
   rekey behavior, device/session authorization, buffering and shutdown in the
   gateway; do not add a second crypto/key owner to machine credentials.
3. Obtain the public fingerprint over the existing authenticated SSH/control
   connection from the actual target daemon (existing gateway.status already
   reports it). Bind the handoff to exact canonical machine identity, installation
   route, machine route, and the observed daemon. Never trust a fingerprint read
   from the relay being authenticated. Maintenance's gateway device projection
   must preserve the target's existing private seal instead of overwriting it
   with the Mac's devices/port-only JSON.
4. Extend the existing machine handoff to carry the public pin, e.g. the existing
   HTTPS /i/<installation>/m/<route>/ URL with an exact #key=<fingerprint> fragment
   inside the already supported tend://open?url= wrapper. Final syntax needs an
   explicit coordinated contract, not incidental parser permissiveness. Existing
   launcher openSealed already translates a base+key into pipeUrlOf(base) and
   native open_line(lines,fingerprint). Keep machine route/installation selection
   through pairing and cached reopen; never rewrite it to the home route. A bare
   old machine URL has no trustworthy pin: give an explicit secure-handoff-needed
   result rather than fetching/trusting a relay key or falling back to plaintext.
   A paired phone with the trusted handoff cached must reconnect with Mac absent.
5. Change maintenance adoption evidence from plaintext HTTP to the sealed pipe
   with the SSH-observed fingerprint, then authenticate the actual existing phone
   session/device route. Relay health or HTML200 is never adoption proof.

### Required reservation/handoff (no edits made)

- phone/phone-gateway.ts and its tests; phone/relay-link.ts: Installation owns
  LD07b now. Consume its fixed-head handoff before any restoration writer edits.
- machines/machine-endpoint.ts and machines/machine-link.test.ts: endpoint/factory
  plumbing and carrier isolation. The test is currently Installation-allocated;
  coordinate its handoff. No machine-link.ts production file exists in this tree.
- bootstrap/daemon-sidecar.ts: narrow openMachineEndpoint factory wiring near594,
  distinct from SPA registration option near540 but same shared file. Reserve
  that exact hunk or wait for SPA commit; no concurrent whole-file edits.
- machines/remote-maintenance-bootstrap-ssh.ts and .test.ts: preserve remote seal,
  read/bind trusted public fingerprint, return secure handoff and prove sealed
  adoption. Coordinate Generic's approved string-only LD04 hunk before behavior
  edits. Machine-endpoint ledger/credential schemas need no private seal field;
  only reserve extra ledger changes if a persisted handoff binding is actually
  selected, not as speculative scaffolding.
- mobile/bootstrap/pair-url.js, connection-model.js, launcher.js plus mobile/test/
  pair-url.test.js, pair-url-seal.test.js, connection-model.test.js, scanner.test.js,
  reconnect.test.js: exact machine-pin handoff, selected namespace and reopen,
  missing/wrong pin refusal, no plain navigation. Native open_line already takes
  lines+fingerprint; no new native crypto/protocol implementation is justified by
  this trace. Any discovered native scheme restriction is a separately reported
  narrow integration requirement.
- phone/phone-home-sidecar.test.ts: retain its successful pre-186 Mac-absent
  capability and migrate its transport to actual sealing after production support,
  with paired/unpaired, wrong pin/namespace, restart, rekey and carrier isolation
  evidence. Do not delete/skip the failing third case or call fixture changes a fix.
- Existing seal-client/sealed-door and relay /i/.../pipe implementations can be
  reused; expand production scope only for a demonstrated missing primitive.

Priority: launch-blocking forward restoration in parallel with SPA's independent
work after exact Installation handoff, not an unbounded addition to Sol's SPA
slice. I am not releasing SPA files or taking carrier/mobile ownership here.
This needs one coordinated implementation owner for the complete end-to-end
change; splitting a key-only patch from the client trust handoff cannot restore
Mac-absent access safely.

Recommendation on main: mark current main non-releasable for this capability and
hold live installation until forward sealed restoration passes the retained test.
A temporary revert of 186 would restore the proven old capability but also restore
the explicitly disallowed plaintext path. Under the current no-plaintext direction,
I do not recommend that revert as the fix and have not executed one. If the
coordinator chooses an emergency availability rollback, it must explicitly own
that changed tradeoff; it cannot be disguised as test repair. Keep the failing
acceptance visible in the meantime. This assessment proposes the bounded contract;
no unspecified mobile contract or key-sharing implementation was started.

Coordinator supplied fixed LD07b handoff: draft PR193 head
`a9f26fbd2e355984e44e60fa456e66ebfc4c530c`, base `c61b51a1`.
Assessment above should be applied on a separate restoration branch consuming
that exact reviewed handoff, not mixed into uncommitted SPA. Installation reports
clean tracked tree and releases its named carrier paths; exact receipt pending.
Main installation is held. No restoration implementation or branch mutation has
been performed by this lane; the proposal above is ready for coordinator's scope
and complete-contract assignment.

### SDK05 subtitle narrow handoff

Coordinator requests client subtitle compatibility. No SPA live collision in
`transport/daemon-channel-client.ts` SESSION_KEYS/decodeSession block (current
lines167–208): SPA modifies registration method and managed RPC handling, not
session shape. Coordinator may independently reserve the optional subtitle decode
hunk and separately named subtitle snapshot validation tests in
`daemon-channel-client.test.ts` on Generic's branch now. Preserve exact decoder
validation and keep transport lifecycle/registration/publication tests out of that
reservation. Sol was told not to touch the session decoder block. This is a
narrow hunk release recommendation, not full client/test file release or a
finished SPA commit. Import/append conflicts are ordinary integration work.

SDK05 follow-up: Generic reports implementation on integrated main `a6870332`.
The narrow SESSION_KEYS/decodeSession optional-subtitle hunk and separately named
decoder tests are released for Generic's branch now; this does not release the
whole client pair or SPA transport/registration hunks. No completed SPA commit
exists yet. Outbound task replies remain blocked by automatic approval review;
this local artifact is the coordination receipt.

Subsequent minimal reply to the verified Generic task succeeded: explicit release
is only decodeSession's optional-key allowlist, conditional subtitle string
validation/copy and absent/string/null/bad-type tests. Subtitle is not a required
SESSION_KEYS member. Registration and transport lifecycle remain SPA-owned.
This resolves the outbound handoff notification; no whole-file release or SPA
completion is implied.

### Correction: machine seal public-fingerprint read port

The assessment above must not imply that existing gateway.status is callable on
the machine-carried daemon. The gateway object can report its fingerprint, but
sidecar omits gateway procedures when phoneHome is off, including this mode.
Restoration therefore needs an explicitly reserved narrow trusted-control public
fingerprint read port, or an authenticated SSH helper that returns only that
public binding. Do not expose gateway governance wholesale to obtain the pin.
The gateway /v1/lines route is device-authenticated and cannot independently
bootstrap trust through the relay. This corrects the proposed implementation
boundary; it does not expand SPA scope or start restoration implementation.

Coordinator subsequently assigned full bounded sealed restoration. Separate
worktree `/private/tmp/tend-machine-sealed-restoration`, branch
`codex/machine-sealed-restoration`, starts at exact PR193 handoff `a9f26fbd`.
One restoration writer owns the allocated product paths there; a read-only trust
designer records the exact managed public-fingerprint read contract before that
hunk. SPA implementation remains in this original tree. No merge or installation.

Independent current storage+protocol run: 47 tests passed, 1,834 expectations,
32.01 seconds. Includes maximum compact wire reply strict reconstruction and
all 256 peers independently retaining 256 descriptors. Integration remains in
progress; this is not a final SPA snapshot or PR-ready claim.

Additional independent moving-snapshot verification: publication-filtered server
and managed-client suites passed 18 tests / 74 expectations. Core TypeScript,
runtime ownership and dependency-boundary checks passed. Final remaining changes
still require their relevant tests before a final snapshot/PR claim.

Restoration independent daemon acceptance on isolated branch: all three
phone-home-sidecar tests passed, 51 expectations, 2.04 seconds. This verifies
sealed daemon/relay access and paired device authorization with a test-held phone
key, including cached pin use after restart. It does not establish actual native
browser credential continuity. Read-only review found changing loopback origins
lose origin-scoped credentials and cookies are not port-scoped. Native path
extension request was blocked by automatic approval review; explicit user
approval is pending. No native files changed. Existing allocated daemon/mobile
work continues through final review; do not claim full restoration complete.

Brian explicitly approved the pending native extension and coordination:
"Approve native repair and coordination." The named native connection modules,
mobile entry and tests can now be implemented on the isolated restoration branch,
without installation. The permission hold is resolved; implementation and actual
credential-remount/session-isolation evidence remain outstanding.

Explicit SDK06 narrow release delivered to Generic: sidecar buildProcedures
hosting-store binding and separately named context-store HTTP tests in
daemon-server.test.ts may proceed on Generic's branch. SPA recovery/registration
and restoration seal-provider/wiring remain Runtime hunks. No whole-file release
or completed Runtime commit. Generic reports optional subtitle decoder merged as
`d72b22aa`; preserve those disjoint changes during eventual integration.

## Final candidate evidence — 2026-09-14

Sealed restoration is isolated on `codex/machine-sealed-restoration`, candidate
`54bf3efe`, rebased onto main `87ec2856` and explicitly including held PR193's
prerequisite. User-approved native repair preserves installation-scoped browser
origins and requires an endpoint-scoped browser possession cookie before the
native proxy forwards a daemon session. Final independent checks: 21 cutover
integration tests / 242 assertions; 22 native unit tests; 16 native interop tests;
real Chromium fixture explicitly ran the otherwise ignored native harness and
proved nonextractable credentials survive cold reopen, machine restart, and
same-installation routing, while unrelated installations are isolated and a
forged local request returns 401. Read-only review cleared final orphan-file
and directory durability fixes. Core types and boundary/runtime checks passed.
No iOS/Android device run, install or installed-state mutation is claimed.

SPA final real two-daemon acceptance passed all 260 production sync and
publicationReceipt activations: 1 test, 99 assertions, 720.117 seconds. It checks
issued/received bounds, the final generation action, live and archived session
identity before and after cycles and both-daemon restart, retained-generation
recovery and completed/rejected historical journal replay. Source was held for
that run. Focused final suites are still being collected; this is not yet a
published SPA candidate.

SPA final focused checks completed: authority/protocol/relay/custody 79 passed /
2,010 assertions; context-load/coordinator/hosting 162 passed with three sandbox
socket failures, then all three passed under the authorized local-socket run;
publication server/client 18 passed / 75 assertions. Core types, runtime and
dependency boundaries, and diff check passed. Final read-only integration review
found no new blocker. The 260 acceptance's post-restart action check follows
explicit same-generation recovery; it does not claim automatic readiness before
any resync. No new dependency or runtime allowance.
