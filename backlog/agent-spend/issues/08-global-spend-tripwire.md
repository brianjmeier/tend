ID: SPEND-08
Status: needs-info
Type: task
Created: 2026-10-21
Spec: [Agent spend review, 2026-10-21](https://claude.ai/artifact/Wz8vSRjnzNHmVfCFzMuk4q)

# Tend stops new starts and tells Brian before the daily budget runs out

**Why**: On 2026-10-21 both $400 keys ran out (15:05 and 20:08 UTC) with nothing noticing, and every running session then failed mid-turn with a 429.

**What**: One global daily budget, not tied to any key, because Brian rotates keys and wants separate ones for PR reviews and Workers. At 80% it stops new Worker starts and puts a needs-you item in front of Brian, with spend broken down by key, station and top sessions.

**How**: Read spend for one LiteLLM team that holds every key, so it covers the Mac too and key changes never touch Tend. Setup configuration names the team and the budget, never key names, never core. Runs alongside the other tickets and never gates them.

**Ref**: Pi's per-call `usage.cost.total` in each `conversations/<session>/session.jsonl`; the LiteLLM daily exports for 2026-10-21

## Open question

At 80%, stop new starts on every station, or only on the one spending fastest?

## Comments
