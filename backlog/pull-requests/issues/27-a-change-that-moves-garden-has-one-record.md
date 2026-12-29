ID: PULL-27
Status: backlog
Landed:
Type: refactor
Created: 2026-12-28
Project: pull-requests

# A pull request that moves to another garden has one record

**Why**: When a Tendy moves to another garden and its pull request is taken there, two gardens act for it. Pull request 657 picks one of the two records at each look. Two records of one thing remain, and the pull request toolkit keeps a third note of the garden.

**What**:

- Build and land keeps one record for each pull request. A move changes which garden it names.
- The pull request toolkit reads the garden from there and keeps no note of its own.
- What an earlier version kept is joined once: an approval that fits the commit and the terms counts, and nothing lands by that alone.
- Take the tests of 657 as the start. Its rule for picking a record then goes.

**How to verify**:

- Move a Tendy in the middle of a review: its approval counts in the new garden, and the old one asks and draws nothing.
- End the moved Tendy after the approval: the change still goes on.
- Start from a store with two records of one pull request: one is left, and nothing lands without what it needs.
