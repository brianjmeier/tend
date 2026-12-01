ID: AFTER-50
Status: done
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
2026-11-29: built on brian/night-settle: Change account… onto another program now leaves the card serving the program's default alone (an account change within one program keeps what it serves). The un-press that did not take did not reproduce: in a test, with every write fed back as the run's daemon does, un-pressing a model the card's program does not list writes it off; that test is kept, and nothing was changed for it.
2026-11-29: review fixes: two causes of "… and 1 more" found on the base and fixed: Choose a model… appended a model the card already served, and two models sharing a name drew identical toggles; same-named models now show their route, as the model picker does.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
