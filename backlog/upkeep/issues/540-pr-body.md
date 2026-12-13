# UPK-540 — A pull request description can be read before replacing it

ID: UPK-540
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P2

## Why

Editing a description replaced the whole body while the current text was missing from the read.

## How it is proved

Read the complete current body, including line breaks and the empty case, without posting or changing it.

## Reports

Devbox, 1 filing. Last revision and report key prefix for each group

- 28 `a14b723f1912`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. The detail query returns the description in facts.body. Tests keep its line breaks and the empty case. Older saved rows still decode without a body.

Proof in `toolkits/pr/index.test.ts`.
