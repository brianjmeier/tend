# REL-02 — removed tests and scenarios, with the surviving proof

Every entry names what was removed, the surviving test(s) (file + test name)
that assert the same behaviour, and the assertion lines themselves. Branch
`rel02-backend` (`/home/user/wt-230-be`), integrated in `rel02-work`
(`/home/user/wt-230`); the ui/examples shards (`rel02-ui`) removed none
(see `ui.md`).

No test was skipped or disabled, and no test carries a budget above Bun's
5 s default that this branch gave it: the landing pass's workload budgets
(section 6) and the other raised or kept test budgets the branch had
touched (the relay grace case in section 3, context-hosting in section 5)
are withdrawn in section 7, where each case was made cheap instead.

The one wait this branch had raised — kit `tip.test.tsx`'s `waitFor`
budget of 1.9 s (`TIP_DELAY_MS + 1_500`), above testing-library's 1 s
default, added in place of main's banned fake timers — is withdrawn: the
Tip's delay now runs on the kit's injected timers, and the test steps that
clock (7.5). No `waitFor` budget remains in the file.

Several tests run less volume against a smaller injected bound (section
3). Entries 1, 2 and 7 are the removed or narrowed assertions.

## 1. daemon-sidecar.test "remote manifest startup failures happen before server publication" — five of its eight real-daemon scenarios

**Removed:** the scenarios `missing file`, `empty file`, `null file`,
`public mode`, `symlink`. Each spawned a real daemon (`daemon-sidecar.ts`)
with that manifest and raced it against a 1 s `Bun.sleep` (the race failed
under parallel load: contention.md).

