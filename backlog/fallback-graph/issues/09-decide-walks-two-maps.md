ID: FG-09
Status: ready-for-agent
Type: task
Created: 2026-11-27
Blocked by: FG-08
Spec: [Fallbacks are two kinds of map](../spec.md), sections 4, 5 and 6

# A Tendy walks an Accounts map and a Models map, and a security block locks its model

**Why**: A card is no longer a whole route: a Tendy keeps an account and a wanted model, and the model it runs is derived, so a step down made only for fit undoes itself and a security block never does.

**What**: `decide(standing, event, walk, ledger)` takes a walk of both maps and a standing with `wanted` and `locked`, and a move names the route and the new `wanted`. Fit, the refusal steps, a warning, going back to the restore-marked card nearest the start, the lock by a security block, and a route pin kept exactly as today. The kept part gains `wanted` (null for a part written before). `models.ladders` reads every kept item as its two maps and takes the new shape on write, and still takes the one-map shape until FG-11 switches the editor. `resolveSpawn` starts on the Accounts map's first usable card that runs the wanted model (the pick, the role's, else the Models map's start).

**How it is proved**: the oracle runs on the exact class of seeded ladders, single decisions and step by step, with 0 differences; each inexact kind has its own named test. `routing.test.ts`: the owner's drawing with invented names (two premium accounts on one program, two on another, models two-topped): 5h on the first goes to the second; weekly on the second goes down to the third program's account, whose model steps down for fit; at the first's reset it comes back and runs the wanted model again; a security block moves the model down and no reset brings it back; a route-pinned Tendy refused holds. Findings 1 and 2 keep their tests.

**Ref**: `apps/daemon/src/models/routing.ts`, `models/index.ts` (`KeptTendy`, `walkFor`, `resolveSpawn`), `tendies/routing.ts`, `test-support/ladder-oracle.ts`.

## Comments
