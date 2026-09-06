# CB-02 — Let authorized workers create and immediately use contexts

ID: CB-02
Status: ready-for-agent
Type: task
Priority: high (core product motivation)
Blocked by: none
Spec: Context authoring by people and workers (broader integration backlog; not included in this bounded PR)
Success: Scoped completion proof and evidence gate (broader integration backlog; not included in this bounded PR)

## Problem

A worker may need a context that does not exist yet. Limiting collaboration to
the user's pre-created contexts loses the original motivation: workers should
be able to construct useful contexts during work when their current context
exposes tools for doing so.

## Outcome

An ordinary worker invokes an action supplied by its context, creates ordinary
context source on disk, observes successful discovery/activation, and immediately
uses the resulting context through authorized actions. The example demonstrates
both moving the same session and spawning a distinct one.

Ephemeral means created as needed and optionally removed later. It is not a new
context kind, an in-memory-only object, a time-to-live policy or a workflow run.
The authored code/user decides whether to keep it. Brian's personal Workers
configuration should allow every worker to act as a context builder; Planner
should not expose that creation action. These are configuration choices, never
branches on context names in Tend.

## Primitive plan and explicit checkpoint

Approved on 2026-09-05: [one context-load operation](../primitive-proposal.md),
covering first activation and replacement of source already written by authored
code: `tend.contexts.load`. Brian accepted this verb; proceed with
its bounded proof and implementation without asking for the same approval again.
Update the product contract, catalogue and caller projections together.

Brian then approved design A in the [remote-source amendment](../primitive-proposal.md):
source machine/directory are explicit; the Mac pulls a captured devbox source
snapshot, publishes the authoritative local copy and uses normal sync/activation
for the declared execution machine. This scoped publication is approved, including
the round trip when execution is also on the devbox. Resolve exact API types and
transport integration within that boundary; do not ask for the same approval again.

Reuse existing public capabilities and hosting owners. Present Brian with any
additional missing neutral capability, its proposed API, authority, lifecycle and failure
behavior, and why an authored helper or existing primitive is insufficient.
**Every new SDK verb requires Brian's explicit approval before implementation.**
Do not evade that checkpoint through a privileged endpoint, implicit permission
or an agent-only alternative surface. Existing user-only reload authority must
not be silently broadened. This is approval of Tend's primitive design, not a
mandatory human prompt for every context creation once the author has allowed it.

| Operation to prove | Current foundation | Research requirement |
| --- | --- | --- |
| Write a new context | Trusted authored actions and ordinary files; discovery compiles context source. | Reuse copy-owned authoring helpers with explicit destination and collision handling. Prove the intended local/remote configuration owner. |
| Publish remote-authored source | Existing managed connection, source snapshot collection and forward sync are foundations; reverse publication is new. | The Mac pulls an immutable devbox snapshot, commits the canonical source with conflict checks, then uses normal sync/activation. Preserve caller scope and replay-safe recovery. |
| Activate/use a new context | Discovery/hosting already handle first activation. | Observe successful runtime readiness and exact identity before routing work; file-write success alone is insufficient. |
| Edit/reload a context | Existing host reload and view affordance use fingerprints/receipts. | Implement the approved context-load primitive using these owners. Preserve declared authority and prove the worker-through-authored-action path; do not expose raw user-only reload to agents. |
| Move or spawn work | Existing scoped actions, move and spawn primitives. | Wait for a usable destination; preserve conversation identity for move and distinct identity for spawn. No implicit permission inherited from having created a context. |
| Keep/remove created context | Ordinary source plus existing hosting/resource lifecycle. | Let authored code choose retention; preserve sessions and cleanup ownership on removal. No automatic workflow garbage collection. |

## Acceptance criteria

- [ ] Demonstrate an allowed Workers-like context and a Planner-like context
  without the creation action. Tool availability follows configuration, not a
  core role/name rule. New contexts expose only their own declared actions.
- [ ] Start with no destination context. An existing worker creates it on the
  fly, waits for real activation, then uses it without restarting Tend or
  requiring the human to preconfigure the destination.
- [ ] Include a devbox worker while authoritative context source lives on the
  Mac. Identify source machine, configuration owner and execution machine
  explicitly; prove approved source delivery and readiness without pretending
  the worker's filesystem is the Mac's or directly editing deployed cache files.
