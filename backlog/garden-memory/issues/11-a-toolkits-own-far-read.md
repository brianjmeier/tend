ID: MEM-11
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# A toolkit reads its own store on another machine without a public tool

**Why**: each far read is a tool every agent sees and is refused (`memory.readHere`, `values.readHere`, `pr/holder.ts:345`, Upkeep's), guarded by hand with `caller.kind !== "toolkit"`; memory is `base: true`, so every Tendy's tool list carries it. `askedOn` tells "older Tend" from "no link" by guessing from an `unknown` refusal's `closest` names. Upkeep's `reports.ts` keeps its own copy of the far read at 20 s instead of 25 s.

**What**: a toolkit-only tool flag (or a core far read of the toolkit's own store), and an `onMachine` whose failures are typed: no such tool there, no link, did not answer. Then `askedOn` stops guessing and Upkeep uses it.

**How it is proved**: no `readHere` in any agent's tool list; the far-read tests of memory, values and Upkeep pass unchanged in their answers.

**Ref**: the simplify pass of 4 Dec on `claude/garden-memory` (altitude 4, simplification note).

## Comments
