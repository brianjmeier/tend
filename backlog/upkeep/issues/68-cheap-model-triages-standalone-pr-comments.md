# UPK-68 — One shared cheap-model seam, used first to triage standalone PR comments before a full fixer starts

ID: UPK-68
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

Report R-124. Every standalone PR comment after the head, a CodeRabbit failure or tip included, made a fix owed (`stations/prs/obligations.ts`, the `standalone-comments` row), and the PRs station started a full fixer worker only to read it; often it filed `nothing`. The one cheap model call in the setup, `createPiNamer` (`lib/conversation-naming.ts`), was shaped for naming only and applied no price check, so nothing else could reuse it.

## What

- `lib/cheap-model.ts`: `ask({ job, system, prompt, timeoutMs }) → { text } | { trouble }`, built once with the runner, a per-job model map (`naming`, `commentTriage`; the default `litellm/fireworks/global/deepseek-v4-1-flash` otherwise) and the station's pi model catalog (`stationPrices`, the same `cost.input` the daemon's station price caps read). It refuses a model priced above $0.50 per 1M input tokens (a job's cap may only lower it), an unpriced model, or an unreadable catalog, in words naming the model and the cap. It keeps the namer's one-shot `pi -p --no-tools` runner and provider-error wording.
- `createPiNamer` asks through the seam (job `naming`) with the same prompts; the profile offers `models.cheap(runner, prices)` and `models.naming(cheap)`.
- PRs: each new standalone comment at the head is triaged once (job `commentTriage`) with its body, author, the PR title and head, answering strict JSON `{needsWork, why}`. needs work: the fix is owed as `comment from @x needs work: <why>` and the brief carries `why`. No work: no fix is owed and the desk shows `comment from @x needs no work: <why>`. Trouble, a timeout or a bad answer owes the fix as before and logs why. Only my own PRs are triaged, since only they owe fixes. Verdicts are cached by comment id in `prs.json.comment-triage.json`, pruned to the comments still at a head.
- Safety is not moved; the setup README notes it can adopt the seam later and keep its own model.
- Tests: `lib/cheap-model.test.ts` (cap, unpriced, catalog trouble, per-job models, default model, runner trouble), the naming tests unchanged in what they assert, `stations/prs/comment-triage.test.ts` (no-work CodeRabbit failure, needs-work rename with `why` in the brief, timeout/bad JSON/refusal/throw owe the fix, one triage per comment across passes and a restart).

## Comments

- Landed in the commit "feat(prs): a cheap model triages standalone PR comments before a fixer starts". Size: reload.
