ID: PULL-20
Status: in-review
Landed:
Type: bug
Created: 2026-12-27
Project: pull-requests
Reports: fdd127f66e426ccd788302e641a635207545d7c2ac11167cde87caa4b08c6156

# The card for the person stays while checks run again, and shows the commit it asks about

**Why**: An edit to a pull request's description started its checks again.
The card that asked for the yes closed, and the same one opened 81 seconds
later at the same commit. Only the cards about a merge and about a red check
stayed. The card for a yes also named no commit, so after a push that was
proved and reviewed before the next look it still showed the proof of the
commit before.

**What**:

- A card is known by what its question depends on: a commit, where it is
  about one, and what an answer to it covers. When one of these is another
  one, another card asks.
- While checks run again at the commit of a card, it stays and an answer to
  it counts. This holds for a yes, for a red check GitHub does not require,
  and for a merge. None of these opens while checks run.
- A check that fails and is not on the card closes it, also while others
  still run. So does anything else that comes before the person.
- A hold from an earlier version, on a change only the person lands, depends
  on no commit and no check. Its card opens at once and stays through both.
- Terms agreed and reviewed anew at the same commit bring a card that says
  them.
- After a push the card is replaced by one with the new commit's proof. A
  yes is still to what the card showed, so files a push leaves alone are not
  asked about again.
- Who may approve, when a change lands and what Tend reads on GitHub stay
  as they were.

**How to verify**:

- With a card open, run the checks again at the same commit: the same card
  stays, and a yes on it is kept.
- Let one of them fail: the card closes and says the checks come first.
- Push, prove and review before the next look: one card, with the new proof.
- Say yes on a card from before a push that changed the file it is about:
  the file is asked about again.
- Give a manual change an older hold while a check runs: its card is there.
  Let a check fail, then push: the same card.
