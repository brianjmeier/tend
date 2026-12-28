ID: TURN-4
Status: done
Landed: e791a29c6e
Type: refactor
Created: 2026-12-24
Project: turns
Reports: f9b1eee8c8d92db9e2ce493a05771ab69ee6748336f97c252ea7336fa9eaa39d, 80f0771c52052d4b3b7fc484de36ca524e911f1f348d0fa001c551213c76bb75, 4e89a0e126ef21754866625b2508cec9852f7694354f7dc006a6042be366c2f6

# One record says why a Tendy rests

**Why**: Whether a Tendy may rest was judged in several places, each with
its own list of reasons. A Gardener whose Builders were at work read idle
and was reminded, and an approved Reviewer waiting for the next head read
idle too. Tend often knew the reason and did not show it.

**What**:

- One record holds what a Tendy rests on. The reminder and the state on the
  board both read it, so they cannot disagree.
- A toolkit says what a Tendy waits on through a promise, in words the board
  shows.

**How to verify**:

- A Gardener with a change on its way to land is not reminded, and its row
  names the change.
- An approved Reviewer reads as waiting for the next head, not as idle.
