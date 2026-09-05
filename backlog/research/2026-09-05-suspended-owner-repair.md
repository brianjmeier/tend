# Suspended remote owner prerequisite repairs

2026-09-05. Bounded repair of the four checkpoint findings; no new SDK verbs or
ownership ledger schema. Administrative completion and integrated review remain
with the lead.

## Decisions and evidence

1. A suspended-only ledger now starts the existing per-machine supervisor in the
   background. Canonical machine lookup happens inside its deployment attempt;
   local readiness does not await an offline host. Recovered snapshots restore
   session routing and attachment, while suspended contexts gain no active
   declaration or context route. The regression held lookup across `ready()`,
   then recovered a retained session and verified zero controller RPCs. Before
   the repair the retained machine/session was absent.
2. Context hosting now arbitrates all source and durable ownership claims before
   suspending an SSH owner. The regression presents a local replacement and a
   simultaneous second same-ID source: the frozen remote claim survives without
   suspension/removal. Removing the duplicate permits exactly one suspension.
   Before the repair suspension occurred during the collision.
3. Snapshot merging recognizes explicit remote suspension as history-only.
   Ordinary removed/unavailable remote contexts with retained sessions remain
   claimants when another machine declares the ID. Regressions first demonstrate
   ambiguous routing, then explicit suspension resolves it. The pre-existing
   local unavailable-history behavior is preserved. Two regressions failed under
   the earlier broad exception; all merger tests now pass. The routing fixture
   for authorized local replacement now uses explicit `suspendContext`.
4. Source reconciliation includes suspended entries. Deletion or resumption at a
   different machine/path retires the old controller through normal removed
   `host.sync` followed by `host.activate`, then durably removes the ledger entry
   before publishing the replacement. Validated local source identities also
   cross the internal reconciliation seam: changing local A to B in the same
   source retires suspended remote A even though the directory remains present.
   Suspended custody remains absent from active ownership and routing APIs. Offline or failed retirement retains
   custody. Real durable-ledger tests cover delete and relocate, offline startup,
   restart, remote retirement failure, successful retirement with persistence
   failure, and retry. Persistence retry does not repeat the completed remote
   tombstone for the same ownership generation. All three delete/relocate/local-identity-change cases failed before repair.
   The hosting regression also verifies that a changed local identity reaches
   reconciliation while its last-good local activation remains until reload.

## Changed paths

- `apps/daemon/src/contexts/context-hosting.ts` and its test.
- `apps/daemon/src/machines/remote-context-ownership.ts`.
- `apps/daemon/src/machines/remote-contexts.ts` and its test.
- `apps/daemon/src/machines/remote-routing.test.ts`.
- `apps/daemon/src/state/snapshot-merge.ts` and its test.
- This report. The lead owns contract/ADR updates.

## Verification

- `bun test apps/daemon/src/machines/remote-contexts.test.ts apps/daemon/src/machines/remote-ownership.test.ts apps/daemon/src/state/snapshot-merge.test.ts apps/daemon/src/machines/remote-routing.test.ts`: **149 pass, 0 fail, 656 assertions** on Bun 1.3.2 before the local-ID follow-up.
- Final Bun 1.3.5 run adds `remote-machine-supervisor.test.ts` and the local-ID
  regression: **172 pass, 0 fail, 834 assertions**.
- `bun test apps/daemon/src/contexts/context-hosting.test.ts`: **89 pass, 0 fail, 560 assertions** on Bun 1.3.5 after the local-ID follow-up.
- `bun run check-types:core`: pass.
- `bun run check-deps`: pass, 307 modules.
- `git diff --check`: pass.

Local Unix socket tests passed with the required host permission. No failed test
was waived. The four focused repairs introduce no separate retry loop or resource
owner. Full integration, external review and acceptance verification are outside
this bounded assignment; no remaining product question was identified here.
