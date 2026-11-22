ID: OWN-08
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# The review bot is asked again by a listener, on the clock

**Why**: Agents wake every 15 minutes to see whether the bot has reviewed, and a watcher that is woken by events cannot see a pull request that went quiet.

**What**: A listener posts the person's nudge comment once per head when all of this holds: checks green at the head, the head at least as old as a setting says, the bot's last review not on this head, its last comment not saying it is working or has nothing to review, and nobody asked since the push. A refusal becomes one letter to the holder.

**How**: `pr.resolveBot` already posts the comment once per head and keeps `nudged`. The listener is the missing half; its conditions read `PrFacts` and the clock.

**Ref**: `toolkits/pr/index.ts:223`, `toolkits/pr/record.ts:43`, `toolkits/github/facts.ts:80`.

## Comments

- 2026-11-22: built as PR-3. The clock's ask is the Tendy's own call of `pr.resolveBot`, so only a role that picks it posts; the Fixer does. Nothing is posted while `pr.botNudge` is empty.
