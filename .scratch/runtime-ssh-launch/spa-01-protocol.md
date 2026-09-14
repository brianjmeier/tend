# SPA-01 — automatic safe publication-authority retirement

Specification against `41c5be931eb079b3cf4daf2d8c3848e1e0fec884`.
Brian's decision, relayed by the coordinator: automatically retire old permissions
only after both machines durably prove they are no longer needed. Pending/replay
work survives; an offline or uncertain peer proves nothing. No further product
checkpoint is proposed. Coordinator subsequently granted all 22 exact paths below;
implementation is underway on `codex/runtime-spa-01` at base `72bc83ff`.

## Outcome and boundary

Ordinary context generation changes must not fill an append-only history of
publication grants. A grant remains while either machine needs it, including for
historical receipt replay. Only grants with no references on either side are
reclaimed. Existing canonical admissions and origin request/result records are
not deleted. Their separate 64-request bounds and no-eviction policy remain.

Keep the existing ownerId, credential, session tokens, session/archived records,
source request identities and receipts. No time expiry, manual file cleanup,
limit increase, personal configuration special case or new SDK operation.
This is private hosting protocol work on the existing managed channel.

## Evidence driving the design

- `remote-source-publication-relay.ts` appends provisions to 256-entry issued and
  received arrays; exact reissue deduplicates but there is no retirement API.
- `context-load.ts` revalidates journal publication authority on boot. Keep the
  original grant for every retained admission, including completed/rejected ones.
- `context-source-publications.ts` retains settled requests and results and only
  releases source payload bytes. They still pin the original grant.
- `remote-hosting.ts` currently inserts a provision during `host.activate`,
  including its active-generation receipt path. Deletion alone would permit an
  old message to restore a reclaimed grant.
- Owner authentication currently comes from received provisions. Removing the
  last unneeded provision must not lose stable owner authentication or the
  durable knowledge needed to reject a stale provision.

## Retention references

Build references through the owners, not by guessing from the rendered snapshot.
Unknown/inconsistent/incomplete inventory fails the pass closed.

| Owner | Retains a grant for |
| --- | --- |
| Configuration daemon remote coordinator | Confirmed, pending and suspended ownership; current source and in-flight sync/activate/reload/retirement generations; receipt recovery; collision-frozen generations. |
| Canonical load service | Every durable admission's exact publication grant, plus admitted work not yet visible in its durable inventory. Completed/rejected admissions remain references. |
| Remote hosting | Active, staged, previous/rollback and crash-recovery manifests; current live activation; admitted activation/retirement operations and retained activation answers capable of recovery. |
| Origin custody | Every request/result entry, pending or settled, plus any admitted capture/write not yet durable. |
| Publication authority | Issue/accept operations and unresolved retirement transaction state. |

Sessions and archives are preserved, but are not publication-grant references
merely because their context IDs match. Session machine/terminal/custody routing
continues to use its own existing records. Conservative extra pins are safe, but
must be explicit and measurable; retaining every historical generation is not a
completion strategy.

## Bounded stale-message protection

Introduce a versioned private provision encoding with a positive issuance ordinal
allocated durably by the configuration authority. Its grantId hashes the exact
binding plus that ordinal. Existing request/grant/receipt shapes remain readable;
the ordinal is private provision metadata, not a new authored field. A deliberate
return to previously reclaimed source bytes receives a new grantId/ordinal.
Retrying a still-retained issuance returns the original exact provision.

Each owner/peer relationship retains a durable retirement floor plus the bounded
allowlist of still-needed provision identities at or below that floor. An absent
grant at or below the floor can never be inserted by `accept` or `host.activate`.
An exception must match the retained provision digest, not merely contextId and
fingerprint. New ordinals above the floor obey ordinary exact scope checks.
This avoids an unbounded tombstone per retired generation.

The allowlist must include locally retained but not-yet-delivered provisions;
otherwise out-of-order delivery would accidentally revoke a valid in-flight
activation. The full issued inventory in a retirement request makes that case
explicit. No RPC response or caller-supplied counter advances the issuer's own
durable issuance counter.

