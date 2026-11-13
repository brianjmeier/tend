# UPK-464 — A session's processes end with it, and the machine's CPU is shared out and admitted like its memory

ID: UPK-464
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-637 (report 329). On 13 Nov the devbox sat at 99% CPU: 0.1% idle, CPU pressure 66-82%, load 30-168 on 8 cores, and 7.5 of 8 GB swap in use. The daemon froze for 13-50 s at a time. Pantry databases took 20-30 min to become ready, a Backlog Linear call timed out, and Workers passes overran. Part of the load was waste. A grep left by a Claude Code Worker's timed-out Bash call ran for 43 h at a full core. 195 Chrome processes from Playwright MCP and agent-browser were left behind, 26 of them over a day old. The rest was ordinary parallel work, all started at once.

Every session's program already ran in its own systemd user scope (`session-memory.ts`), but three things were missing:

- A scope ends only when its last process exits. `ended()` just forgot the unit, so whatever the agent left behind kept running in a scope nobody watched.
- Only memory was shared out and admitted. There was no CPU weight and no CPU-pressure check.
- Per-session CPU was never read, so nobody could see which Worker caused the load.

## What

- **End what a session leaves behind.** When a session's program ends, its scope is stopped through the SystemdUser seam (`stop`). That covers the program exiting, the session resting, being archived, leaving, and the daemon stopping. Stopping the scope ends every process still in it: browsers, test runs, stray shells. A session between turns keeps its program, and so its scope. Each stop that ended processes logs one line naming the session, the count and the unit.
- **Sweep orphans.** On boot and every 3 min, a `tend-sess-*.scope` is stopped once it has stayed unowned for 2 min. It must be left by a session this daemon knows (live or archived; the session id is in the unit name), and no running program of that session may hold it. Each one stopped is reported with the session and the processes it ended. A scope whose session this daemon does not know is left alone, so that a second daemon running as the same user is not touched, such as one an acceptance test starts on the devbox. The spec's "a scope Tend doesn't know about" was read as "this daemon's own sessions only" for that reason.
- **Share CPU, daemon first.** Each session's scope starts with `CPUWeight=50`. The daemon's service gets `CPUWeight=400` on the same reserve call as its `MemoryMin`.
- **Admit by CPU as well as memory.** While `/proc/pressure/cpu` `some avg60` is over the limit, an automatic conversation start and a Pantry database start wait. The limit defaults to 60% and is set beside the memory floor through `memory.configure { cpuLimitPercent }`, kept in the state document's `memory` record. A person's start and a blocking start never wait for CPU. Heavy commands do not wait for CPU either. Nothing is refused.
  - The wait is visible. `waitingForMemory` carries `for: "memory" | "cpu"` (an older document reads as memory), and `memory.ask` answers `for` on a wait. The Workers and Backlog rows say "waiting for CPU", and so do Pantry's instance, schema, request progress and subtitle.
  - `memory.machines` reports `cpuPressurePercent` and `cpuLimitPercent`.
- **Show CPU per session.** Each watched scope's `cpu.stat` `usage_usec` is sampled every 10 s. A busy report now fires when memory crosses 90% or CPU pressure crosses the limit. It names each session's CPU beside its memory, for example "sess-a 1.0 GB, CPU 2.1 cores over the last minute".
- **macOS** has no systemd: no scope is stopped or swept and no CPU pressure is read. The one existing log line still says sessions run without their own share.
- **Station code** stays compatible with a tend that lacks this. Pantry reads `for` only when an answer carries it, and the shared session words read `waitingForMemory.for` only when present. Otherwise both fall back to "waiting for memory". The existing Pantry and Workers tests run against answers without `for`.
- **Not done.** CPU on the session's glance. The glance has no memory line today, and writing a CPU figure into the state document every 10 s would rewrite state constantly. The busy report carries the per-session figures instead. The Dioxus wire (`tend-wire/src/gen`) is not regenerated here, because it already drifts from the TS wire on main.
- **Tests.**
  - `session-memory.test.ts`: a program that ends with 2 processes left stops the scope and names the session and 2 processes. Archiving stops the scope once. A session between turns keeps its scope. The sweep stops an unowned scope after the grace period and leaves alone a running session's scope and another daemon's. A unit name gives back its session. Scopes start with the session CPU weight, and the daemon reserves a higher one. A busy report carries per-session CPU from a fake `cpu.stat`. Without systemd nothing is stopped or swept.
  - `memory-admission.test.ts`: at 80% CPU pressure an automatic start waits for CPU while a person's start goes first. The waiters go in order once pressure drops. A station ask is told it waits for CPU. A heavy command goes under pressure, and an unreadable pressure holds nothing.
  - `machine-memory.test.ts`: the limit defaults to 60%, is kept across a restart beside the floor, and is refused outside 1-100.
  - `conversation-host.test.ts`: an automatic conversation held by CPU is on the board waiting for CPU. A conversation's scope is ended once, on rest, and only after its program has closed. Before this change the scope's finalizer ran beside the program's graceful stop, so a stop would have counted the dying program as left behind.
  - `memory-probe.test.ts`: the PSI, `cpu.stat`, `list-units` and `cgroup.procs` parsers.
  - Pantry `pool.test.ts` and Workers `view-model-rows.test.ts`: the words.

## Comments

- Landed in the commit that carries `Upkeep: R-637 · UPK-464`.
