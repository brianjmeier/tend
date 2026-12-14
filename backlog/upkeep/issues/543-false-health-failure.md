# UPK-543 — Health calls a lease failed only when its own stack is down

ID: UPK-543
Status: ready-for-agent
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P1

## Why

On 0.1.77 and 0.1.78, Health reported a lease as failed while its stack was serving. A false failure wakes the holder for nothing and, where teardown follows a failure, ends a lease that was fine (UPK-542).

## How it is proved

Health distinguishes a stack that is down from a read it could not make, and says which it saw. Only a stack confirmed down for this lease's project is a failure. Regression with controlled answers: a slow read, a refused read and a neighbour's stack on the port each give their own answer, and none of them is a failure.

## Reports

Devbox, 5 filings. Last revision, report key prefix and build for each group

- 164 `54946ccfaa6d` (0.1.77)
- 165 `197f29031c15` (0.1.77)
- 166 `cbe7af482763` (0.1.77)
- 169 `086e639c0159` (0.1.78)
- 170 `1e4697bc059c` (0.1.78)

## Comments

14 December 2026. Reserved for Codex's Database lane, with UPK-541 and UPK-542.
