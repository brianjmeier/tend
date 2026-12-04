ID: AFTER-288
Status: needs-info
Type: task
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# Tend answers on a machine that is out of CPU

**Why**: On the devbox with twelve agents in a turn, something waited for a core 57 % of five minutes and 92 % of ten seconds; memory was half free and the disk quiet. The agents' own type-checks, builds, lint and tests took the eight cores. The daemon ran at the same priority as all of it, so its calls queued and were cancelled at their deadline. A cheap daemon (AFTER-282) still queues behind that work.

**What**: Two ways, neither begun, both parked by his ruling until the cheap daemon is installed and seen. One: every program Tend starts runs at a lower priority than the daemon, so the window and the tools answer at any load; the work is no faster. Two: fewer heavy checks at once, by a queue or a hold on how many Tendies are in a turn; the same total work, each check sooner, and a new mechanism.

**How**: The first is a priority given at the start of a program and inherited by what it starts. The second has no shape yet. A bigger machine and a cache the worktrees share are outside Tend.

**How it is proved**: On the bench, with every core taken by other work, a tool call answers inside a second.

- 3 Dec, 21:41 (FD-R552): filed from his "we need to think about this, is practically unusable"; parked on "let's just do 1 for now and see".
