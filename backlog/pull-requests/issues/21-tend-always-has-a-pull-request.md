ID: PULL-21
Status: backlog
Landed:
Type: feature
Created: 2026-12-28
Project: pull-requests

# Tend always has a pull request: it works, waits or asks

**Why**: A pull request could end up in a state that only a button ended.
Nothing asked for that button, and a phone did not have it, so finished work
stood still until the person found it.

**What**:

- Tend works on a pull request, waits for something that ends by itself, or
  asks the person one question. After the answer Tend does the rest, on
  GitHub too.
- A draft somebody made by hand stays a draft. When all else is in, Tend asks
  whether it may land, and names that as a reason.
- "Not yet" ends after a day, or sooner when the pull request changes.
- A yes is for the content the person saw. A rebase that leaves it alone asks
  nothing.
- One hold takes the place of another in one step.

**How to verify**:

- Make a pull request a draft on GitHub, then prove and review it. One card
  comes on a paired phone, GitHub gets no write before the answer, and it
  lands after a yes.
- Answer "Not yet" and wait a day: the same question comes once.
- Start a store with every kind of hold in it after the update: nothing
  leaves draft or lands, and at most one card comes for each repository.
