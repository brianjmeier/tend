# Blue-green Refresh

Design only. Nothing here is built. It needs the person's choice before
anyone builds it.

## The target

A Refresh leaves **at most 1 second without a working daemon, in the worst
case**. This holds for the window, for linked machines and for the phone.
"Working" means a client's request or data stream gets an answer. The time is
measured from the last answer the old daemon gave to the first data the new
daemon gives.

## What happens today

Every step below is serial, so the gaps add up.

1. The update hold waits until Tendies are idle and new messages are fenced.
   See `HOLD_WAIT_MS`, `holdIfIdle` and `FENCED` in
   `apps/daemon/src/update/index.ts`.
2. The window installs the bundle, commits the hold and exits.
   `platform::restart` runs `open -n` once the window has exited.
3. The daemon sees the hold close and stops for `"asked"`. The stop can take
   up to `STOP_GRACE_MS` = 5 s (`apps/daemon/src/scope/stop.ts`).
4. launchd starts the new binary (`KeepAlive`, label `dev.tend.daemon`), or
   systemd does (`Restart=always`, `RestartSec=2` on Linux).
5. The new daemon:
   - takes `state/writer.lock` (`flock`, exclusive);
   - copies `state.db` to `state/before-<build>`, flushed and read back. The
     time this takes grows with the size of the database;
   - climbs the database. The steps have no time bound;
   - listens on `daemon.sock`, as its last start step.
6. The new window starts cold. The page dials, and redials after 1, 2, then
   3 s (`use-daemon.ts`). So it can still miss up to 3 s after the daemon is
   ready.
7. Other clients come back at their own pace:
   - **Phone:** the relay link redials after 1, 2, 4, 8, 16 and 30 s
     (`phone/link.ts`). The phone shows "Reconnecting" after 5 s.
   - **Linked machines:** the Mac redials them over ssh. If placing fails,
     it tries again after 5, 15, 30 and 60 s (`placer.ts`).

The first step of this branch only changes what the window shows during the
gap ("Starting the new Tend…"). It does not shorten the gap.

## What stops two daemons from running side by side

