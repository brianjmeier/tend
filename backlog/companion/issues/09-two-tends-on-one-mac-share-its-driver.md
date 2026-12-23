ID: COMP-9
Status: backlog
Type: bug
Created: 2026-12-23
Project: companion

# Two Tends that use one Mac do not block each other

**Why**: Each Tend starts a driver of its own (`toolkits/computer/driver.ts`).
With a second driver running on the same Mac, a look hung for 50 seconds, until
Tend gave up and closed its driver. The answer then says only that the driver
stopped, so neither the Tendy nor the person learns that another Tend is in the
way.

**What**:

- Find out what the two drivers wait for.
- When another driver has the Mac, say so in Tend's words, within a few seconds
  and not after 50.
- Then decide whether the two should take turns.

**When to take it up**: when two Tends with computer use run on one Mac, such as
an installed one and one in development.

**How to verify**: start computer use in two Tends on one Mac and look at a
window from both. Both looks answer within a few seconds, with the window or
with the reason.
