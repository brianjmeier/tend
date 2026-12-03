ID: AFTER-188
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A press record crosses the link with its start

**Why**: A board press of `garden.start` runs on the machine its board is on. Since 1 Dec (AFTER-104) one naming another machine is refused, because the far daemon rebuilds the caller as asked: the press's brief check would be skipped there and the brief delivered as the person's own words with no press record. So today a Gardener on one machine cannot offer a press that starts a Tendy on another.

**What**: A press naming a linked machine starts the Tendy there with its brief checked as a press and kept as pressed, and the refusal goes.

**How**: `machines/far.ts` carries the made-by of a call across the link beside the hand, and the far daemon believes a press only from the machine whose board it came from. An older far build that lacks the field reads it as asked. Test first on the two-machine bench: the press on local naming devbox starts there, the Tendy's first row is pressed with its label, and a drawn brief naming a tool its role does not pick is refused.
