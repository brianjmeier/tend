ID: PULL-26
Status: backlog
Landed:
Type: bug
Created: 2026-12-28
Project: pull-requests

# A review that cannot be posted is said

**Why**: A finished review could not be posted on a large pull request: GitHub timed out in every round. The pull request read "Being read" for days, and nobody was told that a review was ready.

**What**:

- A review that is finished but not posted shows as that, with the reason GitHub gave.
- Tend tries again by itself, less often each time. It checks first whether an earlier try reached GitHub, so no review is posted twice.
- When tries go on failing, the Tendy that asked for the review learns it once, with the findings.
- Find out why it times out with many files. If one request does too much, make it smaller.

**How to verify**:

- GitHub refuses the post three times and then takes it: one review is on the pull request.
- GitHub took the post but its answer was lost: still one review.
- GitHub never takes it: the state is no longer "Being read", and one message goes out.
- The fix's commit ends with `Fixes-report: 97c76044a649`.
