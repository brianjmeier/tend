# UPK-413 — Cmd K: the highlight stays on its row, order holds while open, IME-safe Enter, focus returns, Backspace leaves a sub-menu

ID: UPK-413
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-558 (report 302): items 1, 6, 7 and 8 Brian approved from the "Cmd K: ideas from t3code" page. The highlight was a numeric cursor (`CommandPalette.tsx`), and Shell recomputes `paletteSections` on every render with a fresh `now`, so a session moving while the menu was open put Enter on a different row from the one highlighted. Enter ran a row while an input method was still composing. A run that opened a desk without focusing it had focus pulled back to whatever had it before Cmd K. A station's page-command sub-menu could only be left with Esc.

## What

- The highlight is the selected row's id; its index is resolved on each render and falls back to the first row only when the row is gone. `useOrderWhileOpen` in `CommandPalette.tsx` freezes section and row order until the query changes: new rows join their section's end, gone rows drop out.
- Enter does nothing while `nativeEvent.isComposing` or `keyCode` 229.
- Kit's `useRestoreFocus` / `useOverlayFocus` / `Palette` take `returnsFocus`; the palette answers false once a row has run, so Esc, the scrim and Cmd K still hand focus back and a run leaves focus to what it opened.
- `CommandPalette` takes a required `onBack`. Shell passes one in page-command mode: Backspace on an empty query returns to the main list, and the footer shows "⌫ back". `StationCommandCenter`'s deeper modes pass `null` (out of this spec's scope).

Tests: `packages/renderer/src/shell/CommandPalette.test.tsx` (R-558 blocks; existing and R-556 tests unchanged and green).

## Comments

- Landed in the commit that adds this ticket (trailer `R-558 · UPK-413`).
