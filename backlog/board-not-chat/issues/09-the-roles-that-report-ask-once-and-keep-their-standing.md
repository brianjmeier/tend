ID: BNC-09
Status: in-review
Type: task
Created: 2026-11-24
Blocked by: ruling 7; BNC-03; BNC-07; PR-6 (in flight, same role file)
Spec: [A board, not a chat](../spec.md), built by [the plan](../plan.md) as STATUS-3

# The Builder, the Fixer and the Gardener ask once and keep their standing

**Why**: Nothing makes an agent use an ask instead of prose, and nothing can: code cannot tell a restatement from a new sentence. The shipped roles' words are where that is said.

**What**: the three roles pick `tendy.standing`. The Builder's and the Fixer's words: ask each question once and change it with `messages.revise`; set where you stand after each step; a choice made without the person is an ask waiting on that assumption; a step the person does outside Tend is an ask with one option; never restate an open question or your standing. The Gardener's: do not pass on what a Tendy's line or ask already shows.

**How it is proved**: each role is listed the tool and its words hold each sentence, in the roles' own tests. Whether agents follow them is BNC-11.

**Ref**: `roles/builder/index.ts:39-95`, `roles/fixer/index.ts:180`, `roles/gardener/index.ts:3-16`.

## Comments

- 2026-11-28: built on brian/night-roles. The Builder, the Fixer and the Gardener pick `tendy.standing`; the Builder's and the Fixer's words say to set where they stand after each step, that a choice made without the person is an ask that waits on that assumption, that a step done outside Tend is an ask with one option, and never to restate an open question or their standing in a message; the Gardener's say not to pass on what a line or ask already shows.
