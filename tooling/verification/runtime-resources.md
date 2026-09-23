# Matched runtime resource observations

`runtime-resources.ts` runs the same external workload against two complete,
manifest-bound source trees. It dynamically imports every executable owner from
the selected tree, shares only the already installed dependencies, verifies the
whole source manifest before every subprocess, and records Bun, Effect's ESM
entry, lockfile and harness hashes. It installs nothing and uses no user
configuration, provider, SSH host or daily-driver state.

The preserved 2026-09-06 baseline is the clean selected-runtime candidate at
`fd3268527d2d1ab39753ded366a2b4c95160666a`, frozen in
`/private/tmp/tend-runtime-final-20260906a/baseline`. Its 1,084-file manifest is
`baseline-manifest.json` beside it, SHA-256
`f9d8d02c55983bc2020d90f3748fa85d057f5b8d411703454a2ab1dff1ce21ad`.
All A/SSH and C/publication before-source hashes match the recorded slice
baselines. Seven B owner/caller files also match. The manifest explicitly records
the later B-resumption differences in server/channel, bootstrap/session-host and
Inbox. This coherent earlier tree is not a synthesized mixture of slice files.
Those intervening changes limit performance attribution to any one migration.
The original lockfiles are preserved: the reviewed current tree adds CodeMirror,
Lezer and their UI helpers. Every baseline locked package record must remain
identical, additions are listed in `comparison.json`, and both sources must
resolve the same physical installed dependency directory and Effect ESM entry.
No source lockfile is rewritten to manufacture equality.

The current input must be the final independently reviewed source, not the
mutable worktree or a build that happens to share its Git HEAD. L7's D manifest
is the preparation input; future owner changes require a new current identity.
Neither the old EFF-01 supervisor-only comparison nor an isolated corrected
fixture substitutes for this source binding.

## Workloads and observation boundaries

Each cycle creates one real daemon runtime, constructs actual feature owners,
performs work through their normal interfaces, closes them, and joins the runtime.
The temporary directory is private and unique to that worker subprocess.

| Workload | Actual work and resources | Limits |
| --- | --- | --- |
| `ssh` | Actual pool identity/master/forward/command/custody lifecycle. The production command runner reads real child stdout/stderr. A local child stands in for OpenSSH, owns actual Unix control/forward sockets, and removes its endpoint on exit. The pool must observe child exit and release owned paths. | The runner maps fixed fixture commands to local programs; this is not authentication, remote Linux, network-partition or devbox evidence. |
| `streams` | Real loopback WebSocket, actual seal handshake and ordered chunks, an abandoned body with asynchronous source cancellation, a subsequent successful request, observed client/server close, joined door/runtime and acknowledged native stop. | This is the **clean client-disconnected** path. The gateway adapter's stop no longer waits two 20ms allowances; it says goodbye on any open pipe, yields one loop turn, and retires on its own ledger. Server-closed active/refused pipes retire cleanly through that ledger (`phone-gateway-arm.test.ts`): Bun 1.3.x never counts down a pipe the server closed itself, so `server.stop(true)` alone never settles for one; the listener settles when every accepted pipe has closed, nothing is in flight and Bun counts no more than the pipes it closed itself, under the unchanged 1s bound. Not yet remeasured in this harness. |
| `publication` | Real private state directory and fsynced writer, the board snapshot projected off every commit, board presence enter/leave, native sweep timers, machine-file upload/claim/release, saved-byte verification and explicit producer-before-writer drain. | This is bounded repeated local lifecycle work, not production FS throughput or a soak. The authored Inbox item/read step left with the Inbox feed (2026-09-23) and the board snapshot took its place as the commit subscriber; observations recorded before then are of the older workload. |

The observer records actual returned process-exit promises, control/carrier close
events, source-stream lock state, injected native timer acquisition/release,
subscription release, accepted writer replies and exposed scope children. Its
counts are boundary observations, not a claim to enumerate every internal Effect
queue or runtime timer. `process.getActiveResourcesInfo()` and `lsof` FD counts
are additional observations; unavailable native observations are reported as
unavailable, never converted to zero. Queue/drain and arbitrary-rejection failure
semantics additionally rely on the identity-matched behavior suites named per
owner in the [finish inventory](../../backlog/research/2026-09-06-runtime-finish-inventory.md).

