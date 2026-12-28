ID: PULL-19
Status: done
Landed: 961e80084c
Type: bug
Created: 2026-12-27
Project: pull-requests
Reports: c6720c501aa69103346c86073e5d192c44b36e76eb4ad9d50440b77b0f11d831

# A red check GitHub does not require is asked about, not waited for

**Why**: Tend read CI as the worst of all checks, required or not. A change
with its proof shown, its review accepted and every required check green
stayed a draft because of a check that could only pass once the change was
merged. Its Tendy was told to fix it, and the person had nothing to press:
Take over was offered only while no Reviewer was assigned.

**What**:

- Tend reads with each check whether GitHub requires it, in the query it
  already sends, which costs no more. The listing every look shares also
  counts how many checks stand in each state, at no cost, so a check that
  changes while another keeps them all red is seen at the next look.
- Once our Reviewer accepted the head and only checks GitHub does not
  require are red, one card names them: go on without them, or keep
  waiting. The graph says the change waits for the person, and for what.
- A yes covers the named checks at that commit. A new commit, or another
  check that turns red, asks again. Keep waiting is told to whoever works
  on the change and holds until that check passes or a new commit comes.
- With another reason to ask, both are on the same card. A card is about
  the checks it names: when another one is red instead, another card asks.
- A red check that GitHub requires, or that the agreement names as its
  proof, holds as before. A check that still runs is waited for. Where
  GitHub does not say, or requires none of the checks, every one counts.
- Until the Reviewer accepted, the red check is still its Tendy's to look
  at, as Tend cannot tell whether the change broke it.
- The person can take over any draft in Tend, with or without a Reviewer,
  and then mark it ready and merge it past such a check.

**How to verify**:

- Required checks green, one other red, review accepted: one card, a draft,
  nothing sent. Go on without it: the change is marked ready.
- Push, or turn another check red: asked again. Keep waiting, then let the
  check pass: the change goes on.
- Make a required check red too, let one still run, or name the red one as
  proof: no card.
- Take over a change with a Reviewer assigned: Ready for review and Squash
  and merge are offered.
