# UPK-531 — A failed bot request does not spend a confirmed ask

ID: UPK-531
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

A bot request spent an ask and started the wait despite no visible comment after a timeout.

## How it is proved

Separate confirmed posting from failure and uncertain delivery. Check for a comment before retrying an uncertain post. Keep the cap and avoid duplicate asks.

## Reports

Devbox, 1 filing. Last revision and report key prefix for each group

- 51 `5415cf079b6e`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. A definite refusal gives the ask back. When delivery is uncertain, the next fresh read checks new comments from the signed-in account before another attempt. The wait follows a confirmed comment. An uncertain attempt still counts toward the three-attempt safety limit and never authorizes a resolve by itself. Tests cover simultaneous asks, identical timestamps, a late comment and an unreadable success response.

Proof in `toolkits/pr/bot-asks.test.ts`.
