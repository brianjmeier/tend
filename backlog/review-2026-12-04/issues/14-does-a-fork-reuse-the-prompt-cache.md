ID: REV-14
Status: needs-info
Type: question
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# Does a forked Tendy reuse its starter's prompt cache

**Why**: #557 measured 0% cache reuse when the skills folder path changed; main forks into the new Tendy's own folder. Not measured.

**What**: Measure a fork's first turn on Claude Code with the machine's own subscription.

**How it is proved**: The cache numbers of a fork's first turn, kept with the ticket.

**Ref**: [PR #557 assessment](../evidence/pr-modernize.md).

## Comments
