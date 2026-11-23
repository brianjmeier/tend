ID: OWN-19
Status: needs-triage
Type: task
Created: 2026-11-22
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# Settings are picked, not typed

**Why**: Your folder is a typed path, the linked machines are a box of JSON, and a count or a length of time is typed as JSON too. Brian, 22 November: "those text fields are uglyy. Can't we have better ui ux for choosing machines and anything? I dont want to be remembering ids".

**What**: A setting says what its value is: a folder, a count, a length of time, a machine, an ssh host, a role or a toolkit. The page draws the picker for it. A folder is browsed inside the app, answered by the daemon of the machine the folder is on, so a linked machine's folder is picked the same way. Linked machines are rows with "Add a machine" over the ssh hosts. A list's fields are picked the same way. What is kept on disk does not change form.

**How**: Blocks PICK-1 to PICK-4 in the plan. New kinds on `Control` in `packages/protocol/src/settings.ts`, refused by the daemon when a write is outside the kind; one reading of a machine's folders, the app's alone; the pickers in `apps/app/src/settings` on the kit's picker.

**Ref**: `packages/protocol/src/settings.ts`, `apps/app/src/settings/declared.tsx`, `apps/daemon/src/machines/linked.ts`, `apps/daemon/src/settings/tend.ts`, `apps/app/src/kit/route-picker.tsx`. Ruling 38 in the spec.

## Comments
- 2026-11-22: Brian chose the browser inside the app over the macOS dialog, and left when to build it open; the plan builds it before CARRY-3, which needs the toolkit pick.
- 2026-11-22: PICK-1 and PICK-2 are built: a folder and a repository are browsed, a count is a stepper, a length of time is hours and minutes, an ssh host is picked from the ssh config. Labels wrap. Left: the machines' rows (PICK-3), the fields inside a list (PICK-4), and section headings that are still a toolkit's id. Demo: `~/OWN-19-work/video/out/settings-are-picked.mp4`.
- 2026-11-23: PICK-3 is built, reviewed by an agent that did not build it, and on `main`: linked machines are rows, a machine is added by picking an ssh host and removed after a confirmation, and no section is headed by an id. Rows with a live link are looked at, with the demo, when the devbox is linked.
- 2026-11-23: PICK-4 is built, reviewed by an agent that did not build it, and on `main`: a list's fields say what they are, a program and a pinned tool are picked with nothing typed from memory, and an empty field says what it needs. Demo owed.
