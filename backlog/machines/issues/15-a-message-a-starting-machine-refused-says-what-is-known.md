ID: LINK-15
Status: backlog
Landed:
Type: bug
Created: 2026-12-26
Project: machines

# A message a starting machine refused says only what is known

**Why**: Mail sent to a linked machine that is still starting is refused, and
its sender reads that it did not run. Where the mail had no key of its own,
an older daemon there may have delivered it just before it restarted. A
Tendy that believes the refusal sends it again, and it arrives twice.

**What**:

- A refusal says that a message did not run only where that is known.
- Where it is not known, it says that the message may have arrived, and to
  look before sending it again.

**How to verify**:

- A machine delivers a message without a key, restarts before it answers,
  and refuses the message while it starts: the sender reads that it may have
  arrived.
- A message that was refused before anything could have run it still reads
  as not run.
