ID: OWN-12
Status: done
Landed: 596d6a2060
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# Example: step back after too many review rounds

**Why**: The case of 20 November: four rounds on one pull request, each a new finding of the same kind, until the person said "stop patching and start designing better".

**What**: A toolkit in the example folder. Its listener, as the Fixer, counts the heads that drew a blocking review; at the number its setting names it starts an advisor beside the Fixer, once. Its supervisor refuses that Tendy's pushes with words while the advisor has left no result. Its tool takes the advisor's proposal and asks the person: here, later, or wider.

**How**: Rounds are counted from `reviews[].head`, which the facts hold; a count of re-requests would need a new fact. The advisor is a role with reads only. Tests in a fake garden: nothing at two rounds, one advisor at three, a push refused then allowed, one ask.

**Ref**: `toolkits/github/facts.ts:69`, `toolkits/safety-rules/index.ts:133`. Needs OWN-01 and OWN-02.

## Comments

- 2026-11-22: the advisor's one tool is a part handed to it, and the question is raised on the Fixer, the Tendy nearest the trouble. EX-2 in the plan.
- 2026-11-25: built, reviewed by an agent that did not build it, and on `main`. Rounds are commits with a blocking review. The hold rests on the question having been asked, not on the advisor being alive, so nothing the Fixer calls lifts it; a gone advisor is replaced at the next look. You lift a hold by answering or by ending the Fixer: taking the toolkit off the garden does not lift one already kept. EX-2 in the plan.
- 2026-12-07: the advisor holds no part and has no tool of its own. Step-back's listener, as the Fixer, starts it telling its starter; it leaves its proposal as its result, which wakes the Fixer, and the Fixer's look puts the proposal to the person and ends the advisor. Slice 5 of [Remove handing](../remove-handing.md).
