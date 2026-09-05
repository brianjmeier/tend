# CB-02: bounded filesystem extension proof

Status: independent final review and the lead's integration gate passed.
This extends the [first filesystem proof](2026-09-05-context-source-filesystem-proof.md),
without implementing a journal, publication, hosting, SDK, or remote return path.

## Implemented operations

`context-source-filesystem.ts` now provides exclusive captured-tree creation,
complete bounded inspection, directory synchronization, bigint device/inode
identity, and cleanup of an opaque owner-issued tree. Creation synchronizes
files, nested directories, the tree, and its parent. These barriers do not form
a publication transaction or a durable receipt.

Creation checks the complete inventory budget before creating its root:
4,096 files, 64 MiB contents, 4,096 directories, 32 path components, and 256 KiB
of path metadata counting both file paths and directory prefixes. Inspection
enumerates the complete tree, includes extra regular files in its digest, and
refuses links, special files, unsupported names, collisions, and exceeded
bounds. It does not silently omit unexpected files from cleanup admission.

Directory streams use `openat` on `.` relative to the held descriptor, then
`fdopendir`, `readdir`, and `closedir`. They never resolve the original pathname
and do not share the held directory's enumeration offset. Node descriptor APIs
handle file reads/writes, fsync, and bigint fstat; native stat layouts are not
decoded. Renaming an ancestor and inserting another directory at its old path
does not redirect these operations.

Cleanup first verifies the original parent entry and complete owned inventory,
then checks descendant identities during removal. Observed edits, extra files,
and competing canonical directories refuse cleanup. Partial creation either
cleans its owned entries or throws `SourceTreeCreationError`, retaining the
primary cause, cleanup failure, and opaque custody handle. An interrupted
cleanup can finish its remaining entries or parent synchronization barrier.
Owner shutdown attempts remaining cleanup and reports unresolved custody while
closing descriptors. This custody is in-process; crash recovery needs the
later journal and is not claimed here.

## Verified platform boundary

Enumeration and creation are enabled only for **macOS arm64** in this proof.
Other targets explicitly refuse these operations. Existing non-enumerating
Linux read/open/rename behavior remains available.

`tooling/verification/context-source-dirent.c` verifies the installed target
headers against the exact function returned by `dlsym("readdir")`. On this Mac:
record length offset 16, width 2; name offset 21; name capacity 1,024;
`NAME_MAX` 255. The adapter reads only record length and the bounded name.
`/dev/fd/<directory-fd>` was tested and returns `ENOTDIR` here; it is not used.

The first creation test exposed Darwin arm64's variadic `openat` mode ABI.
Creation uses the fixed-arity `__openat` declaration verified against Apple's
[published syscall wrapper](https://github.com/apple-oss-distributions/xnu/blob/main/libsyscall/wrappers/open-base.c).
The local harness verifies the exported function, two-byte `mode_t`, exclusive
0600 creation, and close-on-exec. Missing required symbols fail acquisition;
there is no ordinary path fallback or distributed native shim.

## Concurrency limitation

Identity checks followed by `unlinkat` are guarded observations, not atomic
inode-CAS. They do not fence an arbitrary same-UID writer changing an entry
between check and removal or writing through an already-open file descriptor.
The future publication owner must coordinate Tend operations and callers must
coordinate external edits during replacement. This proof introduces no
quiescence flag, immutable canonical source, or indefinite backup protection.

## Verification

- Filesystem and snapshot suite: **22 passed, 96 assertions**. Covers anchored
  ancestors, occupied and symlink targets, extra/special entries, file and
  directory-prefix bounds, observed mutation refusal, partial-write/fsync
  cleanup, retained synchronization custody, and shutdown cleanup.
  Log: `/private/tmp/tend-source-fs-extension.log`.
- Core types passed: `/private/tmp/tend-source-fs-types.log`.
- Dependency boundaries passed across **313 modules**:
  `/private/tmp/tend-source-fs-deps.log`. Owned-path whitespace check passed.
- C target-ABI harness passed: `/private/tmp/tend-source-dirent-abi.log`.
- A compiled Bun 1.3.5 executable exercising the actual adapter completed
  **200 create → inspect → remove cycles**, verified 0600/0700 modes, and kept
  descriptor count at **6 → 6**. Log: `/private/tmp/tend-source-fs-compiled.log`.
  This is a compiled adapter proof, not a new sidecar protocol entry.

Review feedback corrected native-error capture before close, primary/cleanup
error aggregation, cleanup of a failed second library acquisition, and the
complete directory-prefix admission budget. No new dependencies, installs,
commits, journal records, or installed Tend configuration changes were made.

Changed paths are the filesystem module and test, the C verification harness,
and this report. Durable receipt capacity and publication remain the next
separate owner proof; capacity exhaustion must refuse admission without silent
receipt eviction.

The combined repository gate passes **3,137 tests, 66 skipped, zero failures**,
plus all types, dependency boundaries, desktop/mobile-web/sidecar builds and
the 10-test Tend-only acceptance group. See the
integration baseline (larger integration-branch document, excluded from this PR) for exact logs and
remaining environment/approval gates.
