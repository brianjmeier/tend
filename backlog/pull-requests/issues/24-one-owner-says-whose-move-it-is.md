ID: PULL-24
Status: backlog
Landed:
Type: refactor
Created: 2026-12-28
Project: pull-requests

# One owner says whose move a pull request is

**Why**: The list, the graph, a card and a Tendy each work out for
themselves whose move it is, so one can say "waits on you" while another has
Tend land it.

**What**:

- One module answers: Tend works on it, it waits for something, or Tend asks.
- A wait cannot be written down without what ends it.
- Every place that shows a pull request reads it there.

**How to verify**:

- For every mix of draft, checks, reviews, waits, answers and ended Tendies
  there is exactly one state, and time or one answer leads on from it.
- The list, the card, the graph and the phone say the same.
