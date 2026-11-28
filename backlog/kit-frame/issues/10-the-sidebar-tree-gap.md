ID: FRAME-10
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [The app drawn from the kit](../spec.md)

# The sidebar's tree leaves a larger gap between Home and the first garden

**Why**: Seen in the shots of 27 November after the top band went: Home and the first garden sit further apart than other rows. Left alone because the frame brief did not name it.

**What**: Decide whether a top-level garden keeps the extra space above it; if not, remove it.

**How it is proved**: A shot of the sidebar with two top-level gardens.

**Ref**: `apps/app/src/descriptions/parts/gardens/gardens.tsx` (`depth === 1 && "mt-2 font-semibold"`).

## Comments
2026-11-28: built on brian/night-waits: a top-level garden keeps no extra space above it; the tree's rows sit evenly apart.
