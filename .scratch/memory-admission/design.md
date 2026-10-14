# Memory admission

P0, 2026-10-14. `dev-brian` (32 GB, 8 GB swap at swappiness 10, 8 CPUs) froze
twice today: 13:50 UTC at load 505, and 19:40–19:57 UTC at 82 % used with the
page cache squeezed until it died. Everything that grew the machine was
started by Tend or by an agent Tend started: conversations (Pi or Claude Code,
0.3–1 GB each with their MCP children), PRs fixers and reviewers, Workers from
the Lead and Backlog, Pantry databases (measured today: 1.5–2.3 GB per stack
across ten containers; Pantry allows 15), and the test and typecheck runs those
agents start (several GB each). Nothing asked the machine first.

Brian's call: **memory admission**. Swap already existed and did not help.

## The owner and the seam

Each daemon owns its own machine's memory. A daemon admits the starts it
performs, against the memory of the machine it runs on; nothing reaches
across a link to admit work somewhere else. The reading daemon only *reads*
remote machines' facts, the way it reads their logs.

`apps/daemon/src/machines/memory-admission.ts` owns the concept. Its
interface:

| Call | Meaning |
| --- | --- |
| `wait({ key, bytes, by, signal, onWaiting })` | Resolve once the start may go. Calls `onWaiting` once if it has to queue. Used by the daemon's own starts (conversation programs). |
| `ask({ key, owner, bytes, by })` | The non-blocking twin for station code: `admitted`, or `waiting` with how many go first. The same key asks again until admitted; the grant is taken by the ask that reads it. |
| `withdraw(owner, key)` / `retire(owner)` | Leave the line; an activation's tickets leave with it. |
| `facts()` | This machine now: total, available, floor, starts waiting. |

Behind it:

- **The probe** is an injected `MemoryProbe` (`read(): Promise<{ totalBytes,
  availableBytes }>`). The real adapter reads `/proc/meminfo`'s `MemAvailable`
  on Linux (what the kernel says can be given to new work without swapping)
  and `kern.memorystatus_level` on macOS (the system-wide free percentage
  the kernel judges memory pressure by; `vm_stat`'s free and inactive pages
  read 11 GB on a 48 GB Mac that the kernel counted 38 % free, because macOS
  compresses rather than frees). Tests pass a probe they set by hand; no test
  reads real memory.
- **A probe that cannot read** lets starts go and says so once in the daemon
  log (and again when it reads again). Blocking every start on a broken probe
  would stop Tend outright; the log line is what keeps it from being silent.
- **The line** is one queue per daemon. The person's own starts go before
  automatic ones; inside each kind, first come first served. The head blocks
  the rest: a big start is never starved by small ones behind it.
- **Admission rule**: a start goes when
  `available − reserved − its bytes ≥ floor`. An admitted start reserves its
  bytes for a settle window (60 s), because a program just spawned has not
  yet grown to its size and the next reading would otherwise admit a burst.
  After the window the probe sees the real thing.
- **Pacing**: the line re-reads the probe every 5 s while anything waits, and
  at once on every ask, withdraw and settle. Nothing polls while the line is
  empty.
- **Lifetime**: the gate takes a scope from the daemon runtime; its timer is
  owned by that scope and closing it ends every wait with "The daemon is
  stopping." (`check-runtime` rules hold).

## What counts as heavy

Core knows exactly one heavy thing of its own: **a conversation's program**.
Every program start goes through the gate in `conversation-host.ts`: a new
conversation (`spawnInto`, so also forks and Workers' spawns) and a revive
(`reviveHeld`, so also mail waking a resting agent, a prompt to a released
one, a refresh and the boot revive). Each reserves **1 GiB** — the top of what
a conversation with its MCP children measured (0.3–1 GB). This is a core
constant, not a setting: it is what Tend knows about its own children, and it
is only held for the settle window.

Not gated, and why:

- **Program switches, model and effort changes, handoffs** (`relaunch`): they
  replace a running program with another; the old one goes as the new one
  arrives. Queuing them would hold a conversation half-switched.
- **Account probes** (`probeTurn`): short, invisible, a few per day.
- **Terminal sessions** (shells): a shell is small; what it runs is the
  person's business at the keyboard.

Everything else heavy is a **station's** call. A station declares it by asking
the gate with its own size: `tend.memory.ask({ key, bytes })`. Pantry is the
first: a database start asks for 2.5 GiB (the measured top of a stack, with
room for its first queries). Core never learns what a database is.

## The floor

One setting per machine: **the memory a start must leave free**, stored in
that daemon's own state document (`memory.floorBytes`, beside `agents`) and
changed with `memory.configure({ machine, floorBytes })`, routed to the
machine that owns it exactly like `agents.configure`.

Unset, the floor is **a quarter of the machine's memory** (8 GB on
`dev-brian`). This is the one default, and it is needed: every daemon must
answer starts from its first boot, including a machine Tend just
provisioned, so a required value would stop every start on a new machine
until someone typed a number. A quarter is derived, not picked: the freeze
came at 82 % used (≈ 18 % available) with test runs still growing, so the
floor sits above that line with room for one test run of several GB to grow
into without new work landing on top. The answer of `memory.machines` says
whether the floor is the machine's own setting or the derived one.

