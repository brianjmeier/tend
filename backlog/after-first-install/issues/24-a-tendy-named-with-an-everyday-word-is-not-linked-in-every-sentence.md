ID: AFTER-24
Status: wontfix
Status was: todo
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# A Tendy named with an everyday word is not linked in every sentence

**Why**: A conversation draws a Tendy's name as a reference wherever the word appears. Home's own Tendy is named "Tendy", so the word "Tendy" in any sentence ("pick a program when starting the Tendy") becomes a reference to Home's. The same happens to a Tendy named "Rose" in a sentence about a rose.

**What**: A name that is also an everyday word is drawn as a reference only where the sentence clearly means that Tendy. Which rule decides that is the open part: only after "@", only with a capital where the sentence has none, or never for the word "Tendy".

**How it is proved**: Transcript tests: "starting the Tendy" is plain words; the chosen form of a reference to Home's Tendy is a reference.

**Ref**: `apps/app/src/transcript/tendy-refs.tsx`; `/Users/brianmeier/dev/tend-worktrees/eye3-REPORT.md` and `eye2b-REPORT.md`.

## Comments

- 4 Dec: closed, replaced: the only case was Home's own Tendy named "Tendy", and since AFTER-114 Home's Tendy has a plant name. Brian, 4 Dec: "Close those 51."
