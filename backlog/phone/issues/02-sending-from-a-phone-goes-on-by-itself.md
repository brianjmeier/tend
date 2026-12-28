ID: PHONE-2
Status: done
Landed: c7010168af
Type: feature
Created: 2026-12-25
Project: phone
Reports: 500c392beee900895a01805875fbcba61d5c3aa5a75d4d7b82183f684e099260

# Sending from a phone goes on by itself

**Why**: A message with a file kept the composer until its upload was done,
and the upload ended when the connection dropped or the app went to the
background.

**What**:

- On Send the message moves into the conversation, with the progress of each
  file, and the composer is empty.
- An upload picks up at the last piece that arrived, after a drop, a restart
  of Tend or a closed app.
- Later: it goes on in the background, with the system's own notice, on
  Android and then on iOS.

**How to verify**:

- Cut the connection at each step of a share: it arrives once, and no piece
  that had arrived is sent again.