**Kept in the same test (real daemons):** `missing flag`, `relative path`
(the daemon's own argument parsing, only reachable in a real process) and
`malformed file` (the manifest capture path), each asserting the daemon
exits non-zero, names the refusal, and never publishes its socket. The
1 s race is gone: the daemon's own exit is awaited.

**Why the five are redundant:** in the daemon every manifest refusal is
one call, before any owner is built:

```ts
// apps/daemon/src/bootstrap/daemon-sidecar.ts:282-285
const artifactGeneration =
  artifactManifestPath === undefined
    ? undefined
    : await captureRemoteArtifactGeneration(artifactManifestPath)
```

so which malformed or unsafe form the file takes changes only what
`captureRemoteArtifactGeneration` decides, and the kept `malformed file`
scenario proves that a refusal there stops startup before publication.
Each removed form is refused by that function in its own unit test:

`apps/daemon/src/machines/artifact-generation-capture.test.ts`
"active manifest capture fails closed on malformed or unsafe custody":

```ts
// missing file
await expect(
  captureRemoteArtifactGeneration(join(root, "missing")),
).rejects.toThrow("The remote Tend artifact manifest is invalid.")

// empty file, null file (and a runtime line without its daemon line)
for (const source of ["", "null\n", "runtime " + "a".repeat(64) + "\n"]) {
  await writeFile(path, source, { mode: 0o600 })
  await expect(captureRemoteArtifactGeneration(path)).rejects.toThrow(
    "The remote Tend artifact manifest is invalid.",
  )
}

// public mode
await writeFile(path, await Bun.file(valid).bytes(), { mode: 0o600 })
await chmod(path, 0o644)
await expect(captureRemoteArtifactGeneration(path)).rejects.toThrow(
  "The remote Tend artifact manifest is invalid.",
)

// symlink
await chmod(path, 0o600)
await rm(path)
await symlink(valid, path)
await expect(captureRemoteArtifactGeneration(path)).rejects.toThrow(
  "The remote Tend artifact manifest is invalid.",
)
```



## 2. remote-hosting.test "sync stops decoding before an aggregate byte overflow" — its spy, replaced by an injected decoder (restored in the second review round)

**Removed:** `spyOn(Buffer, "from")` and the assertion
`expect(decoded).toEqual(["AAAA"])` on what it captured (a banned
primitive installed on the process). With it went two proofs that the
first review round left uncovered: that the production default is 64 MiB
(its fake `byteLength` of 64 * 1024 * 1024 made a larger default decode
the second file), and that the controller refuses from the encoded length
before it decodes.

**Restored (commit `3f52fee7`), same file:** "sync refuses a transfer one
byte past its inclusive aggregate byte bound, 64 MiB by default, before
decoding past it, in either order, and writes nothing". The controller now
takes an optional `decode` (Node's Buffer by default); the test hands in
Node's own decoder, counting the bytes it produces, on an injected 3-byte
bound:

```ts
// apps/daemon/src/machines/remote-hosting.test.ts
expect(DEFAULT_MAXIMUM_HOSTED_BYTES).toBe(64 * 1024 * 1024)
const countingDecoder: HostedDecoder = (encoded) => {
  const bytes = Buffer.from(encoded, "base64")
  produced += bytes.byteLength
  return bytes
}
const huge = { path: "huge.bin", contents: Buffer.alloc(1024 * 1024).toString("base64") }
await expect(controller.sync(transfer([filling, overflowing], "fp-over-byte-bound")))
  .rejects.toThrow("The hosted context transfer was refused.")
await expect(controller.sync(transfer([overflowing, filling], "fp-over-byte-bound-reversed")))
  .rejects.toThrow("The hosted context transfer was refused.")
produced = 0
await expect(controller.sync(transfer([filling, huge], "fp-over-byte-bound-huge")))
  .rejects.toThrow("The hosted context transfer was refused.")
expect(produced).toBe(3)          // only the filling file was ever decoded
produced = 0
await expect(controller.sync(transfer([huge], "fp-huge-alone")))
  .rejects.toThrow("The hosted context transfer was refused.")
expect(produced).toBe(0)          // refused from its encoded length alone
await expect(controller.sync(transfer([filling], "fp-at-byte-bound"))).resolves.toMatchObject({ fingerprint: "fp-at-byte-bound" })
expect(await readdir(contextsRoot)).toEqual([])
```

Checked by mutation: decoding before the length check produces
1,048,582 bytes and fails; a 128 MiB default fails the pin. The transfer
digest is the real one (`digestEncodedContextTransferFiles(files)`), so a
refusal can only come from the byte bound, and the bound is shown to be
inclusive, which the old test did not show.

## 3. Raised bounds and reduced volume (nothing removed; listed so the ledger is whole)

| test | before | now | why, and what still proves it |
|---|---|---|---|
| relay-suite "a hosts socket that never authenticates is closed at the grace", **workerd hosts only** (`worker.test.ts`, `worker-fenced.test.ts`) | grace 100 ms; test timeout `authGraceMs + 10_000` = 10.1 s; elapsed measured from the client's `open` | grace `WALL_CLOCK_SUITE_AUTH_GRACE_MS` = 1 000 ms; no budget of its own (Bun's 5 s default, section 7); the silent socket is opened by the first case to reach the host and the grace case, last in the suite, awaits its close (7.5), waiting only what remains of the grace after the cases between (about 0.55 s per workerd host on this machine); elapsed measured from before the socket exists to the close's own stamp | workerd takes no injected clock, so its grace runs on the wall clock from the relay's accept, while the suite's clients authenticate on their own `open`. Under load, 100 ms lost that race in 4 of 8 runs and a plain connect was refused "auth first" (`2026-09-23-grace-under-load.md`); 1 s lost it in 0 of 8. Measuring from before the connect is the only lower bound the client can know. The `>= authGraceMs / 2` check still fails a relay that closes at once. Production `RELAY_AUTH_GRACE_MS` (5 s) is unchanged. |
| the same test, **Bun host** (`relay.test.ts` `runRelaySuite("bun", …)`) | wall-clock grace 100 ms (raised to 1 000 ms in `4e0b7fa2`) | the relay runs on its own `testClock`, with a 100 ms grace. The test checks that the grace is armed at accept (`pending()` contains it) and still armed 1 ms before it, then advances the last millisecond and sees 4401 "auth first". | No race and no real wait. The bound is exact, not `>= grace / 2`. The Bun suite went from 2.1 s to 0.85 s. |
| remote-hosting "sync and activation share the same inclusive file bound, 4,096 by default" | 4,096 hosted files per transfer | `expect(DEFAULT_MAXIMUM_HOSTED_FILES).toBe(4_096)`, then the same bound checks at an injected `maximumFiles: 8` | The bound's logic is the same at any size. The production default is pinned by the constant check. |
| daemon-server "newest answers stay…", "a retained answer survives pruning…", "a retained reload commits its exact receipt…" | 520 / 520 / 513 sequential RPCs | the window is committed in one write (`holdingAnswers`), and the wire crosses the bound with 9 / 9 / 1 calls. The surviving window is asserted whole. | Same bound, same pruning. `backend.md` §1 has the details. |
| acceptance "offline authored publication survives two daemon restarts…" | 16 generations at a 12-grant limit that was never reached (`issued: 8`) | 6 generations at a 4-grant limit. It now asserts `nextOrdinal - 1 > limit` and `issued <= limit`. | The limit is now actually crossed, which it never was before. The 256-grant inventory stays in `remote-source-publication-authority.test.ts`. |
| daemon-sidecar "SIGTERM bounds a real daemon even when admitted context code never settles" | `daemon-sidecar.test.ts` (Linux CI shards) | `daemon-sidecar.gate.ts` (gate: macOS `gate`, and now also the Linux `gate-linux` job) | The real 5 s shutdown budget. Its millisecond twin stays in daemon-sidecar.test ("an owner drain that never settles is abandoned at the grace…"). |
| daemon-server "an idle board stream remains open…" (the 22 s real wait) | `daemon-server.test.ts` (Linux CI shards) | the real-seconds wait is in `daemon-server.gate.ts` (macOS gate and Linux `gate-linux`). The clocked test keeps the behaviour: newlines arrive on the advanced clock, the stream stays open, and revision 2 lands. It also pins the production period, `clock.pending()` equal to `[STREAM_KEEPALIVE_MS]` and `STREAM_KEEPALIVE_MS < 100_000`. | Only real seconds show that Bun honours `idleTimeout: 0` on a Unix socket. |

## 4. Moved from a spawned command to in-process (second review round)

| test | before | now | what still proves the command |
|---|---|---|---|
| check-boundaries "a readdir failure other than a missing root still fails the check" | spawned `check-boundaries.ts`; asserted exit != 0, empty stdout, ENOTDIR on stderr | first round: in-process `checkBoundaries(root)` rejects only. **Second round (`f3b46a17`)**: both. The in-process rejection and the spawned command (`cli(root)`): exit != 0, `stdout == ""`, ENOTDIR on stderr | This case itself. A wrapper that catches the walk's rejection and prints the success line fails it (checked by mutation). |
| check-boundaries "a directory that vanishes once the walk has begun…" (Review #84) | spawned the command with a `--preload` script that removed the directory at its readdir; asserted exit != 0, empty stdout, ENOENT | in-process: the check's injected `BoundaryFilesystem.readdir` removes the directory, and `checkBoundaries` rejects with ENOENT naming `a-gone`. The undisturbed walk finds the later violation. | The command's handling of any rejecting walk is the single `await checkBoundaries(...)` in `import.meta.main`. The ENOTDIR case above runs that path. The vanishing case proves the walk rejects rather than skipping, and it needs no preload. |

## 5. Bounds lowered (second review round; nothing raised)

- context-hosting.test: the file-wide `setDefaultTimeout(30_000)` is
  gone. Its reason, a worker process per discovery call, no longer holds:
  every case hosts through the in-process worker. The one case that
  carried 180 s, "one session owns at most sixteen contexts", carried
  15 s after this round; section 7 withdraws that too (the bound is
  injected, the production sixteen pinned).
- The bounded reload-retry test no longer advances 5 s before each
  attempt. It steps the product's own 250 ms and 500 ms delays, one
  millisecond short and then the last millisecond.

## 6. Landing pass (2026-09-23): workload budgets and two fixture races

Nothing removed. Found by three parallel `bun run test` runs after merging
main (`5decbb51`); each is a test-only change and no assertion moved.

| test | before | now | why |
|---|---|---|---|
| the Linux real-script cases in `provision-transition-runner`, `provision-activation-filesystem`, `provision-gate-seal` | Bun's 5 s default | `setDefaultTimeout(20_000)` per file — **withdrawn in section 7** | Each case forks and execs a few hundred processes through a blocking spawnSync (strace: 1,194 / 2,298 / 2,650 execs per file). 1-2.5 s alone; past 5 s beside four other shards on 4 CPUs. A blocked spawnSync cannot be interrupted, so the default only turned slow into failed. |
| adversarial "artifact GC is inert below its boundary…" | 5 s default | 20 s, beside the file's other real-script cases (20-30 s, Brian's `4e4f252b`) — **withdrawn in section 7** | Same workload class. |
| provision-lock-command "a detached provision child inherits neither reserved gate descriptor" | the child wrote `closed` with `>`; the poll could read the file between create and write (`Received: ""`) | the child writes beside the path and renames onto it | A fixture race, present on main. |
| prs view "the Draft switch is optimistic…" | waited for the switch to flip back, then read the alert | waits for both together | The refusal lands in two updates (flip withdrawn, then the failure recorded). Present on main. |

## 7. The workload budgets withdrawn: each real-script case made cheap (2026-09-23)

Brian forbids raising a timeout to pass. Section 6 had given the Linux
real-script provision suites `setDefaultTimeout(20_000)` and the artifact-GC
case 20 s. Those budgets are gone, and so are the branch's other raised or
kept budgets: the relay grace case's `authGraceMs + 10_000` and
context-hosting's 15 s. This branch raises no budget above what main gave a
case; the one frontend wait it had raised is withdrawn (7.5). It removed several
(context-hosting 30 s and 180 s, terminal-attachments 10 s and 15 s,
channel-client 10 s, the loader and App `waitFor` timeouts, and the
remote-hosting file-bound case's 30 s) and lowered one (the default
publication round trip, 900 s to 180 s; 7.5). Main's own budgets elsewhere
are untouched and remain: among them the adversarial file's 20-30 s cases
from Brian's `4e4f252b`, the two gate cases that moved unchanged
(daemon-sidecar.gate 12 s, daemon-server.gate 30 s), and the per-case
budgets in context-source-generation, context-source-journal, context-load,
context-source-build, phone-skeleton and context-discovery-worker's
`setDefaultTimeout`. Those are outside this pass.

**What cost the time.** A provision script forks one process for each
`$(stat …)`, `cmp`, `awk` or `sync`. Under the five-shard run on this
4-CPU box, one fork costs 7-13 ms instead of ~2 ms: 5-10 ms of scheduler
wait while load is above 12. The cost is set by the count. A case running
600 processes is 4-6 s loaded. One running 250 is about 2.5 s. So every
case now runs only the script runs its behaviour needs. A topology that
another case reaches with the real script is stood by hand by a factory,
and the factory is held to the same assertion as the real script's output:

- `apps/daemon/src/machines/test-support/provision-fence.ts`:
  `retireByHand` stands what `SEAL_LEGACY_PROVISION_GATE` publishes by
  applying its three mutations. `expectRetiredFence` checks the exact
  retired fence: tombstones, the anchor as the original gate inode and the
  holder's descriptor 9, the candidate, and private single-linked names
  with nothing else present. Two cases run the real seal and pass
  `expectRetiredFence`: provision-gate-seal "the real publisher, admitted
  exclusively over a live holder, …", and provision-transition-runner "one
  real dual lease seals …". Every hand-stood fence is checked with the same
  helper before it is used.
- provision-activation-filesystem `stand(roots, "fresh" | "clean" |
  "cleanup-runtime" | "cleanup-manifest" | "cleanup-empty")`: "fresh" is
  compared whole with what the five production activation scripts leave,
  using
  `expect(await snapshot(stood.root)).toEqual(await snapshot(production.root))`.
  The snapshot covers every path, kind, mode, link count and body. Every
  later topology is derived from "fresh" by the restore's own steps (its
  two renames, then its unlinks in order), and "clean" is compared whole
  with what the real restore leaves, in "restore from a fresh promotion …".
