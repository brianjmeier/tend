ID: AFTER-32
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# An ask shows once in a garden

**Why**: In a garden whose description draws its asks, the ask is a card on the board. Opening the talk from the foot shows the same ask again as a second card. Nothing is said twice.

**What**: One place per garden shows an ask at a time: where the board draws it, the talk opened from the foot does not repeat it (or names it in a line that leads to the card). Answering stays possible from wherever it is shown.

**How it is proved**: A page test: a garden with an ask and the talk opened from the foot holds one card for that ask.

**Ref**: `apps/app/src/garden-app.tsx` (the talk opened from the foot shows asks), the Asks part; `/Users/brianmeier/dev/tend-worktrees/night-render6a-REPORT.md`.

## Comments

**Landed**: 30 Nov (FD-R300). On a phone the line to the ask never shows, because the large bubble shows the whole ask and the small one hides the transcript; that and what else is left are on AFTER-149.
