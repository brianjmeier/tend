# UPK-412 — Cmd K: the list scrolls only when the selection moves, so a wheel scroll stays put

ID: UPK-412
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

Report R-556. Scrolling the Cmd K list with the mouse kept jumping back to the top. `CommandPalette` scrolled the selected row into view in an effect keyed on `[selected, flat]`. `flat` is rebuilt whenever `sections` changes identity, and Shell rebuilds `paletteSections(query, world)` inline on every render, including each clock tick. With the selection on the first row, every rebuild pulled the first row back into view.

## What

The effect is keyed on the selected entry's id and the query, so it runs only when the selection moves (arrow keys, a printed shortcut, the pointer, a new query) and never when the same rows are rebuilt.

Tests in `packages/renderer/src/shell/CommandPalette.test.tsx`: rebuilt rows leave a scrolled list where it was, ArrowDown still scrolls to the new row, and a new query brings the first row into view.

## Comments

- The palette still rebuilds `sections` on every Shell render while open (`Shell.tsx`, the inline `paletteSections(palette.query, paletteWorld)` at the CommandPalette call site). That includes each minute tick of `useNow`, because session ages read `world.now`. It is not redesigned here; it is left for the broader palette improvement list.
- Landed in the commit that carries `R-556 · UPK-412`.
