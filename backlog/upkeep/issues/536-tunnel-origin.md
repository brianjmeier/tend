# UPK-536 — A tunnel opens on the intended machine and reports failure honestly

ID: UPK-536
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

A linked caller ran the client on its own machine. An occupied port or a delayed startup failure could look like success.

## How it is proved

Check which machine owns the endpoint, where the client is run, and what proves readiness. Never report success for a failed client or contact the wrong machine silently.

## Reports

Devbox, 1 filing. Last revision and report key prefix for each group

- 105 `97c616e9fa35`

## Comments
