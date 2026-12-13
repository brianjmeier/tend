# UPK-535 — The gate can run after a checkout is recreated

ID: UPK-535
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

Following a fallback the gate helper inherited a deleted working directory. Every local tool failed.

## How it is proved

Launch the gate helper from a stable directory and keep the command’s real working directory for judgement. Verify refusal still blocks the tool.

## Reports

Devbox, 1 filing. Last revision and report key prefix for each group

- 61 `a22a74df853d`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. Pi, Claude Code and OpenCode launch the helper in the run folder. The request retains the command’s real working directory for review. Tests cover a deleted folder, a missing helper directory and a stand-in that cannot reach the daemon. All refusals still block the call.

Proof in `packages/programs/src/pi/add-on.test.ts`, `packages/programs/src/claude-code/launch.test.ts`, `tests/tracer/stand-in.test.ts`.
