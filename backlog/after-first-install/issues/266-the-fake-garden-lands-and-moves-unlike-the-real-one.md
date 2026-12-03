ID: AFTER-266
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# The fake garden lands and moves unlike the real one

**Why**: Left by the two independent reviews of `tend.land()` (AFTER-259), 3 Dec. A toolkit's tests run on the fake garden, and where the fake answers what the daemon would not, a bug passes every test: AFTER-262 is one that reached Brian this way the same day. The reviews found the fake's landing and worktree moves drift from the real repository.

**What**: A toolkit's test on the fake garden can meet every answer of `tend.land()` and `tend.moveWorktree()` the daemon can give, and the shared contract holds the two to it.

**How**: The fake's `land` always names `main` and has no unreachable answer (`packages/tend/src/testing/garden.ts` near `:1224`); its `moveWorktree` keeps the old head (near `:1243`); it models no detached head, no branch switched by hand and no rebase under way, so none of the landing's refusals for those can be met in a toolkit's test. The fake repository already models them (`packages/repo/src/fake.ts:264`). Also from the same reviews, in the real one: a default branch that moved past the head between the fetch and the push answers "rebase … land again" once (`packages/repo/src/real.ts:752`), which is true but could be retried inside the act. Put each as a rule in `packages/tend/src/testing/contract.ts`, which runs on both.

**How it is proved**: Contract tests, run on the fake garden and on the bench: a landing from a detached head, from another branch than the recorded one, with a rebase under way, and with the remote out of reach, each answering the same on both.

- 3 Dec, 10:43: filed from `tend-LAND-REVIEW-2.md` in the lead's side folder; the landing itself may land without it.
- 3 Dec, 11:03: one more of the same kind, from the independent review of AFTER-262 (`reviewer-repo-REVIEW.md`): the fake reads whether a repository is chosen at Home only (`packages/tend/src/testing/garden.ts` near `:903`), the daemon per garden (`apps/daemon/src/runtime/index.ts:687`); it changes the words a reading role gets for an edit.
