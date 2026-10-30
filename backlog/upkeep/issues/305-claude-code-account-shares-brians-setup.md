# UPK-305 — An added Claude Code account shares Brian's Claude Code setup and keeps only its sign-in and usage state to itself

ID: UPK-305
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-422 (report 250). Since R-403, sessions on an added Claude Code account (for example "work" or "personal") run with `CLAUDE_CONFIG_DIR` set to the account's folder. That folder held none of Brian's setup: no CLAUDE.md, agents, commands, hooks or settings.json, 1 of 117 skills, and no user MCP servers. Agents ran without his instructions and tools, and switching accounts mid-conversation changed what they could see. The cause was `CLAUDE_CODE_ACCOUNTS.sharedWithPrimary: { entries: [] }` in `packages/tend/src/program-accounts.ts`. Shared entries were also linked only when an account was added, never again.

## What

- `CLAUDE_CODE_ACCOUNTS` shares everything in `~/.claude` except what belongs to the account: its sign-in (`.credentials.json`, `.oauth_refresh*`, `.claude.json`) and its usage and session state (`projects`, `sessions`, `session-env`, `shell-snapshots`, `statsig`, `todos`, `policy-limits*`, `remote-settings*`, `telemetry`, `backups`, `.last-cleanup`, `cache`, `stats-cache.json`, `mcp-needs-auth-cache.json`, `daemon*`). A name in `allExcept` that ends in `*` matches every entry starting with it.
- A new `mergedFromPrimary` field on a home kind (`{ file: ".claude.json", key: "mcpServers" }` for Claude Code, `null` for Codex and Pi) merges the primary's user MCP servers into the account's `.claude.json` on every launch. The primary's servers win by name. The account's `oauthAccount`, projects and other keys stay as they are. The write is atomic, through the registry's owner-file writer.
- `AgentAccounts.overlayOf` is now async. Before it hands out a home that Tend added, it reconciles that home: each launch serially links new shared entries and relinks stale links. It renames anything of the account's own sitting in a shared slot (such as an old empty `skills` folder or its own `plugins`) to `<entry>.set-aside-<ms>` and never deletes it. An adopted account runs in the primary home and nothing in it changes. `conversation-host`'s `accountBaseOf` awaits the overlay at all five launch sites.
- `docs/agents/claude-code.md` says what an added account keeps to itself and what it shares.

## Comments

- Tests in `apps/daemon/src/conversations/agent-accounts.test.ts`, under "a Claude Code account home", cover the shared links, the account's own credentials and sign-in, the MCP merge (with and without account state), an entry added later, an old folder being fixed with nothing deleted, and the adopted account being left alone. Pi and Codex sharing tests are unchanged and green.
- Size: install.
