# BD-32 — What an agent adds is revealed where the person is looking

ID: BD-32
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding "what the agent adds later can be off-screen"
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

The camera fits once, when a board first gets shapes from another hand (`BoardCanvas.tsx:1563-1575`).
After that, a second diagram placed below, a revision that adds nodes, or a new file card appears
off-screen with nothing to say so; in the audit's first probe the agent's flowchart ran off the
bottom of the sheet until Fit was pressed. Newly added shapes get no highlight, and presence is only
the viewer chips (`BoardHands.tsx`).

Evidence: [shots/01-guidance-sigterm-flowchart.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/01-guidance-sigterm-flowchart.desk.png).

## Outcome

When a patch from another hand adds shapes outside the view, a marker in that hand's colour sits at the
view's edge ("pi drew here") and pressing it fits the new shapes. If the person has not moved the camera
since the last fit, the camera eases to include them instead, over 240 ms with an ease-out curve. That
is one constant, and with `prefers-reduced-motion` the camera jumps. Shapes added by the latest patch from
another hand carry the `selectedBy` treatment for about 2 s. A person's own patches trigger nothing.

## Acceptance criteria

- [ ] A remote patch that adds a shape outside the view renders `[data-offscreen-marker]` with the hand's
  name; pressing it moves the camera to include the shape. Proof: `BoardCanvas.test.tsx`.
- [ ] With the camera untouched since the last fit, the camera includes the new shapes after the patch;
  once touched, the camera stays. Proof: `BoardCanvas.test.tsx`.
- [ ] On the kit's injected clock, the ease is part way at 120 ms and includes the new shapes at 240 ms;
  with reduced motion they are included on the first frame. The highlight appears and clears after 2 s. Proof: `BoardCanvas.test.tsx`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: desk and iPad, an agent revision landing off-screen, the marker, and the press.

## Scope and non-goals

No agent cursor and no follow mode.

## Existing tickets

None.

## Defaults taken

- Auto-follow happens only while the camera is untouched since the last fit.
- The ease is 240 ms, ease-out.
- The highlight lasts 2 s.

All three are constants.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. States the ease: 240 ms, ease-out, as one constant, so that the reduced-motion criterion has something to compare against.
