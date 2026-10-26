# UPK-108 — A project lead is a desk and a board: its chat beside a status page the station keeps, linking every session

ID: UPK-108
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-170 (report 76). Brian, 2026-10-26: "The ui kinda sucks and is also buggy. Chat blinks in a loop … we should rebuild it and make it super simple. Just a desk and a board. The board should work similar to how tidal-mole and warm-toucan are doing and include the links to the sessions." The project view stacked facts, ticket and session lists, the mail thread and a nested lead desk in an 800 px column. Its lead came from station sessions merged with a 30 s peers poll; an answer missing the lead unmounted the chat for the composer and remounted it on the next answer.

## What

- `backlog/project-desk.tsx` is the lead's desk alone, full width: the shell's `Conversation` (chat and board), or the composer before a lead stands. WorkSection, ThreadSection, the facts row and the poll are gone, with the desk-model code only they used.
- The station holds each project's lead (`leadsHeld` in `project-lead.ts`): the lead a pass sees on Backlog or among the project's peers, else the one it held while it still stands. The draw names them (`leads`), and the desk reads its lead from there, so a gap in a station list never unmounts the chat. `tendLeads` answers what it saw per project.
- `backlog/project-status.ts`: each pass Backlog keeps the page `status` on the lead's board `project`: one row per open ticket (title, state, each PR with state, lease holder and open gates, each Worker with a `data-board-session` link and state, open questions), above it what needs Brian now and what moved lately from the R-159 write feed, each naming the session to switch into. A page that reads as the board holds it writes nothing; no timer redraws it; a tend without boards draws none.
- The lead's skill: the status page is the station's, its notes go on a page of its own, it only watches (never messages, steers, wakes or starts a Worker, no ticket notes, no PR handling in project files). `ticketNote` left its grants.
- Already on main, so not changed here: `data-board-session` alone opens a session (`page-policy.ts`, its test, and the guidance). The leads ref was already written only when missing; a test now pins that a pass with it worn sends no rename.

Tests: `project-desk.test.tsx` (the chat stays mounted while the station view lacks the lead; failed before), `project-status.test.ts`, `project-lead.test.ts` (watch-only skill, status page is the station's, no rename for a worn ref, held leads), `tend.station.test.ts` (the draw names the lead; the page is drawn once and not again while nothing moved).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