Private owner/peer authentication and retirement floor survive even when no grants
remain. They grant no source access or session authority. They are bounded
metadata owned by the same authority owner, not a second context registry. The
coordinator approved separately bounded permanent metadata and pending intent;
the exact storage contract below supersedes the earlier single-file proposal.
Retain the 1 MiB grant file, 256 issued/received limits and 256 peer records.

## Reconciliation transaction

Run one bounded retirement pass per peer at a time, serialized with authority
mutation. Use daemon-owned scope and existing foreign-work adapters. Network
failure must release runtime resources while retaining durable transaction state.
Never hold the StateWriter lock across a network operation.

1. **Prepare locally.** Obtain consistent reference inventories and close new
   admissions on candidate grants. If a relevant owner is busy or cannot supply
   a consistent inventory, retry later without modifying authority. Persist a
   transaction containing the next monotonic peer revision, issuance cutoff,
   exact issued inventory digest, and locally protected grant IDs. All grants
   above the cutoff are outside this transaction. Candidate gates survive boot.
2. **Prove remotely.** Send the exact prepared transaction over the authenticated
   managed channel. The peer validates owner, machine, revision and digest; it
   serializes with hosting activation and custody admission. Close candidate
   admission, join work admitted before the gate, and obtain its complete refs.
   If joining would depend on this protocol making progress, answer busy and
   leave the transaction retryable rather than wait cyclically. Retain the union
   of both reference sets. Any peer reference missing from the issued inventory
   is an inconsistency, not permission to discard it.
3. **Persist remote proof.** Atomically persist the union's retained identities,
   retirement floor, peer revision and exact proof digest before removing
   unreferenced received grants. The bounded intent/peer/grant transition below
   performs that change. Replay of the same revision and digest returns the same proof;
   changed input at that revision refuses. Unknown/stale revisions never reopen
   permission. Retain the last proof until the next transaction safely supersedes
   it; no per-generation proof log grows indefinitely.
4. **Commit locally.** Verify the response against the prepared transaction and
   the exact candidate gates. Persist the same retained union and retirement
   boundary before releasing issued capacity. Never delete a grant with a local
   journal reference, including one found during restart reconciliation. An
   unexpected new reference fences retirement for investigation; it is not
   silently omitted. Release gates after the durable outcome is established.
5. **Resume ordinary work.** Retry the waiting ordinary hosting operation using
   its existing invocation identity. A newer authored generation is a normal
   new issuance. A stale retired provision is rejected even if its source bytes
   match a currently selected fingerprint.

Do not rely on a snapshot followed by asynchronous deletion. Candidate gating and
owner serialization must prevent a new reference from appearing between the
inventory and commit. Add explicit short owner APIs for this boundary; do not
reach into arbitrary maps from the relay. A failed remote proof leaves local
grants retained. A lost reply retries the exact transaction. Local commit failure
leaves the remote proof recoverable and local capacity unreleased.

Canonical-journal boundary clarification: `context-load` constructs its journals,
awaits every publication/reconciliation, and restores all durable admissions
before exposing them. Its new gate owns the interval before preflight/journal
construction as well as publication; all existing summaries stay pinned. The
journal has no independent background publication. Therefore this gate belongs
in the reserved load service; no `context-source-journal.ts` edit is needed.
Busy operations return retry instead of waiting for an operation that itself
needs the retirement pass. Restore pending authority gates before boot inventories.

Retirement is triggered after successful generation replacement/removal, on
reconnect/boot reconciliation, and before returning capacity refusal. Run it
through the existing relay/coordinator lifecycle, not a per-call process or
independent unowned timer. A full file with only historical grants can enter the
retirement transaction without first issuing the blocked replacement generation.
Suspended remote controllers remain pinned while offline.

## Migration and restart

Decode old version-1 authority strictly and migrate by atomic owner-file
replacement without deleting anything or changing credentials. Legacy provisions
occupy ordinal zero; until the first coordinated retirement they remain admitted
under their exact existing binding. The first transaction inventories all legacy
issued provisions, including locally issued ones the peer has never received.
After it commits, only explicitly retained legacy identities can be accepted.
Newly issued provisions always use positive ordinals and distinct grant IDs.

