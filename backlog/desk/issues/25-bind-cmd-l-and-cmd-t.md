# DK-25 — Bind `⌘L` and `⌘T` on the desk, or record that they stay unbound

ID: DK-25
Status: needs-info
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: [DK-26](26-terminal-region.md) (a terminal region to open) for `⌘T`
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-02](02-open-a-region.md) criterion `[~]` "`⌘P` and `B` are new bindings…; `⌘L` and `⌘T` are deliberately NOT bound" (closing proof row #8)
Difficulty: XS
Model: Opus 5.5
Effort: low

## Problem

DK-02's `+` menu prints Web… `⌘L` and Terminal `⌘T`, but neither key is bound. The comment at
`worker-desk.tsx` says binding them would take the browser's address bar and new tab to show a
dimmed menu row. "Bind them when the regions arrive" has no carrier. That was the agent's choice,
not a quoted Brian decision ([closing proof](../../closing-proof-2026-09-23.md), DK-02 row #8:
"PARTIAL, no home").

## Outcome

Brian decides whether `⌘L` and `⌘T` are bound, and when. The desk does that, and the menu's
printed keys match.

## Acceptance criteria

- [ ] Brian decides (why this is `needs-info`): bind each key when its region exists; bind it now
  to open the menu row's reason; or drop the key from the menu.
- [ ] If bound: a `worker-desk.test.tsx` test presses each key and asserts what opens, with no
  collision against the shell or the platform (see DK-02's 2026-09-10 comment).
- [ ] If not bound: the `+` menu prints no key it does not answer, and DK-02's criterion is closed
  by reference to the ruling recorded here.

## Comments
