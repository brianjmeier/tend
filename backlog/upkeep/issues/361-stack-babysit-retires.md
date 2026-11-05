# UPK-361 — stack-babysit retires: Fixers babysits Brian's PRs in-station, and the skills name Fixers instead of the PRs station

ID: UPK-361
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-490 (report 278). ai-sharing's `brian-setup/stack-babysit/babysit.ts` imported its PR engine from `../tend/contexts/prs/`, which ai-sharing 71a947532a removed after the Fixers/Reviewers split. It could not start. Repointing it at `contexts/fixers/lib` left 11 type errors, because the split changed `factsOf`, `PullRequest`, `Session`, the report shapes, `settle` and answers. Brian chose to retire it rather than port it (2026-11-05): Fixers babysits his own PRs in-station. The rolling-slices skill still handed the draft PR to "the PRs station".

## What

- ai-sharing: `brian-setup/stack-babysit` is removed. rolling-slices' description and §3 hand the draft PR to the Fixers station, whose self-review is the deep final review. The Rules line says "never by Fixers". tend-replacement-review's example path is `contexts/fixers`.
- tend: `PULL_FIELDS` stays private in `examples/stations/brian/lib/pr-station/facts.ts`. c4500cd's export and its pinning test existed only for babysit.ts and are reverted.

## Comments

- Landed with the commit that rewrites this ticket. c4500cd first exported `PULL_FIELDS` for a babysit.ts port; that port was dropped.