Restore authority and any unresolved transaction gates before load reservation
restoration or discovery/hosting admits new work. Legacy pending and settled
journals continue to verify against retained exact grants. Never bootstrap an
empty peer identity merely because old grants were removed, and never reset a
retirement floor on process restart. Invalid private files or inconsistent
inventory retain the existing fail-closed behavior and preserve recoverable files.

The two daemons must agree on the new private protocol before retirement runs.
Unsupported peers retain all grants and report that recovery requires matching
daemon support. Release-version/build handshake coordination belongs to the
Installation owner; this slice does not independently change release versions.

## Wire and error behavior

Add one private `source-publications.reconcile-authority` procedure, dispatched
through the existing publication owner credential. Exact versioned request and
response carry only transaction revision, cutoff, inventory/provision digests and
bounded identity sets, not source payloads or credentials in diagnostics. Bound
each set to 256 and this procedure's request/response to 128 KiB; reject unknown
fields, duplicate IDs, invalid counts and malformed ordinals before work.
Keep existing `list/read/settle` body caps unchanged. The larger explicit new
procedure cap accommodates a complete bounded inventory without pagination races.

The wire proof reply has exactly `version,peerRevision,issuanceCutoff,
inventoryDigest,retainedGrantIds,proofDigest`; it does not repeat `issued` or
`protectedGrantIds`. The local relay reconstructs the internal expanded proof
from its exact durable prepared request, verifies every echoed field and the
digest over `{...request,retainedGrantIds}`, and checks protected inclusion before
commit. Never reconstruct against a newly sampled inventory. Internal authority
proof objects may remain expanded. With 256 maximum 128-byte IDs and safe counters,
the repeated-inventory draft reply is 134,699 bytes, exceeding 128 KiB; this exact
compact reply is 33,802 bytes. The request remains 101,061 bytes. This removes
redundant transport data without changing any grant, proof or RPC-size limit.

Reuse the managed channel deadline/cancellation and private-socket-only routing.
No renderer/mobile authority route and no raw session token forwarding. Prefer
shared protocol types over widening unrelated public RPC unions.

Use distinct speakable publication-capacity/recovery errors through the existing
frame detail path: name the affected machine and whether it is offline, pending
proof or still retaining required work. For example: "Publication permissions are
full while recovery waits for <machine>. Reconnect that machine and retry."
Do not label these compilation failures or promise that restart alone frees space.
Keep the last working generation and ordinary reload receipt barrier intact.

## Meaningful acceptance

1. Lower-only test capacity seam reproduces the current failure. Red/green proves
   automatic retirement, not a raised limit. Exercise both issue and accept caps.
2. More than 256 real generation changes in the isolated two-daemon flow; measure
   authority counts/bytes and prove they remain bounded. Include an existing live
   session and an archive across recovery. Distinguish this from Ubuntu SSH proof.
3. Pending origin request, pending canonical admission, completed/rejected replay,
   lost settlement acknowledgement, and source removal survive retirement/restart.
4. Offline/suspended peer and unreadable/inconsistent inventory retain grants and
   expose actionable errors. Reconnect resumes exact pending transaction.
5. Delayed accept/activation for a reclaimed provision refuses; out-of-order
   delivery of a retained provision succeeds; same source fingerprint selected
   again gets fresh issuance rather than reviving the retired identity.
6. Concurrent issue, accept, load capture/admission, reload and retirement cannot
   create a grant reference after its retirement proof. Model busy/retry and
   cancellation with deterministic barriers, not timing sleeps.
7. Inject failure before/after durable prepare, remote proof and local commit,
   including lost replies and restart. Verify exact transaction replay, no false
   capacity release and unchanged credential/owner IDs.
8. Migration from both full local legacy authority and partially delivered legacy
   remote authority; preserve journal verification, private-file invariants and
   both generation/provision identity checks. Use isolated copies, never installed
   authority records.
9. Relevant behavior tests, `check-runtime`, types/dependencies and affected wire
   validation tests. Existing 70-test baseline is recorded separately, not rerun
   without an implementation change or new failure justification.

