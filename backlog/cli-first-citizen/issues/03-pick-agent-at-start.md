# AG-03 — Pick the agent program when a session starts

ID: AG-03
Status: in-review (PR stacked on AG-04)
Type: feature
Created: 2026-09-23
Blocked by: AG-01 (lands through #307, the linear copy of #282)
Spec: [Feature context](../spec.md)
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

With Claude Code, Codex, OpenCode and pi available (#282), a new session
still runs whatever single `agent` its station declares. To use another
program you must start the session, then switch its provider in the
conversation's dropdown.

## Outcome

Every way to start a session (the station's new-session action, the palette,
a board shape's Delegate, the phone) offers the same provider picker the
conversation's dropdown uses. It defaults to the station's configured agent,
shows unavailable programs disabled with their reason, and starts the session
on the chosen program. Brian decided this on 2026-09-23 (decisions.md).

## Acceptance criteria

- [x] The new-session flow on desktop and phone shows the provider picker,
  defaulting to the station's agent; a test proves it
  (`packages/kit/src/view.test.tsx` "the intake's provider picker", desktop
  and phone; `packages/renderer/src/app/App.test.tsx` the station's +;
  `packages/renderer/src/shell/Shell.test.tsx` Delegate… from a shape).
- [x] Choosing another available program starts the session on it; a test
  with injected programs proves it (`RegionView.test.tsx` the pick rides
  the dispatch as its start; `context-hosting.test.ts` the start binds the
  action's spawn from the machine's catalog; `session-host.test.ts` a named
  program from the catalog; `tend-handle.test.ts` the binding itself).
- [x] An unavailable program is shown disabled with its reason (the same
  rows as the Provider menu, `aria-disabled` with the daemon's sentence;
  `view.test.tsx`, `App.test.tsx`).
- [x] Visual proof: screenshots and video on desktop and phone
  (`../evidence/2026-09-24-ag-03/`).

## Comments

- 2026-09-24: built, stacked on AG-04. The picker is the Provider menu's own
  trigger and rows, moved into the kit (`program-menu.tsx`) so the
  conversation's menu and the intake's picker are one list. The start
  rides `contexts.start`: the station's action runs as it always did, and a
  conversation it spawns without naming a program starts on the pick. The
  picker's rows are `contexts.programs`, the catalog judged for a session
  not yet started. The board snapshot carries each context's declared
  `agent`, so the picker is right before any read and a station without
  an agent gets none. Not covered: a station with no view of its own whose
  bare primary action spawns a conversation runs it bare, on the station's
  agent — there is no intake to hold a picker there.
