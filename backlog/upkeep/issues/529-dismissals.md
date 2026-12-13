# UPK-529 — A review dismissed on GitHub has an unambiguous gate result

ID: UPK-529
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

A human shared the login used by Tend. A manual dismissal still blocked merging, with words saying a human could dismiss it.

## How it is proved

Distinguish what the facts prove from what they cannot prove. Preserve the rule against self-approval. Explain the required independent action when authorship is ambiguous and test both actor cases.

## Reports

Devbox, 2 filings. Last revision and report key prefix for each group

- 101 `0ab4a7c4075e`
- 107 `af51ed256718`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. Kept the independent dismissal rule. GitHub identifies an account, so a shared login cannot prove which actor dismissed the review. The gate now explains that distinction and names the reviewer whose approval clears it. Tests also cover a different person, a bot and an unknown login.

Proof in `toolkits/pr/gates.test.ts`.
