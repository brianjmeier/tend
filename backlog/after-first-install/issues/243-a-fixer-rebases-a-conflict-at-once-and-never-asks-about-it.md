ID: AFTER-243
Status: done
Landed: 0e9a69f2bf
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A Fixer rebases a conflict at once, and never asks about it

**Why**

The owner, 2 Dec: "conflitcs should be an automatic thing of the
fixer, not something the agent has to figure out or ask". A Fixer
whose ready pull request conflicted for the third time in a day
asked him when to rebase and whether it may do so unasked.

**What**

The letter that tells a Fixer of a conflict, or of a stacked base
that moved, says what to do: rebase now whatever review or check is
running, keep both sides' behaviour, test what the rebase touched,
push under a lease. It asks only when no resolution keeps both
sides' behaviour. Reviewers the push dismissed are asked again once
CI is green. A branch merely behind its base is still left alone.

**How**

In the owed letter and the Fixer's role text; no new mechanism
unless re-asking reviewers turns out to need one. Lane
`brian/conflict-rebase`.

**How it is proved**

A weak-model trial: told a conflict on a ready pull request with a
review running, it rebases and pushes without an ask, six runs; told
one whose only resolution changes behaviour, it asks.

- 2 Dec, 19:48 (FD-R479): his ruling; a builder started.
- 2 Dec, 20:19 (FD-R482): landed on main through 0e9a69f2bf.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 0e9a69f2bf.