## Exact implementation reservation request

Proposed one focused SPA-01 PR with tests and protocol documentation. Reserve only
these paths; adjacent files require coordinator allocation before editing:

- `apps/daemon/src/machines/remote-source-publication-protocol.ts`
- `apps/daemon/src/machines/remote-source-publication-protocol.test.ts`
- `apps/daemon/src/machines/remote-source-publication-relay.ts`
- `apps/daemon/src/machines/remote-source-publication-relay.test.ts`
- `apps/daemon/src/machines/remote-source-publication-authority.ts` (new; extract
  the authority owner when adding transaction state so relay stays transport glue)
- `apps/daemon/src/machines/remote-source-publication-authority.test.ts` (new)
- `apps/daemon/src/machines/remote-contexts.ts`
- `apps/daemon/src/machines/remote-contexts.test.ts`
- `apps/daemon/src/machines/remote-hosting.ts`
- `apps/daemon/src/machines/remote-hosting.test.ts`
- `apps/daemon/src/contexts/context-load.ts`
- `apps/daemon/src/contexts/context-load.test.ts`
- `apps/daemon/src/contexts/context-source-publications.ts`
- `apps/daemon/src/contexts/context-source-publications.test.ts`
- `apps/daemon/src/bootstrap/daemon-sidecar.ts`
- `apps/daemon/src/bootstrap/daemon-sidecar.test.ts`
- `apps/daemon/src/transport/daemon-server.ts`
- `apps/daemon/src/transport/daemon-server.test.ts`
- `apps/daemon/src/transport/daemon-channel-client.ts`
- `apps/daemon/src/transport/daemon-channel-client.test.ts`
- `tests/acceptance/remote-source-publication.test.ts`
- `docs/adr/2026-09-14-source-publication-retirement.md` (new)

Coordinator-owned narrow integration requests, not whole-file claims:
`docs/rebuild-plan.md` publication-authority paragraph and
`docs/daemon-runtime-ownership.md` new authority owner row. Any necessary runtime
gate ratchet must be coordinated; no new transitional allowances are authorized.
The existing `remote-context-ownership` APIs expose active/suspended inventories;
use those rather than request its implementation file initially. Session code,
mail wakes, Inbox, renderer, release tooling and canonical backlog are excluded.

Dependencies: none added or upgraded anticipated. Reuse existing Effect runtime,
owner-file/stable-file helpers, crypto and Bun tests; manifest/lock changes: none.
Sol implements after Astra specification and reservations. Delegate the same
hard-stop rule and dependency-reporting contract; no unplanned repair or scope
expansion. PR publication is authorized, merge/main publication is not.

## Approved storage amendment — exact implementation contract

Independent review found that the stronger universal recovery guarantee cannot
coexist with a combined 1 MiB file and up to 256 independent retained identities
for each of 256 peers: their SHA-256 digests alone require 2 MiB in binary.
Existing encoded-size refusal remains safe but cannot provide that guarantee.
An added aggregate retained-identity cap is not an acceptable implicit fix.

Coordinator selected separate permanent metadata and pending intent under
Brian's overnight default authority. No further human checkpoint is required.
The following is the parent specification to verify before implementation.

- Keep the grant authority at its existing 1 MiB and 256 issued/received limits.
- Store permanent peer authentication, retirement floor, revision, retained
  descriptors and last-proof replay facts separately. At most 256 private peer
  records, each at most 128 KiB, preserves the existing per-peer inventory bound.
  A single explicitly bounded metadata file is another encoding of the same
  inventory; no eviction or additional peer allowance is proposed.
- Keep one pending retirement transaction, separately bounded at 256 KiB to
  contain the existing at-most-128-KiB request plus exact owner, machine and
  before/after digests. Prove the final encoder bound before implementation.
  Peer records must not duplicate full request inventories in last-proof state.
- One existing runtime authority owner serializes all of these files. Persist
  and sync exact pending intent first, then durable peer fences/proof metadata,
  then the grant rewrite; clear pending intent last. Directory sync and existing
  owner-file identity checks apply to each transition. Boot restores permanent
  fences and pending intent before any issuance, verification or acceptance.
