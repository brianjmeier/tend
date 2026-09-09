# File-authoring backend proof

These droppable helpers let trusted authored code read an explicitly configured
source file, complete a small TypeScript draft, save it with an expected revision,
and freeze an excerpt for later readback. This proof
has no board integration, session binding, automatic working-directory grants,
or new Tend SDK operations.

```ts
import { openRoots } from './rooted-read'
import { readReference } from './file-reference'
import { openExcerptStore } from './excerpt-store'

const roots = openRoots({ project: '/absolute/canonical/project' })
try {
  const store = openExcerptStore('/absolute/private/excerpt-store')
  try {
    const reference = { root: 'project', path: 'src/example.ts' }
    const source = readReference(roots, reference)
    const excerpt = store.freeze(roots, reference, source.revision, {
      start: { line: 1, column: 0 },
      end: { line: 1, column: 3 },
    })
    const retained = store.read(excerpt.id)
  } finally {
    store.close()
  }
} finally {
  roots.close()
}
```

The store directory must already exist. Root names are explicit local-owner
configuration, not machine identities or inferred session capabilities. Source
paths are relative to those roots. Descriptor-relative traversal rejects
symlinks and observed binding changes, requires a regular leaf, and reads at
most 1 MiB. Revisions are SHA-256 hashes of exact source bytes.

Input must be valid UTF-8. BOM and CRLF bytes are preserved. Lines are 1-based;
columns are 0-based UTF-16 code units excluding line terminators. Ranges include
the start and exclude the end; positions splitting surrogate pairs are invalid.
Excerpts allow at most 32 KiB and 500 endpoint-inclusive lines, counting an empty
final endpoint line. A stale expected revision refuses freezing.

Storage is a trusted private directory. Default capacity is 128 excerpts and
4 MiB of persisted JSON, including metadata; admission refuses overflow without
eviction. Readback validates the complete stored shape and excerpt consistency.
It does not authenticate malicious but well-formed provenance against missing
source bytes. Frozen content survives source changes and normal store reopening.

One owner holds a nonblocking OS `flock`; synchronous admissions serialize under
that owner. Close and process death release the lock automatically. The reusable
`.owner` inode stays in place and must not be deleted to bypass ownership. There
are no PID heuristics or force-unlock operations. Publication syncs the file and
store directory; this proof does not include interrupted-write recovery.

Support is explicitly **Darwin arm64 and Linux x64** — the pairs with an
executed libc ABI proof from `tooling/verification/context-source-dirent.c`
(Darwin 2026-09-05, Linux x64 2026-09-09; see
`backlog/research/2026-09-09-linux-x64-enumeration-proof.md`). Native constants,
directory-record offsets and descriptor close-on-exec behavior were verified on
each target separately, never inferred across them. `isVerifiedPlatform` is the
one predicate every owner here shares. **Linux arm64 and every other pair remain
unsupported and unexecuted**; they register API-refusal tests instead of native
filesystem tests.

The optional `typescript-completion.ts` helper owns one configured Node /
TypeScript language-server process through `tend.manage`; its entire process
group is stopped and joined when the context retires. It supports existing `.ts`
and `.tsx` files under one explicit root, two open drafts, four queued requests,
and plain completion edits. Executable, server arguments, and `tsserverPath` are
local owner configuration. Automatic typing acquisition is disabled. This is
trusted project code: the language server may follow project imports/configuration
beyond the selected file, so a source root is not a language-server sandbox.

Drafts are at most 8 KiB of exact UTF-8, with monotonic versions and UTF-16
positions. Replies carry the draft version and content revision; `applyCompletion`
rejects a reply for different text, version, or reference. `acceptDraft` records
a subsequent authored edit before saving and invalidates pending completion.
Requests time out after five seconds by default, frames and output are bounded,
and an exited helper is reaped before the next request starts a replacement.

