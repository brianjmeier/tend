ID: GDN-19
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: gardens
Spec: [Gardens](../README.md)

# OpenCode 2 may not read the layer Tend adds, and the layer uses OpenCode 1's keys

**Why**: A Tendy on OpenCode gets everything of Tend's through one layer, the `OPENCODE_CONFIG_CONTENT` the launch sets (`packages/programs/src/opencode/launch.ts`, `layered`): Tend's guidance file under `instructions`, the route's `model`, Tend's skills under `skills.paths`, and the gate's `permission` asks for edits, commands, fetches and folders outside the work. Checked on 4 Dec on his Mac with OpenCode 2.4.2, while fixing GDN-06:

- `opencode debug config` lists three config sources (a built-in one, `~/.config/opencode/opencode.json`, and its folder) and no source from `OPENCODE_CONFIG_CONTENT`, set or not.
- `opencode mcp list` with an `OPENCODE_CONFIG_CONTENT` naming an extra MCP server does not list it, in OpenCode 1's shape (`mcp.<name>`) or in OpenCode 2's (`mcp.servers.<name>`).
- His own `opencode.json` is written in OpenCode 2's keys (`permissions`, `agents`, `plugins`, `mcp.servers`, `providers`). Tend's layer writes OpenCode 1's (`permission`, `instructions`, `agent`, `mode`, `skills.paths`).

None of this is certain yet: OpenCode 2 runs a shared background server, so `mcp list` may have asked a server started earlier with its own environment. The launch itself runs `opencode acp`, which was not checked. If the layer is not read, a Tendy on OpenCode has no guidance from Tend, no skills from Tend, not the model the route asked for, and none of the gate's asks, so its commands do not reach Safety.

**What**: Find out what OpenCode 2 reads when it runs as `opencode acp`, and in which keys. Then Tend adds its guidance, skills, model and gate asks to OpenCode 2 by whatever OpenCode 2 reads, beside the person's own setup and never in place of it (the GDN-06 ruling: "We dont touch the user setup"). Whether Tend still supports OpenCode 1 is decided then.

**How it is proved**: One launch through the OpenCode adapter on a real OpenCode 2, on his Mac: the Tendy's first turn shows Tend's guidance, a command it runs raises a permission ask that reaches Tend's hook, and the person's own MCP servers and instructions are still loaded.

**Ref**: GDN-06. `packages/programs/src/opencode/launch.ts` (`CONFIG`, `GATED_PERMISSIONS`, `layered`), `packages/programs/src/opencode/stand-in.ts`.

## Comments
2026-12-04: filed from the checks made while fixing GDN-06. Not built.