- Pending recovery must distinguish exact before/after grant hashes and refuse
  unexplained combinations. Crash tests cover every replacement/sync boundary,
  lost peer replies and restarted candidate gates before any integration claim.

A transient transaction file alone is insufficient: retained exceptions and
retirement floors must remain after completed proofs and final-grant removal.
The storage scope is approved; implementation and encoder evidence remain to be
completed. Shared law/runtime documentation changes remain coordinator-owned.

### Names, exact formats, and missing-file detection

All paths are beneath the already validated private state directory. Keep
`source-publication-authority.json`; add private mode-0700 directory
`source-publication-authority-peers/` and file
`source-publication-authority.pending.json`. Peer filenames are `<peerKey>.json`,
where peerKey is lowercase SHA-256 of canonical JSON `[ownerId,machineId,credential]`.
Never interpolate authored machine/context IDs into a path. Files are regular,
owner-held, mode 0600, single-link, stable reads; parent directories are owner-held
0700 directories, never symlinks. Recheck captured directory identity around I/O.

Grant file version 3 has exactly `version,ownerId,credential,nextOrdinal,peers,
issued,received`. Root owner/credential remain the original 64-hex values.
`peers` is a stable-order array of `[peerKey,peerFileHash]`, at most 256 entries;
both values are 64-hex. Hash exact canonical UTF-8 peer file bytes, not a parsed
object or a filesystem timestamp. Each grant is the tuple
`[ordinal,grantId,peerIndex,contextId,generation,sourceRoot,operationsBit]`.
Ordinal zero reconstructs the exact legacy provision; positive ordinal restores
the existing private v2 provision. Operations bits 1/2/3 map to create/replace/both
in canonical order. Owner, credential and machine come from the referenced peer.
Generation uses the existing opaque version-fingerprint validator (up to 128
ASCII characters), not a new SHA-only rule or the abandoned `~base64url` spelling.
Local-issued peers must match root owner/credential. Remote-received peers must
match the daemon's machine. All existing grant identity and uniqueness rules apply.

The manifest persists after the final grant disappears. Every named peer must
exist with the exact hash, and unexpected peer files refuse boot unless explained
by pending intent. A missing permanent peer can never be recreated at floor zero.
Peer order is append-only; retirement updates a fixed-width hash, never removes a
peer or renumbers references. The existing 256-peer capacity remains explicit.

Peer record version 1 has exactly `version,authorityOwnerId,ownerId,credential,
machineId,retirementFloor,revision,retained` and optional `lastProof`.
`authorityOwnerId` binds it to this grant file's root owner. Each retained entry
is the existing exact `{grantId,issuanceOrdinal,provisionDigest}` descriptor;
at most 256 per peer, no aggregate retained-identity cap. `lastProof` holds only
`requestDigest,proofDigest`; reconstruct retainedGrantIds in canonical sorted
order from retained. Do not copy the request inventory into lastProof. Validate
filename key, root identity, counters, all descriptor bounds and proof invariants.

Pending version 1 is one of these exact discriminated forms:

- `prepared`: `version,kind,authorityOwnerId,peerKey,machineId,request`.
  Local role only. Request is the exact existing reconciliation request.
- `applying`: `version,kind,authorityOwnerId,operation,beforeGrantHash,
  afterGrantHash` plus the operation's exact fields. Retirement operations
  `local-commit`/`remote-proof` add `peerKey,machineId,request,beforePeer,nextPeer,
  beforePeerHash,afterPeerHash`. Initial-peer `issue`/`accept` add
  `peerKey,machineId,provision,beforePeer:null,nextPeer,beforePeerHash:null,afterPeerHash`.
  `migrate` adds no arbitrary payload: all initial peers and the new grant file
  are derived exactly from the standing legacy/converted grants.

No free-form metadata, embedded full grant snapshot, or unbounded error strings.
Hash fields are SHA-256 of exact canonical file bytes; null is allowed only for
the absent initial peer. Applying retirement derives the after grant set by exact
peer identity, cutoff and nextPeer.retained, preserving every other grant and
above-cutoff issuance. Recompute both file hashes and reject any mismatch before
the first side effect. The next peer's retained IDs and proof digest must verify
against the exact request. Initial-peer transitions add exactly one provision.

