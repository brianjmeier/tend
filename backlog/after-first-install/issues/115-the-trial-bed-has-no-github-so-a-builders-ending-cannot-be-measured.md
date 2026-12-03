ID: AFTER-115
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# The trial bed has no GitHub, so a Builder's ending cannot be measured

**Why**: In six launches no Builder ended on a draft pull request: the invented repository's origin is a local path and no GitHub token is given, so `pr.open` was refused or never tried, and every Builder asked the person for a "GitHub owner and repo" that does not exist. Earlier trials found Home ending a Builder before its pull request existed, 3 of 3; this trial could not see that at all.

**What**: The trial bed gives a Builder a pretend GitHub (the one the toolkit's tests already use) so opening a draft pull request works end to end. Apart from the bed: a Builder whose repository has no GitHub origin is told so in whole words by the tool, and does not ask the person for an owner and a repository.

**How it is proved**: A launch on the bed ends on a draft pull request in the pretend GitHub; the measure "Home ends the Builder, and did its pull request exist then" has a value.

**Ref**: FD-R251.

## Comments
