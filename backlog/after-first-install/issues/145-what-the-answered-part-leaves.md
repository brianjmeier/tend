ID: AFTER-145
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# What the Answered part leaves

**Why**: From the two reviews of AFTER-135 (FD-R294), left out of its fix round on purpose.

**What**: The whole answered list (up to 100 asks) is sent again on each new answer: send only what changed. A machine on the older build refuses the new listing for the minute or two of an install. At 380 px the time of an answer wraps onto two lines. A hidden answer shown on its own starts with a small letter. The Esc hint shows on touch. An agent cannot read the answered record through a tool.

**How**: Smallest first; the resend matters only once a hundred asks are kept.
