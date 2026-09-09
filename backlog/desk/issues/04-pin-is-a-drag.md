# DK-04 — Pin a code range by dragging it onto the board

ID: DK-04
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: [DK-03](03-file-surface.md) — the selection bubble
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

[WB-04](../../whiteboard/issues/04-file-evidence-cards.md) already specifies the evidence card:
"The user or agent pins a file range as a board card containing its path, range and code excerpt,
can connect it to shapes, and can reopen the corresponding file sheet." What it lacked was a human
gesture that says what pinning *is*.

## Problem

Pin was drawn as a button in a bar beside conversational verbs, where it read as a third way to
talk about a selection. Brian asked what it did twice. It is not a conversational verb — it is a
drawing action, and it means nothing when no board is open.

## Outcome

The human picks a selection up and drops it on the board. The lifted card carries path, range,
revision and excerpt; the board shows where it will land; the result is a WB-04 evidence card,
connectable like any shape.

## Acceptance criteria

- [ ] Dragging a selection onto the board creates a WB-04 evidence card with path, range, revision and excerpt.
- [ ] The drag is legible mid-gesture: the lifted card under the cursor, a drop footprint on the board, and a "release to pin" affordance.
- [ ] The resulting card connects to shapes and reopens its file range, per WB-04.
- [ ] Pin appears in the selection bubble **only** when the desk has a board — except as the deliberate create-a-board path below, if that is the one chosen.
- [ ] Where the board is tucked and a drag cannot cross the rail (touch), the bubble's Pin is the equivalent path.
- [ ] No Pin button exists outside those two places.

## Open questions / prerequisites

WB-04's evidence-card shape kind has shipped (drawn, hit-tested and connectable on the canvas);
this ticket is the entry gesture, not the shape.

**Unresolved contradiction, decide before building.** The design record §2 says a board arrives "by its
own door or by pinning something to it", and DK-02's last criterion allows "DK-04's explicit pin" as the
one exception to *nothing is conjured*. But if Pin never appears without a board, no gesture can ever
reach that exception. Either:

- (a) Pin is board-only, and a board is created solely by the header glyph or `B` — then DK-02's
  exception clause and §2's "or by pinning something to it" are both wrong and should go; or
- (b) the bubble offers a *create a board and pin this* action when no board exists — then this
  ticket's first criterion needs the wording above.

(The earlier phrasing here referred to "the reference verb", which this design deleted. There is no
reference bar and no reference verb.)

## Design reference

[The Worker desk — design record](../design.html) §6, and the artboard *The desk*, which draws the
drag mid-gesture.

## Comments
