# CH-09 — The sidebar "+" starts a conversation on a non-pi station

ID: CH-09
Status: done
Status was: done (PR #282)
Created: 2026-09-24
Type: bug
Priority: found by the live check of PR #282, 2026-09-23
Blocked by: none (ticket dependencies)
Spec: [Chat surface](../spec.md)

## Problem

In the live check of PR #282 (head `f7a51d03`), a context whose machine
declares `claudeCode(...)` and whose primary action is "New conversation" (no
input) showed the sidebar's **+**, and pressing it started nothing, in both
attempts. The same context action called over RPC started the conversation
(`sess-fc9243e3-d822`, claude 2.1.280). The cause is not known: the press may
not reach the action, the action may refuse silently, or the renderer may
drop an answer it does not expect.

## Outcome

The **+** on any station starts what its primary action starts, whatever
program the station runs, and a refusal is shown, never swallowed.

## Acceptance criteria

- [x] Find where the press is lost. It is not the program: the live
  check's station shipped no view (`tend.context.ts` alone). The **+**
  (and ⌘K's primary row) opened the page and requested its intake, and
  only a view's `RegionIntake` takes that request; the default interior
  (`DefaultContextView`) draws none, so the request stood unconsumed and
  nothing ran. Any view-less station was affected, pi's included.
- [x] A test presses the **+** and sees the action run; a second test makes
  the action refuse and sees the refusal on screen; a third shows a
  view-less station whose primary action needs input saying so
  (`packages/renderer/src/shell/Shell.test.tsx`, "a view-less station's
  +…").

## Evidence

The orchestrator's live check of PR #282, check 4: "The sidebar's **+** on the
context (primary action "New conversation", no input) started nothing, in both
attempts. The context action over RPC started the conversation."

## Comments

- 2026-09-23 (PR #282): fixed in `Shell.tsx` (`startPrimary`). A station
  with a view keeps the intake road. A view-less station's primary action
  that needs no input runs bare, as ⌘K runs any such verb, and its page
  opens; one that needs input shows why nothing can ask for it. Every
  refusal is a toast.
