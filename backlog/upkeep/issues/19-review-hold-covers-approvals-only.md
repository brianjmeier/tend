# UPK-19 — The Review hold covers approvals only, and the Review press says so up front

ID: UPK-19
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

A request-changes review on #3847 posted to GitHub at once, though the press
said not to post, while approvals for the same author were held for Brian's
Post. The press answered nothing about what would post. Brian ruled
2026-10-22: for authors in `holdApprovalsFrom` only an APPROVE waits for his
Post; request-changes reviews post directly for every author, and the press
answer says this up front.

Cause: `heldForAuthor` in `stations/prs/lanes.ts` held every landing verdict
for those authors, and `actions.prs.review` returned no word on posting.

## What

- `heldForAuthor` holds only an APPROVE for `holdApprovalsFrom` authors; a
  REQUEST_CHANGES follows the reviewer's own land like any author's.
- `actions.prs.review` answers `posting`: for a held author "An approval on #N
  waits for your Post; a request-changes review posts to GitHub directly.",
  otherwise "A request-changes review posts to GitHub directly; the reviewer
  holds only what it judges you should read first." The action description and
  the PRs Lead skill line say the same; the `prs-settings` comment matches.
- Tests: `ticks.test.ts` (a held author's REQUEST_CHANGES posts without a Post,
  the APPROVE waits) and `presses.test.ts` (the press answers `posting`).

## Comments

- Landed in the commit "fix(stations): the Review hold covers approvals only,
  and the Review press says so up front". Size: reload.