After each cycle the observer records the source-stream lock states, then drops
its references for **both** implementations. Keeping them alive would manufacture
a heap leak in the observer. A nonzero reader-lock observation still fails the
source's retirement proof and worker exit status. This permits collection of
identical-workload timings for the known baseline EOF-reader defect without
fixing that baseline, silently omitting the check, or calling its retirement
clean. Any still-live process/socket/timer/subscription/reply aborts the workload;
an incomplete workload cannot become a matched timing result.

## Commands

Use the same explicit Bun executable for every command. Run one-cycle untimed
preparation first. Local socket/process observation may require sandbox permission.

```sh
/opt/homebrew/Cellar/bun/1.3.5/bin/bun tooling/verification/runtime-resources.ts inspect /private/tmp/tend-runtime-final-20260906a/baseline-manifest.json
/opt/homebrew/Cellar/bun/1.3.5/bin/bun tooling/verification/runtime-resources.ts worker /private/tmp/tend-runtime-final-20260906a/baseline-manifest.json publication /private/tmp/publication-check.json 1 0
```

`worker` accepts `<manifest> <ssh|streams|publication> <output.json> [cycles]
[warmup] [measured|memory-only]`. Without `measured`, it performs the same correctness work
but omits the three one-second idle windows. Preparation data is labeled
`measured: false` and is not a timing comparison.

`manifest <frozen-source> <manifest.json> [head]` binds a frozen copy: it
records every regular file's SHA-256 and mode under that root (skipping
`node_modules`, build output and dot-entries), the head you name, and prints the
resulting identity. The copy must carry `tsconfig.json` for the `tend` path
aliases and a `node_modules` link to the already installed dependencies; the
harness installs nothing.

Fixture endpoints live under the platform's private temporary root: macOS
resolves `/tmp` to `/private/tmp`, Linux keeps `/tmp`. The worker refuses any
root that is not its own short `trr-` directory there, and the transport child
refuses an endpoint outside that prefix. Native descriptor sampling looks for
`lsof` at `/usr/sbin/lsof`, `/usr/bin/lsof`, then on `PATH`; when none exists the
receipt reports the observation as unavailable, never as zero.

Reserve a quiet window with L7, L5 and root before running `compare`. Native
builds, UI/provider activity and another benchmark must not overlap that window.

```sh
/opt/homebrew/Cellar/bun/1.3.5/bin/bun tooling/verification/runtime-resources.ts compare /private/tmp/tend-runtime-final-20260906a/baseline-manifest.json /private/tmp/tend-l7-supervisor-20260906d/source-manifest.json /private/tmp/tend-runtime-final-20260906a/matched
```

The driver runs each workload in five alternating-order baseline/current pairs
at 300 cycles, followed by one pair at 3,000 cycles. Each subprocess warms up for
30 cycles. Before churn and after churn it gives the event loop settling turns
and invokes the same forced-GC policy. It records memory before/after GC, batch
memory/resource observations, parent worker process user/system CPU (excluding SSH child CPU), active elapsed time, every
cycle's completion latency, peaks/totals, and three separate one-second idle CPU
windows. Native descriptor sampling is outside the active timing interval.

Every worker JSON and stdout/stderr log is retained. `comparison.json` preserves
execution order, exact source identities, completed-cycle counts, exit statuses
and retirement outcomes. A known baseline defect leaves a **failed** comparison
status even when current retirement passes and all timing pairs completed.
Interpret current correctness and reference correctness separately; do not
rewrite a nonzero baseline receipt as green.

## Reading the result

Use paired raw values and workload/resource totals before aggregating. Report
absolute CPU/latency/memory values, spread and observed differences. A broad
baseline-to-current difference cannot be attributed solely to Effect or a single
owner. RSS high-water retention is not a leak count; after-GC heap trends over
tenfold churn include observer-owned timing, retirement and batch arrays that grow
with cycle count. They cannot alone identify runtime retention; paired equal-cycle
results remain comparable. This is not a long-soak guarantee. These local
observations do not establish Linux, packaged remote, native mobile or provider
behavior.

