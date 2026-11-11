# UPK-428 — Safety reviewers run only on pi routes, and a silent reviewer is asked again before it is replaced

ID: UPK-428
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-571, R-572, R-573. Between 20:28 and 20:31 UTC on 11 Nov, three Safety checks in a row came back unavailable: each time both the reviewer and a fresh replacement ended their turns without calling `actions.safety.verdict`. Safety's key was over budget, so `stations/safety/station.ts` sent every reviewer to its one hard-coded stand-in, Haiku on Claude Code (`SAFETY_REVIEWER_FALLBACK`). Safety's verdict tool reaches reviewers through pi, so a Claude Code reviewer could never answer. Brian: Haiku was meant to be one option, not the only one, and Safety runs only on pi. A separate Safety key is ruled out.

## What

- Hotfix (becccce): reviewers pin pi on the `tend-prs` key with `litellm/fireworks/global/deepseek-v4-1-flash`, and over budget fall back to the same model on `tend-backup`. Safety never runs on `tend-base`.
- The single fallback becomes an ordered list of stand-ins in Safety's settings (`settings.ts`), walked by the reviewer's existing fallback ladder in `reviewer.ts`. A 429 budget refusal, or a stand-in that cannot start (an absent account), moves the held checks to the next route. A route is probed again after the 4-minute wait, and a verdict from it moves reviews back up.
- When every route is out, the unavailable answer and the Safety page name each route and why.
- The settings check refuses a route off pi, on `tend-base`, unpriced, or above $0.50 per million input tokens, and says why.
- A reviewer whose turn ends without a verdict is first asked once more in the same session ("Call actions.safety.verdict for check <id> now, allow or deny with your reason."). A second silence goes to a fresh reviewer, as before. When that one is silent too, the answer names the routes: "the reviewer on <route> gave no verdict twice, and so did a fresh one on <route>."
- No ChatGPT-plan stand-in by default: the devbox, where Safety runs, has no ChatGPT plan, and its only pi accounts are `tend-prs`, `tend-base` and `tend-backup`.

## Comments

- The reviewer sessions named in the reports had been deleted, and Tend refused their transcripts to this builder, so the cause was confirmed from the code (`SAFETY_REVIEWER_FALLBACK` is Claude Code) and the keeper's ruling, not from the transcripts.
- Not established: whether Claude Code could be given Safety's verdict tool. Until it is, the settings check refuses it.
- Landed in the commit that carries this ticket, on top of the hotfix becccce.
