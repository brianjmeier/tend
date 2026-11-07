# UPK-375 — Fixers' overview and inspectPr show each PR's merge rules, met or unmet, who set them, and whether they hold draft

ID: UPK-375
Status: done
Type: bug
Created: 2026-11-07
Project: upkeep

## Why

Report R-511: the Fixers lead tried to list every PR carrying an `after: #N` merge rule, to check them against Brian's standing rule "nothing waits on a PR merging". No read showed rules: overview and inspectPr rows had no rules field, and `mergeRules` only sets them, replacing the whole list, so calling it to read would wipe them. The lead learned that #4106 carries `after: #4102` only from a refused set-draft. That rule also keeps the PR in draft, so #4106 went back to draft after a human undrafted it, and no agent could see that coming.

## What

- Overview and inspectPr rows carry `mergeRules`: for each rule, `rule` (the words the set-draft and merge refusal uses, e.g. "merges after #4102"), `met`, `setBy` (the session's callsign, Brian, or Tend's Fixers station), and `holdsDraft` (every unmet rule keeps the PR in draft). A PR with no rules gives an empty list.
- The rule lines come from `ruleLinesOf` (`lib/merge-rules.ts`), which uses the same words and the same unmet set as `rulesRefusalOf`, so the row and the refusal can't disagree.
- The `mergeRules` action and its `rules` input say they replace the whole list and to read it first through inspectPr's `mergeRules`; the overview and inspectPr descriptions and the lead brief name the field.

## Comments

- Landed in the commit that carries `R-511 · UPK-375`. Size: reload.
