ID: AFTER-224
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The seal bed's layout part runs at nine tenths of its watchdog

**Why**

2 Dec: a landing suite's real-browser bed timed out twice while two
builders drove browsers on the same machine, and passed alone on the
same commit. Alone its layout part takes 194 to 200 s against a watchdog
of 220 s. By the owner's rule a timeout is a slow test, never load.

**What**

The layout part finishes in a small share of its watchdog on this
machine, alone and beside ordinary work.

**How**

Its 18 pages are drawn one after another; the first page of each window
size takes 22 to 37 s where the others take 3 to 6 s. Find what that
first draw waits for (a settle timeout, fonts, a cold frame) and remove
the wait; do not raise the watchdog.

**How it is proved**

The bed's own timing line, alone and with a browser driven beside it.

- 4 Dec, carried from AFTER-89 when it closed: on 30 Nov, on `brian/fb-composer`, one run of `bun run test:seal` exited 1 with every row and every summary green, and the run after it exited 0. An exit that no row accounts for is a defect of the bed. Not looked into yet.