- [ ] Prove design A's complete devbox → Mac source publication → devbox
  activation path through the existing managed connection without reverse SSH
  access or an open renderer. Keep source commit and activation receipts distinct.
- [ ] Recover interruption before/after publication and activation without
  duplicate contexts or unrelated source overwrites. If the Mac is unavailable,
  keep the operation pending or fail honestly; never switch source authority.
- [ ] Demonstrate both a move into the new context and a spawn through its
  allowed action; preserve identity and original resource ownership correctly.
- [ ] Edit the new context and apply its source change through the proven or
  explicitly approved reload path. Context code decides effects on current workers.
- [ ] Test invalid/partial source, duplicate names/IDs, activation failure,
  concurrent creation/retry, reload failure and unavailable remote hosting.
  Never route to a guessed identity or label a failed build ready.
- [ ] Keep a created context for reuse and remove an unnecessary one through
  authored behavior; show existing session/resource consequences honestly.
- [ ] Verify the path initiated while the human observes/steers from phone,
  iPad or desktop. Execution and source ownership stay daemon-side.
- [ ] Share authoring/preview/guidance with CB-01 and CA-02/03/04; ordinary
  workers do not have to launch a special builder session to gain this ability.

## Evidence and delivery

[Host reload authority](../../../apps/daemon/src/transport/procedures.ts:484),
[hosting and discovery](../../../apps/daemon/src/contexts/context-hosting.ts),
and the authored reload ADR (broader integration documentation; not included in this bounded PR)
establish the present foundations and user-only boundary. This source review
does not prove the full worker path already exists.

Coordinate the initial primitive proof with WF-01 and runtime/configuration
owners in pass 0; implement approved gaps once under the shared integration
owner. WF-02/03/05 and CB-01 consume the result. Fable builds frontend pieces,
Codex owns primitive research, integration and independent verification.

## Comments

> *This was generated by AI during triage.*

2026-09-05 — Brian emphasized ephemeral contexts and personally configured
worker-as-builder tools. Every new Tend verb must be planned and approved by him.

2026-09-05 — Brian approved load, then selected A for remote source ownership and
transfer. Both design approvals are recorded in the primitive document.


2026-09-05 — Bounded backend local-create slice: the catalogue, trusted context
handle and user RPC now share `contexts.load`; direct agents must use an authored
action. Captured admissions and activation receipts survive retry/restart, with
one global finite inventory and pre-discovery reservations. Source replacement,
remote source and SSH execution explicitly refuse. Tests cover actual compiler,
hosting, SDK/action/RPC, lease retirement and restart recovery. This does not
close this ticket: coordinated multi-file authoring, replacement, remote
publication, worker continuation and actual client workflows remain unproved.

2026-09-05 — Bounded backend local replacement now uses the existing
`contexts.load` operation with `expectedContextId` and `expectedSourceDigest`.
The public service preserves full request binding, boot reservations, historical
receipts, origin ownership, and one shared admission budget. Tests cover real
replacement and no-op activation, failed builds/views, interruption and pin
repair, authored self-replacement with handle revocation, and retry through the
same user RPC invocation. Fresh expectation mismatches refuse before source
capture/admission; raced proven refusals retain their terminal result and release
custody for corrected requests, including after restart. Direct agent calls
remain refused. See the [local replacement proof](../../research/2026-09-05-context-load-local-replacement.md).
CB-02 remains open: coordinated multi-file authoring, remote publication,
move/spawn continuation, and actual client workflows still need their own proof.

2026-09-05 — The approved remote round trip now has an isolated two-process
backend proof using a real remote sidecar and a configuration daemon over the
existing managed channel abstraction. Trusted remote actions supply an intended
manifest; origin custody survives an offline configuration owner and source
removal. The canonical journal publishes the retained bytes and records the
actual execution host receipt. Tests cover lost acknowledgement, both daemon
restarts, changed intent/bytes, SSH→SSH replacement, identical-generation reuse,
SSH→local→SSH handoff, and recovery after remote retirement before source exchange.
See [the round-trip evidence](../../research/2026-09-05-remote-source-publication-round-trip.md).
CB-02 remains open: this is not actual Linux SSH/packaged-artifact proof, a real
worker move/spawn demonstration, or the phone/iPad/desktop authoring workflow.
