# UPK-66 — A fix round with nothing to do leaves the head alone; a bot that answered the nudge is not nudged again

ID: UPK-66
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

Report R-123 (Charvi, via Brian). The PRs station nudged CodeRabbit ("I pushed, please rereview"), CodeRabbit answered "I couldn't produce a complete response… Please try again", and that comment started a fix round. The round found nothing to fix but still rebased, squashed and force-pushed every commit, because `pr-fix-agent`'s "Rebase + squash hygiene" ran on every round. GitHub dismissed the human approvals, the bot was behind again, and the nudge fired again.

Brian's rule: nudging the bot and rebasing are different flows. Rebase only on a conflict, a stack promotion or a refused rebase, or alongside a real fix the round is pushing anyway. Falling behind main with no conflict is fine. A round that reports `nothing` changes nothing.

Comments, the review bot's included, still start a fix round: only a worker can tell what a comment asks for.

## What

- Fix brief (`examples/stations/brian/stations/prs/briefs.ts`): one rebase rule line, and a line for the standalone-comment reason ("read it; if it asks for no change, reply if useful and file `nothing`, leaving the head untouched"), beside the existing per-reason lines.
- Station enforcement (`store.ts`): a fix `nothing` report whose PR head differs from the head the round was briefed at is flagged on the desk ("The fix round reported nothing but moved the head from X to Y.") and the fixer is told. The `handled` outcome carries the flag as the row's `actionError` (`lib/lanes/memory.ts`).
- Nudge (`facts.ts`): when the bot's latest comment follows our last nudge and is after the head, the head counts as asked, so a failing bot is not pinged in a loop.
- Skills (ai-sharing `brian-setup/pi/agent/skills`): `pr-fix-agent` hygiene runs only on a round already pushing a real fix; both `pr-fix-agent` and `authored-pr-fix` state the rebase rule and the nothing-to-fix rule (`brian-setup/pi/tests/pr-fix-rebase-rule.test.ts`; ai-sharing 98d890bc72).

## Comments

- Tests: `obligations.test.ts` (bot comment still starts a round; `nothing` at an unchanged head is credited; `nothing` with a moved head is flagged and told), `facts.test.ts` and `ticks.test.ts` (no re-nudge after the bot answered), `briefs.test.ts` (rule and per-reason lines).
- Landed in the commit that adds this ticket.
