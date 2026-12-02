ID: AFTER-197
Status: done
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# An MCP server may bring its own client, so one connection serves every program

**Why**: The person, 1 Dec: "I want you to make the mcp for slack that we use on pi to be connected through tend on the devbox, in the same fashion. So all harnesess use the same slack connection. Now I have to manage one per cc account and one for pi". On 30 Nov he named the same as the test of AFTER-109: "for the devbox, for example, I only have slack mcp setup on pi. I want to be able to set move it tend so all programs have it in the same way."

**What exists**: Tend's MCP proxy holds servers per machine, signs in to a server at an address by OAuth, and every Tendy searches, describes and calls a server's tools through it, on any program. The proxy registers its own client with the server. The chat service's server, as his other program is set up for it, takes a client it was given: an id, a secret and a fixed callback address. So the proxy cannot sign in to it today.

**What**:

- A server's sign-in is one of two: it registers itself, as today, or it brings a client (an id, a secret, the callback address its app was registered with).
- The secret is entered by the person only, kept on the machine that runs the proxy, never shown again, never in a listing a Tendy reads and never sent to another machine in the clear.
- The person can add the server and sign in for his other machine from the window he sits at.
- Then AFTER-109: a Tendy proposes the server whole, never a secret, and his press writes it.

**What stays the person's**: the client's id and secret, the Sign in press, and taking the server out of the other programs' own setups.

**How**: A map first, read only (`mcp-client-MAP.md` beside the worktrees): the proxy as it is, what a client brought by hand needs, where a secret can live on a machine that is not Home's (FD-R348, AFTER-111), another machine's servers from this window, who holds the proxy's tools. Then slices in the map's order, each proved on the proxy's own invented server.

**How it is proved**: To be written from the map. At the least: on an invented server that refuses a client it was not given, a sign-in with a brought client succeeds and one without is refused in words; the secret is in no listing, no log and no answer to a Tendy; a Tendy on each program calls one tool of that server through the proxy.

**Ref**: AFTER-109, AFTER-111, FD-R244, FD-R245, FD-R348, FD-R400. Only the real server can show that its sign-in takes the callback address as the proxy sends it.

**2 Dec**: built on brian/mcp-client in three slices and the settings page: a server registers itself or brings a client (id and callback in the setting); the secret is kept by the person alone, through mcpProxy.client.keep, in the proxy machine's own store; proved on the fake server and on two daemons in one test. In review.
- 2 Dec, 09:12: landed on main (FD-R416) after a landing suite of 13 green steps. An independent read came first; its findings are fixed in the lane (the secret pinned to its first host, redirects refused, the rule's bracket classes). Left as tickets: AFTER-207, AFTER-211. Not yet in an installed build.
