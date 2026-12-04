ID: AFTER-92
Status: done
Status was: todo
Landed: 89d0fea041
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy names the program, model and effort of a Tendy it starts

**Why**: He wants agents to know "how to spawn a sbuagent with a specific model, effort and program" and that "price and model efficiency matters". On main no start tool takes a program, a model or an effort (`toolkits/garden/index.ts:42-68`), no tool lists the programs and models a garden offers, and a Tendy cannot read what it runs on itself. Only the person can choose, in the Start sheet or on a fallback map.

**What**: `garden.start`, `garden.startOnce` and `garden.fork` take what the new Tendy runs on: the garden's own choice, or a program, model and effort named, as the Start sheet does for the person. A read tool lists what this garden offers, with what each costs where Tend knows it. `garden.about` with `you` says what the caller runs on. The start's description says to take the cheapest that can do the work. His own routing rules stay in his folder.

**How it is proved**: Tests at the garden toolkit: a start with a named route runs on it; a route the garden does not offer is refused with what it offers. A real start from Home on Claude Code with a named model.

**Ref**: `aware-MAP-REPORT.md` sections 8 and 9. AFTER-91.

## Comments
2026-11-30, 03:10: seen in the trial: a Tendy that Home starts does not run on Home's model. It runs where the garden's Models map starts, which a first run sets to "The program's default"; on the trial's machine that was the dearest model, and nothing on the board said so. That is how the maps work, but it is the opposite of the cheap default he wants: this ticket's listing of what a garden offers should show it, and the map's first-run start should be a choice the person makes.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 89d0fea041; `garden.start` now comes from `tendies.start`, which takes `route`. Read from the code, not from a run.
