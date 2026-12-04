ID: AFTER-96
Status: done
Status was: todo
Landed: 042eac1593
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Home's Tendy is named "Tendy", so the word for every agent is drawn as its name

**Why**: Home's Tendy is called "Tendy". Its first words read "You are Tendy, a Tendy", and when an agent writes "I started a builder Tendy" the chat draws the word as a chip for Home's own Tendy, beside the chip of the Tendy it meant. The person reads two names where one was said.

**What**: His to rule: Home's Tendy takes a name that is not the word (as every other Tendy has a plant name), or a name is drawn as a chip only where it is written as a name. Until then nothing changes.

**How it is proved**: In a browser: a reply that says "a builder Tendy" draws one chip, for the Tendy meant.

**Ref**: `night-aware-TRIAL-REPORT.md`, defect 3; `skills-ROUND3-audit.md`, catch 7. AFTER-91.

## Comments

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 042eac1593; Home's Tendy has a plant name since AFTER-114.
