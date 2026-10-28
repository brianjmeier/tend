# UPK-222 — A devbox call that times out names the devbox and the procedure, never "no daemon"

ID: UPK-222
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-328 (report 195). Sending resume mail to devbox sessions with `sessions.send` (MCP) and `tend send` answered "no daemon at …/dev.michiadas.tend/tend.sock — is Tend running?" 27 times while the Mac daemon was ready, and 8 of the 9 mails were delivered. The Mac's forward to `brian_theoai_ai@dev-brian` missed its deadline and raised `MachineUnavailable` for the devbox, but a stamped call turned it into a bare `ProcedureInfrastructureFailure` message on a 500, and the caller's channel read every 500 as its own machine (`local`) unavailable, which `refusalOf` speaks as "no daemon". `sessions.send` was never retried across a deadline though its `requestId` makes it idempotent.

## What

- `MachineUnavailable` carries what it waited for (`waited: {procedure, ms}`); with reason `deadline` it says "<machine> didn't answer <procedure> within <N> s; it may have been done — retry with the same requestId" (`machineDeadlineMessage` in `product-copy.ts`, the one wording owner; CLI, MCP and hook speak it through `refusalOf`). The channel client stamps its own deadline failures with the procedure and the per-attempt wait.
- The wire keeps the machine: a machine failure answers `{code: "machine-unavailable", message, machine: {id, reason?, waited?}}` — 500 for a stamped call (nothing retained) and 400 for a plain one. Remote routing keeps the failure as the infrastructure failure's cause. The channel client decodes `machine` on either status into `MachineUnavailable` for that machine, so a local socket that is really missing is the only "no daemon".
- `sessions.send` with a `requestId` is retried once with the same input across a reconnect or a deadline (`rpc-reads.ts`); a send without one is not. Reconnect retries only fire for the client's own machine's failures.

Tests: `daemon-server.test.ts` (a forwarded deadline reaches the caller's channel as the remote machine's, both stamped and plain; the machine-unavailable wire shape), `daemon-channel-client.test.ts` (a send that times out once is retried with the same requestId and answers success; a send never answered fails naming the machine, procedure and wait; no requestId, no retry), `cli.test.ts` (the CLI line names the machine and procedure, never "no daemon"; an unreachable machine says so by name; no socket still says "no daemon").

Size: install.

## Comments

- Landed in the commit that adds this ticket.
