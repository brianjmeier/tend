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

13 December 2026, on `codex/upkeep-reports-dec13`. The tunnel client and its listing and cleanup now target the person’s computer even if Home moved. Opening verifies the port and process in the script’s listing. Cleanup rechecks owner and process under a port lock. An older record without a process ID cannot authorize automatic cleanup. Tested with two linked test daemons and controlled processes. No real tunnel was opened.

Proof in `toolkits/tunnels/index.test.ts`, `apps/daemon/src/compose-services.test.ts`.