Even an empty prepared inventory must resolve an existing manifest peer by
peerKey and prove the exact local root owner/credential/machine triple. nextPeer
must preserve that triple and authorityOwnerId; bind its revision exactly to
request.peerRevision and its floor to the validated non-regressing cutoff.
Reconciliation advances by exactly one revision; exact same-revision replay uses
the already durable proof instead of creating another applying transition.
beforePeer is the exact canonical old peer record, not just its hash. Verify
its hash against beforePeerHash and the before-manifest entry when standing;
bind both peer bodies to the same immutable identity. This preserves proof of
the previous revision/floor after its file has been replaced. Both beforePeer
and beforePeerHash must be null together for initial-peer creation.

### Atomic transitions and prepared concurrency

One authority owner serializes physical transitions. `prepared` closes only its
candidate grants. Existing protected grants remain verifiable; new grants for
existing peers above its cutoff may still use ordinary single-file replacement.
Boot validates the prepared peer's complete <=cutoff inventory against the exact
stored request; above-cutoff and other-peer additions do not invalidate it.
Full before/after grant hashes are captured only when switching to `applying`,
under serialization. A new peer requiring its own intent answers retry while a
prepared transaction occupies the one slot. Never overwrite another intent.

For applying: (1) validate all inputs and derive after bytes; (2) write/fsync/
rename/directory-sync applying intent; (3) replace and sync the peer record;
(4) replace and sync the grant file including the updated peer manifest hash;
(5) unlink the intent and sync its parent directory; (6) publish success and
release gates. A failed/uncertain write fences the live owner until recovery.
Clearing uses captured inode identity and reports unlink/directory-sync failure.
No network call occurs during the applying phase. Local prepared intent remains
durable across network failure; lost remote answers replay the exact request.

| Boot evidence / interrupted boundary | Required action before admission |
| --- | --- |
| No intent, all manifest hashes agree | Restore peers/floors, then admit. |
| Prepared intent, exact cutoff inventory | Restore candidate gates, retry the same request; no guessed proof. |
| Applying: grant before, peer before/absent-as-declared | Recompute after bytes; durably replace peer, then grants, then clear. |
| Applying: grant before, peer after | Re-sync the proved peer, replace grants, then clear. |
| Applying: grant after, peer after | Re-sync both proved files, clear intent durably, then admit. |
| Intent unlink visible but directory sync interrupted | If intent reappears use applying recovery; if absent require complete manifest agreement and sync before admitting. |
| Grant after but peer before, unknown hashes, missing undeclared peer, changed root, malformed intent | Preserve all evidence; fail closed with a recoverable authority error. |
| Temp creation/write/file-sync/rename interrupted | Apply the temporary-evidence rules below before any replacement. |

Same before/after hashes are legal for a no-op grant set; peer manifest updates
normally distinguish them. Never infer commit from file existence alone. Crash
tests inject before and after every file sync, rename, directory sync, unlink and
clear-directory sync, including migration and last-grant retirement.

### Migration and downgrade

Only released legacy v1 is automatically migrated. Unreleased draft compact v2
is not a supported installed format and refuses explicitly without rewriting.
Before migration, require no unexplained metadata/intent. Persist `applying:
migrate` with exact before/after grant hashes. Derive floor-zero/revision-zero
peers for all distinct issued and received triples, including every local issued
machine; write all initial peers, then the v3 grant manifest, then clear intent.
On crash, derive the same peers from either exact before or exact after grants,
accept only absent or byte-identical expected initial peer files, finish and sync.
Never migrate a file whose role or identities are invalid. Preserve every exact
provision and original owner/credential. No work runs during migration.

For an after-v3 migration image, every manifest peer must already exist and match
its hash; missing metadata is unexplained and is not recreated. During applying
recovery only, the exact nextPeer may explain a before-manifest hash mismatch.
Decode grant tuples using its unchanged authenticated triple to derive the after
grant image before enforcing the new retirement floor. This is recovery-only
decoding; no temporarily inconsistent grant is exposed for verification/admission.

