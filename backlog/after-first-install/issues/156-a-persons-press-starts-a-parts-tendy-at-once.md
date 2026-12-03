ID: AFTER-156
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A person's press starts a part's Tendy at once

**Why**: 1 Dec (FD-R304): in the Reviewers garden, "Start its review" cannot start a Reviewer. The SDK lets only a toolkit's own code hand a part, acting as its Tendy, never the person's press. So the press marks the pull request and the next look starts it, up to five minutes later, behind a confirm that exists only so the card does not print the tool's raw name.

**What**: A press a toolkit drew, made by the person, may start that toolkit's part at once, the same start a listener makes. The row then moves to "Being read" as the press returns.

**How**: General, in the SDK's handing rule. His to rule first: it widens who may start a Tendy.