- provision-gate-seal: the observer table stands each topology that the
  other cases used to observe in passing, as its own row.

Process counts per case (strace `execve`, including a case's share of a
shared fixture), before → after. The largest remaining are single script
runs that cannot be split: one restore from fresh is 259 processes, and one
cleanup of a closing holder's residue is 234.

| file | before (largest cases) | after (largest cases) |
|---|---|---|
| provision-transition-runner | 603, 591 | 287 (dual lease), 206 (post-seal admission) |
| provision-activation-filesystem | 1,223 (seven crash prefixes), 426, 362, 218 | 259, 172, 121, 76 |
| provision-gate-seal | 500, 412, 396, 268, 257, 247, 214 | 234, 232, 197, 187, 174, 169 |
| machine-provisioner-adversarial GC | 319 | 188, 132 |

The same cases in the machines shard, with the other four shards running
beside it on this 4-CPU box (junit, one run each; load 12-15 before,
5-9 after):

| slowest cases before | loaded | slowest cases after | loaded |
|---|---|---|---|
| every exact rollback crash prefix | 5.18 s | restore from a fresh promotion | 2.54 s |
| post-seal admission rejects … | 5.08 s | artifact GC prunes past its boundary | 2.43 s |
| the production activation scripts … | 4.27 s | converges a drained holder's anchor, candidate and closing marker | 2.14 s |
| one real dual lease crosses the seal … | 3.80 s | anchored recovery keeps a concurrently closing real holder fenced | 1.56 s |
| artifact GC is inert below its boundary … | 3.77 s | normalizes its own linked residue … | 1.51 s |
| anchored recovery keeps a concurrently closing real holder fenced | 3.67 s | a real holder released over the retired fence … | 1.44 s |
| the real publisher leaves an exact retired fence … | 3.36 s | the real publisher, admitted exclusively … | 1.27 s |

