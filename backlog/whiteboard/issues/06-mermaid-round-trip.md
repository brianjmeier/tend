# WB-06 — Editing a drawing through Mermaid, not only creating one with it

ID: WB-06
Status: needs-triage
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Mermaid source creates a drawing and is then gone. An agent that wants to change
a diagram it authored has to work shape by shape with `board.patch`, because
nothing carries the source forward. Brian raised this while reviewing #210 and
asked for it as its own ticket rather than part of the prompt work.

## Outcome

Undecided. Two options were named; this ticket records them and the questions
they raise, not a recommendation.

## Options named

1. **Shapes → Mermaid.** Reconstruct source from the shapes of a namespace when
   an edit is wanted, let the agent rewrite it, and re-insert. Nothing extra is
   stored; the drawing stays the only truth.
2. **Keep the source beside the drawing.** Store the Mermaid redundantly with
   the board (or the namespace) so the agent can read what it wrote and re-emit
   a changed version without reconstructing anything.

## Open questions / prerequisites

For option 1: what survives reconstruction. Hand-moved positions, hand-bent
arrows, colours, links and file cards have no Mermaid spelling, so a round trip
either drops them or has to be defined to preserve them. Whether reconstruction
refuses a namespace the user has edited by hand is itself a product decision.

For option 2: the stored source goes stale the moment the user moves, renames,
recolours or deletes a shape by hand — which copy is then truth, and how a
reader can tell. Whether a re-insertion replaces the namespace's shapes (losing
the user's hand edits) or adds beside them (leaving two drawings of one thing).
Where the source lives so that it is not mistaken for board content, and who
reads it back.

Both: whether an edit is expressed as source at all, or whether the honest
answer stays `board.patch` for changing what already exists, with Mermaid only
for creating.
