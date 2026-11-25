ID: OWN-13
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# Example: follow-ups are filed, collect, and a Builder is put on the batch

**Why**: Brian's words: "A fixer filing followups and putting another agent on it". The old Backlog station did it in `follow-up-queue.ts` and was not brought across.

**What**: A toolkit in the example folder. As the Fixer, its listener files each follow-up `pr.owes` reports as a ticket, once. When ten are open or a day has passed with no new one, it starts one Builder beside the Fixer on up to thirty of them.

**How**: The numbers and the cases are read from the old code on `backup/main-before-gardens` (`examples/stations/brian/stations/backlog/follow-up-queue.ts` and its test). `tickets.file` files; the store keeps what was filed.

**Ref**: `toolkits/pr/owes.ts:65`, `toolkits/tickets/index.ts:227`. Needs OWN-01 and OWN-02.

## Comments

- 2026-11-25: built, reviewed by an agent that did not build it, and on `main`. The queue is the toolkit's own store, one per garden, shown through the source `follow-ups.open`, not `tickets.file`. A Builder whose result is not done gives its tickets back to the front; a done one drops them. EX-3 in the plan.
