# BD-61 — Convert an existing Mermaid block into native elements explicitly

ID: BD-61
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-26
Spec: [Board](../spec.md)
Blocked by: [BD-60](60-mermaid-native-only.md); the converter for the source's diagram type ([BD-54](54-mermaid-er-native.md)–[BD-57](57-mermaid-mindmap-native.md) or a later type ticket)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

BD-53 has already stored Mermaid source as a single shape. Changing new insertions cannot make those drawings individually editable, and dropping the legacy shape would lose their source. BD-60 keeps those exact stored records readable while refusing fresh opaque shapes through every write path.

## Outcome

Expose an explicit **Convert to elements** operation on a selected legacy diagram shape, with the same action available to an authorized agent. Read that exact shape, compile its source completely using the type's native converter, then atomically replace the one old shape with ordinary elements. Existing legacy shapes continue rendering when their source has no converter. Never convert on boot, render, or ordinary edit.

The preflight checks that the shape still has the same ID, source and board revision at commit. `board.patch` currently has no revision precondition; add an optional exact revision guard to that existing catalogued verb and check it inside the serialized writer (no new verb or caller-specific path). A stale conversion refuses without removing or changing the old shape. One patch removes the old shape and adds its elements, within the operation and shape limits. Keep the original source until that patch durably succeeds.

The generated IDs are derived from a namespace that cannot collide with the old block ID or another drawing. Preserve the old block's position as the new layout origin; place its converted extent in clear space without shifting unrelated shapes. Map a whole-block `link` or colour only where a per-element meaning is unambiguous; otherwise report it as unsaid and keep the old shape until the person accepts that loss. A source that the converter cannot fully express refuses with the construct named; it is never half-converted.

## Acceptance criteria

- [ ] A legacy flowchart block and, as their converters land, ER/class/state/mindmap blocks convert to individually selectable shapes in one durable patch. Existing unrelated shapes, board name and selection retain their meaning; a selection on the old ID is cleared or mapped to the new IDs deterministically.
- [ ] A source that cannot convert remains byte-identical, still renders, and gets a visible reason. No batch of partial native shapes is left behind.
- [ ] A concurrent source edit, move, or other board revision between preflight and commit refuses without deleting the old shape. The new optional `board.patch` revision guard is tested through the daemon writer, not only by a prior read.
- [ ] A retry after an uncertain response cannot duplicate native elements or delete a newer edit: check the current shape/revision and report an already converted result or a refusal from current state.
- [ ] Native SVG/PNG export shows the converted elements. The person's subsequent edits have normal hand undo/redo; conversion initiated from the UI is one undoable history step where the UI has an authoritative pre-patch board. An agent-triggered conversion is external and does not forge a hand history entry.
- [ ] Tests cover old board decode/round-trip, supported and refused conversion, collisions, budgets, stale revision and crash/retry recovery. No installed daily-driver state is read by tests.

## Comments

2026-09-26 — Filed with BD-60 so the new native-only insertion rule does not strand diagrams created under BD-53.

2026-09-27 — The exact `board.patch.expectedRevision` writer guard was already
landed through #435. `8a5ace1bf` adds a pure `planLegacyConversion` for stored
flowchart, ER, class, state and mindmap blocks. It verifies the observed
source/revision/id, refuses unsupported or ambiguous constructs, reports
whole-block link loss for explicit acceptance, and prepares one guarded
remove-plus-native-add patch. It makes no write. Focused planner/daemon tests
pass; the authorized action, selected-shape UI, retry/undo/export integration
and live visual proof remain open.

2026-09-27 — A selected-shape UI cannot satisfy the one-step hand Undo criterion
through the current `board.patch` contract: conversion removes the legacy Mermaid
shape, while BD-60 refuses adding a Mermaid shape and `history.ts` must not retain
an inverse that the daemon will reject. The native adds are individually
reversible, but recording only their removal would leave the source deleted and
would make Undo partial. The UI remains blocked until an architecture decision
defines a narrowly authorized way for Undo to restore the exact removed legacy
record while ordinary `add`, kind-changing `replace`, agent writes and duplicate
paths continue to refuse new Mermaid shapes. One candidate is a server-owned,
bounded conversion preimage receipt committed by the serialized writer alongside
the guarded conversion patch. Undo would present only the receipt and expected
revision; the writer would verify the converted native IDs/fingerprints still
stand, then atomically remove them and restore the captured legacy shape at its
prior index. A client-supplied Mermaid source is not a safe substitute. The
existing context action also
has no explicit loss-acceptance input, so the eventual UI must use the shared
pure planner and ordinary guarded `board.patch`, or define how a user acceptance
is conveyed without creating another privileged conversion path.

2026-09-27 — The isolated BD-61 branch now has a pure prototype in
`packages/boards/src/legacy-board-recovery.ts`: it captures the old Mermaid
shape from a before-board, fingerprints the final native shapes from the
after-board, and restores only when the key, expected revision and every native
shape still match. Focused tests cover exact restore, stale revision, edited
native shape, wrong key and retry. This is not yet a daemon capability: the
receipt is not persisted or consumed by `board.patch`. To wire the proposed
direction, add a bounded daemon-private recovery map beside boards on both
conversation and context owners; preserve it through context reloads; decode it
from old and new state documents; accept a forward recovery key and a
`restoreLegacy { key }` op in the existing catalogue; capture and restore inside
the serialized writer; hide recovery bytes from snapshots, board reads and
exports; then prove the writer path under concurrent edits and restart/retry.
This remains the proposed architecture direction, pending the ordinary design
review for its metadata bounds and retention policy.
