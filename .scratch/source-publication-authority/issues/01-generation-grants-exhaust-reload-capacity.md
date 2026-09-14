# Publication authority generations exhaust context reload capacity

ID: SPA-01
Status: needs-triage
Type: bug
Priority: proposed high — observed daily-driver reload blocker
Created: 2026-09-13
Area: Core stability / remote context hosting
Related: [Remote source publication custody](../../../backlog/research/2026-09-05-remote-source-publication-custody.md)

## Problem

Repeated context generations accumulate publication grants until the authority's
256-entry bound prevents further context reconciliation. Valid context source
cannot activate, and the user sees a generic hosted-transfer/reload failure that
can look like a compilation error. Restarting retains the full authority file;
removing the Profile context does not release these grants.

Observed while syncing the PR context on the installed alpha.26.design2 build,
2026-09-13 local time (2026-09-14 UTC). The PR source passed both actual runtime
builders. The daemon repeatedly logged `Publication authority capacity exhausted.`
The PR frame reported `The hosted context transfer was refused.`

## Evidence at investigation time

- Local authority: 256 issued grants, zero received; only three issued grants
  matched current confirmed remote ownership, for PRs, Workers and Shells.
- Remote authority: 63 received grants, zero issued; three matched the active
  host manifests. The remaining 253 local and 60 remote entries were historical.
- Local canonical context-load inventory and both source-publication custody
  directories were empty. These are point-in-time observations, not permission
  to assume later inventories remain empty.
- Existing remote sessions and an archived session were present. Publication
  grants bind context generations; they are separate from session credentials.
- No authority records were modified, no credentials were rotated, and no
  cleanup/restart was performed as part of this investigation.

## Source pointers

`apps/daemon/src/machines/remote-source-publication-relay.ts`:
`openSourcePublicationAuthority`, `issue`, `accept`, `verify`, `decodeAuthority`.
Both grant arrays are bounded at 256; persistence also has a 1 MiB bound.
The exposed authority API has no prune, compact or revoke operation.

Also inspect remote ownership and activation in
`apps/daemon/src/machines/remote-contexts.ts`, the publication protocol, and
canonical load/origin custody and replay behavior. The explicit bounded,
no-eviction contract is in `docs/rebuild-plan.md`; agree lifecycle/retention
semantics before changing it.

## Desired outcome and investigation scope

Provide a supported, bounded lifecycle and recovery path so ordinary context
updates do not permanently exhaust historical-generation capacity. Distinguish
capacity/recovery failures from source compilation failures with actionable UI
and diagnostic detail. Do not merely raise the limit or silently evict records.

Determine exactly which references retain authority: active and suspended
ownership, admitted/pending loads, remote publication custody, replay and
in-flight activation. Preserve authority identity, credentials, pending work,
recovery guarantees, sessions and archives. An offline peer must not be treated
as proof that it has no outstanding publications.

## Acceptance evidence

- Reproduce exhaustion through repeated generation changes at a small test bound.
- Prove bounded retention/recovery through more than 256 real generation changes.
- Exercise pending publication/load recovery, offline peers, stale generations,
  concurrent issue/accept/reconciliation, and crash/restart around persistence.
- Reclaimed generations cannot authorize new work; retained publications can
  still settle/replay under the agreed contract. Identity never rotates as an
  incidental cleanup effect, and private-file invariants remain enforced.
- Exercise the real two-daemon reload flow: valid new source activates after
  supported recovery, with existing sessions/state preserved and useful errors.

## Comments

Brian requested this ticket on main and asked that the backlog prioritization
task consider it. This ticket records a core issue; it does not authorize manual
runtime-record deletion or prescribe a particular compaction implementation.
