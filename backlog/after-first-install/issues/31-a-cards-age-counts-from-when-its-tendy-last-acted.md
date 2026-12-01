ID: AFTER-31
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# A card's age counts from when its Tendy last acted

**Why**: On the installed 0.1.14 a card read "Idle · 16h" seconds after its Tendy had finished a turn: the age on a card counts from when the Tendy started. The old garden layout showed the time since it last acted, and the sidebar shows no age at all.

**What**: The age beside a Tendy's state on a card, a row and a board's head is the time since it last acted (since it went idle, or since it began working). One source in the view's fill.

**How it is proved**: A fill test: a Tendy started 16 hours ago whose last turn ended a minute ago reads "Idle · 1m"; page tests of a card and a board's head.

**Ref**: `packages/view/src/fill.ts`, `apps/app/src/descriptions/parts/plot/plot.tsx`; `/Users/brianmeier/dev/tend-worktrees/night-render6a-REPORT.md`, "Gaps a person would meet".

## Comments

**Landed**: 30 Nov (FD-R300).
