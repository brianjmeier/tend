# UPK-340 — Merge rules stay inside Tend: no status or banner on GitHub, and a PR with an unmet rule stays a draft until every rule holds

ID: UPK-340
Status: done
Type: bug
Created: 2026-11-03
Project: upkeep

## Why

R-464 (report 187). Each pass over a held PR posted the `tend/merge-rules` status under Brian's account and rewrote a banner in the PR body, where teammates can read them. On #3974, #4060 and #4288 the status description names a security blocker ticket; nine open monorepo PRs carry them. Brian, in polar-koala's chat on 3 Nov: "A PR with any unmet rule stays on draft until every rule holds, approved or not, and the station marks it ready then. Keep turning auto-merge off while a rule is unmet. Remove the tend/merge-rules status and the body banner."

Only an approved PR went back to draft. The pending status also did hidden work: read back, it kept a held PR's `isCiGreen` false, which stopped self-review, reviewer requests by rule, mark-ready, requeue and the Ready to merge row.

## What

Polar-koala's patch, reviewed, plus one fix.

- No status, no banner: `setStatus`, `withBanner`, `bannerOf`, `statusOf` and `MERGE_RULES_CHECK` are gone. Rules show on the desk (`data-merge-rules`) and row, with the notice.
- `lifecycleOf` drafts any PR with an unmet rule, approved or not, and marks it ready when every rule holds. Auto-merge goes off while a rule is unmet. Merge, auto-merge and ready are refused naming the rules, for Brian's press too.
- An unmet rule holds directly: `isHeldByRules` / `isNotHeldByRules` stop self-review and reviewer requests by rule, and a synthetic `merge rules` gate stops mark-ready and requeue through `isUngated`. The row reads "held — <rules>" with no Merge press.
- `hasRules` includes `book.unmet`, so clearing rules on a PR not held on draft leaves no stuck rule. `RuleBook.status` stays as `null` so a rolled-back station can read the lease book, and `ruleBookOf` loads old books with their holds. Other stations read `RuleBook` only through `lib/pr-leases.ts`, which loads through `ruleBookOf`; they read no status, and their tests pass.
- Added to the patch: Brian's hold wins. See Comments.

Tests: `stations/prs/merge-rules.test.ts`, `stations/prs/io.test.ts` (the real GitHub connection, recorded, sends no status and no body), `lib/merge-rules.test.ts`, `stations/prs/view.test.ts`, `stations/prs/tend.view.test.tsx` (the desk's rules list renders).

Size: reload.

## Comments

Landed with the commit carrying `R-464 · UPK-340`.

Checked against what landed since the patch's base:

- R-445 and Brian's hold (UPK-322): **the patch broke this; fixed here.** It sets `drafted` on every PR under an unmet rule, where before only a draft the station made carried it. So Brian's own Draft press under an unmet rule was undone once the rule held: the station marked it ready, and put auto-merge back if `requeue` was set. `lifecycleOf` now writes neither `ready` nor `auto-merge on` while the book's chain mark is `held`; the PR waits for his press. A test failed before the change and passes after.
- Chains: a chain PR with an unmet rule is not armed, because `isChainArmable` needs `unmet` empty and not a draft. It goes to draft once and stays there over passes, approved or not, then goes ready and arms when its `after:` PR merges. The patch ends a real flap: #4180's feed shows draft/ready four times on 2 Nov, from the old "not approved, so ready" branch.
- R-458 (bot rounds): no conflict; the fix lane never read the status.
- R-463 and R-447: no interaction; their tests pass.
- The other draft writers (`readied`, `undraftRebased`, `markedReady`) go through `isUngated` or the guarded `ready`, so they cannot undo a held draft.

Reporter's expectation, confirmed from the lease feed and GitHub at about 15:28Z on 3 Nov: the first pass drafts #3956 (after #3905, open; testRecord), #4106 (after #4102, open) and #4108 (after #4106, open), and nothing else. #3974, #4060, #4288, #4109 and #4180 are already drafts and stay so. #4102's rule is met, since #4101 merged. #3957 has no rules and does not move. The rules were read from the feed's last "merge rules set" entries, because `actions.prs.leases` does not show the book.

For the keeper, none of it blocking:

- Until polar-koala's cleanup, a PR whose head still carries the old pending status keeps reading CI as not green on our side and in GitHub's rollup; nothing posts the success any more. That errs toward held, but a PR whose rules clear before its cleanup stays not green. The cleanup should neutralise the status on all nine.
- Without the pending status, the review-bot nudge (`isCiDoneForReviewBot`) now runs on a held PR, as on any draft. It says nothing about the rules, and bot rounds stop at the R-458 limit. It was not on Brian's list of holds, so it stays as is.
- `chain: "held"` covers both Brian's Draft press and his auto-merge-off press. So if he turned auto-merge off and a rule later drafted the PR, it waits for his Ready press when the rules clear. That errs toward staying a draft, and it shows on the page.
- An `approvals: n` rule now holds a PR on draft with no reviewer asked by rule, so someone has to ask by hand. This follows Brian's word as written.
- The Rust rewrite (`dioxus/tools/pr`) still has its own merge rules with the banner and status. It is outside this reload.
