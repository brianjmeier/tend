# UPK-204 — PRs station rebases a conflicting draft on its own, rebase only

ID: UPK-204
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-304 (report 173). A draft PR that conflicts with main was never rebased by the PRs station: `isFixable` (`prs/rules.ts`) is false for a draft with no `promoteFrom` that isn't asked to fix, and the fix lane requires it. Thirteen of Brian's open monorepo drafts sat CONFLICTING, falling further behind main until he pressed Fix. Brian decided (board ask f83d6ab5, "Yes, conflicts only"): conflicting drafts get rebased automatically, and nothing else about a draft is fixed on its own.

## What

- `obligations.ts`: `isRebaseOnlyDraft` (a draft neither promoted nor asked to fix) and `isDraftConflicting` (such a draft, open, that GitHub reports CONFLICTING). A conflicting draft owes only its `conflict:<base head>` obligation; review threads, CI and comments are not captured, so they stay owed for when it is ready.
- `rules.ts`: `isFixable` passes for a conflicting draft too; every other fix-lane rule still applies (mine, lease, mute, parked, given up, Auto-fix switch, parent owing nothing, fixer cap). Other drafts still refuse with "draft".
- `briefs.ts`: `fixBrief` on such a draft is a rebase-only pass: rebase onto its base, resolve the conflicts, run what the rebase touches, push; don't address review threads or CI, and don't mark it ready. ADR drafts keep the held-push lines.
- Once rebased and no longer conflicting, nothing is owed; a fresh conflict at a new base head owes one new rebase.
- `prs/README.md` says so where it said other drafts stay outside Fixing.
- Tests: `prs/draft-rebase.test.ts`; `ticks.test.ts` (an agent's Fix on a conflicting draft now starts the rebase-only pass instead of waiting on "draft") and `policy.test.ts` (the explanation reads `gh.hasConflicts`).

## Comments

- Landed in the commit whose trailer reads `R-304 · UPK-204`.
- Open note: a draft sent to Workers is not leased by that move, so with Auto-fix on, a conflicting draft a Workers session is reworking gets the rebase too (the fixer pushes with `--force-with-lease`).
