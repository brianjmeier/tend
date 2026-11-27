ID: FRAME-04
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-07

# Every role's garden from a template

**Why**: "with provided templates for home and leads, but it can also be whatever you want it to be."

**What**:
- A garden with no description shows its role's template, built only from kit parts, for every role in use: Home, a lead, `board.garden` (builder, reader, reviewer, safety-reviewer) and `pr.pull-request` (fixer, with its Pull requests list).
- Home's needs are lines: one per need on the plot of the garden it arose in, answered where it arises.
- A `Page` part, live by id, holds a Tendy's drawn page (Markdown, HTML, a scripted frame) with the comments flow.
- Decision carries every ask kind the app has: single choice sending on pick, several choices, a choice plus own words, free text, a masked secret, a sign-in address, letter keys, "Your answer waits for the link to X", Dismiss on a program's ask, the consequence shown. Answers go through asks, not `gardens.press`.
- Each region no part draws yet gets a part or a place: Tendies details, holds, bound lists, always-running, layout and name proposals, waiting calls, the repository line.
- The setting "the board each role starts from" chooses a template.

**How**: A role ships its template beside its code; the daemon hands it out as the garden's description until its Tendy writes one. Nothing of the owner's own setup in core. Tests: the daemon's answer for a garden with no description, per role; the page drawing each; an answer of each kind reaching the asks call.

**Ref**: `roles/`, `apps/daemon/src/descriptions/`, `apps/app/src/regions/`, `kit-ALIGN-REVIEW.md` section 2A.

## Comments
