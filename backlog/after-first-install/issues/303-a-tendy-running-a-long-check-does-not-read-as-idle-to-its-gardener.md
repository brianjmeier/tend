ID: AFTER-303
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy running a long check does not read as idle to its Gardener

**Why**: A Gardener read a worker under it as idle, twice in forty-five minutes, while that worker was running type checks and tests over eight commits. Each time it mailed the worker to get on with it, told the person the worker "was sitting idle", and had to take that back when the worker answered "Not idle". Two wasted turns on each side and a wrong line to the person.

**What**: What a Gardener reads about a Tendy under it tells a Tendy that is waiting on its own running command or on a background run from one that has nothing to do.

**How**: Find first what the worker was doing when it read as idle: a turn ended with a run still in the background, or a wait between turns. The state a peer reads gains that case; no new mechanism if the daemon already knows the run.

**How it is proved**: A Tendy ends its turn with a check still running; its Gardener reads it as working on that check, with since when; when the check ends and nothing follows, it reads as idle.

- 4 Dec, 11:59 (FD-R569): filed from the reading of three Gardeners' conversations on the devbox (AFTER-300). Not begun.
