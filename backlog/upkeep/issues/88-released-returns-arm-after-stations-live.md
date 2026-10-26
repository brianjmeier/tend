# UPK-88 — Released conversations go back to their agent at boot once the stations are hosted

ID: UPK-88
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-151 (report 86). Every devbox boot logged "the released conversation … could not go back to the agent it came from: Cannot access 'z' before initialization", 857 times since 23 Oct. Released conversations stayed on their fallback, and Workers kept stale hands such as "on Pi until 03:00".

The minified `z` was `hosting` in `apps/daemon/src/bootstrap/daemon-sidecar.ts`. The conversation host's policy reads programs through `hosting.agentPrograms`, but `const hosting = startStationHosting(…)` is declared after `await conversations.bootReconcile()`. `bootReconcile` armed each released return; with its reset already past, the timer's delay was 0, so it fired while `bootReconcile` still awaited its file sweeps, and `programOf` hit `hosting` in its temporal dead zone. Even with `hosting` declared, the stations would not have loaded yet, and the return would have found no program and quietly stayed released.

## What

- `bootReconcile` no longer arms released returns. The host exposes `armReleasedReturns()`, which arms every released conversation on this machine that a fallback moved.
- The sidecar calls it in the boot revive step, once `stationsLive` is `"live"`, the same point the boot revive sweep already waits for.
- Daemon test (`conversation-host-usage-limit.test.ts`): reboot a host over a document holding a conversation released on its fallback, with the reset already past, and a policy that throws until the stations are hosted. The boot logs nothing and the conversation stays put; once `armReleasedReturns()` runs it is revived on the agent it came from, and `fallbackFrom` is cleared. Before the fix the boot logged the same "could not go back" line.
- Manual after install: no "could not go back to the agent" lines at the next devbox boot, and the stale "on Pi until" hands clear.

## Comments

- Fixed in the commit that adds this ticket (`fix(daemon): arm released returns once stations are live`).
