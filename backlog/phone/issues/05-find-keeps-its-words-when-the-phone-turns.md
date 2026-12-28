ID: PHONE-5
Status: backlog
Landed:
Type: bug
Created: 2026-12-27
Project: phone

# Find keeps its words when the phone turns

**Why**: With words typed in Find, turning the phone between upright and
sideways closes Find and loses them. The frame reports a change of width as
the side coming to rest (`shell.tsx` in `apps/app/src/descriptions/parts/shell`),
and `garden-app.tsx` reads that as Find being closed.

**What**:

- A change of layout keeps Find open, with its words and what it found.
- Close still empties it.

**How to verify**:

- Type a word and turn the phone, in both directions: Find shows the same
  word and the same results.
- Close Find and open it again: it is empty.
