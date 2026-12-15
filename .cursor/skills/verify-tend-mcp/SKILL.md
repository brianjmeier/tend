---
name: verify-tend-mcp
description: Check Tend's duplicate MCP warning and launch isolation against real Pi, OpenCode and Claude Code after a program, configuration or adapter change.
---

# Verify Tend MCP connections

The person should have one route to a configured host in Tend when they choose it, with every unrelated connection intact. Their own program keeps its normal setup. The [feature map](features/README.md) names the boundaries to check.

## Launch

`bun run test:mcp` from the repository root runs the daemon scenarios and starts the installed programs through their production adapters. A version record identifies each executable. The first successful tool listing proves that it started. The command owns teardown.

## Doctor

`bun tooling/verify-mcp.ts --doctor` reports what the current PATH selects. A missing executable or an unrecognized launch is a gap in the proof. Use an isolated profile for every run. The helper creates its own under the system temporary directory.

## Drive

The same check covers normal launches, the approved change and a launch without it. There is no model turn, sign-in, personal profile or installed Tend daemon involved. The test servers listen only on loopback. An empty log alone proves nothing. Both servers must first receive tool requests.

## Evidence

`bun run test:mcp > .cache/mcp-verification.log 2>&1` keeps the test results, versions and requests for each launch. The duplicate must receive no requests during the override. The unrelated server and the Tend helper must still receive tool listings. Both connections must work again afterwards. The original MCP entries must be unchanged.

## Cleanup

The verifier stops its own process groups and servers and removes its temporary profiles on success and failure. Keep the log with the tested revision. Never stop a program by name.

## Helpers

`bun tooling/verify-mcp.ts pi`, `bun tooling/verify-mcp.ts claude-code` and `bun tooling/verify-mcp.ts opencode` isolate an adapter. Use PATH to select a different installed version. A change in a program's behavior belongs in its adapter and the automated checks.
