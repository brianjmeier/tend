# UPK-156 — Sidebar: a folded station shows only the path to the selected row; rows hold their own station's sessions, with clean subtitles and even indents

ID: UPK-156
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-241 (report 131). With #3995 selected, the folded Pull Requests station still showed the whole "Document Identity and Access" subtree: under the project row, every session stamped with that project from any station (the lead, review/simplify/security passes, a fixer, five slice builders). Second lines were raw briefs ("# THE-6321 slice rules (all slices) Ti…"), dotless rows sat 14px left of dotted ones, and five-day-old finished sessions stayed listed.

- Folding kept the row holding the active tab with all its children (`sidebar-model.ts` section fold, `Sidebar.tsx` row fold).
- The PRs project row targets Backlog's project desk, and every session stamped with the project carries a ref to that desk, so `landingsOf` pulled them all under it.
- Worker subtitles were the whole goal or brief; a dotless child rendered no dot and no space; nothing dropped old resting sessions, and the age counted from `createdAt`.

## What

- `pathTo(row, tab)` in `sidebar-model.ts`: a folded station, and a folded row in `Sidebar.tsx`, show only the ancestors of the row holding the active tab and that row, with none of their other children.
- A row whose target is another station's desk gathers only its own station's sessions; a row on its own station's desk still gathers any station's (Workers sessions still land under Backlog ticket rows). This narrows the spec's "skip a landing whose home differs from the row's station" so the cross-station landing the sidebar is built on keeps working; the reported case behaves as the spec asks.
- Landings and unnamed child rows drop sessions that are resting and whose last activity (`lastActiveAt`, else `createdAt`) is over 24h before the sidebar's injected `now`. Row ages count from last activity.
- `SidebarRow` renders a dot-wide `flex-none` `aria-hidden` space in place of a dotless child's dot (6px; 8px on phone, matching the dot).
- Station code: `summaryLineOf(text)` in `lib/text.ts` (first line that is not blank, a heading, a fence or a rule; markdown markers stripped; clipped to 80) sets the worker subtitle in `worker-launch.ts`, `worker-drafts.ts` and `worker-lifecycle.ts`. It is pure station code and calls nothing new on the daemon.
- `stations/prs/properties.test.ts`: the two `#3662` model checks get the 30s budget their siblings carry; they timed out at bun's 5s default under load on clean main.

Tests: `sidebar-model.test.ts` ("a station's rows hold that station's own work"), `Sidebar.nesting.test.tsx` (a folded row shows only the path), `kit.test.tsx` (dot-wide space), `lib/text.test.ts` (`summaryLineOf`), `worker-drafts.test.ts`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
