ID: AFTER-58
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A message held for a fork says so on the page, and offers no steer

**Why**: A message sent to a Tendy whose fork has not begun is held (AFTER-47), and the daemon answers with the reason: "It waits for Crocus to start as a fork of Rosemary's conversation." The page drops those words: the composer (`outgoing.ts`) takes the answer as accepted and shows only "Queued…", the same as a message waiting on a running turn. On Pi the held message still offers "Steer now", a press the daemon then refuses in words. Seen on the third real fork run, on both programs.

**What**: The queued line of a held message carries the daemon's reason, whole, as it already does for other reasons a message waits. A message held for a fork offers no "Steer now": the fact that it is held for a fork reaches the page with the reason (if that needs a field on the wire, it goes in the next install that moves the wire, with the canvas).

**How it is proved**: A test through the composer with the daemon's answer for a held message reads the sentence and finds no steer press; a message waiting on a running turn reads as today, with its steer press.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-forkgate-CHECK3-REPORT.md`, surprises 1 and 2; FD-R152.

## Comments
2026-11-29: filed from the third real fork run, after the review fixes of AFTER-47. The hold itself was clean on both programs.
2026-11-29: built (FD-R171): a held message's queued row reads the daemon's reason whole ("Waits for <fork> to start as a fork of <starter>'s conversation"; also stopped, stopping, compacting, switching), with Take back and no Steer now, on every page and after a reload. The live line's `QueuedSay.waits` became a union with held and its words, so this changes the wire. A message behind a running turn reads "Queued…" with Steer now. A real fork run on Pi and Claude Code must confirm it. On `brian/next-line` (whole suite green at `aa6d8a1a41`), not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
