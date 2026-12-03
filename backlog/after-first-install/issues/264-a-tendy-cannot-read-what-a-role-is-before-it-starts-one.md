ID: AFTER-264
Status: needs-triage
Type: feature
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy cannot read what a role is before it starts one

**Why**: Seen in Brian's Reviewers garden on 3 Dec (he asked for that conversation to be read). Asked to set up a garden of Reviewers, the Gardener wanted to know what a Reviewer does and may do before promising him anything. No tool told it, so it searched the folders of the running build with its shell for the role's own text: many commands, one cut off after its time ran out. It then listed for him, from what it had pieced together, what a Reviewer cannot do. His rule of 30 Nov: a self-documented tool before a skill, and no agent digging through Tend's files to learn Tend.

**What**: A Tendy reads, by a tool, each role it can start: what the role is for in a sentence or two, the tools it carries, and what it cannot do that a Tendy would otherwise assume. The words come from the role's own declaration, so they cannot drift from it.

**How**: `garden.explain` with `you` already names the roles a Tendy can start (`toolkits/garden/index.ts:66`), and `roles.list` exists as a procedure for the window (`packages/protocol/src/procedures.ts:405`) but not as a tool. Smallest: `garden.explain` takes a role's name and answers from the registry what the role says of itself and the tools it carries. Everything the window can read an agent can read: the same code behind both.

**How it is proved**: A test through the tool on the fake garden and the bench: a Gardener asks for the Reviewer role and reads its sentence and its tools; a role it cannot start is refused in words that name the ones it can.

- 3 Dec, 10:43: filed from the conversation he asked to be read.
