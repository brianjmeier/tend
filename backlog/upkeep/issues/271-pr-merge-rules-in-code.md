# UPK-271 — PR merge rules in code: merge order, a preconditions banner and draft/undraft, and no merge or auto-merge while a rule is unmet

ID: UPK-271
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-382 (report 157). Some PRs must merge in a fixed order and only after conditions approval does not capture: the Guest SAML order #4107 → #4101 → #4102 → #4106, #4101's re-approval and test record after its rebase, the Document Identity packs' preview rounds after every head move. GitHub shows ready to merge once approved and green, so a Merge press or an agent's auto-merge could merge #4101 before #4107. The PRs station knew no merge precondition beyond approvals and checks (`writes.ts` merge, the `auto-merge` verb and its lease guard decided by lease and gates only), so the PRs lead carried the rules by hand in monitors and mail, and forgot them across sessions.

## What

- `actions.prs.mergeRules { pr, rules }` sets a PR's rules on its lease (`lib/merge-rules.ts`): `after: #<pr>`, `preview`, `testRecord`, `approvals: <n>` and `note: <text>`. `preview`, `testRecord` and `approvals` count only at the current head. `actions.prs.ruleMet { pr, rule, link }` records a preview round or test record at the head with the comment that shows it. Only Brian or whoever set a rule removes it; only Brian clears a note.
- Every pass (`merge-rules.ts`, after the lease reconcile) judges the rules. It rewrites one banner block at the top of the PR body, listing each rule as met or unmet with what met it, and never touches the rest. It posts the `tend/merge-rules` commit status (pending while a rule is unmet, success when all hold). While a rule is unmet it turns auto-merge off (saying so in the banner and the feed) and puts an approved PR back to draft. A draft it put back is undrafted to collect reviews again once its approval is gone. Once every rule holds it marks the PR ready and turns auto-merge back on if it was on.
- `actions.prs.merge`, `auto-merge` (Brian's press included) and, while the rules hold the draft, `set-draft` ready are refused with the unmet rules named. A head the rules were not yet judged at counts its at-head rules unmet. A draft the rules hold is a gate to the ladder and the requeue lane.
- Approvals carry the head they were given at. The PRs lead's guidance names the two verbs.
- Making `tend/merge-rules` a required check is Brian's call: only PRs that have or had rules post it.

Tests: `lib/merge-rules.test.ts`, `stations/prs/merge-rules.test.ts`.

## Comments

- Landed in the commit carrying `R-382 · UPK-271`.
- Follow-up: an auto-merge or ready press on a ruled PR reads the live head from GitHub, so a head no pass has judged yet still counts its at-head rules unmet.
