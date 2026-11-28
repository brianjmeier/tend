ID: FRAME-14
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [The app drawn from the kit](../spec.md)

# A Fixer's garden has no Open terminal press

**Why**: Seen in the walk through of 27 November on a scratch daemon: a Gardener's and a Builder's garden show "Open terminal" under the head, a Fixer's does not. The terminal is still reachable from the tree's More menu.

**What**: Decide whether every garden shows the press; if so, the Fixer's board gains it.

**How it is proved**: A shot of a Fixer's garden with the press, and a terminal tab opened from it.

**Ref**: `tmp/frame-shots/walk-14-tend-press-nothing-here-1440.png` beside `walk-13-garden-two-down-ask-1440.png`.

## Comments

- 2026-11-28: decided yes, every garden with a Tendy's board shows it; built on brian/night-drawn. The Fixer's board (`pr.pull-request`) now holds `state = Details("State")`, the one statement the board toolkit's templates share (`STATE` in `toolkits/board/index.ts`), so it says its Tendy's state and offers Open terminal, which opens the same terminal a Builder's does. Home's head is unchanged. No shot: port 5299 was taken.
