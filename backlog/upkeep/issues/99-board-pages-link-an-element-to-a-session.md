# UPK-99 — Board pages can link an element to a session, as boxes can

ID: UPK-99
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-161 (report 90). An agent drawing a status page of Workers could not make a card open that Worker's conversation. A box can (`link {id, session}`), but `pageLinkTargetOf` (`packages/boards/src/page-policy.ts`) returned nothing unless `data-board-link` named a board, so `data-board-session` only ever named a board's holder. Agents wrote the session's name in words instead, against "Never write where something is in words when a link can take the person there".

## What

- `pageLinkTargetOf` returns the box link type `BoardLink`: `data-board-session` alone is `{session}`; a board plus one holder is `{to}`. A station alone, a shape without a board, both holders, or an over-long id stay no link.
- The page bridge marks `[data-board-link],[data-board-session]`; a session-linked element wears the same GO mark and glyph, titled with the session's name, and the stale glyph ("Gone") when the session cannot be resolved. A press on its arrow calls the same `onOpenSession` a session-linked box does, with the same opening (beside, ⌘ for a tab). `PAGE_BRIDGE_SCRIPT_HASH` and the Tauri CSP are recomputed.
- The `tend-pages` skill and the board.patch description name `data-board-session` alone.

Tests: `packages/boards/src/page-policy.test.ts`, `HtmlShape.test.tsx` (board links inside a page), `BoardCanvas.links.test.tsx` (a page element that opens a session), `agent-guidance.test.ts`, `index.test.ts`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
