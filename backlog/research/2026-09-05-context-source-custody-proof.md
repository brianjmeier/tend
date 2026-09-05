# CB-02: filesystem custody transitions

Status: source frozen for independent review and integration. This extends the
[filesystem adapter proof](2026-09-05-context-source-filesystem-extension-proof.md).
It does not implement journal persistence, source publication, claims admission,
discovery coordination, hosting, or an SDK operation.

## Recorded evidence and transitions

`describeOwnedTree` returns frozen parent identity, basename, root identity,
captured source bytes/manifest/digest, and complete directory inventory. Device
and inode values remain exact decimal strings. Describing rechecks the current
parent entry and owned inventory.

`adoptTree` requires that exact recorded evidence and a freshly admitted parent
descriptor. It refuses changed parent/root identities, changed contents, extra
directories/files, links, malformed evidence, and duplicate custody within the
same owner. Only complete matching evidence creates an opaque cleanup token.
This API expects previously recorded evidence; inspecting a reserved basename
after restart does not invent the missing historical identity.

`moveOwnedTree` rechecks source evidence, retains the destination descriptor,
and performs no-replace movement. An occupied target leaves original custody
unchanged. It verifies the moved root and inventory before assigning cleanup
custody at the new location. If a source substitution moved a competitor, both
locations remain in an explicit ambiguous intent and automatic cleanup refuses.
On a verified move, custody tracks the new location before directory fsync;
a barrier failure reports `SourceTreeMoveError` with outcome `moved` and keeps
that location. The successful answer uses the already verified evidence, so no
later redundant inspection can obscure whether movement happened.

`releaseOwnedTree` has an internal precondition: its caller has already received
a durable owner's acknowledgement for the record. The filesystem neither
checks a fake durable flag nor proves/writes that journal acknowledgement.
Release disarms cleanup before any fallible record validation or descriptor
operation. Even a later mismatch/error cannot make `close` reclaim acknowledged
source. Shutdown still closes descriptors for released and ambiguous custody;
ambiguous custody reports recovery failure and preserves its intent.
Every admitted release failure is a `SourceTreeReleaseError` with explicit
`cleanupDisposition: "disarmed"`, expected evidence when available, location,
and the original cause. That disposition never proves journal transfer and
never means automatic cleanup remains active. Both record-mismatch and
descriptor-close failures exercise this boundary.

## Crash and concurrency limits

- After mkdir but before recording root identity, an occupant is unknown.
  A future durable intent keeps its reserved location addressable; this proof
  refuses adoption without identity and does not clean by basename.
- Recovery can adopt an exactly recorded complete stage. A future journal must
  inspect source/destination evidence after an interrupted move and preserve
  ambiguity rather than infer syscall completion from a phase label.
- Release's durable-owner precondition and ordering belong to the future
  coordinating owner. These tests use retained records as a controlled stand-in;
  they do not demonstrate durable journal or crash recovery integration.
- Filesystem checks remain observations under the coordinated-operation
  contract. They are not generic same-UID inode-CAS and cannot fence arbitrary
  writes through old open descriptors. Canonical files remain editable.
- New enumeration/custody operations retain the macOS arm64 verification
  boundary. Existing non-enumerating Linux operations are unchanged.

## Verification

- Filesystem and snapshot suite: **30 passed, 138 assertions**.
  `/private/tmp/tend-source-custody-tests.log`.
- A final compiled Bun 1.3.5 adapter executable completed **200 cycles** of
  create → describe → release → reopen → adopt → move → remove, with descriptor
  count **6 → 6**, retained root identity, and 0600/0700 modes.
  `/private/tmp/tend-source-custody-compiled.log`.
- Architecture boundaries passed across **313 modules**:
  `/private/tmp/tend-source-custody-deps.log`. Owned-path whitespace passed.
- Final core type check passed after the coordinated provisioner fixture fix:
  `/private/tmp/tend-source-custody-types.log`.

Tests cover exact adoption after ancestor replacement, failed-adoption
descriptor cleanup, wrong/missing recorded identity, changed complete
inventory, occupied movement, post-move sync failure, ambiguous substitution,
and irreversible release even when validation or descriptor closure subsequently
fails. The compiled proof was rebuilt from the final release-error fix.

Changed paths: `context-source-filesystem.ts`, its test, and this report. No
journal/hosting/catalogue/discovery changes, new dependencies, commits, or
installed Tend configuration changes were made.

Independent final review is clean. The combined provisioner/custody gate passes
**3,151 tests, 66 skipped, zero failures**, all core/UI/example types,
313 dependency boundaries and standard sidecar builds. See the
integration baseline (larger integration-branch document, excluded from this PR) for exact logs and
remaining implementation and environment gates.
