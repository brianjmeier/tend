ID: AFTER-65
Status: in-review
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A refusal says to tick a model only when the card's program lists it

**Why**: When no card serves the model a Models map asks for, the refusal now reads "If the program of the card … lists …, tick it under \"Models served…\" on that card; otherwise add a card of a program that lists it, or change the Models map". It hedges because the daemon's code that writes the sentence cannot ask which program lists which model: the kept catalogs are keyed by an entry and carry no program name.

**What**: The code that writes the refusal is handed a way to ask whether a program on a garden's machine lists a model, from the one place that keeps the catalogs. The sentence then says the one true next step: tick it on the named card, or add a card of a program that lists it, or change the Models map.

**How it is proved**: Tests of the refusal with a card whose program lists the model, one whose program does not, and a model nothing lists: three sentences, none with "if".

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-settle-REPORT.md`, "Review fixes", item 2; `apps/daemon/src/models/index.ts`, `apps/daemon/src/catalogs/index.ts`, `apps/daemon/src/compose.ts`.

## Comments
2026-11-29: filed from the fix round of AFTER-48, whose fixer could not reach the catalogs inside its limits.
2026-11-29: built on brian/night-tick: the catalogs hand the models code each program of the garden on this machine with the models it last listed; a refusal now says to tick the model on a card whose program lists it, to add a card of the program that lists it, that the card's program has not listed its models yet, or to change the Models map, never with "if".
