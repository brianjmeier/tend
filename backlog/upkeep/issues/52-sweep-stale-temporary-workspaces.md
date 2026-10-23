# UPK-52 — Tend sweeps its own stale temporary workspace folders (.spare-*.tmp, .<slot>-remove-*.tmp)

ID: UPK-52
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-111 (report 34): workspace roots on the devbox held days-old
`.spare-*.tmp` and `.<slot>-remove-*.tmp` folders, each a full checkout, left
when a clone, spare preparation or removal was interrupted (a kill, a failed
`rm`). `list` keeps only UUID slots and the spare trim matches only the spare
stand, so nothing ever looked at them. Brian deleted 3 by hand.

## What

- `WorkspaceStorage` owns temporary names: `temporary()` holds the path it
  names until `remove()` of that path settles, and `abandoned(root, olderThanMs)`
  lists root entries matching the `temporary()` name pattern (kept beside it)
  that are directories, not held in this process, and whose mtime is older than
  the cutoff read from the injected clock.
- `pruneSpares` (called at each Workers reconcile) trims spares, then sweeps
  temporaries abandoned for over 1 hour inside the spares' exclusive lock.
- UUID slots, the spare stand and other names are never touched.
- Size: reload.

## Comments

- Landed with the commit "fix(workers): pruneSpares sweeps temporary workspace
  folders abandoned for over an hour" (size: reload).
