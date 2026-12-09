ID: GDN-22
Status: needs-triage
Type: feature
Created: 2026-12-09
Project: gardens
Spec: [Gardens](../README.md)

# Settings lists the MCP servers your programs already have, and adds one to Tend with a press

**Why**: Brian, 9 Dec, "files tickets for all 3", after the check of how other agent apps share MCP servers. T3 Code's "Found in your agents" (pingdotgg/t3code PR #47948) reads the servers in each agent's own setup and imports them with one press. Tend uses the person's setup as is. Today, moving a server a program already has into Tend means typing it out again under Add a server. GDN-12 covers a Tendy that proposes the move. This ticket is the page's press, through the same handler (GDN-07's seam: one declaration, one handler, a different actor).

**What**:
- Under each machine's MCP servers in Settings, the servers found in the setups of that machine's programs (Claude Code, Pi, OpenCode) are listed, each with the program it came from. A server Tend already proxies is not listed.
- An address server has Add to Tend. It writes the same row Add a server would, with the same name when that name is free.
- A command server is listed without the press, with why: the proxy holds address servers only.
- Headers, keys and tokens are never copied or shown. The person signs in again in Tend.
- The program's own setup is left as it is.

**What stays the person's**: the press, the sign-in, and taking the server out of the program's own setup.

**How it is proved**: A scratch home holds invented setups for the three programs, with an address server, a command server, a server Tend already holds and one with a secret header. The listing shows the first, second and fourth, each with its program. The press writes the same row as the page's Add for the same address. The command server has no press and says why. The secret header appears in no listing and no answer.

**Ref**: GDN-12, GDN-07, AFTER-197.
