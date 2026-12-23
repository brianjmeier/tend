ID: ASK-1
Status: done
Landed: fec312ee7
Type: bug
Created: 2026-12-23
Project: asks

# A stall line works from the keyboard and takes one press

**Why**: A line for a Tendy that stopped with something owed
(`apps/app/src/asks/trouble-card.tsx`) can be reached with T, but Enter on it
does nothing. When a press makes the line go, the focus falls to the page. And
each of its buttons waits only for itself, so a second press right after the
first is sent and answered with an error, though the first one worked.

**What**: Enter on the line goes to its first button and presses nothing. Once the
line is gone, the focus goes to what waits next. One press settles the line.

**How to verify**: with two stalls and a question waiting, use only the keyboard: T, Enter,
Enter reminds the first Tendy, and the focus is on the next line. Press both
buttons of a line quickly: one is sent, and no error shows.
