# Tend holds proxied MCP tokens per machine

Date: 2026-11-04
Status: accepted. Report 192 (R-470); Brian's rulings of 2026-11-04.

## Context

Every program signed in to each MCP server on its own: pi's
`mcp.json.template` (honeycomb, moneta, posthog, fireflies, slack), Claude
Code's connectors. The same server was configured and signed in to once per
program, and moving a conversation to another program could lose its tools.
Brian wants to choose servers once in Tend and have every session reach them
through the one Tend MCP server.

## Decision

1. **The daemon is the client.** One owner module,
   `apps/daemon/src/proxied-mcp/`, connects to each proxied server with the
   MCP SDK's client (`@modelcontextprotocol/client`, pinned to the server
   package's version) over Streamable HTTP. Only remote HTTP servers are
   proxied; a local command is not.
2. **One sign-in per machine, held by Tend.** The servers live in the
   per-machine agent policy (`proxied`), named with letters, digits, `-`
   and `_`, never `tend`, `proxied` or a namespace Tend's own tools use; the
   url is http(s). Each server's client registration and tokens live behind
   an injected secret store on that machine (macOS Keychain; 0600 files
   under the daemon's state directory elsewhere, the same as station
   credentials), keyed by machine and server. Refresh is the SDK's; a
   refused refresh drops the tokens and the server reads signed out.
3. **Tokens stay in the daemon.** The policy read says only signed in or
   out. A session, its transcript, the grant journal, the log and the wire
   never carry a token: the daemon adds it to its own outward request.
4. **Sign-in is the person's, through the link flow.** Settings › Agents
   opens the server's page in the browser; the page lands on a loopback
   address nothing listens at, and the person pastes that address (or its
   code) back. The same paste completes a devbox daemon's sign-in, routed by
   machine like `accounts.signIn.*`.
5. **Sessions search, they are not flooded.** A proxied tool is
   `<server>.<tool>`. A session's tools/list carries `proxied.search` and
   `proxied.describe`, and the tools the policy or its station pins;
   the rest are found by search and called by name.
6. **Stations grant, Safety checks, the journal attributes.** The capability
   is the grant operation `proxied.call`: on `@tool` it reaches every
   proxied tool, on one `<server>.<tool>` it reaches and pins that tool.
   Each call is admitted through the session's grant, the permission gate as
   the Tend call `proxied.call` with the session and the tool in its
   subject, and the grant journal with its outcome, like any granted call.

## Consequences

- #551's per-program declaration (each program runs its own OAuth, Tend
  holds nothing) stays a separate direct-connect feature. Whichever of the
  two lands second adds the rule that one name cannot be in both lists.
- A server that changes its url drops its sign-in: the held record is bound
  to the url.
- Calls connect afresh each time. `shortcut: one connection per call; keep a
  client per server when calls are frequent enough to measure the setup.`
- CLI and skill combos (Ogidoc, `ff`) behind the same interface are a later
  report.
