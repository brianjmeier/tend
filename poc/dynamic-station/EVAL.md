# The ladder

Eight fixtures, 3 runs each, temperature 0 where the model allows it. "Decent" is ≥90% valid on the first attempt, ≥80% plate and state agreement with what a person expected, and ≥80% run-to-run agreement. The climb stops at the first model that is decent.

| model | reasoning | valid 1st | valid in 3 | plate | state | verb | ids accounted | p50 ms | p95 ms | tokens/decision | run-to-run | decent |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rules | as-is | 100% | 100% | 100% | 100% | 100% | 100% | 0 | 0 | 0 | 100% | yes |
| glm-5.3-flash | as-is | 96% | 100% | 98% | 98% | 98% | 96% | 4728 | 23537 | 1626 | 64% | no |
| deepseek-v4-flash | as-is | 100% | 100% | 83% | 81% | 93% | 100% | 17340 | 78114 | 4379 | 75% | no |
| deepseek-v4.1-flash | thinking-disabled | 100% | 100% | 95% | 93% | 100% | 100% | 1771 | 2672 | 1534 | 86% | yes |

**Chosen: deepseek-v4.1-flash** at reasoning `thinking-disabled` — the first rung that is decent, at 1771ms p50 and 1534 tokens a decision.

Agreement is measured against the fixtures' own expectations (`fixtures.ts`), which allow more than one right answer where a person would: a pushed PR may read as landed or as working, a draft as resting or queued. The `rules` row is the deterministic baseline the station is written with today — it scores 100% by construction, since the expectations were written from the reading its rules encode; it is the floor, not a competitor.

Run-to-run agreement is where the cheap rungs fail rather than on the contract: at temperature 0, on the same facts, a row still moves between plates between runs. That, not validity, is what a station would feel.

Written 2026-09-18.