## Running agents' own growth

Tend does not stop or kill a running agent or its test run for memory. That
would lose work and decide something only the agent or the person can. What
the gate does: it reads live available memory, so when running work grows
past the floor, **no new work starts** until it shrinks again. That is the
whole answer for growth; it is enough to stop the pile-up that froze the
machine twice (the freezes were starts landing on top of growing runs).

## How waiting shows

Calm, plain words, no captions:

- **A conversation waiting** carries `waitingForMemory: { since }` on its
  summary (beside `waitingForAgent`). The session is alive, its record and its
  card exist, words sent to it wait with it, and the start runs on its own
  when memory frees. The sidebar row reads **queued**. Station rows say
  **waiting for memory**.
- **The verbs answer at once.** `sessions.spawn` and `sessions.revive` answer
  as soon as the start is in line, so a call across the machine link (5 s
  deadline) never times out on a long wait. A later failure of the start is
  handled exactly as a failed start is today (the spawn's record removed, the
  revive put back to rest) and reported in the daemon log.
- **Stations** read `tend.memory.machines()` (this machine and every machine
  it reaches) and the session glance:
  - **Pantry** adds a `hasMemory` check to its placement: a database that would
    start waits in the same line as one waiting for a slot, and its line entry
    says *waiting for memory*. A memory wait does not count against the
    10-minute cap on waiting for a slot, and Pantry lowers nothing: its
    `maxInstances` stays what the person set.
  - **PRs and Backlog** start workers exactly as before; the worker's
    program waits in the line. The lanes carry the session's
    `waitingForMemory` like `waitingForAgent`: the worker counts as working,
    is never reaped as stalled while it waits, and its clock restarts when
    it starts. The row reads *waiting for memory* (PRs: a row ahead of
    Self-review/Fixing/Reviewing; Backlog: ahead of Speccing). No lane
    pre-checks memory with a `wait` rule: that would restate the gate's
    admission rule in station code, and the line already paces the starts.
  - **Workers** shows *waiting for memory*, queued, on a worker whose
    conversation is waiting.

## Fairness

The person's own starts go first: a spawn or revive pressed in the app, a
prompt the person sends to a released conversation. They still queue — the
floor is the floor for everyone — but nothing automatic overtakes them.
Station code, mail, and the boot revive are automatic. A station action the
person pressed is still the station's start (core cannot see the press
behind a station's call); see the questions.

## Calls made

1. Each daemon admits only its own machine's starts; remote facts are read,
   never admitted across the link.
2. The gate blocks only daemon-owned starts; station code asks without
   blocking. A station loop is never parked on memory.
3. Floor default = ¼ of total memory, overridable per machine. Reason above.
4. Conversation reservation = 1 GiB for 60 s; Pantry declares 2.5 GiB.
5. Switches, handoffs, account probes and terminals are not gated.
6. No killing or pausing of running work; growth only stops new starts.
7. Person first, then automatic, FIFO inside each; head-of-line blocks.
8. Spawn and revive answer at once and finish in the background.
9. A probe that cannot read lets starts go and logs it once.
10. Lanes do not pre-check memory; their workers wait in the line and the
    rows say so.
11. Pantry gates the one place a database actually starts (`startJob` for a
    `starting` instance), so a new database, a woken shared one and the
    restart on Pantry's first pass all wait alike; a memory wait does not
    count toward the 10-minute cap on waiting for a slot.
12. The set floor lives in the daemon's state document under `memory`,
    written only when the person sets one: a build older than this one
    refuses a document that carries it, so rolling back after setting a
    floor needs `memory.configure` with `floorBytes: null` first.

## Questions for Brian

- Should a station action the person pressed (PRs *Fix*, Backlog *Start*,
  Workers *New worker*) count as the person's start? Today it is automatic,
  because core cannot see the press behind the station's spawn. Doing it
  means stations pass the caller through to `sessions.spawn`.
- Settings shows no floor editor yet: the floor is changed with
  `memory.configure` and read with `memory.machines`. Want a row in Settings
  per machine?
