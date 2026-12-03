ID: AFTER-263
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A brief that mentions a tool is refused as if it told the Tendy to call it

**Why**: Seen in Brian's Reviewers garden on 3 Dec (he asked for that conversation to be read). After `pr.startReviewer` was refused, the Gardener started a Builder to draft the review and wrote in its brief that Tend had refused that tool in this garden. `garden.start` answered "the brief names `pr.startReviewer`, which builder does not pick". The brief did not ask the Builder to call it. The Gardener had to guess that taking the name out would pass; the refusal does not say so.

**What**: Either a brief may say a tool's name when it does not ask for a call, or the refusal says what to do: say it without the tool's name. A Tendy never has to guess how to pass.

**How**: `briefRefusal` in `packages/tend/src/work.ts:13` refuses any brief that holds a tool's name the role does not carry, in backticks or as a word. Telling a mention from an instruction is reading, which no `if` can do, so the cheap way is the refusal's words: name the tool, say the role cannot call it, and say the brief passes once it says the same without the name. A product question for the keeper to weigh: whether the check earns its keep at all, since a role that lacks a tool is refused at the call anyway.

**How it is proved**: A test of `garden.start` with a brief that names a tool the role lacks: the refusal's words say how the brief passes, and the same brief without the name starts the Tendy.

- 3 Dec, 10:43: filed from the conversation he asked to be read.
