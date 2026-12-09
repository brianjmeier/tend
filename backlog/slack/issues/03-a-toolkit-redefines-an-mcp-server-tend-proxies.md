ID: SLACK-03
Status: done
Landed: e3e76dcdbf
Type: feature
Created: 2026-12-09
Project: slack
Spec: [Slack](../spec.md)

# A toolkit redefines an MCP server Tend proxies: it hides and changes tools, and a Tendy sees only the result

**Why**: Brian asked on 9 Dec for Tendies to be made, by code, to read a Slack thread and its channel before they send, and to be woken by the reply they asked for. Slack reaches a Tendy as an MCP server Tend signs in to and proxies. So the rule belongs on top of that server, not in a second Slack client with its own token. His words: "toolkits can have a proper mcp proxy object interface where you can redefine the mcp's behavior and interface and they are handed the real one, and then agents dont know the diff, they just read the mcp and find the changed versions." This ticket is that capability, for any server. The Slack toolkit that uses it is the next ticket.

**What**:

- A toolkit says `redefines: { host, tools }`: the host of the server, and for each of that server's tools it changes, `{ kind: "hidden" }` or `{ kind: "changed", to }` naming one of the toolkit's own tools. A tool it does not name is left as the server has it.
- A Tendy searching, describing or calling through `mcp_proxy`, or reading its pinned tools, sees the server as the toolkit shows it. A changed tool keeps the server's name for it and carries the toolkit's words and input. A hidden tool is not there, and calling it is refused as a tool the server does not have.
- Calling a changed tool runs the toolkit's own tool, with the toolkit's own store, judged at the gate like any tool.
- The toolkit's code reaches the server's real tools, the hidden ones too, with `tend.proxied(tool, input)`. No other toolkit, and no Tendy's own hand, can.
- When the machine has no server at that host, or two, `tend.proxied` says which to add or keep under MCP servers in that machine's settings.
- Two toolkits that redefine one host do not load together: the second is refused, naming both.

**Decisions taken while building, for Brian to overrule**:

- `redefines` is a second form of the toolkit declaration with one more field, as `withTools` is on a skill, not a required field on every toolkit. A required field would have touched 90 files and every toolkit kept outside this repo.
- A changed tool is an ordinary tool of the toolkit. It restates the input it takes, in Tend's input language. It does not inherit the server's input, so a field the server adds later is not shown until the toolkit adds it.
- A server is matched by the host of its address, not by the name the person gave it.
- One server for each host on a machine. Two Slack workspaces on one machine would need the call to carry which server it came through.
- The machine's settings still list what the server itself has, so a hidden tool can be pinned there and nothing comes of it.
- A real call the toolkit makes is not judged at the gate again. The Tendy's call was judged twice already: as `mcp_proxy.call`, and as the toolkit's tool.

**Not covered**: a program that holds its own connection to the same server (Claude Code's Slack plugin, for one) still reaches it beside Tend's. Brian ruled on 9 Dec that Tend leaves the person's setup as it is and such a conflict is the person's to resolve, so Tend neither refuses those calls nor takes the connection out ([SLACK-04](04-a-tendy-reads-the-thread-and-the-channel-before-it-sends.md)).

**How it is proved**: `apps/daemon/src/mcp-proxy/toolkit.test.ts` runs a test toolkit over the fake MCP server: search, describe, the pinned list and the call each show the changed tool and never the hidden one; the changed call runs the toolkit's tool and reaches the server with what the tool sent; the settings listing stays the server's own; a toolkit that redefines nothing is refused the real tools; no server and two servers each say what to do. `packages/tend/src/toolkit.test.ts` covers the declaration and its refusals, `packages/tend/src/tend.test.ts` whose hand may call a real tool, `apps/daemon/src/registry/index.test.ts` two toolkits on one host.

**Ref**: Brian, 9 Dec 2026, in the session that reworked Tendy's Slack voice. Slack through the proxy is AFTER-197.

## Comments

- 9 Dec 2026: on main as e3e76dcdbf, with a fix after it, 76de7709fe: a toolkit declared from a defined one carries `redefines` as null and was refused, which the landing lane's full suite caught in two settings tests. Null now redefines nothing.