`roots.save(reference, expectedRevision, text)` stages a bounded sibling file,
preserves permission bits, syncs it, revalidates the source revision and held path
bindings, and atomically renames it into place. A parent-directory lock excludes
other participating saves. This is optimistic concurrency: an arbitrary external
writer can still race between final validation and rename; it is not a filesystem
compare-and-swap. Observed conflicts refuse publication and remove the temporary
file. A post-publication sync failure can report an error after replacement.

Verification: `bun test examples/file-authoring/file-authoring.test.ts
examples/file-authoring/typescript-completion.test.ts` reports **24 passed, one
platform-conditional skip, 243 assertions** on Darwin arm64 with Bun 1.3.5, and
**28 passed, four platform-conditional skips, 265 assertions** on Linux x64 with
Bun 1.3.11.
Coverage includes exact Unicode content, filesystem substitutions, save conflicts,
competing owners, descriptor closure, retained provenance, stale completion,
and invalid/oversized edits. Configured executable fault fixtures prove reply
timeout cancellation and malformed/oversized-frame refusal, including bounded
process-group cleanup when the peer ignores SIGTERM.

`tests/acceptance/file-authoring.test.ts` copies these helpers into temporary
authored contexts and drives ordinary actions through the real daemon RPC. It
proves real TypeScript `apple` and TSX `title` completions, caller-side application,
revision-checked save, exact subsequent excerpts, stale draft and external edit
refusals, process reuse, crash/restart, and process-group retirement. The local
`typescript-language-server` executable and repository TypeScript server must
already be present; no dependencies are installed by the test.

`BRIAN_SETUP_ROOT=/private/tmp/tend-no-private-setup TEND_ACCEPTANCE=1 bun test
tests/acceptance/file-authoring.test.ts` reports **two passed, 43 assertions**
on Darwin arm64 with Bun 1.3.5 and the configured language-server CLI on `PATH`.
The acceptance proof requires permission to bind its temporary local Unix socket.
Isolated strict TypeScript checks pass. No shared harness, SDK, board, or
session-binding behavior is added. The Linux x64 run of the same acceptance file
passes its non-language-server test and reports the completion test as a named
skip: it needs a `typescript-language-server` executable that is absent there,
and nothing is installed to supply one. A missing dependency is a skip, never a
failure.

Detached process-group retirement is a **separate** platform question from the
file ABI and has its own predicate, `isProvenProcessGroupPlatform` — Darwin
arm64 only. `createTypeScriptCompletion` refuses to spawn anywhere else, and
`createPairingBackend` refuses a `typescript` configuration there while keeping
the file capability the libc proof does cover. On Linux a killed group remains
present until its reaper collects the zombies, and a zombie-only group reports
no `EPERM` at all; measured on a Linux x64 host, a SIGKILLed group took
1749-1889 ms to disappear against `retireProcessGroup`'s 2000 ms budget, so its
timing rule is unproven there. Every test that spawns the owner runs exactly
where the owner admits itself. See
`backlog/research/2026-09-09-linux-x64-enumeration-proof.md`.

The bounded backend pass completed scoped cleanup and independent review.
Coordinator verification reproduced 24 passed, one platform-conditional skip
and 240 assertions, then two real acceptance tests with 43 assertions. The first
acceptance attempt was refused by sandbox socket permissions; the authorized
local-socket rerun passed. Logs: `/private/tmp/tend-ss04-root-verification.log`
and `/private/tmp/tend-ss04-root-acceptance.log`. SS-04 remains open for the
frontend, board/session integration and required device evidence.

### Final fixture correction

A full-suite run exposed a transient EPERM from the test process-group probe;
repeated runs also showed the 150 ms fixture budget could expire during startup.
The test now validates its positive PID and waits for ESRCH to prove absence;
EPERM remains live/unknown and cannot pass cleanup. A 1.5-second request budget
allows initialization, while an explicit completion-then-cancel marker proves
the intended timeout scenario. Strict protocol errors and bounded cleanup remain.
Ten independent completion-suite runs passed (five tests, 25 assertions each).
The isolated helper candidate then passed **3,038 tests, 66 skips, zero failures,
15,007 assertions**; its final focused helper suite passed **24 tests, one platform
skip, 243 assertions**. Example types passed after the correction.
