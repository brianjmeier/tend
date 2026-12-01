ID: AFTER-25
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# The archive's More press has a word

**Why**: The archive's head has a press drawn as "…" with no word beside it. Every press carries a glyph beside its word.

**What**: The press reads "More" with its glyph, at desktop and phone width.

**How it is proved**: The archive's page test finds the press by its word.

**Ref**: `apps/app/src/descriptions/parts/archived/`; `/Users/brianmeier/dev/tend-worktrees/eye3-REPORT.md`, "Other things that looked wrong".

## Comments
2026-11-28: replaced the icon-only `MenuButton` in the archive header with `PressMenu` (and a disabled `pressClass("quiet")` button while busy) reading "More" beside its `dots` glyph while keeping `aria-label="More archive actions"`.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
