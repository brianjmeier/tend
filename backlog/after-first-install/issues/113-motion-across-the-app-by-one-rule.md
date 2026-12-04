ID: AFTER-113
Status: done
Landed: cba1c86ae7
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Motion across the app, by one rule

**Why**: 30 Nov: "have that sidebar agent add animations and transitions in general following https://github.com/emilkowalski/skills/blob/main/skills/animate/SKILL.md". Today's frame has almost no movement; the old app had some, each written by hand.

**What**: The whole app is walked by that skill: for each place a person meets (the frame, menus, sheets, confirms, toasts, asks, a board's pieces, presses, a conversation's new lines, settings' rows), decide first whether it should move at all, then why, then with the cheapest tool, moving only transform and opacity, on curves and durations kept once as tokens in the design system, with reduced motion shipped alongside. What already moves is checked against the skill's never-ship list. The Motion library may be added where justified (FD-R250): only for what CSS cannot do well, each use reported with its reason and its cost in size.

**How it is proved**: A table, one row per place walked, with its result. Tests on what can be tested (the tokens are the only numbers; reduced motion drops the movement). The movements themselves are looked at by him after the install, each with one line on what to look for.

**Ref**: FD-R249. Built after AFTER-112 on the same branch, by the same agent. The skills are kept beside the worktrees in `emil-skills/`.

## Comments

- 30 Nov, 10:03: "you can even use all that https://github.com/emilkowalski/skills/blob/main/skills is great", and he named `find-animation-opportunities`. The whole folder was fetched (29 files). Order of use: the design thinking read once; the finding pass first, read-only, with its table of what was rejected; removal of movement that should not be; building by `animate`; `choreograph` where things move together; the performance one; and its review skill on the diff as the last check. Drag and swipe (`gestures`) are listed, not built, since they would need a library.

- 30 Nov, 10:05: "you cna add motion if it's justified." The brief now allows the Motion library under the skill's own cheapest-tool rule (FD-R250).

- 2026-12-01: built on brian/titlebar and rebased onto main: one set of curves and durations, the frame's glide, presses, menus, covers and the sheet; a page's folding marker, new on main, now reads the pop duration and the out curve from the tokens instead of a written 150ms ease.
- 2026-12-01: on main at cba1c86ae7, the whole suite green. Stays in review until the real window is seen after the install (the nine checks in FD-R375).
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: cba1c86ae7; it waited only on a look at the real window, and many installs have gone out since.
