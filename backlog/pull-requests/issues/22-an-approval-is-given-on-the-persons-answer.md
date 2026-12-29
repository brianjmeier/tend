ID: PULL-22
Status: backlog
Landed:
Type: feature
Created: 2026-12-28
Project: pull-requests

# An approval that needs the person is given on their answer

**Why**: Some approvals are the person's to decide, such as a colleague's
decision record. Tend left the whole act to them, so they had to leave Tend
to give it.

**What**:

- Tend reads the change, brings what it found, and asks whether to approve
  it. On yes it posts the approval from the person's account.
- When a Tendy is told to approve one, the same card comes.
- If the change moved on between the card and the answer, nothing is posted
  and a new card comes.

**How to verify**:

- Tell a Tendy to approve a decision record: one card, answered on a phone,
  gives one approval of that version.
- No text Tend gives a Tendy tells it to send the person to GitHub or a
  terminal.
