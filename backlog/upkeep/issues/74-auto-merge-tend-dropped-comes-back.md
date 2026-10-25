# UPK-74 — Auto merge Tend dropped by drafting or retargeting a PR comes back once the PR is ready

ID: UPK-74
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Report R-131 (Workers lead, filing 78). Brian armed auto merge (rebase) on all his open PRs on 10-16 and 10-19. Tend then drafted, undrafted and retargeted them under his GitHub account. GitHub turns auto merge off on a convert to draft (`converted_to_draft`: #3709, #3785, #3959, #3986, #4033, #3902, #3580) and on a base change (`merge_commit_blocked`: #3905, #3964). Nothing turned it back on once they were ready. On 10-25 only 7 of 51 open PRs were armed, and six ready PRs were silently unarmed.

Cause of the missing re-arm: the requeue lane's rules (mine, not a draft, not on its way, CI green) would have passed for #3709, #3959, #3986, #4033 and #3580. But its obligations (`policy.ts` `REQUEUE_OWED`) owed work only after a merge-queue ejection verdict (a flake filed, or a real failure rebased). A ready, green, unarmed PR that was never ejected owed nothing, so the lane never ran for it. Nothing recorded that auto merge had been on (`facts.ts` read `isAutoMergeOn` only live, and not its method).

## What

- `facts.ts` reads `autoMergeRequest.mergeMethod` as `autoMergeMethod`.
- `auto-merge-drops.ts`: the record `{method, by: draft | base, at, refusal}` per PR, kept in `prs.json.dropped-auto-merge.json` and carried on `PullRequest.droppedAutoMerge`.
- The record is written first, while auto merge is still on, at every place Tend makes the change: the store wraps `io.github.setDraft`, so every draft press, the move to Workers, the self-review and promote restores record it. `actions.prs.edit` (`writes.ts`) records before a draft or a base change, using its own live read of the PR, through the station's store.
- `requeueLane` owes `auto-merge:<at>:<head>` while a record stands. It now also waits on `isOnMain`, and arms with the recorded method (`gh pr merge --auto --rebase`), then lets the record go. A refusal is kept on the record, not thrown. A new head tries again.
- The row's land gate reads `auto merge was on before Tend drafted it; it is off now` (or `retargeted`), plus `· GitHub refused to turn it back on: <why>` after a refusal, while the record stands and auto merge is off. Nothing posts on GitHub.
- Auto merge seen on again (by hand or a press) lets the record go, so a later deliberate switch-off is left alone. A PR that never had auto merge is not armed by this path.

## Comments

- Tests: `auto-merge-drops.test.ts`: a PR drafted by the move to Workers then ready and green is armed again with `rebase`; a base change keeps it off and says so while stacked, then re-arms it on main; a PR that never had it is not armed; a refusal reads on the row with no comment posted; one re-armed by hand is let go; and the regression test for the cause: the requeue lane owes nothing for a ready, green, unarmed PR without a record, and owes and arms one with a record. Four of those fail before the fix. `writes.test.ts` covers the edit verb recording before a draft or retarget, and not for edits that keep auto merge. `io.test.ts` covers the `--rebase` flag.
- The spec's base change "by the stack press": the station has no press that changes a base. The stack retarget it saw goes through `actions.prs.edit` with `base`, which is the path covered.
- Landed in the commit that adds this ticket.