Every other case in the three files is under 1.25 s loaded. The dual lease
end-to-end takes 1.04 s and the post-seal positive control 1.14 s.

**Verification (bun 1.4.2).** Each shard was run alone, and the full
parallel `bun run test` was run four times on this box. The last two runs
came after every change here, and both passed apart from the eight known
failures:

- machines (3): two tests in a login environment whose profile prints
  `nvm`, and one that needs a systemd system bus.
- contexts (2): root ignores `chmod`.
- core (2): root ignores `chmod` (the conversation host's source cleanup,
  and the real Git workspace's refused cleanup).
- examples (1): git 2.43 grep order.

Each of these fails the same way on plain main (`e35a31b0`, in a
detached worktree). Wall times were 262.5 s and 286.3 s. Of the two runs
before those, one found the channel-client window in 7.6, and the
process-groups hang was found running the core shard alone.

### 7.1 provision-transition-runner

**"one real dual lease crosses the seal and retires legacy custody" →
"one real dual lease seals the legacy gate through the cutover runner, and
the old runner is refused behind it".** Still the real end-to-end: two real
holders, a real lease, and the real seal admitted through the real cutover
runner (`expect(sealed).toEqual({ exitCode: 0, stdout: "sealed-v1\n",
stderr: "" })`), which now also passes `expectRetiredFence`. The old runner
is still refused. Removed from the case:

- *The separate pre-seal payload* (`tend-test-pre-seal-payload`). The seal
  is itself a payload admitted on the pre-seal path of the same runner in
  the same lease, because the gate is still empty when it runs:

  ```sh
  # RUN_LEGACY_CUTOVER_TRANSACTION_COMMAND
  if empty_gate_is_exact 2>/dev/null; then
    exec /bin/sh -c ${preSealRunner} tend-cutover-pre-seal "$@"
  fi
  ```

  The seal's `sealed-v1` answer is that payload having run.
- *The current client's payload after the seal.* It moved, word for word,
  to "after the seal, the cutover runner › admits a command holding the
  retired anchor and the persistent gate shared". That case uses the same
  script (`[ "/proc/$$/fd/9" -ef "$1" ]`, `[ "/proc/$$/fd/8" -ef "$2" ]`,
  both `flock -n -x … && exit 1`, `: > "$3"`), wrapped by the same
  `wrapProvisionLockCommands` a lease uses, on a fence that "stands on the
  exact retired fence the real seal publishes" (`expectRetiredFence`). That
  a lease wraps a command this way is proven in provision-lock-lease "a dual
  lease acquires legacy then persistent, admits under both, and releases in
  reverse": `expect(nestedRoots(argv)).toEqual(["/legacy", "/persistent"])`.
- *`cleanRetiredFence` inside the legacy release, and the final listing
  `[provision.gate, provision.lock]`.* Cleanup after a real holder's release
  is provision-gate-seal "a real holder released over the retired fence
  leaves only its anchor, and cleanup converges that to the public pair,
  idempotently". Instead, the case now asserts what the two real releases
  leave: `[provision.gate, provision.gate.unsealed-…, provision.lock]` in the
  legacy root and `[provision.gate]` in the persistent one. The release-order
  checks stay.

**"post-seal admission rejects substituted custody and malformed inner
state" → `describe("after the seal, the cutover runner")`.** One shared
fixture: two real holders, and the fence stood by `retireByHand` in
`beforeAll`, replacing a real seal (219 processes; the dual lease case runs
that seal). A positive control was added, and each of the seven refusals is
its own case with the same assertions (`exitCode` ≠ 0, payload absent).
The teardown's `cleanRetiredFence` (no assertion) is dropped.

*Fixed on the way.* The old case set the candidate and the anchor aside as
`provision.owner-…saved-test` and `provision.gate.unsealed-…saved-test` in
the legacy root. Those names match the observer's reserved-name inventory,
so both refusals came from the inventory count
(`[ "$reserved_count" -eq "$expected_count" ]`), not from the missing
candidate or the substituted anchor. The case never reached
`candidate_is_exact` or `holder_is_exact`. The files set aside now go
outside the root. A trace shows each refusal ending at its own check: the
candidate gone at `candidate_is_exact`, the substituted anchor at
`holder_is_exact` after `cmp … /proc/<pid>/cmdline`, the second anchor link
at `anchor_is_retired`'s `stat -c %h`, the substituted lock tombstone at
`lock_seal_is_exact`'s `stat -c %s`, and the public gate at the inner
runner's `stat -c %a`.

### 7.2 provision-activation-filesystem

**"the production activation scripts retain and exactly restore the
predecessor" → three cases:**

- "the production activation scripts promote the candidate and retain the
  predecessor, exactly as the rollback cases stand them" runs the five
  scripts, each asserted to exit 0, then `expectGeneration(active, new)`,
  `expectGeneration(previous, old)` and the stage gone. It also compares the
  whole root with `stand(…, "fresh")`.
- "restore from a fresh promotion returns the exact predecessor and removes
  the candidate" runs the restore on that topology with the same
  assertions: `{ exitCode: 0, stdout: "restored-v1\n", stderr: "" }`,
  `expectGeneration(active, old)`, and previous and stage missing.
- "a lost restore response adopts the restored topology and changes
  nothing" is the old second (adopting) run, with the same
  `{ 0, "restored-v1\n", "" }`. It also asserts the tree is unchanged.

**"every exact rollback crash prefix converges to one clean predecessor"
(seven restores) → "a restore stopped mid-cleanup at %s resumes …"
(`test.each`, one restore from each of `cleanup-runtime`,
`cleanup-manifest` and `cleanup-empty`).** Each residue is started, since
there `classify` itself must answer `cleaning`: the fresh run passes
through these residues but never classifies them. (The first cut kept only
`cleanup-runtime` and argued the other two from the script; a review's
mutation, requiring the rejected manifest in the `cleaning` branch, passed
that suite. It fails the `cleanup-empty` case now.) The four prefixes that
are no longer started are each proven by a surviving run:

- `fresh` is "restore from a fresh promotion …": the same topology and
  assertions. The only difference is that the promoted runtime and bundle
  are hard links to the upload, as in production. No check reads those
  link counts: `generation_is_exact` runs `stat -c %h` only on the
  manifest.
- `clean` is "a lost restore response adopts …": it exits 0 with
  `restored-v1` and leaves the tree unchanged, which includes
  `expectGeneration(active, old)` and previous and rejected missing. The
  topology it adopts is `stand(…, "clean")`, which "restore from a fresh
  promotion …" compares whole with the real restore's output.
- `parked` and `restored` are stood by the fresh run itself, which proves
  each under `set -eu` before it goes on. The case asserts exit 0 and
  `restored-v1`:

  ```sh
  if [ "$state" = fresh ]; then
    mv -T -- "$active" "$rejected"
    sync -f "$root"
    [ "$(classify)" = parked ]
    state=parked
  fi
  if [ "$state" = parked ]; then
    mv -T -- "$previous" "$active"
    sync -f "$root"
    [ "$(classify)" = restored ]
    state=restored
  fi
  ```

  A restore started from either topology runs exactly the rest of this
  script from the same state.

The two refusal loops ("foreign or malformed rollback custody …",
"foreign or malformed cleanup residue …") are now `test.each` cases, one
per variant, with the same assertions. Nothing was removed from them.

### 7.3 provision-gate-seal

- **"only the committed public fence is adoptable after a lost response" —
  removed.** Both of its roots are rows of the observer table, and each row
  asserts `{ exitCode: 0, stdout, stderr: "" }` and the flat snapshot
  unchanged, which are the removed case's four assertions. The prepared
  root is "answers prepared-v1 for a held gate beside both incoming
  tombstones …". The committed root (tombstones, anchor, candidate, closing)
  is "answers sealed-v1 for the tombstones over a drained holder's anchor,
  candidate and closing marker …".
- **"the observer classifies every exact boundary and leaves conflicts
  inert" → `describe("the observer")`,** with one case per root: the same 7
  exact roots and 10 conflicts with the same assertions. Three rows are new.
  Each carries an observation other cases used to make in passing: the
  anchored gate of a live holder with no closing marker, the tombstones over
  a drained holder's anchor and candidate, and the same with its closing
  marker.
- **"lock-tombstone recovery forward-completes …" and "anchored recovery
  publishes the tombstone before the gate seal" drop their two observer
  runs.** The *before* runs are the rows "the lock tombstone over the
  anchored gate" and "the anchored gate of a closing holder", which the
  fixtures write the same way. The *after* run repeats the script's own last
  proof. The completer prints only after this, under `set -eu`, and the
  case asserts `{ exitCode: 0, stdout: "sealed-v1\n", stderr: "" }`:

  ```sh
  persistent_gate_is_exact
  [ "$(observe)" = sealed-v1 ]
  printf 'sealed-v1\n'
  ```

  The inode assertions still pin which path the completer took.
- **"anchored recovery keeps a concurrently closing real holder fenced"
  drops its two observer runs and its closing cleanup.** It now asserts the
  exact listing the closing holder leaves: closing marker, gate, anchor,
  lock and candidate. The *before* observation is the row "the anchored
  gate of a live holder". The *after* observation is the row "… drained
  holder's anchor, candidate and closing marker". The cleanup is "retired-fence
  cleanup of crash residue › converges a drained holder's anchor, candidate
  and closing marker to the public pair", on the same topology:
  `{ 0, "clean-v1\n", "" }`, only the public pair, now with its inodes and
  bodies.
- **"retired-fence cleanup converges crash residue and leaves ambiguity
  inert" → `describe("retired-fence cleanup of crash residue")`.** It holds
  the candidate row, the closing row (above) and the ambiguous row, which
  keeps the same refusal and unchanged snapshot. The anchor-only root and
  its idempotent second run are now the real holder's case: "a real holder
  released over the retired fence leaves only its anchor …" asserts
  `{ 0, "clean-v1\n", "" }`, only the public pair on unchanged inodes, and
  the same answer again. Dropped: the pre-cleanup observation (the row
  "tombstones over a drained holder's anchor and candidate"), and the second
  idempotent run on the candidate root. After its cleanup that root is the
  same public pair that the kept second run covers.
- **"persistent authority reconstructs the retired pair …" → three
  cases, with every run kept.** The residue and repair runs start from
  `writeTombstones`. The first case shows this is reconstruction's own
  output: `exactPair` checks the bodies, mode 600, one link, and nothing
  else in the root.
- **"the real publisher leaves an exact retired fence after holder cleanup"
  → three cases:**
  - "the real publisher, admitted exclusively over a live holder, leaves
    the exact retired fence and observation adopts it" keeps the real seal,
    the exclusive-while-blocked checks and the publisher's answer.
    `expectRetiredFence` replaces the body and link checks. It also
    identifies the anchor as the original gate and as the holder's
    descriptor. An unchanged snapshot around the adoption run replaces the
    four inode checks.
  - "retired-fence cleanup refuses while the exact holder lives, its
    candidate present or set aside, and refuses a caller-supplied holder"
    runs all three refusals. An unchanged snapshot replaces "the anchor
    still exists". *Fixed on the way:* the old case hid the candidate as
    `provision.owner-…held-test` in the root. That name matches the
    inventory, so the refusal came from the inventory and not from the scan
    for a live holder. It is now set aside outside the root.
  - "a real holder released over the retired fence …": the holder exits 0
    and leaves only its anchor, and the cleanup converges it (above).
- **"a prevalidated old holder cannot claim the atomically tombstoned
  lock":** the paused holder now waits on its input instead of polling with
  `sleep 0.01`, which forked a process every 10 ms while the publisher ran
  (89 of the case's 268 processes). The assertions are the same.

### 7.4 machine-provisioner-adversarial

**"artifact GC is inert below its boundary and preserves active hard links
while pruning" (two GC runs) → two cases, one run each.** "artifact GC is
inert at its boundary …" (two unreferenced generations of each kind)
asserts exit 0, the listing unchanged, 3 + 3 generations, and the active
pair's `dev`/`ino` unchanged. "artifact GC prunes past its boundary …"
(three unreferenced) asserts exit 0, 4 + 4 before and 3 + 3 after, and the
active pair unchanged. The GC script is captured from one deploy per file
(`gcScript()`), not from one deploy per case.

### 7.5 The branch's other test budgets

- **context-hosting "one session owns at most sixteen contexts" (15 s) →
  "one session owns at most its bound of contexts, sixteen by default".**
  `startContextHosting` takes `ownedContextsPerOwner`, which defaults to
  `OWNED_CONTEXTS_PER_OWNER`. The production value is pinned by
  `expect(OWNED_CONTEXTS_PER_OWNER).toBe(16)`, and the refusal is reached
  at an injected 2: three activations instead of seventeen, with the same
  message and the same count (bound plus the owner). This follows the
  pattern of remote-hosting's file bound (section 3). No product limit
  moved.
- **relay-suite "a hosts socket that never authenticates is closed at the
  grace":** the budget `facts.authGraceMs + 10_000` is gone. The Bun host
  is instant on its own clock. A workerd host's grace is 1 s
  (`WALL_CLOCK_SUITE_AUTH_GRACE_MS`; main's was 100 ms), and the wait
  for it is now only its remainder: the silent socket is opened by the
  first case that reaches the host (the suite's `relayOn` opens it once,
  when the host has no clock), its grace runs under the cases that
  follow, and the grace case, now the last in the suite, awaits the close
  and checks its code, its reason and that it came no earlier than half
  the grace after the connect (the close's own stamp against the
  connect's). The cases between take about 0.45 s on this machine
  (0.46–0.48 s summed from `--reporter=junit`, worker.test.ts), so the grace
  case waits about 0.55 s of the 1 s: 0.53 s, 0.54 s and 0.54 s over
  three runs of `worker.test.ts`, 0.56 s, 0.53 s and 0.55 s of
  `worker-fenced.test.ts`. Only on a machine where the cases between
  take longer than the grace does it wait nothing; an earlier revision
  of this entry claimed "under 10 ms" and was wrong. Run alone, the case
  opens the socket itself and waits the 1 s. Measured on this machine,
  `worker.test.ts` went from 4.0–4.5 s to 3.3–3.4 s (three runs each).
  Across the two workerd hosts the branch still waits about 1.1 s in
  the grace cases against main's 0.2 s at its 100 ms grace: that is the
  cost of the 1 s, which the load measurement below sets, and this
  arrangement takes the suite's own running time off it and no more.
  What the 1 s is, and what it cost before this: it is not a test budget
  and not a product limit but the grace handed to workerd, which takes no
  injected clock, in place of the production 5 s (`RELAY_AUTH_GRACE_MS`,
  unchanged). Before this change the two workerd hosts (`worker.test.ts`,
  `worker-fenced.test.ts`) each paid it in full in the grace case: 2 s in
  all, against 0.2 s on main. The value is set by every *other* workerd
  case: each sends its auth on the client's "open", while the host's
  grace has run since its accept, and those two instants are joined only
  by a real socket into a real `wrangler dev` process, configured by
  `--var` at start and reached only over HTTP and WebSocket. Inside it
  the grace is `Date.now() + authGraceMs` on workerd's own clock, kept as
  a Durable Object alarm (`ctx.storage.setAlarm`). Measured
  (`2026-09-23-grace-under-load.md`): the shared suite against workerd at
  a 100 ms grace, under six busy loops on four cores, lost the race in 4
  of 8 runs (seven different cases refused "closed 4401 auth first"); at
  1 s, 0 of 8. Reaching workerd's clock from the suite would need a test
  door into the deployed worker (a way to expire a deadline early), which
  is a debug door in a public relay and is not added; a second workerd
  at 100 ms for the one case would cost a `wrangler dev` start. What the
  workerd case alone proves is the wiring the in-process suites cannot:
  that `ctx.storage.setAlarm` and the object's `alarm()` reach
  `expireDue` and the close in the real runtime. The deadline logic
  itself is proven in process on injected seams: the Bun host proves the
  grace exactly (armed at accept, still armed one millisecond before it,
  closed at it) on its injected clock at 100 ms, `worker-door-state.test.ts`
  proves `expireDue` closes only the due sockets at their deadline, and
  `worker-auth-deadline.test.ts` proves the alarm clock's writes against
  an injected `setAlarm`.
- **Injected product bounds are reduce-only.** remote-hosting's
  `maximumFiles` and `maximumBytes` and context-hosting's
  `ownedContextsPerOwner` refuse, at construction, a value above the
  product's (as context-load's `limits` do). The two cases that pin the
  defaults pin the refusal.
- **acceptance "offline authored publication …":** its inner waits (relay
  held and released, the remote activation retired) end early only if the
  mac daemon exits. The case's 900 s budget, main's, was sized for the
  opt-in 260-generation run; the default run (about 40 s alone) is now
  bounded at 180 s, and only the opt-in run keeps 900 s.
- **kit `tip.test.tsx` "waits its delay on hover …" (a 1.9 s `waitFor`
  budget, `TIP_DELAY_MS + 1_500`) → "waits its delay on the kit's clock,
  then stands with its role and its words".** The budget is gone, and
  with it the real wait. Main used `jest.useFakeTimers` +
  `advanceTimersByTime(400)` (banned); the branch had replaced that with
  a real-clock `waitFor` above testing-library's 1 s default. Now the
  delay is the Tip's own timer on the kit's injected timers (`clock.ts`,
  the seam UI-1 stood): the tooltip library's trigger gets `delay={0}`
  and reports the pointer's entry at once, and the Tip arms `TIP_DELAY_MS`
  on `useTimers()` before it opens (`Tooltip.Root` is controlled). The
  delay is a rest delay, as the library's own was (`restMs`: its timer
  restarts on every move of a pixel or more, so the tip stands once the
  pointer has been still for the delay): the trigger's `onMouseMove`
  restarts the Tip's armed timer on a move of a pixel or more
  (`movementX² + movementY² >= 2`, the library's own threshold, so a
  repaint's jitter leaves it running), and the tip stands `TIP_DELAY_MS`
  after the pointer's last real movement, not after its entry. The first
  cut of this change armed the timer once on the library's report and
  never restarted it, so a pointer still crossing a board tool or a
  titled sidebar row got its tip 400 ms after entering; the review
  caught it. The
  test renders on `renderOnClock`'s manual clock and asserts: nothing at
  rest, one armed timer of exactly `TIP_DELAY_MS` (pinned at 400), still
  nothing at 399 ms, the words with `role="tooltip"` at 400 ms. Two
  cases pin the rest: a 20 px move at 300 ms leaves exactly
  `TIP_DELAY_MS` armed again and the words stand 400 ms after the move,
  not 100; a 1 px move at 300 ms leaves the 100 ms armed. A new
  case proves the pointer leaving before the delay disarms it (no timer
  armed, nothing at 800 ms): the library reports every leave, open or
  not, so no tip stands on nothing. A press before the delay disarms it
  too, and the library does not report that one: its trigger cancels its
  own pending open on a press (`closeOnClick`) through an internal event
  that never reaches `onOpenChange`, so once the delay was the Tip's own
  timer a click at 399 ms left the tip to stand at 400 ms over whatever
  the click had opened. The Tip now hears the press itself
  (`onPointerDown` and `onClick` on the trigger disarm the timer), and a
  case proves it: rest, 399 ms, press — the button's own `onClick` ran,
  no timer is armed, nothing at 800 ms. Two more cases pin the paths the
  controlled root now depends on: a leave after the tip stands takes it
  down (the Tip's handler closes on the library's report), and focus
  stands the tip at once with no timer armed, so a keyboard user never
  waits the pointer's delay. Each new case was checked by mutation: the
  press case fails with the press handlers removed, the focus case with
  the focus reason routed through the timer, the leave-after-open case
  with the close ignored, the move case with the move handler removed,
  the small-move case with the threshold removed. The stood-delay case
  (none: the words as the pointer arrives) is unchanged — a delay of
  none arms no timer. The file runs in under a second with no `act`
  warnings.

### 7.6 Two races found by the verification runs (nothing removed)

conversations/process-groups "a survivor is reported and its note kept for
the next boot" hung until Bun's 5 s budget on the core shard alone. Run by
itself it failed once in 12. The race is main's own. `onTestClock` forked
the reaper and then made one `TestClock.adjust` over the whole budget, but
the reaper reads its ledger from disk (`readdir`, `readFile`) before it
first sleeps. When that read outlasted the adjust's one yield, the reaper
slept on a clock that nothing moved again. The driver now moves the clock
only to a sleep the effect has registered, and yields to the real event
loop while the effect is on real work, until the fiber is done. The
assertions are the same. After the fix it passed 15 of 15 runs.

daemon-channel-client "ordinary RPC and view requests time out against an
accepted silent channel" failed in one five-shard run with `Received:
null`. It raced its two 20 ms-bounded requests against a 100 ms
`Bun.sleep`, a window a loaded machine can miss. That window is also
main's. It is gone now: the case awaits both requests, whose own 20 ms
bound is the only thing that can end them (the body never completes). The
case's budget is the hang bound. The assertions are the same: both
requests are unreachable, and the transport failure is reported for each.
