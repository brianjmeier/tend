# 14 — Agents hold the SDK

Status: ready-for-agent
Blocked by: 09, 10
Plan: §5 (direct reach, how agents hold it), §7 (tools route), §2
(Credential, Program adapter)

The derived tool surface, scoped by identity.

## What must be true

- Tool schemas written once as data beside the `Tend` interface and
  pinned equal to it by test — one list read twice (§12).
- `tools` answers the caller's scoped subset: direct reach (own card
  slot, kill self, owning context's commands — resolved at call time)
  plus command tools from their declared `input`.
- The daemon stamps each write into its author's slot and enforces
  reach from the token; a call without a token is the user (every verb,
  every context).
- The pi program adapter salvaged from the archive: reads the
  credential, registers the tools, watches the stream, re-registers on
  move.
- The agent slot wears the hand end to end (12's convention, proven
  from a real agent write).
- `curl --unix-socket` remains a complete integration — asserted by a
  test speaking raw wire with only the credential.
