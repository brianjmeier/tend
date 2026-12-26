ID: BOARD-9
Status: backlog
Landed:
Type: task
Created: 2026-12-26
Project: boards

# A design's size limit comes from what each screen can show

**Why**: A design on a board may be up to 8 MiB. That number was chosen in a
review and never measured. A limit is still needed, so that a runaway Tendy
cannot fill a board with a huge file, but a computer can probably show more
than a phone.

**What**:

- Showing a design is measured at 8, 32 and 64 MiB, on a phone and then on a
  computer: how long it takes, and whether the page survives.
- Each place that shows a design gets its own limit from those numbers.
- A design over the phone's limit shows there as its name and size, with a
  line that it opens on the computer.
- There is no setting. What a Tendy reads names each limit and what it
  protects.

**How to verify**:

- The numbers are in the pull request.
- A design between the two limits shows whole on the computer, and as its
  name, size and line on the phone.
