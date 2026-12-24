ID: PULL-7
Status: in-review
Landed:
Type: bug
Created: 2026-12-24
Project: pull-requests
Reports: e5717211e8f13398920b59a4b4a7b3d52a14c8d5ad307fbb25ab71cde9afbc14

# An approval that a push dismissed still answers the change request before it

**Why**: A reviewer asked for changes and later approved. A push then
dismissed that approval, as the repository's rules say, and Tend held the
pull request again for the change request the reviewer had already settled.

**What**:

- An approval dismissed by new commits still answers the same reviewer's
  earlier change request. The approval the new head needs is its own gate.
- An approval that someone dismissed on purpose answers nothing.

**How to verify**:

- Changes asked, then approved, then a push: no change request stands, and
  the missing approval is what the gates name.
