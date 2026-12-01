ID: AFTER-183
Status: done
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A message steers a Tendy on Claude Code, as it did before Gardens

**Why**: On 1 Dec, with his Tendies on Claude Code: "I also noticed I cannot steer agents, I can only queue messages". The Claude Code port said it could not steer, so every message sent while a Tendy worked waited for the turn's end, and the row gave no sign which way a message would go.

**What**: Enter while a Tendy works on Claude Code steers the message into the running turn, as the old app did with Pi; ⌘↵ and Tab still wait for the turn to end. A steered message stands under "Steering…" until the program reads it, then becomes an ordinary row; one that waits says "Waits for the turn to end" with Steer now and Take back. A person's stop before the program reads a steered message gives the words back to the composer; nothing steered runs after a stop. An agent's message goes "now" as before, so it steers a Tendy on Claude Code too, as the old app's mail did.

**How**: Claude Code reads a user message sent mid-turn at its next tool step and replays it in the same turn; with no step left it runs it as its next turn, which the port holds inside the one run. The port says `steer`, reports `steered-in` when the replay comes back, and its interrupt carries `cancel_queued` so a stop drops what is waiting. Pi and Codex report `steered-in` too. The daemon keeps steered words unread until `steered-in`, shows them as steering, writes their row when read or when the run ends, and gives them back or requeues them on a stop. The contract has a steering clause, run on the fake, every port and the real Claude Code (`packages/programs/src/claude-code/contract-lane.ts`).
- 2026-12-01: on main at 3e94590692, the whole suite green, reviewed by an agent that did not build it (FD-R382). To see on his own Tendies after the next install.
