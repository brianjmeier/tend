# AG-03 — Pick the agent program when a session starts

ID: AG-03
Status: done
Type: feature
Created: 2026-09-23
Blocked by: none
Spec: [Feature context](../spec.md)
Difficulty: M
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
  (`../evidence/2026-09-23-ag-03/`: every way to start, desktop and
  phone, light and dark, and videos of a start on Codex and on Claude Code).

## Comments

- 2026-09-24: built, stacked on AG-04. The picker is the Provider menu's own
  trigger and rows, moved into the kit (`program-menu.tsx`) so the
  conversation's menu and the intake's picker are one list. The start
  rides `contexts.start`: the station's action runs as it always did, and a
  conversation it spawns without naming a program starts on the pick. The
  picker's rows are `contexts.programs`, the catalog judged for a session
  not yet started. The board snapshot carries each context's declared
  `agent`, so the picker is right before any read and a station without
  an agent gets none.
- 2026-09-24, after review: the snapshot carries the declared agent's name
  and mark beside its id (`agentLabel`, `agentIcon`), so the picker's
  tooltip and accessible name are the program's full name — never its id —
  and an authored agent wears its own mark from the first paint. A station
  with no view of its own that declares an agent starts through the same
  picker: its + and ⌘K's row open the default interior's intake, holding
  the picker alone (Shell.test.tsx). The pick is tied to the submit from
  its call until its answer settles (another intake and a dispatch after
  a submit that threw carry no start; RegionView.test.tsx). `contexts.start`
  refuses a program the context does not offer before the action runs
  (context-hosting.test.ts), and answers a pending load as the action
  route does (procedures.test.ts). The field's word is *Provider*, the
  same word the control and the menu answer to; on the phone the whole
  44px row is the press and the menu hangs from it (view.test.tsx); a pick
  or Esc hands focus back to the trigger, and Esc closes the innermost
  open overlay alone.
- 2026-09-24, second review: a submit written with `await` dropped its
  pick at the first await (the tie was the submit's synchronous slice); it
  now holds from the submit's call until its answer settles, so a view's
  plain async submit keeps it, and a dispatch made beside a pending start
  wears the same pick (RegionView.test.tsx). The context's default model
  dresses a spawn on the declared agent alone: one picked onto another
  program starts on that program's own default instead of refusing a
  model meant for another program (session-host.test.ts). On the phone the
  picker's rows open as a bottom sheet, as the intake screen's other
  choice rows do, instead of a popover inside the scrolling column
  (view.test.tsx), and a sheet's scrim or a press on the sheet no longer
  closes the intake screen under it — a press on a sheet is the innermost
  open overlay's alone, as Esc is (use-dismiss.ts; the same held for an
  `IntakeChoice` row's sheet before). Every phone frame and phone video
  was reshot (evidence README). Open question from the reshoot: a
  second daemon binds the phone gateway's port beside a first without a
  word, and the phone page then splits between the two; should the arm
  refuse a port another daemon holds?
- 2026-09-24, landing: the proof was reshot whole at 54f51b6c in one world
  and moved to `../evidence/2026-09-23-ag-03/`; it adds a start on Claude
  Code from the station's + (09–11) with its desktop and phone videos, and
  every desktop frame now shows the reviewed picker. The local CI record
  there (`local-ci.txt`) is at the same head: every job run alone, every
  failure a known sandbox one, shown on the base or passing alone.
- 2026-09-25 — [#384](https://github.com/brianjmeier/tend/pull/384) merged
  the current-main replay after AG-04. Review added a queue for overlapping
  New-session submissions so each carries its own chosen program; queued
  work retires on unmount and stale settlement cannot reopen the intake.
  The separate phone gateway port question above is not a requirement of
  this picker ticket.
