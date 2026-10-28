# UPK-230 — A station's actions stay in a session's tools when a catalogue read fails

ID: UPK-230
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-337. A PRs Worker on dev-brian used `actions.prs.report` all session. By ~18:45Z, about 15 minutes after its last good report, the whole `actions.prs.*` group was gone from its tools, while the devbox daemon was saturated (R-335). It finished a rebase and could not file it. The Mac logged "remote action discovery could not read a machine's catalogue" many times.

In `apps/daemon/src/machines/remote-routing.ts` the agent `tools` listing remembered a machine's last good catalogue, but only for `REMOTE_DISCOVERY_STALE_MS` (10 minutes). After that, a failed read (timeout or closed connection) listed no remote actions. A machine whose client was gone had its remembered catalogue deleted at once. So a read failure looked like "these actions no longer exist".

## What

- A failed or unreachable catalogue read is not absence. The session keeps the machine's last-known actions for as long as the machine is configured, with no time limit, and the daemon state report notes them as stale. The 10-minute limit is removed, and a gone client no longer forgets the catalogue.
- A group is dropped only on a positive answer: the machine answers without the action, the station unloads or moves (its owner in the merged view changes), or the machine is removed.
- A call to a last-known action is routed to the station by its owner, as before, so it succeeds when the station answers.
- `tools/list_changed`: `tend mcp` already re-reads the catalogue on every board change and sends `notifications/tools/list_changed` when it differs, and a remote station unloading changes the merged view. No new path was needed. A failed read no longer changes the catalogue, so a group that never left is not announced as returning.
- Calls to a truly vanished action now answer with what to do: "The station "x" is not running. It is unloaded, or reloading after a change; its actions return when it loads again, so retry shortly, and tell the person if it stays down." and "… has no action "y". Its code no longer offers it; list your tools again to see what it offers now, and tell the person if the work needs it." The "does not exist" in the report came from the Worker's code-mode client, not from Tend.
- Tests (`remote-routing.test.ts`, `station-hosting.test.ts`): a timeout 15 minutes and a day after the last good read still lists the actions; a closed connection keeps them; recovery changes nothing and announces nothing; an unload drops the group and fires a merged-view change while reads fail; a machine that answers without the action drops it; a stale action call returns the station's answer; the new refusal sentences.

## Comments

Landed in the commit carrying `R-337 · UPK-230`. Size: install (daemon only; no station code changed).
