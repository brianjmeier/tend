ID: AFTER-50
Status: ready-for-agent
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# An Accounts card moved to another program drops the models it served

**Why**: An Accounts card changed from pi to claude-code still read "Serves the program's default and GPT-6 Luna": a model of the old program on a card of the new one. Un-pressing GPT-6 Luna under "Models served" did not take; the card read "… and 1 more" afterwards.

**What**: Changing a card's program leaves it serving the new program's default alone. A model that is not the card's program's can always be removed from the card.

**How it is proved**: A test changes a card's program and reads what it serves; a test removes a served model that the program's list no longer holds.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/night-forkreal-REPORT.md`, surprise 4.

## Comments
2026-11-29: filed from the first real fork on Pi and on Claude Code (the check of AFTER-03).
