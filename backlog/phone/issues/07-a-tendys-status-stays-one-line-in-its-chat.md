ID: PHONE-7
Status: in-review
Landed:
Type: bug
Created: 2026-12-28
Project: phone
Reports: f8dafde5c1df5741de27c560e1f9e20177c34c35c1edf53b351a9faed933cef5

# A Tendy's status stays one line in the head of its chat

**Why**: On a phone, the head of a chat drew the Tendy's whole status in a
narrow column. A garden that waits for nine changes wrote one line for each,
so the head filled the screen and neither the messages nor the message box
could be seen.

**What**:

- The head has a bound of its own, whatever a toolkit writes into a status,
  on a phone, a tablet and in the window.
- The whole status can be read one press away.
- Build and land says how many changes it waits for and names the first.

**How to verify**:

- With a status of a hundred lines, the head is as high as with a short one,
  and the message box is in view.
- The ninth part of a status can be read on the board's head and in the
  unfolded bubble.
