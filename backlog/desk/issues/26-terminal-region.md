# DK-26 — The desk's terminal region has an owner, and the web region a home

ID: DK-26
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-02](02-open-a-region.md) "What is still owed: web and terminal" (closing proof row #11)
Difficulty: L
Model: Fable 5.1
Effort: high

## Problem

The desk's `+` menu lists Terminal `⌘T` and Web… `⌘L`, both dimmed with a reason. DK-02 says
neither is its to build: "SS-03 owns the browser surface, and a terminal region needs a desk slot
the shell does not lend". The closing proof found that **no ticket owns a terminal region**, and
that [SS-03](../../session-sheets/issues/03-browser-sheets.md) never mentions a desk web region
([closing proof](../../closing-proof-2026-09-23.md), DK-02 row #11: "PARTIAL home").

## Outcome

A Worker's desk can open a terminal region on the Worker's machine, lent by the shell the way it
lends `Conversation` and `Boards`. The web region has a named home.

## Acceptance criteria

- [x] Brian confirmed on 2026-09-26 that the human should open a terminal beside a Worker and
  that the Worker should manage multiple terminals. [DK-28](28-worker-terminals-and-placement.md)
  owns process custody and the remaining station-versus-desk design test.
- [ ] `DeskProps` gains an optional lent terminal component (Zellij is the first transport). A desk
  lent none keeps the menu row dimmed with its reason, as `Boards` does today.
- [ ] The Worker desk opens it through `openRegion("terminal")`. It is remembered like the other
  regions (DK-08) and tucks and restores without a remount (DK-01).
- [ ] SS-03 gains a line naming the desk's web region as its own, or this ticket takes the web
  region too and says so.
- [ ] Tests at the kit (`DeskProps`) and desk levels; evidence frames at 1440×900 and on iPad.

## Comments

- 2026-09-26 — Brian explicitly requested Worker-opened interactive and background terminals,
  multiple terminals per Worker, and a terminal beside the Worker's path. This answers the
  original demand question. Keep this ticket at `needs-triage` while the lent-region contract
  and DK-28's process owner are settled together.
