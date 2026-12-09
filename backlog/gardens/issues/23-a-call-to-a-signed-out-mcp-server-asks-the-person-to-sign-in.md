ID: GDN-23
Status: needs-triage
Type: feature
Created: 2026-12-09
Project: gardens
Spec: [Gardens](../README.md)

# A call to a signed-out MCP server asks the person to sign in, and the Tendy is told when it can call again

**Why**: Brian, 9 Dec, "files tickets for all 3", after the check of how other agent apps share MCP servers. Klavis Strata answers a call that has no sign-in with a link to sign in. Tend's proxy refuses it instead: `The MCP server "<server>" is signed out on <machine>: sign in under <press>` (`apps/daemon/src/mcp-proxy/index.ts:321`). The Tendy cannot sign in, because signing in is the person's press (AFTER-197), so its work stops until the person happens to read that line. A refusal that only the person can clear should become an ask of the person.

**What**:
- A call, describe or search refused because a server is signed out raises one ask of the person for that server. Several refused calls on the same server, from any Tendy, fold into that one ask. The ask holds the Sign in press.
- The refusal the Tendy reads says the person was asked.
- Once the person has signed in, each Tendy whose call was refused is told it can call that server again.
- A server whose sign-in only needs a refresh is refreshed as today, and nobody is asked.

**How it is proved**: Two Tendies call the proxy's invented server while it is signed out. There is exactly one ask, and both refusals say the person was asked. The person signs in through the ask's press, both Tendies are told, and a repeated call answers. A server with an expired but refreshable sign-in raises no ask.

**Ref**: AFTER-197, the notices Tend raises in a Tendy's name (89c244d299), Brian's ruling that a refusal blocking him becomes an ask of him.
