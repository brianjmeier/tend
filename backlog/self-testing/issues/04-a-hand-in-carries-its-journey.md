ID: QA-4
Status: backlog
Landed:
Type: feature
Created: 2026-12-23
Project: self-testing

# A hand-in that changes what is seen carries a journey and its pictures

**Why**: A reviewer reads code and cannot see the result.

**What**: The hand-in runs the journeys that the change reaches, on the handed commit, and gives the Reviewer the pictures. Code picks them from the files each journey loaded.

**How to verify**: Hand in a page change: the Reviewer's work names the pictures. Hand in one that breaks first run: it is refused with the step that failed.

Design: [Tend tests and improves Tend](../../../docs/design/tend-tests-itself.md)
