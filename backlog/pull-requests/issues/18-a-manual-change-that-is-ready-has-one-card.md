ID: PULL-18
Status: done
Landed: 8431a463db
Type: bug
Created: 2026-12-27
Project: pull-requests
Reports: 22ff8bde73ae100a9db67b314ad3dc444098e6ea7032ad4d1f3632d4a65f115a

# A manual change that is ready to land has one card

**Why**: A change had its approvals and green checks and waited only for the
person's yes. When it turned manual, its card closed with "nothing is asked
of you here", and no other came. Only the graph said that the person lands
it.

**What**:

- A manual change a Tendy took up, out of draft, approved and green, with nothing
  else to wait for, has one card in the garden it is in. It offers to merge
  the commit it names, to hand the change back to Tend, or not yet. With
  nothing agreed, letting Tend land it first asks its Tendy for the proof.
- It comes too when the change's Tendy has ended. With nothing agreed there
  is then nobody to ask for a proof, so it offers the merge alone.
- A new commit replaces the card. Checks that run again leave it alone.
- Not yet clears it until the next commit and is told to nobody. It is no
  answer to a yes the change needs once it is handed back.
- A manual change that is a draft, red or without its approvals raises no
  card. The list of manual changes stays the one place for those, and for
  a change whose taker is not known.
- Every card about a change closes with the reason that is true then: a
  yes, a hand-back, a merge, a takeover, or who lands it now.
- Only the person merges a manual change or hands it back, as before.

**How to verify**:

- Take over a change whose card asks for a yes, and let it become ready:
  the first card closes without saying that nothing is asked, and one card
  offers the merge.
- Press each choice. The merge is of the commit on the card.
- Push: the card names the new commit. Rerun the checks: the card stays.
- Make it a draft, take an approval away, queue it, or turn auto-merge on:
  no card.
- In a garden inside another, the card is in the inner one, once.
