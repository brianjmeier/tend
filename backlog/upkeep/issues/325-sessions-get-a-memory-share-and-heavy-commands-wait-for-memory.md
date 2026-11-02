# UPK-325 — Agents' test runs and builds can't run a machine out of memory: each session gets a memory share, and heavy commands wait for memory

ID: UPK-325
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-448 (report 264). The devbox (32 GB) froze three times on 1–2 Nov. At 16:49–16:50 UTC, 30.5 GB of 32 GB was used and 0.5 GB was free. The top processes were 8–10 `bun` test runs from several Workers at once, at 0.7–3 GB each. sshd stopped answering, so the machine looked unreachable. `apps/daemon/src/machines/memory-admission.ts` gated only conversation starts (1 GiB against a 25% floor). After a start, an agent's child processes ran without limit, in the same cgroup as the daemon.

## What

- `apps/daemon/src/machines/session-memory.ts` owns each session's memory share. On Linux with a working `systemd --user` (probed once by starting `true` in a scope), every conversation's program launches through `systemd-run --user --scope --collect --unit=tend-<session>-<id>.scope -p MemoryHigh -p MemoryMax`. MemoryMax is half the memory above the floor (12 GB on a 32 GB machine with the derived 8 GB floor). MemoryHigh is three quarters of that. The kernel throttles or OOM-kills that session's tree alone. `conversation-host.ts`'s `standUpChild` launches through it and ends the share when the child's scope closes.
- The daemon then keeps 2 GB for itself: `systemctl --user set-property --runtime <its own service> MemoryMin=2048M`. The service is found from `/proc/self/cgroup`. It is a runtime property, so the remote service unit's ladder is untouched.
- Without systemd (macOS, or no user manager), launches are unchanged and one line says isolation is off.
- Every 10 s the owner reads each scope's `memory.events`. A new `oom_kill` tells that session once, in Tend's voice: "Your test run used more than this session's memory share (N GB) and was stopped; run fewer test files at once or use --max-concurrency." The first `high` (throttle) event says it was slowed down. The session keeps running.
- On the same tick, memory crossing 90% logs the top processes grouped by session, once per crossing. Processes are resolved to sessions through their scope unit (`ps -eo pid,rss,cgroup,comm`).
- `apps/daemon/src/machines/heavy-commands.ts`: once the gate allows a shell call, a call matching `bun test`, `bun run build|test*`, `next build`, `playwright test` or `docker compose up` waits in the machine's memory line. It reserves 2 GB as an automatic start, behind the person's starts. This happens in `session-host.ts`'s `judgeProgramCall`, the hook path where Safety sees shell commands. While it waits, the conversation shows waiting for memory (`holdForMemory`). After 60 s it runs anyway, and the agent is told why.
- Probe, timers, systemd, the process list and spawn are injected. The real adapters live in `memory-probe.ts`.

Tests: `session-memory.test.ts` (the scope command from a fake 32 GB probe, a set floor, the daemon's reserve, macOS unchanged with one line, an OOM note in one session only, one throttle note, ended sessions unwatched, the 90% record once per crossing), `heavy-commands.test.ts` (which commands are heavy, waiting below the floor and starting when memory rises, the patience bound), `memory-probe.test.ts` (cgroup, memory.events, ps parsing), and `conversation-host.test.ts` (the program launches in its share, which ends when it rests).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