- **One writer.** `state/writer.lock` turns a second daemon away ("another
  daemon runs on this folder"). The climb must run on the real database,
  after the old writer has let go.
- **One socket path.** `daemon.sock` and `link.sock` are fixed, and binding
  refuses a socket that still answers.
- **One launchd label.** `dev.tend.daemon` has `KeepAlive`. If the old daemon
  exits while a new one runs outside launchd, launchd starts a third.
- **The bundle is replaced before the restart.** After that, going back
  needs the kept copy in `installs/previous`.
- **Child processes.** Each agent program runs in its own process group under
  the old daemon. They are killed when it stops, then revived with `--resume`,
  one every `REVIVE_SPACING_MS` = 2 s.

## Options

### 0. Tighten today's restart

- The old daemon stops at once: the hold already proved nothing is at work.
- The new window waits for readiness and redials every 50 ms while it shows
  "Starting the new Tend…".
- The phone link and the linked machines redial at once after a Refresh.

This is cheap: about a day. It cannot promise 1 s, because the cold start,
the copy and the climb still run one after another. A guess is 1 to 3 s,
until it is measured.

### A. Warm standby, then swap the socket (recommended)

1. **Warm.** Once the build is staged, the new daemon starts in a standby
   mode from the staged bundle:
   - under a second launchd label (labels alternate between `dev.tend.daemon.a`
     and `.b`; systemd gets one transient unit per colour);
   - listening on `daemon.next.sock`;
   - without the writer lock.

   It loads its code and toolkits, and it opens the database read-only. The
   WAL allows that. It takes the rollback copy from that read-only view with
   SQLite's backup API. The old daemon keeps serving the whole time.

   The new window also starts now, hidden, and dials the next socket.

2. **Hold.** The existing update hold drains: Tendies are idle, new messages
   are fenced, and no build is being placed. Turns are **drained, not
   moved**. Passing process groups and pipes to another process (fd passing)
   costs far more than it gains, because the hold already waits for idle.
3. **Hand over. This is the only gap.**
   1. The old daemon checkpoints the WAL and lets go of `writer.lock`. It
      keeps answering reads from memory.
   2. The new daemon takes the lock. If the database changed since the copy,
      it brings the copy up to date (SQLite backup restarts and copies only
      what is needed). Then it climbs.
   3. The new daemon renames its socket over `daemon.sock` and `link.sock`.
      `rename(2)` is atomic: new connections reach it, and open ones stay on
      the old daemon.
   4. The old daemon closes its connections, and every client dials again at
      once.
4. **Move clients.**
   - **Window:** the hidden new window shows on its first data, and the old
     window closes.
   - **Phone:** the new daemon dials the relay, and `ROUTE_REPLACED_CODE`
     already makes the old one stop redialling. But today a newer claim
     drops the old endpoint and closes every phone pipe with code 4502
     (`register` → `dropEndpoint` in the relay's `core.ts`). So the phone
     must redial and subscribe again, and its own redial ladder and
     `RECONNECT_GRACE_MS` decide its gap. To bring that gap under 1 s, the
     relay must hand the phone's open pipes to the newer endpoint instead of
     closing them. That is a relay change, and it ships to the relay before
     the Mac relies on it.
   - **Linked machines:** a linked machine is not a client of the Mac's
     daemon. It runs its own daemon, with its own state lock (`placer.ts:945`,
     `linking.ts`, `take-over.ts`). When the Mac places the new build there,
     that daemon stops, climbs its own database and starts, which is a second
     gap of its own. It needs the same budget, the same warm standby and the
     same socket swap on that machine. The 700 ms gate measured on the Mac
     does not cover it. Until it has its own gate, a linked machine keeps
     today's path, and its gap is reported on its own.
5. **Stop the old daemon.** It exits, and its label is booted out. Only now
   does the bundle move into place (`/Applications`, or the Linux folder
   swap). The plist for the new colour then points at the final path.

**Budget for the gap:**

| Part                                   | Expected time |
| -------------------------------------- | ------------- |
| Checkpoint and unlock                  | 20–50 ms      |
| Lock and catching up the copy          | ms            |
| Climb                                  | measured      |
| Open and rename                        | ~50 ms        |
| Clients dialling again (50 ms polling) | ≤ 100 ms      |

The staging dry run already climbs a copy, so it measures the climb. If the
measured climb plus the rest goes over 700 ms, this Refresh falls back to
option 0 and says why.

**Going back.** Until step 5, the old daemon is alive and the bundle on disk
is unchanged:

- If the new daemon fails before it takes the lock, nothing changed.
- If the climb itself fails, its transaction rolled back. The new daemon lets
  go of the lock, the old daemon takes it back and lifts the fence, and the
  old window never left the screen.
- If the new daemon fails after the climb has committed, but before the
  socket rename, the database is already newer than the old daemon accepts.
  The old daemon refuses it. So this path must first restore the copy taken
  before the climb (`state/before-<build>`), then let the old daemon take
  the lock back. The new daemon does not let go of the lock until the copy is
  back in place.
- If it fails after step 5, the kept build is the way back, as today.

**Disk and memory.** For a few seconds there are two daemons (about 80–500
MiB each; see `docs/backend-benchmark.md`) and two web views. On disk the
staged bundle already exists (staging asks for twice its size free). The
rollback copy is not new.

**Work.** Several weeks, touching:

- the daemon: standby, read-only open, giving the lock up and taking it;
- the shell: two labels, the hidden window, moving the bundle last;
- the helper and the relay, after they are checked.

### B. Run two writers and replay. Rejected.

The new daemon would write to a copy and replay the old daemon's writes. That
means two sources of truth, and they drift.

### C. Reload new code inside the running daemon. Rejected.

The binary, the Bun runtime and the SDK all change with a build, and
in-process reload cannot carry those.

## Recommendation

Build **0** now. It is cheap, and it makes the gap measurable and shorter.
Then build **A**, with these choices:

- alternating launchd labels;
- drain turns, do not move them;
- keep the old daemon alive until the new one serves;
- move the bundle into place last.

Option 0 alone does not meet 1 s. A does, if the climb stays small. Its gate
makes sure a large climb never breaks the promise quietly.

## Benchmark plan

The benchmark is not written yet. It belongs beside the other load tools in
`tooling/reliability/load`. It runs headless and opens no window.

- **Where:** a scratch data folder under `$TMPDIR`. The tool refuses any
  other path, so it never touches the installed Tend or its data.
- **When:** only while `loadavg` is under half the core count. It runs under
  `nice`.
- **Daemons:** two builds started from source with
  `tend-daemon --under <scratch> --code <dir> --build <id>`, the base commit
  and this branch. The state is seeded to a realistic size: 100 Tendies, and
  `state.db` at 50 MB and at 500 MB.
- **Clients:** headless stand-ins for each client.
  - The window is a `packages/client` data stream on `daemon.sock`, plus a
    `/v1/health` probe every 10 ms.
  - The phone is a fake relay on loopback, with a phone socket held open
    through it.
  - The linked machine is a local helper on `link.sock`.
- **The Refresh:** driven through the same calls the window makes:
  `hold-when-idle`, `updates.commit`, then closing the hold stream.
- **What it reports** for each client: the gap from the last answer to the
  first data. It gives p50, p90, p99 and the worst case over 200 runs, for
  today's path, option 0 and option A.
- **Two times, kept apart:**
  - the gap with no working daemon, which the 1 s target is about;
  - the time a fenced daemon refuses new messages while it still serves
    reads. It begins when the update hold fences, and it can be much longer
    than the gap, because the hold waits for idle Tendies.
- **Gate:** the gap's worst case must be ≤ 1000 ms for every client. The
  fenced time is reported, not gated.
- **Window start-up:** this cannot be measured headless on the Mac, so it is
  measured in the macOS desktop probe in CI (`desktop-upgrade.ts`). That
  probe adds timings to its "Window connected" line.

**The baseline has not been measured yet.** When this design was written the
machine's load was 17 on 16 cores, and the rule is to run only when load is
low.

The only number that exists is daemon start-to-ready on an empty folder:
54–215 ms (`docs/backend-benchmark.md`). That is the lower bound of today's
gap. The code bounds today's worst case at several seconds: up to 5 s of
drain, plus the copy and the climb, plus a cold window, plus up to 3 s of
redial. That fits what the person sees.

## Decided

- Tighten today's restart first, then build the switch.
- When a Refresh's measured climb would break 1 s, it falls back to today's
  path with the loading screen, and says why.

## Decision for the person

- Alternating launchd labels, or one small supervisor process that runs both
  daemons? A supervisor is simpler to reason about, but it has to update
  itself.
