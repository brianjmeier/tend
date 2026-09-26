# BD-14 — Marquee and hit tests stay linear in the number of shapes

ID: BD-14
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 3 (marquee half)
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

`marqueeHits` calls `extentOf` for each shape, and each call scans all shapes and lays out arrow
labels (`pen.ts:609-615`), which is O(n²) to O(n³). A marquee on the 384-shape stress board froze a
frame for 62 s, and at 96 shapes 8 % of the marquee's time is in `board-text.ts`.

Evidence: [desktop-stress--02-stress-after-move-all.png](../evidence/2026-09-23-audit/manipulation/desktop-stress--02-stress-after-move-all.png), [unretained audit log](../evidence/2026-09-23-audit/README.md).

## Outcome

Shape extents are computed once per board revision and reused by the marquee, the lasso and hit tests.

## Acceptance criteria

- [ ] On a 500-shape board, one marquee pass calls the extent function once per shape per revision, and
  its result matches today's on the fixture. Proof: a call-count case in `pen.test.ts`; no
  wall-clock assertion.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots (desk, `--prod`): a marquee over the 384-shape stress board with no frame over 100 ms
  in the timing output.

## Scope and non-goals

No change to what a marquee selects.

## Existing tickets

None.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).
