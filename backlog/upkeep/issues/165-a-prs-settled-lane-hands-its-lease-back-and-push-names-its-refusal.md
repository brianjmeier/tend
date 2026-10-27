# UPK-165 — A PR's settled lane hands its lease back, and Push names why it refuses

ID: UPK-165
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-251. On #4054 the fixer committed c537101 on head 972d790, but the permission gate refused its push: rosy-moose, the PR's own self-review, still held #4054's lease although its binding had completed. The PRs lead's `actions.prs.push {pr:4054}` then refused with "no fix held at its head: the fixer already pushed it, or is still working", which was not true.

- `lib/pr-leases.ts` "holder stands" kept a lease with any live session, and "Worker on its branch" re-granted it to a session whose checkout sat on the branch, so a finished self-review kept the lease. R-239 released only a fixer's hold, and only once its pushed report settled.
- Push refused through `isHeldAt`, which is false once `released` is set. A first Push that told the fixer "Push it." sets `released`, and the station clears it only after it sees the fixer rest. A second Push in that window, with the fixer resting and the head unmoved, was refused. A test reproduces this (the gate refusing the station's own push of the prepared commit, then Push again). `heldFor` "question-open" was not the cause.

## What

- A lease held by a session of one of the PR's own lanes whose binding has completed goes to the station: once on each tick before lanes start, on each lease reconcile, and in Push before it pushes. A reconcile never hands it back to that session while its checkout stays on the branch, even on a draft. A lease an unrelated session holds is not moved.
- Push accepts a fix landing at the head with land false, whatever its `heldFor`, if Push already told the fixer to push but the fixer is not running.
- Each Push refusal names its own cause: "has no fix landing at head <short>", "fixer already pushed its fix at <short>", "fixer already pushed its fix: the head moved from <a> to <b>", or "fixer is still working on the push it was told to make".

Tests: `stations/prs/leases.test.ts` "a lease held by the PR's own settled session" and "Push's refusals"; `lib/pr-leases.test.ts` "a holder whose lane on the PR settled".

## Comments

- Fixed in the commit that adds this ticket.
