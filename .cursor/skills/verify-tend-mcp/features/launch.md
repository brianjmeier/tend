# Launch isolation

## Sub-features

Pi user and trusted project entries, Claude Code user and plugin entries, and OpenCode configuration layers.

## How to get to it (user POV)

The next program launch after **Use Tend only** keeps the Tend connection. Removing the choice restores the program connection.

## Driving it with Bun

`bun tooling/verify-mcp.ts` records actual requests from each program. Only the duplicate disappears in the approved launch. Pi also exercises a role without program tools.

## Gotchas

A mocked argument list cannot establish which servers connect. OpenCode has two configuration formats. Pi loads its own MCP extension and resolves project trust at runtime.
