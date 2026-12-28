ID: PULL-13
Status: done
Landed: cda37458a7
Type: bug
Created: 2026-12-26
Project: pull-requests
Reports: fa24dc25718fced663b624bee8796d79cf6aa0ef152530d089a83e90b4dd7381

# A hold an earlier version kept stands until whoever was to clear it does

**Why**: Before agreements, a pull request was held for the person, for a
Tendy that was to do something first, or for a proof. An agreement says how a
change is proven. It never read those holds, so it cannot answer for them.

**What**:

- No agreement ends an older hold. Its record keeps who was to clear it.
- One for the person asks for their yes, and so does one whose Tendy has
  ended, so nothing waits on nobody.
- One for a Tendy at work stays a wait. That Tendy lifts it with
  `pr.unblock`, or the person does.
- A proof stays owed until the terms name it and the change shows it at its
  head. The one Tendy that asked for it may lift it, or the person.
- Closing a pull request ends none of them, so a reopened one is held as
  before.
- A held change is looked after by its Tendy, then by whoever set a hold or
  was to clear it, then by the head of its garden: the first whose role can.
  Once all of them ended, whoever reads the repository's open pull requests
  does, so a bot's auto-merge is still turned off.
- A closed one is read whole once an hour, and at once when it is open again.
- `pr.agree` names each older hold that still stands and what ends it, and
  `pr.view` lists it as `pr.unblock` takes it.
- The holds are stored as they were, so an earlier version still reads them,
  and a change that agreed its terms since the update is held again.

**How to verify**:

- A change with agreed terms, a proof in, and an older hold for another Tendy
  is refused a merge. Its own Tendy cannot lift the hold; the other one can.
- With that Tendy ended, the person is asked, and their yes lands it.
