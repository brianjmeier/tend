# UPK-527 — A completed follow-up gets no missing-result reminder

ID: UPK-527
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

A result id was returned, yet Tend sent a no-result reminder. Background work also looked idle.

## How it is proved

Exercise the result during a follow-up, background work still running, and a genuinely empty turn that should still get a reminder.

## Reports

Devbox, 4 filings. Last revision and report key prefix for each group

- 73 `fb4450e86f1b`
- 98 `9639b8e009d6`
- 102 `0aa760ea70fb`
- 111 `3cf55db5c73e`

## Comments
