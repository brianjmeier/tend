# UPK-346 — The Tend MCP proxies the MCP servers a machine chooses, with the daemon holding their sign-in

ID: UPK-346
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-470 (report 192). Every program signed in to each MCP server separately (pi's `mcp.json.template`: honeycomb, moneta, posthog, fireflies, slack; Claude Code's connectors), so tools differed between programs and moving a conversation could lose them. The Tend MCP server (`apps/cli/src/mcp.ts` tools/list and tools/call) served only Tend's own catalogue, and the daemon had no MCP client and nowhere to keep a third-party server's credentials. Brian chose: one sign-in per machine held by the Tend daemon, #551's per-program declaration stays a separate direct-connect feature, and `@modelcontextprotocol/client` 2.2.0 may be added.

## What

- `@modelcontextprotocol/client` 2.2.0, exact, beside the server and core packages.
- `agents.configure` takes `proxied: { <name>: { url, pinned? } | null }` (`packages/protocol/src/proxied-servers.ts`): names are letters, digits, `-` and `_`, never `tend`, `proxied` or a namespace Tend's own tools use; urls are http(s). `agents.policy` answers each server as `{ name, url, pinned, signedIn }`.
- One owner module, `apps/daemon/src/proxied-mcp/`: `proxied-mcp.ts` connects with the SDK's client and OAuth (discovery, dynamic client registration, PKCE, refresh) and keeps tokens behind the injected `SecretStore` (`secret-store.ts`: macOS Keychain through `security`, value on stdin; 0600 files under the state dir elsewhere), keyed by machine and server. A revoked refresh token drops the tokens: the server reads signed out. `proxied-procedures.ts` serves `proxied.search`, `proxied.describe`, `proxied.signIn.begin|complete`, `proxied.signOut` (routed by machine) and resolves `<server>.<tool>` calls; the daemon server reaches them through `proxiedProcedure`.
- A session lists `proxied.search` and `proxied.describe` plus pinned tools, only with its station's grant `proxied.call` (`PROXIED_TOOLS_GRANT` on `@tool`, or one `<server>.<tool>`, which pins it). A call goes through `admitGrantedCall`: the grant, the permission gate as `proxied.call` with the session and tool, and the grant journal with its outcome. The answer travels as `{ proxiedResult }` and the CLI's MCP server hands it on unchanged. A signed-out or silent server refuses naming Settings › Agents › Proxied MCP servers.
- Settings › Agents lists each machine's proxied servers, signed in or out, with Sign in (browser, then paste the landing address), Sign out and Remove (`ProxiedServerSettings.tsx`).
- Docs: `docs/architecture.md` §4, ADR `docs/adr/2026-11-04-tend-holds-proxied-mcp-tokens-per-machine.md`, amendment to `docs/adr/2026-09-30-agent-policy.md`.

Tests: `apps/daemon/src/proxied-mcp/proxied-mcp.test.ts` and `proxied-procedures.test.ts` against an in-process OAuth MCP server (`apps/daemon/src/test-support/fake-oauth-mcp-server.ts`); `apps/cli/src/mcp.test.ts` (a proxied call end to end, no token bytes on the wire); `packages/renderer/src/shell/AgentSettings.test.tsx`; `packages/protocol/src/agents-wire.test.ts`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
- No station grants `proxied.call` yet: a station opts its sessions in with `PROXIED_TOOLS_GRANT`.
- Follow-up from the push security review: a proxied name reaches a session only when no Tend procedure of that name exists; a sign-out (or a removed server) bumps the server's generation so a late refresh cannot write tokens back, and removal forgets the sign-in; `tools/list` paging is capped at 20 pages through the SDK's `listMaxPages`.
