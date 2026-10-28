# UPK-243 — A tools listing in an unchanged world answers from caches keyed on what it depends on, and the Mac stops re-reading the devbox's catalogue on every listing

ID: UPK-243
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-348 (report 204). On alpha.190 the dev-brian daemon's main thread was 51–104% busy each minute. The R-335 tally named the top callers: `tools` from station "safety" ×12–36, unattributed `tools` ×10–39, `stations.actions` ×10–39, and `tools` from "workers" and "prs". This Mac showed the same pattern: `tools from station "upkeep" ×10` at 61% busy.

What a listing cost:

- An agent `tools` call (`apps/daemon/src/transport/procedures.ts`, `procedures.tools`) ran `sessions.agentReach` every time. That runs the station's `sessionCapabilities` and mail-policy closures, which can read station files (the Workers roster, the Upkeep file). It also reads the grant store, mints or revokes grants, and re-projects every agent and action tool schema. Nothing was cached, even though the daemon's own tool-list feed already names what the list depends on (`agentToolInputsOf`: the session's surface, its grant generation, the station activation and the station sources).
- A session's catalogue was computed up to three times per real change: the daemon feed's peek, then `tend mcp`'s peek after the `changed` frame, then the client's `tools/list` after `list_changed`.
- On a home daemon with remote machines, every agent listing called each machine's `tools` and `stations.actions` (`apps/daemon/src/machines/remote-routing.ts`, the `agentDiscovery` branch). Those are the devbox's unattributed `tools` and `stations.actions` callers: they matched ×25 for ×25 in the 22:11 tally line.
- Pi and Claude Code list only on connect and on `list_changed` (Pi's `extensions/mcp/runtime.js`). The client never lists per tool call. `tend mcp` still answered every `tools/list` with a daemon read.

`sessions.archived` is a map over the in-memory state document. It was left as it is: its cost is encoding, and a memo would still have to copy every entry.

## What

- `buildProcedures` takes a required `agentToolInputs(sessionId)`. The sidecar passes the same `agentToolInputsOf` the tool-list feed uses. An agent `tools` call answers from a per-session catalogue keyed on the caller's station and those inputs, so an unchanged world neither re-declares capabilities nor rebuilds schemas. A station reload, policy or grant change, move, or summary change changes the key, and the next listing rebuilds. A shown listing still notes `noteToolsListed`/`noteActionsListed`. Calls still re-declare capabilities at admission, so state-driven grants stay current where they are used.
- Remote discovery on the home daemon keeps each machine's last catalogue and its station sources (`agentToolSourcesOf`: actions, action fingerprint, frame and view of the machine's stations). It re-reads that machine only when those sources change, or after a failed read.
- `tend mcp` answers `tools/list` from the catalogue it last read, until the change feed says something changed. A read that overlapped a change is not trusted.
- The busy tally names three new loads: `catalogue builds`, `capability declarations` and `remote catalogue reads`. The next tally shows where a listing spends its time.

Tests:

- `procedures.test.ts`: two listings in an unchanged world build once; after a reload the next listing shows the new action.
- `mcp.test.ts`: five tool calls and re-lists read the catalogue once, and a reload reads it again.
- `remote-routing.test.ts`: an unchanged machine is read once, and its published reload reads it again.
- Already covered: a board change that leaves a session's catalogue alone sends it no `list_changed` (`daemon-server.test.ts` "…an unrelated board move…says nothing", and `mcp.test.ts` "a board change that leaves the scope alone is not announced").

Size: install. After install the keeper checks the dev-brian tally: `tools` in single digits per minute, and the idle main thread under 20%.

## Comments

- Landed in the commit that adds this ticket.