An older daemon refuses version 3 through its strict version decoder. Before
the v3 rename, legacy v1 still contains all original grants and no retirement has
occurred. No automatic downgrade, floor reset, alternate empty bootstrap or
deletion of newer-format files. Existing daemon build compatibility remains the
transport guard; release numbering belongs to the Installation owner.

### Aggregate bounds and temporary evidence

Maximum live encoded bytes are 256*128 KiB + 1 MiB + 256 KiB = 34,865,152
(33.25 MiB), across 258 files. Serialize all writes: one replacement temp adds
at most 1 MiB, for a 35,913,728-byte (34.25 MiB), 259-file owned peak.
Before every write and at boot, inventory the dedicated peer directory and the
authority-owned root names with bounded streaming enumeration. Stop on a 257th
peer, a second temp, an oversized file or unknown owned name before allocating
contents or writing another temp. Unrelated state-owner paths are not claimed.

The existing helper's `<target>.<uuid>.tmp` names are recognized only for these
exact targets. Do not adopt arbitrary temp contents. A fully validated temp whose
bytes equal the durable standing target may be removed after syncing that target
and parent; likewise only an exact intent-authorized after image may be resolved
through the applying matrix. Partial, malformed or unexplained temp evidence is
preserved and boot refuses with its path and recovery reason, not credentials.
This conservative failure is explicit; do not claim every torn temp self-heals.
No new write occurs until temporary evidence is resolved, so repeated crashes
cannot accumulate an unbounded set of temps. A crash while cleaning a proved temp
repeats the same identity-checked cleanup and directory sync.

Read each file only after metadata/size/count validation, through stable bounded
reads. Maximum single raw allocation is 1 MiB. Total raw reads per complete pass
are bounded by 34.25 MiB including one temp; stream/decode/release raw byte arrays
instead of retaining all raw files. Parsed inventory is independently bounded by
256 peers * 256 descriptors; JS object overhead is not claimed to equal disk size.
No pagination omission, truncation, eviction or increase to grant/RPC bounds.
Boot may use at most three such inventory passes (inspect, recover, validate),
for at most 107,741,184 raw bytes read; if state still changes or cannot be proved,
fail closed instead of rescanning indefinitely. This is an I/O ceiling, not a
requirement to reread every file or retain all raw contents in memory.

Before implementation, independently calculate the exact maximum JSON encoder
sizes (including control-character escaping and 16-digit safe counters) and prove
legacy v1 -> grant-v3 shrink with the manifest included. Then add boundary tests
for the actual encoders, all-peer metadata, undelivered exceptions and every
recovery row. Fix older test names that overstate what migration fixtures prove.

### Verified encoder bounds for this exact schema

Independent review gives the grant migration inequality, for n>=1 legacy grants
and p<=n referenced peer triples: each tuple saves at least 241 bytes; each
manifest entry including comma costs at most 136; header grows 27 bytes. Thus
`v3Bytes-v1Bytes <= 26-105*n`: even one grant shrinks by at least 79 bytes, or
64 bytes with maximum nextOrdinal width reserved. Empty authority is 223 bytes
(238 at maximum counter width). Preserved string escaping cancels; removed long
or escaped owner/machine fields only increase savings. Do not add schema fields
without recalculating this bound. Migration creates only referenced triples.

Parent independently serialized maximum-length valid field constructions using
compact UTF-8 JSON: 256 unique 128-byte IDs, 16-digit counters, 64-hex digests,
128-byte owner, and machine string of 512 allowed U+0001 characters (3,074 JSON
bytes including quotes). Exact results: request 101,061 bytes; peer 70,989 bytes;
retirement applying intent including exact beforePeer is 246,720 bytes, leaving
15,424 bytes under 256 KiB. Without beforePeer the earlier draft was 175,717 bytes,
but could not validate prior counters after peer replacement. An over-conservative initial-peer intent
including a full retained peer and a provision with a 4,096-byte mostly-control
canonical sourceRoot and maximum 128-byte opaque generation is under 104 KiB,
including null beforePeer.
All fit the approved 128/256 KiB caps.
These are independent encoder arithmetic, not implementation test results.

