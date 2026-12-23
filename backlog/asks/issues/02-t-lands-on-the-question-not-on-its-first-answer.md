ID: ASK-2
Status: done
Landed: 49b23318f
Type: bug
Created: 2026-12-23
Project: asks

# T lands on the question, not on its first answer

**Why**: T jumps to what waits for the person. On a question it lands on the first
option, so Enter picks that option and the next Enter sends it. Pressing T and
Enter in turn to get through a board answers a question nobody read.

**What**: T lands on the question. Enter there moves into its options and picks
nothing. A letter still picks, and picking and sending stay as they are.

**How to verify**: on boards with every kind of question, press T and Enter in turn twenty
times: nothing is picked or sent. A letter, then Enter, still answers.
