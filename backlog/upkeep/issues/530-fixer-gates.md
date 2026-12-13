# UPK-530 — A Fixer hears when its last merge gate changes

ID: UPK-530
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

With debts clear the Fixer never heard that the pull could land or that one old change request still stood.

## How it is proved

Use the gate facts already read. Tell once per head when ready, or name the remaining decision if only an older change request stands. Preserve the person’s control of dismissal and merge. See also PLUG-35.

## Reports

Devbox, 1 filing. Last revision and report key prefix for each group

- 100 `2607ef6fc45c`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. The Fixer gets one notice for a clear head or for the older change request that alone still blocks it. The listener uses the facts already read by pr.owes. Queued, draft and blocked pulls do not announce a new landing. No automatic merge or dismissal was added.

Proof in `roles/fixer/index.test.ts`, `toolkits/pr/index.test.ts`.
