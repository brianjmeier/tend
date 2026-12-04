ID: AFTER-280
Status: done
Landed: f1686ca2c7
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# Home does not restart a far daemon that is only slow

**Why**: Home starts a new far daemon once the link has been down 10 s, while a fresh dial is itself allowed 15 s. On a machine out of CPU that became a loop: the new daemon stops the old one, starting costs CPU, the link drops again. Neither log says who stopped a daemon or why one was started.

**What**: Home's patience is never shorter than a dial's allowance, the one number derived from the other. No second start while one is starting. Home's log says when it starts a far daemon and how long the link was down; the far daemon's log says when it takes over from another and when it is told to stop.

**How**: In `apps/daemon/src/machines/start.ts`, `linking.ts`, `take-over.ts` and `apps/daemon/src/link`.

**How it is proved**: With an injected clock: down for less than a dial's allowance starts nothing; longer starts one daemon, once. The log lines through the injected report.

- 3 Dec, 19:28 (FD-R547): filed from the incident on the devbox; being built on `brian/slow-not-dead`, to be read by an independent reviewer since it changes what stops and starts a daemon.
- 3 Dec, 20:55 (FD-R548): the first review showed a longer patience only slows the loop for a machine that cannot answer inside a dial's allowance. The rule built instead: the keep-started loop asks for a start only if nobody holds the folder, and replaces a live daemon only after its own looks have found it alive and not answering for five minutes on end.
- 3 Dec, 21:41 (FD-R550): on main as f1686ca2c7. Reviewed four times. The landing suite held it once: a tracer test listed the lines Home logs for a link, and this fix adds the line that Home starts the daemon; no builder had run the tracers. Accepted limit, his to overrule: a hung daemon whose looks take longer than one patience, or alternate with lost looks, is never replaced by the loop; only his Restart replaces it. Shortcut marked in code: each look starts a daemon process for about a second and a half, at most once a minute. Left: a start that never returns (AFTER-287).
