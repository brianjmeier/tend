ID: PHONE-4
Status: backlog
Landed:
Type: feature
Created: 2026-12-26
Project: phone

# A group of rows says that it is finished

**Why**: On a phone, columns stand one under another, so a long one that is
finished pushes the rest down. It should fold to its name and count. No
source says which of its groups is finished. A row's tone cannot stand in
for it: a leased database that is ready and a pull request in a merge queue
are both "ok", and folding them hides their address and their presses.

**What**:

- The toolkit that lists the rows says which of its groups is finished.
- A phone folds such a group until it is pressed, and a computer draws it as
  it does today.
- An older app keeps its list. It refuses a whole listing that holds a word
  it does not know, so the new word may not reach it.

**How to verify**:

- A finished group of tickets is folded on a phone, with its count, and a
  press opens it.
- A group of ready databases is not folded.
- An app from before this change still draws the same listing.
