# UPK-53 — A clone Tend cannot verify is kept with the reason it failed, not stuck as "could not verify: not owned state"

ID: UPK-53
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-112 (report 35): disposing of slot 22da4fb4 failed with "could not verify
the checkout: The managed workspace is not owned state". `inspectCleanup` ran
`readOwnedMetadata` and `assertCheckout` outside its try, so `SLOT_ERROR`
escaped, and clone disposal wrapped it as `couldNotVerify`. The message named
no cause and no fix. It also compared the recorded origin against the current
catalog, so a catalog edit made after the clone was created blocked cleanup.

## What

- `verifyOwnedClone` (`lib/workspace-metadata.ts`) runs inside
  `inspectCleanup`'s try and answers the owned metadata or a retention from
  `UNVERIFIED` (`lib/clone-retention.ts`): metadata missing, metadata
  mismatched, metadata permissions changed (`chmod 600 <path>`), repository no
  longer managed, checkout missing, checkout permissions changed
  (`chmod 700 <path>`), checkout owned by another user, `.git` is not a
  directory. The clone is kept with that reason (`Clone kept · <fragment>`).
- Cleanup checks the checkout's origin against the metadata's own recorded
  origin, not the catalog's current one. The catalog still decides which
  repositories are managed when a clone is made.
- An unverifiable clone is never removed: `remove` throws
  `WorkspacePreservedError` and the clone stays on disk.
- Kept conservative: a clone whose repository left the catalog is kept
  ("repository no longer managed"), not reclaimed.
- Tests: `lib/managed-workspaces.test.ts` covers group-write permission,
  missing and mismatched metadata, a `.git` worktree file, a missing checkout,
  and an SSH→HTTPS-style catalog origin change that is still reclaimed.

## Comments

- Landed in the commit that adds this ticket (fix(stations): keep an unverifiable clone with the reason it failed).
