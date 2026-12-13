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
