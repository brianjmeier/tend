ID: AFTER-126
Status: done
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Fixers and Reviewers hold the pull-request tools nobody holds

**Why**: 30 Nov, told that the pull-request toolkit declares `pr.merge`, `pr.close`, `pr.review` and `pr.requestReview` and no role holds them: "fixers and reviewers should have those pr tools". Without them a Fixer cannot ask for a review, merge or close, and a Reviewer cannot write a review on GitHub; his pull-request run starts on these roles.

**What**: The Fixer holds request review, merge and close; the Reviewer holds the review on GitHub. Inside a review loop a Reviewer still says its review with `review.post`. Each tool's own words say when it is used and what stands in its way; the roles' texts follow and say nothing twice. First it is written down, per tool, what code stands between an agent's call and the act (merge rules, gates, Automations, the person's approval); a merge or a close that a model's word alone could carry out stops the work and comes back to him.

**How it is proved**: Tests on the toolkit's pretend GitHub: each role holds its tools; a rule's refusal reaches the caller in words; what happens with Automations off; a loop's Reviewer still ends with `review.post`. Not proved by tests: a real pull request.

**Ref**: FD-R276. `toolkits/pr/`, `roles/fixer/index.ts`, `roles/reviewer/index.ts`. His setup's `tend-prs` skill names these tools.

## Comments

- 30 Nov: the read found nothing in code deciding a close. Ruled "2" (FD-R277): the one who holds a pull request may close or merge it, a Reviewer may review on GitHub the one it was handed, pinned to the commit it read; code checks who and on what.

- 30 Nov: built in eleven commits; the isolated review found three things to close before it lands (FD-R279); the fix round is running. Until the Reviewers garden (AFTER-106) builds the rules that hold an approval, only his press or his words approve on GitHub.
- 30 Nov, later: corrected by him (FD-R280). The agent decides by itself whether to approve; no gate on an approval is built. A Fixer taking a pull request nobody holds and closing it is "an ok risk to keep". The line above about only his press approving is withdrawn.
- 30 Nov: on main at `44bf63c674` after the fix round (a recorded holding alone decides a merge or a close; one refusal's words; the missing tests) and a green whole suite. The pull-request skill in his setup follows (`586db17ab8` there). Not yet in an installed build.
