# CP-01 — Rethink ⌘K and the command menus

ID: CP-01
Status: needs-info
Type: design
Priority: alpha
Created: 2026-10-01
Blocked by: Brian's spec (he has ideas)

## Problem

Brian (2026-10-01): the ⌘K menus "are all weird, not just Day's. I have ideas, so
leave this as a ticket to be specced."

Context from the DAY-05 audit (tend#455): ⌘K lists every station action that has
a title. Titling every agent-callable action took it from 90 to 172 entries,
about half of them verbs only agents use ("Read a Worker's conversation",
"Search tickets", "Took the proposed action"). An action with no required input
runs straight from ⌘K; one with input opens the station's page.

## Outcome

To be specced with Brian in an interview: what ⌘K is for, what it lists and how
(per station, per desk, actions vs navigation), what runs directly, and how it
relates to the station menus and the "What the assistant may do" picker.