EFF-04/05 closure additionally requires all final owner rows, current integrated
behavior/types/dependencies and native gates. In particular, honest bounded
unclean reporting for server-closed active pipes does not satisfy native cleanup
acceptance. This harness must never turn that failure into an ignored case.

## Separate observer-released memory mode

The immutable 36-worker timing matrix uses harness SHA-256
`4d2f81a9f8ebec4e22b1cb706c7749767d7ed39ce3df3b289399b857d86fa6d3`,
preserved at `/private/tmp/tend-runtime-final-20260906a/runtime-resources.ts`.
It is never rerun or relabeled by the memory correction.

The independently reviewed memory-only delta has SHA-256
`02794f2c46312eb278fe1dc33af80429808dd6c8d9724b0d6f0537c8fb72c90e`.
It performs exactly the same source workload. After warmup it writes the raw
retirement records and replaces the observer's array reference before initial
GC. After churn it writes timings, batch records and all retirement observations
to a sidecar file, awaits the write, then replaces every per-cycle array reference
before final GC. Fixed-size totals, peaks and failure counts remain. Replacing
arrays makes old storage unreachable instead of assuming that clearing an array's
length releases its backing capacity.

Both warmup and final samples therefore use a warmed observer with empty
per-cycle arrays. Raw records remain in `.warmup-records.json` and
`.cycle-records.json`; the primary result links them and retains nonzero resource
counts and retirement failure. A baseline reader defect still exits one. Main
memory receipts omit timing and CPU fields: `measured: false` means timing is
disabled, while `memoryOnly: true` identifies this separate memory observation.

```sh
/opt/homebrew/Cellar/bun/1.3.5/bin/bun tooling/verification/runtime-resources.ts worker /private/tmp/tend-l7-supervisor-20260906d/source-manifest.json publication /private/tmp/publication-memory.json 300 30 memory-only
```

After a new quiet-window reservation, run only one 300/3,000-cycle pair per
source/workload for this affected memory evidence. The preserved driver is
`/private/tmp/tend-runtime-final-20260906a/memory-run.py`; results live in the
`memory-only/` directory beside it. Source, dependency, Bun and GC policies remain
identical. This bounded observation still cannot prove the absence of all leaks
or establish a long-soak plateau. Raw CPU/latency in sidecar records are retained
for completeness, not reused as a new timing claim.

The completed timing and memory results, independent review receipts and absolute values stay in the retained `/private/tmp` directories named above; the [finish inventory](../../backlog/research/2026-09-06-runtime-finish-inventory.md) records their status and the open stream-retention/native gaps, and requires this comparison to be re-run on the final source identity before EFF-05 closes. Both comparison receipts retain a failed status for the baseline SSH EOF-reader defect. The memory-only stream result shows growth after observer release; it is not a no-leak or plateau claim.


## Supplemental retained-class diagnostics

The separate census and observational-snapshot packet at
`/private/tmp/tend-stream-heap-diagnostic-20260906/` preserves the original
benchmark. Its 300 / 3,000 cycle census shows proportional retained server,
socket, request and stream classes. A single 3,000-cycle `development: false`
variation preserves that family, so the fixture's development mode alone does
not explain it. These runs supply neither new timing comparisons nor a no-leak
claim. Both available snapshot formats failed the controlled weak-reference
semantics preflight; graph edges are observational only, without strong-root
or dominator assertions. See the final owner inventory for exact deltas and
the remaining retention gap.

The subsequent handshake-only, plain binary and native handler-capture controls
are separately hash-bound beside that packet. The last control reproduces retained
servers by adding only a server/marker capture to a plain Bun handler, without
Tend, Effect or cryptography. It narrows a native fixture retention pattern on
Bun 1.3.5; it neither explains the entire encrypted workload nor closes its
retention or newer-runtime acceptance requirements.

## Linux and Bun 1.3.11 evidence

