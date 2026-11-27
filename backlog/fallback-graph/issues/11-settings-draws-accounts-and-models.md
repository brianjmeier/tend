ID: FG-11
Status: ready-for-agent
Type: task
Created: 2026-11-27
Blocked by: FG-08 (data only; the walk is not needed to draw)
Spec: [Fallbacks are two kinds of map](../spec.md), sections 4 and 9

# Settings › Fallbacks draws Accounts maps and Models maps, with the restore mark on the card

**Why**: The owner's drawing is the editor he expected; the restore arrows are one mark per card, not a line per pair.

**What**: `FallbackMaps` lists both kinds, each with Applies (pickers for roles and gardens, or everything). Account cards show the program mark, account, models served (ticks from the program's listing, the default included; the picker field only when the listing is missing, saying why) and the restore mark as short arrows in, worded from the card's own lines out. Model cards show model and effort with the marks of the programs serving them. Connect… offers the account conditions a card's program can report, or only "Security blocker". Drag, Move…, Tidy and the list form are reused. "Add" on a found program writes both `main` maps. The editor writes the new shape only, and the daemon then refuses a one-map write in words.

**How it is proved**: DOM tests for each card's words, ticks, the restore mark on and off and its words, Applies pickers, the conditions offered, and the list form; the component hosted alone. The look is checked at 1440 and 380, light and dark.

**Ref**: `apps/app/src/settings/fallbacks.tsx`, `fallback-map.ts`, `packages/view/src/set-up.ts`.

## Comments
