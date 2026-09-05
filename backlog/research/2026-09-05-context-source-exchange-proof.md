# Local source exchange foundation

2026-09-05. Bounded CB-02 replacement foundation; not a public replacement
implementation. Only the descriptor-anchored source filesystem and its tests
change. No journal, hosting, SDK, renderer, installed configuration, or native
helper changes are part of this slice.

## Operation and custody

`exchangeOwnedTrees(left, right)` requires two distinct, complete tree handles
owned by the same filesystem adapter. It retains each tree's original parent
identity, entry name, root inode, expected source bytes, and directory topology.
It refuses an ancestor/descendant pair and requires both trees and parents to
belong to one filesystem. Once the pair is accepted, both handles lose automatic
cleanup authority before any binding/content validation can fail. A preflight
edit to one tree therefore cannot make owner shutdown delete its unchanged peer.

The implementation verifies both parent descriptors, entry/root bindings,
contained inode identities, bytes and topology. It then performs one native
exchange, verifies both resulting trees and bindings, attempts both parent syncs
in stable order, and verifies the pair again. Only complete success transfers
both handles to their opposite locations and restores their existing cleanup
rights. The receipt follows tree identity: `left` is the original left tree at
the former right location, and conversely for `right`.

An error retains the original pair as `SourceTreeExchangeError.intent` and
permanently disarms automatic cleanup in those handles. `unchanged` means the
native exchange was not attempted; it does not assert that an external writer
left the trees unchanged. `exchanged` means the expected resulting pair was
verified but its directory barriers were not confirmed. `ambiguous` does not
attest to the final pair. The primary cause survives; multiple barrier and
verification failures are aggregated in stable order. Both explicit removal and
owner shutdown refuse cleanup. Shutdown still closes descriptors and reports
that recovery remains necessary.

A fresh, explicitly authorized owner can inspect the two recorded locations,
recognize either the original or exchanged arrangement, synchronize the parents,
and adopt each exact record through the existing `adoptTree` boundary. The tests
exercise that handoff; this primitive neither persists evidence nor supplies a
new registry or transaction coordinator. A future journal must durably retain
intent before exchange and decide publication, rollback, and cleanup.

## Native contract and execution scope

Apple documents `renameatx_np` with `RENAME_SWAP` as an atomic exchange on
supporting filesystems. Its public header defines the flag as `0x00000002`; the
installed MacOSX15.4 SDK header agrees. The existing FFI symbol is sufficient;
no ordinary-rename fallback or additional native helper is introduced.
Sources: [Apple rename manual](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/man/man2/rename.2),
[Apple public header](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/stdio.h).

Linux defines `RENAME_EXCHANGE` as the same bit and documents atomic exchange of
existing entries; unsupported combinations/filesystems and cross-mount operations
can refuse. Those definitions were checked, not executed on Linux.
Sources: [Linux UAPI header](https://github.com/torvalds/linux/blob/master/include/uapi/linux/fs.h),
[Linux rename manual](https://man7.org/linux/man-pages/man2/renameat2.2.html).

Executed environment: Darwin arm64, Bun 1.3.2, two temporary parent directories
on the same local filesystem. The adapter's existing validated enumeration gate
still limits tree custody operations to macOS arm64. Linux exchange, a second
writable filesystem, unsupported-volume flags, and actual power-loss durability
are not claimed as executed evidence. Device equality is checked before the
syscall; a real missing-destination refusal proves no fallback move occurs.

This is atomic entry exchange, not inode compare-and-swap. A same-UID writer can
substitute an entry after the last preflight observation. The syscall can move
that competitor; postflight verification then disarms both handles and preserves
all trees instead of deleting or automatically exchanging an unproved pair back.
Descriptor anchoring also does not prove the configured pathname still names a
parent: ancestor replacement is deliberately tested, and a future journal must
revalidate its configured-root identity. No coordinated multi-file authoring
snapshot or complete CB-02 replacement behavior is established here.

## Executed proof

The tests use real temporary directories and native exchange. Coverage includes:

- Two nonempty trees under distinct parents and under one parent; exact root
  identities, source contents, receipt locations and subsequent owned cleanup.
- Preflight content and root substitutions on either side, preserving the other
  generation through owner shutdown.
- Substitution on either side immediately before or after the syscall; in-place
  edits before exchange, after exchange, and during directory sync.
- Parent pathname replacement while held descriptors continue addressing only
  the original parents; unrelated replacement-path content survives.
- Exceptions before exchange, after exchange, and at either parent barrier;
  both parent barriers are attempted and their failures retain stable order.
- A native missing-destination refusal without fallback publication; ancestor
  pairs refuse before the native operation.
- Explicit fresh-owner adoption of retained evidence after an interrupted
  operation, including actual child-process exits before/after exchange and
  after each parent barrier. These are process-exit tests, not power-cut tests.
- A separate reader process observes both directory entries during 100 repeated
  exchanges without either entry becoming absent. Every child is joined.

Initial RED: `/private/tmp/tend-source-exchange-red.log` (missing primitive).
Additional preflight-custody RED:
`/private/tmp/tend-source-exchange-preflight-red.log`.

Final filesystem suite: **48 passed, 0 failed, 212 assertions**:
`bun test apps/daemon/src/contexts/context-source-filesystem.test.ts`.
Log: `/private/tmp/tend-source-exchange-final.log`.

Adjacent filesystem/snapshot/journal gate before the final ancestry-only test:
**89 passed, 0 failed, 397 assertions**.
Log: `/private/tmp/tend-source-exchange-adjacent.log`.
`bun run check-types:core` and `bun run check-deps` passed (316 source modules).
No journal or hosting implementation was changed.

## Coordinator verification after cleanup

One bounded Claude cleanup and independent Astra Medium review are complete.
The coordinator's filesystem/snapshot/journal gate passes 90 tests, zero failures
and 400 assertions in 16.10 seconds. Core TypeScript checks pass. Logs:
`/private/tmp/tend-exchange-post-cleanup-tests.log` and
`/private/tmp/tend-exchange-post-cleanup-types.log`. These are macOS arm64
results; public replacement and native power-loss behavior remain outside this
foundation. Source is frozen before the dependent hosting work.
