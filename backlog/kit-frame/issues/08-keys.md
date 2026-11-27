ID: FRAME-08
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-03

# Keys, as on the design

**Why**: "oh, keyboard navigation! Is that included like on the design?"

**What**:
- Arrows move focus by position across plots, pieces, options and need lines: the nearest stop in that direction, not DOM order. Enter or Space opens what is focused; Enter on a picked option answers.
- Single keys while the garden's body has focus (never in a text box, the terminal, a drawn page's frame or a menu): T the talk field, C Start a Tendy, K the kit page, `[` the sidebar, `/` the jump, L along a tie from the focused piece, N the next thing that needs you, Esc steps out.
- Esc stops a live run first, then puts talk away, then steps out. Comment mode on a page moves from N to M.
- Menus and the jump: arrows and Enter. An overlay keeps Tab inside itself; Esc closes it.
- Every key the app has today keeps working: ⌘B, ⌘[ ⌘], ⌘\, ⌘⇧\, ⌘W, ⌘1…9, ⌘⇧] ⌘⇧[, ⌘↵, ⌘K, ⌘E, ⌘⇧R, ⌘,, R, ⌫ ⌦ on a tree row, the tree's arrows.
- Focus shows on every stop in both themes; a screen reader hears the order Tab gives.

**How**: One owner: `apps/app/src/shell/keys.ts` (`Shortcut`, `Reach`, `ShellCommand`), which Settings › Keyboard and the jump already read. Each new key is declared there once, so it shows in Keyboard and is offered in the jump; no second handler. A new reach, the garden's body, holds the single keys. The move is a pure function (stops with their rectangles, a direction → the next stop), tested without a layout. Parts mark themselves as stops; the Shell knows no part names. Tests: the move function; each key through the rendered app; every existing key still acting.

**Ref**: prototype `app.js:513-548`, `move()` at `:200-217`; `apps/app/src/shell/keys.ts`, `use-shell-commands.ts`, `settings/keyboard-section.tsx`.

## Comments
