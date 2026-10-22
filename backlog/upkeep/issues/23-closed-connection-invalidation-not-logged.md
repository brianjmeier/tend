# UPK-23 — An invalidation of an already-closed machine connection is not logged as a second failure

ID: UPK-23
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

R-57 (report 4): after a transport failure on a remote machine, the daemon
log said the transport "could not be invalidated after a failure" with
`MachineUnavailable`, a second error that hid the first. `invalidateMaster`
rejects `MachineUnavailable` when the connection is already closed, when
there is nothing left to invalidate.

## What

- `forwardTransportOver` (`apps/daemon/src/machines/remote-stations.ts`)
  drops `MachineUnavailable` for its own connection when invalidating after a
  failure and reports every other error. `invalidateMaster` is unchanged;
  its other callers rely on the rejection.
- `remote-stations.test.ts`: an invalidation that rejects `MachineUnavailable`
  adds no report line, while another error is still reported.

## Comments

- Landed in the commit that adds this ticket.
