# Server identity

## Sub-features

Host normalization, duplicate rejection and sign-in preservation.

## How to get to it (user POV)

A second server under MCP servers on the same machine uses an existing host.

## Driving it with Bun

The protocol and daemon cases in `bun run test:mcp` try different paths, names, capitalization and ports. The refusal identifies both entries, and the first sign-in stays usable.

## Gotchas

A different nondefault port identifies another host. Older duplicate entries must remain visible for correction.
