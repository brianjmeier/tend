# UPK-525 — Review hand-ins reach a registered Reviewer and approvals advance the loop

ID: UPK-525
Status: done
Landed: 8117632083
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

Some folder copies called a removed tool, used an old start shape or started a Reviewer without a review assignment. Other approvals remained changes asked. Several starts also timed out.

## How it is proved

Prove starting and handing in with current toolkit calls, a Reviewer registered on that pull, and a second-round approval switching the Builder and advancing the draft. Check both approval spellings without treating an unrecognised verdict as approval. Verify the reviewers setup call too.

## Reports

Devbox, 24 filings. Last revision and report key prefix for each group

- 41 `b47a04786080`
- 42 `d99c20c5f488`
- 57 `cc18f7f92426`
- 59 `383eef68e5de`
- 64 `7046a7cf8a15` × 8
- 76 `aabb9cb485e5`
- 77 `a71f3f9b3548`
- 80 `056305903eec`
- 86 `598a66775499`
- 87 `640cdb51155e`
- 159 `ff4cf8cf5d36` × 7

## Comments

13 December 2026. The reference toolkit already calls pr.tended, starts a registered Reviewer and supplies the current start fields. The reviewers setup uses the repository field restored by 92a7797e44. The loop now accepts approve and approved, records the current verdict before changing roles and ends a superseded start. Tests exercise a second round and competing hand-ins. A stale copy in a personal folder still needs its own update. No personal copy was edited.

Proof in `tests/own/toolkits/review-loop/index.test.ts`, `toolkits/pr/reviewing.test.ts`.

14 December 2026. Revision 159 is a seventh filing under `ff4cf8cf5d36`, made on 0.1.76, before this fix shipped in 0.1.77. Nothing new to fix.
