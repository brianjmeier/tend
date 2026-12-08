ID: PULL-15
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-12-01
Project: pull-requests
Spec: [Pull requests](../spec.md)

# A person's press starts a toolkit's Tendy at once

**Why**: 1 Dec (FD-R304): in the Reviewers garden, "Start its review" cannot start a Reviewer. Only a Tendy may start a toolkit's Tendy, never the person's press. So the press marks the pull request and the next look starts it, up to five minutes later, behind a confirm that exists only so the card does not print the tool's raw name.

**What**: A press a toolkit drew, made by the person, may start that toolkit's Tendy at once, the same start a listener makes. The row then moves to "Being read" as the press returns.

**How**: General, in who a toolkit's start admits. His to rule first: it widens who may start a Tendy.

## Comments

- 2026-12-07: reworded after [Remove handing](../../own-toolkits/remove-handing.md): there are no parts. A toolkit starts its Tendy with `tend.start` and records the job in its store. `pr.startReviewer` refuses a caller that is not a Tendy ("a Reviewer is started by a Tendy's call to pr.startReviewer"), so the Reviewers press still marks the pull request and the next look starts the Reviewer.
