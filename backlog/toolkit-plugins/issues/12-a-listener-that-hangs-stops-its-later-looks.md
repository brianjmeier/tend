ID: PLUG-12
Status: ready-for-agent
Type: bug
Created: 2026-12-03
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# A listener whose work hangs stops all its later looks

**Why**: A listener's `then` has no deadline (`packages/tend/src/tend.ts`, where a listener's work is run), and while one look runs every later look of that listener is skipped (`apps/daemon/src/listeners/index.ts`, the running guard). Upkeep's listener is the first whose work starts Tendies: a start call that never answers would stop its endings with it, so a Builder past its eight hours or with a closed ticket would stand.

**What**: A listener's work has a deadline. One that passes it is ended in words that name the listener, shown where a listener's failures are shown, and its next look runs.

**How**: In the daemon's listeners, around the call of `then`; the deadline is a bound of Tend's, not a setting. Check what a cancelled call leaves half done before choosing the deadline.

**How it is proved**: On the daemon's bench: a listener whose work never returns is ended after the deadline by the bench's clock, its failure is kept in words, and its next look runs.

- 3 Dec, 08:49: filed from the independent review of the Builders pieces (FD-R524).
