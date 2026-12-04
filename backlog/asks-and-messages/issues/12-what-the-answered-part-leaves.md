ID: ASK-12
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: asks-and-messages
Spec: [Asks and messages](../spec.md)

# What the Answered part leaves

**Why**: From the two reviews of AFTER-135 (FD-R294), left out of its fix round on purpose.

**What**: The whole answered list (up to 100 asks) is sent again on each new answer: send only what changed. A machine on the older build refuses the new listing for the minute or two of an install. At 380 px the time of an answer wraps onto two lines. A hidden answer shown on its own starts with a small letter. The Esc hint shows on touch. An agent cannot read the answered record through a tool.

**How**: Smallest first; the resend matters only once a hundred asks are kept.

## Joined from AFTER-164: What clearing old asks leaves

**Why**: 1 Dec (FD-R326): clearing old asks (AFTER-159) is on main; its two reviews and its builder left these.

**What**:

- A clear carries no version of the ask the person saw, so a clear of a question that was revised meanwhile is not refused the way an answer to an older version is.
- An older phone or far daemon cannot read the new closed states during the minute of an install.
- A clear made by code does not tell the gate, so the check stays refused in the journal, and a queued "Allow once" after a restart gets words that are not true.
- An ask of several questions is titled by its first question; it should say how many it holds.
- The wash behind ask lines in the dark theme is too faint to tell an ask from the board.
- The test that draws every kit part takes about 1.3 s alone and grows with the kit.

**How**: The first two are one change: a required version on the wire, read forgivingly from an older sender. The kit test wants one "without" drawing per part instead of one per sample box.

## Comments

- 4 Dec: joined from AFTER-164, whose items are carried above. Brian, 4 Dec: "Merge the 16 into 9."
