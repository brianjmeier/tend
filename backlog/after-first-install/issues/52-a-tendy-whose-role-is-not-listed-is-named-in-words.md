ID: AFTER-52
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy whose role is not listed is named in words, not by the role's id

**Why**: A Tendy whose role is refused or gone from the folder is now drawn muted (AFTER-46), but its chip, its row and its card still read the role's raw id, for example "planner". Brian's ruling: no raw id on a surface a person reads.

**What**: Wherever a person reads the role of a Tendy whose role is not listed, they read words that say so and name the role as a person would write it: the name the role last had when one is kept, or else the id turned into a name the way the app already does for a listed role (find that one place and use it; do not write a second). The words also say the role is not loaded, once, so the muted look is not the only sign. No reader falls back to the bare id.

**How it is proved**: A test through each reader that draws a role's name (the chip, the garden list's row, the card, the ask's head) with a Tendy whose role is refused and one whose role is gone: none shows the id as written in the file, and a listed role reads as today.

**Ref**: the fixer's open question in `/Users/brianmeier/dev/tend-worktrees/night-rolefacts-REPORT.md`, "Review fixes", item 2; `apps/app/src/descriptions/fill.ts` and `asks.ts` (the `"unlisted"` case); FD-R151.

## Comments
2026-11-29: filed on Brian's word ("file the raw id fix ticket"), from the fix round of AFTER-46. Built after AFTER-46 is on main.
2026-11-29: built on brian/night-smalls2: roleNameOf (protocol) names a role from its id for the daemon and the page; roleWordsIn (view) gives every reader a role's name and look together, and a role not listed reads "<Name>, not loaded" in the muted look on the chip, the garden's head, the garden list's row, the card, the ask's head, Jump and Archive. Settings › Starting boards and what a role carries say "No role called Night owl is loaded now." and head the row "Night owl". No name the role last had is kept anywhere, so every unlisted role is named from its id.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
