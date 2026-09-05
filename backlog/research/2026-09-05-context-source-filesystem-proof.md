# CB-02: first source-filesystem proof

Status: independently reviewed bounded implementation proof. This does
not implement `contexts.load`, source publication, or complete CB-02. Brian's
approval of the primitive and Mac-authoritative design A remains settled in
the proposal (larger integration-branch document, excluded from this PR).

Independent Astra review of the frozen source, tests and report is clean after
the close-on-exec and path-metadata findings below were fixed. The reviewer
performed read-only inspection; execution evidence belongs to the author and
the lead's integration run.

## Implemented boundary

- `apps/daemon/src/contexts/context-source-snapshot.ts` constructs a manifest
  from intended bytes and captures exactly its files from an admitted directory
  descriptor. Every byte length and SHA-256 must match. It freezes copied
  manifest entries and encoded source strings; later disk or caller-buffer edits
  cannot alter the returned generation. Unlisted files are not captured.
- `apps/daemon/src/contexts/context-source-filesystem.ts` owns one Bun FFI library
  handle and its open directory descriptors. Root traversal, nested reads and
  moves use held descriptors and single-component names. Symlinks are refused
  during root traversal and reads. Shutdown closes admission, every remaining
  descriptor, and the library; explicit directory closure is also supported.
  Every native open atomically sets close-on-exec, so retained directory
  capabilities are not inherited through exec.
- The manifest preserves the established 4,096-file / 64 MiB content limits.
  This initial format accepts portable ASCII path components, with 255-byte
  components and 4,096-byte logical paths. It rejects traversal, hidden/backup
  paths, deployment paths including `.tend-host.json`, `.tend-ui` and
  `node_modules`, and case/file-directory collisions. `tend.context.ts` is
  required. These are source-format bounds, not a sandbox for trusted code.
  Path metadata is separately bounded to 32 components per path and 256 KiB
  across the manifest before constructing collision-prefix maps.

Source capture is synchronous and bounded. No runtime or module-global library
is constructed at import time. Future integration must construct one adapter
inside an explicitly owned lifetime, close directory handles after use, drain
capture/publication work before closing the adapter, and choose the appropriate
worker execution seam for synchronous collection.

## No-clobber move

Darwin uses `libSystem.B.dylib` / `renameatx_np` / `RENAME_EXCL = 4`; Linux uses
`libc.so.6` / `renameat2` / `RENAME_NOREPLACE = 1`. Unsupported symbols or
filesystem behavior refuse; there is no ordinary-rename fallback and no child
process per operation. FFI calls synchronously capture thread-local errno.

The actual Mac probe preserves an occupied empty directory, dangling symlink,
and a competing directory created in the replacement gap. Both promotion and
rollback refuse the competitor; the old, staged and competing contents survive.
Moves operate relative to retained parent descriptors even if their original
pathnames are replaced.

This proves destination no-clobber. It does not prove expected-source inode CAS,
atomic multi-file edits, or crash durability. Parent-directory fsync, request
identity, a journal, recovery, duplicate context claims and activation remain
future publication-owner work. Ordinary canonical source remains editable;
a Tend gate only serializes Tend operations. No indefinite backup-retention
policy is introduced by this proof.

Primary references:
[Apple rename contract](https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/man/man2/rename.2),
[Apple flags](https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/sys/stdio.h),
[Linux rename contract](https://man7.org/linux/man-pages/man2/rename.2.html),
[Linux flags](https://raw.githubusercontent.com/torvalds/linux/master/include/uapi/linux/fs.h),
[Bun FFI](https://bun.sh/docs/runtime/ffi).
Linux requires the libc symbol, kernel operation and filesystem support; the
manual records kernel 3.15 / glibc 2.28 availability. The repository's Linux
runtime target is glibc. Linux execution remains **unproven** in this slice;
the local Docker daemon was unavailable. No remote machine was mutated.

## Verification

On Mac with Bun 1.3.5:

- `bun test apps/daemon/src/contexts/context-source-filesystem.test.ts apps/daemon/src/contexts/context-source-snapshot.test.ts`:
  **13 pass, 0 fail, 57 assertions**. This includes a deterministic source edit
  between individual reads, generation mismatch, symlink refusal, immutable
  capture, path/budget validation, competing moves, descriptor anchoring and
  closed/foreign-handle rejection, kernel close-on-exec flags and metadata bounds.
- Core TypeScript and dependency-boundary checks pass.
- An isolated compiled Bun artifact imports these exact modules and performs
  200 construct/capture/failed-read/conflicting-move/close cycles. Descriptor
  count is unchanged (6 before, 6 after). This tests both explicit handle closure
  and owner-driven closure. Build/probe files are under `/private/tmp`; no
  dependency installation or installed Tend configuration was touched.

The case-alias directory regression (`a/x.ts` beside `A/y.ts`) failed before its
manifest validation fix and passes afterward. The first new suite was written
before its implementation; its initial failure was missing feature modules,
not a demonstrated regression in existing Tend behavior.
Independent draft review found missing atomic close-on-exec on raw `openat`
descriptors and potential quadratic path-metadata allocation. Both have
red-to-green regressions and fixes in this proof. The first checks actual
`fcntl(F_GETFD)` state; it does not depend on how Bun happens to spawn a child.

## Explicitly not established

This is a byte-capture seam, not a compiler. A manifest entry may still import
an unlisted dependency. Later pre-publication validation must resolve against
only the captured tree and the existing explicit framework externals; it must
refuse missing dependencies rather than fall back to the live source tree or
ambient projected dependencies. No general trusted-code filesystem restriction
is claimed. Source-machine authorization, Mac pull/return protocol, publication
receipts, hosting, catalogue and SDK integration are unchanged.
