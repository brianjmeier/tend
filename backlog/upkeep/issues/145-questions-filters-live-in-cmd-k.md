# UPK-145 — Questions page filters live in ⌘K like every other page, with sessions you can tell apart

ID: UPK-145
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-230 (report 124). The Questions page (R-209) drew its own row of controls — a Group-by-session switch, a Sort segmented control and a Session segmented control — while every other page filters through ⌘K. The Session control also showed two identical "backlog lead" entries: sessions on the Mac and the devbox share a name, and `askSessionsOf` (`packages/renderer/src/shell/use-open-asks.ts`) kept only the session id and name. Brian: "filters should be just like other filters, with cmd k, not a new way".

## What

- The control row is gone. The page keeps one `QuestionsView` (session, sort, grouped) and registers a `CommandCenterMode` with the shell; ⌘K on the focused Questions tab opens it, as it opens a station page's (`Shell.tsx` looks the mode up by tab for pages and the Questions tab alike).
- The mode (`questions-command-center.ts`) is shaped like Backlog's: a "Filters" section with "Filter by session" (a submode with "All sessions" and every session with open questions), "Sort" (the existing sorts) and "Group by session" / "Ungroup", each showing what is active as its subtitle; a "Page" section with "Clear filters".
- `OpenAskRow` carries `machineName` ("this machine" for the local host, the host's name otherwise); `AskSession` carries the station title and machine, and every session choice reads e.g. "backlog lead" over "Backlog · devbox".
- A quiet line under the header says what is showing ("Showing backlog lead (devbox) · oldest first"); pressing it opens the mode on its filters.

Tests: `QuestionsPage.test.tsx` (no switch or segmented controls; group, session and sort chosen through the mode; two "backlog lead" sessions on different machines are two choices; the filter line opens the mode; ⌘K on the Questions tab in the app filters by a session), `use-open-asks.test.ts`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
