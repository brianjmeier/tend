ID: AFTER-103
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Any Tendy can manage tickets, whatever tool holds them

**Why**: 30 Nov, on the plan for his pull requests: "I'm also noticing we are missing the backlog integration we had before. That should be a toolkit that replaces what the Backlog Station did so any tendy knows how to manage tickets regardless of what mangment tool we use." The Tickets toolkit on main reads a team's open tickets as plan rows, lists the projects the key's owner leads, files a flake or follow-up, and says which named tickets closed. A Tendy cannot read one ticket whole, search, comment, change a ticket's state or text, or create a ticket that is neither a flake nor a follow-up, and every tool's words say Linear.

**What**: The old station already had the neutral shape: `TicketSource { list(filter) · read · search · facets · index · comment · create · update(id, patch) }` with Linear as its one adapter, on `origin/backup/main-before-gardens` under `examples/stations/brian/stations/backlog/sources/`. Bring that interface into the Tickets toolkit as its tools, with Linear as the adapter behind it, so a tool's says names tickets and never the tool that holds them. A write says what it changed. What the station kept beside Linear (a spec session, a proposal held for a press, a mute) is not part of this ticket.

**How it is proved**: The adapter's recorded answers from the old station's fixtures, sanitized as they are, drive tests of each tool through the toolkit's own interface; a second adapter kept in memory passes the same tests, which is what proves the tools do not depend on Linear. A Tendy on the cheapest model, given only the toolkit, reads a ticket, comments on it and moves its state on a scratch team.

**Ref**: FD-R233. Not started: he rules first on whether this waits for his pull request test or comes before it.

## Comments
