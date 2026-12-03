ID: AFTER-109
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# An agent sets up an MCP server, on the person's yes

**Why**: 30 Nov, showing Settings with "No server is added yet.": "on the tools front, another super important thing any agent should be able to do (with my confirmation) is setting up tend mcps." Today only the page's "Add a server" can; an agent can search, describe and call a server's tools but add none.

**What**: Any Tendy whose role holds the tool can add, change or remove an MCP server on a machine, through the same code the page's press runs (AFTER-104's seam: one declaration, one handler, the actor differs). When a Tendy calls it nothing is written: an ask goes to the person showing the server whole, its name, what it runs or its address, which machine, and what changes against what is there. On his yes it is written and the Tendy is told; on his no it is told that too. A secret value or a sign-in is never given by the agent: the ask leaves those fields for the person, and signing in stays his press. The same way of holding a tool "with my confirmation" is what the settings and accounts tools take next, so it is built once, not for MCP servers alone.

**How it is proved**: Through the tool as an agent calls it and the procedure as the page calls it, on a daemon with an invented server: the agent's call writes nothing and raises the ask; the yes writes exactly what the page's own save would have; the no writes nothing; a call that carries a secret is refused in whole words; a role that does not hold the tool is refused. Then, by a real agent on the cheapest model in scratch: asked to set up an invented server, it ends on the ask.

**Ref**: FD-R244, FD-R241. Depends on the first slice of AFTER-104 (starting a Tendy) landing. The pattern it replaces for one case: `plugins.propose` and `plugins.press`.

## Comments

- 30 Nov, 09:53: the test, in his words (FD-R245): "for the devbox, for example, I only have slack mcp setup on pi. I want to be able to set move it tend so all programs have it in the same way." "that should be our test". On the devbox a Tendy is asked to move Slack from Pi's setup to Tend: it reads Pi's setup, raises the ask, he says yes and signs in once in Tend, and a Tendy on Claude Code and one on Pi both call a Slack tool through Tend. Read there, shapes only: Slack in Pi's setup is an address with a sign-in and no secret value; four more servers sit beside it (one is a command with plain settings, three are addresses). The ask also says whether Slack comes out of Pi's own setup. In scratch the same steps run first on an invented server with a pretend sign-in.
- 2 Dec, 09:12: the lane that lets an MCP server bring its own client is on main (AFTER-197, FD-R416). His test on the devbox (moving one server from one program's setup to Tend) can be run once the build with it is installed.