## Human-approved first-contact registration amendment

Brian approved the proposed owner-only registration change in this task after
reviewing its purpose and trust model. This supersedes the first-contact hold.

Add dedicated `POST /v1/source-publications/register-owner` on the existing
managed daemon transport, outside `/v1/rpc/*`. The daemon admits it only through
the socket arm, rejects every Authorization header and device/gateway/sealed
arm, and exposes no SDK verb. A publication bearer cannot register itself.
Native desktop's generic RPC bridge accepts arbitrary dotted procedure names,
so a new no-auth RPC name alone is insufficient for renderer exclusion. The
chosen dedicated path must remain absent from that bridge's allowed paths.

Exact request: `{version:1,ownerId,machineId,credential}`. Owner identifiers retain
legacy <=128-byte syntax, credential is 64 lowercase hexadecimal characters,
and machineId uses the existing bounded machine syntax and must equal the
receiving non-local daemon's identity. The existing managed Unix/SSH connection
is the authorization boundary, not claimed identity or a caller-supplied token.
The client adds a dedicated method on that transport with a bounded body and the
existing composed deadline/cancellation; no new transport or per-call process.
Return a small exact identity acknowledgement without echoing the credential.

One authority owner persists a new peer-only applying transition: before/after
grant manifest hashes, exact peer key/triple, null beforePeer/beforePeerHash,
and canonical initial nextPeer/afterPeerHash. Initial floor and revision are
zero, retained is empty, no lastProof. Grant arrays and issuance counter remain
unchanged. Write intent, peer, manifest, then identity-checked intent clear;
recover each before/after boundary using the existing complete-plan validation.
An exact existing triple is idempotent and preserves all permanent metadata.
Missing/corrupt referenced metadata never becomes a new registration. Unknown
or conflicting records refuse without erasing evidence. Existing legacy distinct
credential triples remain representable; registration must not merge them.

Registration precedes authenticated recovery for a previously unknown owner.
Capacity recovery must establish the machine client and register without issuing
a new grant or requiring staged historical source. Resume any existing prepared
retirement before ordinary publication reads. Protect each owner's real durable
references, retire only through exact matching proof, then resume hosting.

Required evidence: full 256-issued legacy authority with an empty remote and no
historical source recovers through the production managed boundary; registration
alone creates no grant/activation; exact repeat has no writes or floor reset;
wrong machine, malformed body, Authorization headers, forwarded/session tokens,
and non-socket arms refuse before handler mutation; crash/retry preserves peer
metadata and manifest consistency. These are acceptance requirements, not yet
pass claims. Shared law amendment remains a proposed coordinator integration.

### Hosting reference clarification from integration review

A removal tombstone's synthetic fingerprint is coordination metadata, not a
publication source generation; it has never received a grant and must not be
inventoried as one. Real active and rollback source generations remain protected.
A plain staged directory can precede host.activate and authority acceptance.
Its issued provision is protected by the configuration daemon's durable pending
ownership before host.sync, including never-delivered provisions in the retained
allowlist. Staging alone cannot publish or execute through a missing grant;
activation must still accept the exact provision under the retirement floor.
Remote inventory must distinguish this pre-acceptance stage from active/rollback
and custody references. Do not turn this distinction into a general missing-
grant fallback: an unexplained active or recovery reference still refuses.

### Read-only reference change detection

The authenticated private `source-publications.references` operation accepts
exactly `{}` and returns exactly `{version:1,digest}`. Under the existing custody
and hosting gates it globally validates referenced bindings, then hashes the
sorted protected grant IDs for the exact authenticated owner/machine/credential.
This read creates no authority transaction or durable write. It is a change
signal, not retirement proof; the actual reconciliation still resnapshots under
its gates and validates the exact prepared inventory.

The relay combines that digest with local ownership/load reference digests,
issuance state, capacity refusals, and managed client identity. Source removal
and remote-only reference release therefore retrigger without a new issuance.
Successful commit caches the post-commit issuance state; unchanged polls must not
cause another durable transaction. Missing required reference providers refuse.
