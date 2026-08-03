# 19 — The Context Builder returns

Status: ready-for-agent
Blocked by: 14, 15
Plan: §13 (added by Brian 2026-08-03 during the arc-A copy review)

Brian: "The context builder should not be deleted :) We should bring it
back, I just deleted it to cleanup because it was coupled to the old
architecture."

Rebuilt on the law instead of beside it: the builder is a *session* —
spawned like any other, running an agent that interviews the user and
writes a context directory (entry, draws, view) into the contexts root.
No privileged code path: it holds the SDK like every agent, and the
directory it writes activates through ordinary discovery (04).

## What must be true

- An app affordance starts a builder session (the "Create context" /
  empty-canvas CTA returns; wording to Brian before landing).
- The builder program is user-side (the §9 deal); Tend ships one as a
  template-grade default.
- The written context lands in the contexts root and hot-activates; the
  builder session is an ordinary session throughout (take-over works).
- No Tend core knowledge of "builder" beyond the affordance that spawns
  it — no builder kinds, no special routes.

## Notes

Sequenced after agents hold the SDK (14) and the first templates (15) —
the builder writes what templates prove. The empty-canvas hint keeps
its file-first sentence until this lands, then gains the CTA back.
