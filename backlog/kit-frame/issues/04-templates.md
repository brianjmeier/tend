ID: FRAME-04
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-03

# Home and a lead's garden from templates

**Why**: "with provided templates for home and leads, but it can also be whatever you want it to be."

**What**: A garden with no description shows its role's template, built only from kit parts. Home: the gardens as plots, what needs you at Home's own level, the board. A lead's garden: its board, its Tendies, its needs.

**How**: A role ships its template beside its code; the daemon hands it out as the garden's description until its Tendy writes one. Nothing of the owner's own setup in core. Tests: the daemon's answer for a garden with no description; the page drawing Home from it.

**Ref**: `roles/`, `apps/daemon/src/descriptions/`.

## Comments
