# REL-02 — removed tests and scenarios, with the surviving proof

Every entry names what was removed, the surviving test(s) (file + test name)
that assert the same behaviour, and the assertion lines themselves. Branch
`rel02-backend` (`/home/user/wt-230-be`), integrated in `rel02-work`
(`/home/user/wt-230`); the ui/examples shards (`rel02-ui`) removed none
(see `ui.md`).

No test was skipped or disabled. One test bound was raised, for a
wall-clock race that no injected clock reaches, and several tests now run
less volume against a smaller injected bound. All of these are listed in
section 3, "Raised bounds and reduced volume". Entries 1 and 2 are the
removed assertions.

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
| relay-suite "a hosts socket that never authenticates is closed at the grace", **workerd hosts only** (`worker.test.ts`, `worker-fenced.test.ts`) | grace 100 ms; test timeout `authGraceMs + 10_000` = 10.1 s; elapsed measured from the client's `open` | grace `WALL_CLOCK_SUITE_AUTH_GRACE_MS` = 1 000 ms; timeout 11 s; elapsed measured from before the socket exists | workerd takes no injected clock, so its grace runs on the wall clock from the relay's accept, while the suite's clients authenticate on their own `open`. Under load, 100 ms lost that race, and a plain connect was refused "auth first". Measuring from before the connect is the only lower bound the client can know. The `>= authGraceMs / 2` check still fails a relay that closes at once. Production `RELAY_AUTH_GRACE_MS` (5 s) is unchanged. |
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
  carried 180 s, "one session owns at most sixteen contexts", now carries
  15 s. Its reason is beside it: 1.8 s alone at load 6.5.
- The bounded reload-retry test no longer advances 5 s before each
  attempt. It steps the product's own 250 ms and 500 ms delays, one
  millisecond short and then the last millisecond.

## 6. Landing pass (2026-09-23): workload budgets and two fixture races

Nothing removed. Found by three parallel `bun run test` runs after merging
main (`5decbb51`); each is a test-only change and no assertion moved.

| test | before | now | why |
|---|---|---|---|
| the Linux real-script cases in `provision-transition-runner`, `provision-activation-filesystem`, `provision-gate-seal` | Bun's 5 s default | `setDefaultTimeout(20_000)` per file | Each case forks and execs a few hundred processes through a blocking spawnSync (strace: 1,194 / 2,298 / 2,650 execs per file). 1-2.5 s alone; past 5 s beside four other shards on 4 CPUs. A blocked spawnSync cannot be interrupted, so the default only turned slow into failed. |
| adversarial "artifact GC is inert below its boundary…" | 5 s default | 20 s, beside the file's other real-script cases (20-30 s, Brian's `4e4f252b`) | Same workload class. |
| provision-lock-command "a detached provision child inherits neither reserved gate descriptor" | the child wrote `closed` with `>`; the poll could read the file between create and write (`Received: ""`) | the child writes beside the path and renames onto it | A fixture race, present on main. |
| prs view "the Draft switch is optimistic…" | waited for the switch to flip back, then read the alert | waits for both together | The refusal lands in two updates (flip withdrawn, then the failure recorded). Present on main. |
