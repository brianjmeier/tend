# UPK-77 — The PRs lead reports a refused press as refused, and the ADR refusal names the adr label

ID: UPK-77
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Report R-137 (Upkeep keeper, report 54). At Fri 18:05Z Brian told the PRs lead "go on all 14". `actions.prs.fix` was refused for #4071, #3119, #3438 and #4062 with "#4071 is an ADR: words to its worker and its Push are Brian's own, from its desk.", yet at 18:11 the lead told Brian "Fixers are working on … #4071". #4071 sat untouched all weekend.

Cause: the lead brief (`lead.ts`) never said a press answer is the only proof of work, and the refusal did not name why the PR is an ADR PR. `facts.ts` also counted a PR as ADR when its first label page ran over (`labels.pageInfo.hasNextPage`), not only when it carried the `adr` label. Brian decided the station keeps judging ADR by the label alone; the monorepo labeler adding `adr` to glossary-only PRs (#4062) is being fixed at the source.

## What

- Lead brief: "A press is done only when its answer says so. Tell Brian a refused press was refused, with its reason and what he must do instead: on an ADR PR, push from that PR's desk. Never report work as started from the press alone."
- The ADR refusal reads "#4062 has the adr label, so its worker's words and its Push are Brian's own, from its desk."
- `factsOf` decides ADR from the `adr` label only. The store already reads every label page; a label window still incomplete when it reaches `factsOf` fails closed ("incomplete label window"), as the other windows do, instead of guessing ADR.
- Tests: `lead.test.ts` (brief wording, refusal names the label), `facts.test.ts` (27 labels without `adr` is not ADR, `adr` past the first page is ADR, incomplete window throws), `pagination.test.ts` (an `adr` label on a later page reaches the ADR fix brief).

## Comments

- Landed in the commit `fix(prs): report refused presses as refused and name the adr label`. Size: reload.