Until 2026-09-09 the harness hard-coded the macOS private root, so no workload
could start on Linux. The platform-selected root above lifts that, and
`runtime-resources.behavior.test.ts` now runs the same preparation on every
`bun test`: it copies `apps/daemon/src`, `packages`, `bun.lock`, `package.json`
and `tsconfig.json` into a scratch root, links the installed `node_modules`,
binds the copy with `manifest`, and runs one untimed cycle of each worker. It
requires exit status zero, `measured: false`, `completedCycles: 1` and every
retirement record all-zero, and it checks that a manifest whose frozen source
changed is refused before any owner loads.

The recorded preparation receipts, taken on Linux 6.18 x86_64 in a uid 0
container with Bun 1.3.11 (`af24e281`) from `/root/.bun/bin/bun`:

| Source | Value |
| --- | --- |
| Frozen tree | Git head `7e7b9d73af116f6cc98724a3e4f9a1eacb3d6e87` (main plus the phone-pipe retirement), 536 files, manifest SHA-256 `d2aad22b0c272454fd2f68002094be356e90477794b4638d2681b4f66effcd88`, lockfile SHA-256 `f7086d8095230c55e0f4775c4725a7217410d0fc11d7c415292819d4d9217775` |
| Effect ESM entry | `node_modules/effect/dist/esm/index.js`, SHA-256 `d01a7afc13ac36758aaec93e494cf81e947836f55131bb3f1e66d32ae5d6d191` |
| Harness | SHA-256 `b36e8975428c7118782b88bb7fb95f747934d0af4b8f2393cdddac5e6a5207a7` (this file's sibling after the platform root, `lsof` lookup and `manifest` additions) |

| Workload | Command | Exit | Status | Retirement | Native descriptors before / after GC | Receipt SHA-256 |
| --- | --- | --- | --- | --- | --- | --- |
| `ssh` | `worker <manifest> ssh ssh.json 1 0` | 0 | passed, `measured: false` | one record, all zero | 15 / 15 (`/usr/bin/lsof`) | `fedca40730c92dd2a41eac932f990de1d1584dc86a1ae35d2ae0a11efe940254` |
| `streams` | `worker <manifest> streams streams.json 1 0` | 0 | passed, `measured: false` | one record, all zero | 15 / 15 | `70b09c05906a34e35ba03a9211c4b3719da50d7aa61fb4dc7c101a7e76d0cb57` |
| `publication` | `worker <manifest> publication publication.json 1 0` | 0 | passed, `measured: false` | one record, all zero | 15 / 15 | `da3dc1218bb6b01482f8e2f452b40862bd1ab0648437a370bc95b6a1c298d0fb` |

All three worker logs were empty. The `ssh` stand-in is available on this host:
`/usr/bin/printf` and `/bin/cat` exist, the transport child owns real Unix
control and forward sockets under `/tmp/trr-*`, and the pool observed child exit
and released every path. Had either program or the private root been missing,
the workload would have been recorded here as unavailable, not as a zero.

What this evidence is: the three workloads start, perform their real owner
work, retire every observed resource and report honestly on Linux with the
current Bun, from a manifest-bound copy of the current tree.

What it is not:

- Not the matched comparison. No baseline manifest exists on this host, `compare`
  was not run, there are no alternating 300/3,000-cycle pairs, no warmup, no
  idle windows and no memory-only run. The single-cycle `active`, `timings` and
  memory fields in each receipt are incidental to one untimed cycle and are not
  a timing or memory claim.
- Not packaged. The owners load through Bun from a source copy; nothing here
  exercises the Linux runtime launcher, a built daemon bundle or a signed
  artifact.
- Not a soak. One cycle cannot show a plateau, and the stream-retention gap
  recorded in the final owner inventory was not re-examined.
- Not a remeasurement of the phone listener. The frozen tree includes the
  server-closed pipe retirement, but the `streams` workload drives the sealed
  door over a loopback fixture, not the gateway adapter, and only one cycle ran.
- Not remote, authenticated or devbox evidence. The `ssh` runner still maps fixed
  fixture commands to local programs.

The preserved macOS commands, hashes and receipts above are unchanged by this
section; the macOS timing matrix and memory correction are never rerun or
relabeled from Linux.
