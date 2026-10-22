# UPK-07 — Workers in a workflow stage find next/leave, get the database actions their stage needs, and can delegate

ID: UPK-07
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Workers in the same workflow stage behaved differently (R-21; R-13, R-14,
R-15). Some Claude Code Workers concluded they had no Tend tools and could not
take the arrow, because Claude Code holds MCP tools behind tool search and
nothing in their presence or brief said so. A tool-list change notice was lost
for good when the daemon's re-read failed, and the MCP bridge armed no retry
when its re-read after a board change failed. A stage brief that needed a
Pantry lease had no `database`/`releaseDatabase`. A stage Worker that
delegated was refused "The parent session … is not in the station 'workers'",
because Workers passed a supervisor it reaches only through a hosted stage as
the spawn's parent.

## What

- Claude Code's presence (`claudeCodePresenceFor`) says Tend's tools are
  `mcp__tend__…` and may wait behind tool search: search "tend" before
  concluding a Tend action is missing.
- The daemon's tool-list feed keeps a failed read's change pending and retries
  it with capped backoff through the injected timers; the first good read after
  a failure counts as changed.
- `tend mcp`: a failed re-read after a board change sets `owed` and chases,
  as a timed-out `tools/list` already did.
- Node stations grant `actions.workers.database` and `releaseDatabase`.
- The stage brief names `actions.workers.next` / `leave` and their Claude Code
  names, and says to search tools for "tend" when they don't show.
- `StationProps.sessions[].hostedIn` names the hosted station a session stands
  in when it is not the station's own. Workers' `parentOf` leaves the parent
  out for such a supervisor, which stays the Worker's roster supervisor.

## Comments

Fixed by the commit containing this ticket, `fix(workers): stage Workers find
next/leave, get database actions and can delegate` (daemon, SDK and station
code; install). Mirrored into ai-sharing's workers station folder.

The spec named only `parentOf`, but station code could not tell its own
sessions from hosted ones, so the daemon now says which station each hosted
session stands in. `stations/prs/properties.test.ts` "gating it on GitHub's
owed-fix facts" now has the 30 s budget its sibling model-mining test already
had: it took 4.9 to 7.2 s and failed against the 5 s default when the machine
was busy, on clean `main` too (separate commit).

Red then green: `tool-list-feed.test.ts` (new, 4), the `mcp.test.ts` chase
test, `agent-guidance.test.ts`, `workflow-node-tree.test.ts`,
`workflow-actions.test.ts`, `worker-launch.test.ts` and
`station-hosting.test.ts`'s hosted-sessions test.
