# SDK-10 — What belongs to Tend's core, not to a user's configuration

ID: SDK-10
Status: needs-triage
Type: task
Priority: unprioritized
Blocked by: none
Spec: [SDK generality](../spec.md)
Project: [Stations](../../stations/spec.md)

## Problem

Brian's setup (`examples/contexts/brian`, the snapshot of `~/dev/ai-sharing/brian-setup/tend`)
carries whole features that every Tend user would want and no user should have to write: the
Worker desk with its file explorer and file door (`contexts/workers/desk/`, 1,256 + 335 + 223
lines), the conversation surface a worker wears (`conversation-pi.tsx`), the workflow board and
its plan diagram (`contexts/workers/workflows/`), and beneath them a shared `lib/` of 94 modules
of which a good part is not "Brian's workflow" at all but generic machinery — durable files,
ledgers, asks, a group-by, a pluralizer, a session finder, a rename. After the 2026-09-20 passes
the lib is "what two or more of Brian's contexts share"; the next line to draw is "what every
station shares", and that line is Tend's — the SDK, the kit, or the daemon. A user configuring
Tend should write their workflow, not a chat pane.

Brian's ruling (2026-09-20): "move things to Tend's core and outside of user config … the chat
interface and the board, and the file explorer … include an audit phase to also check for more
… both full features … and/or primitives that might be general enough and we can move to the sdk."

## Outcome

Two lists, then the moves. After this ticket a new user's stations directory holds only what is
theirs (which repositories, which machine, which rules), the shipped Workers station
(ST-03/#270) is small because the desk, the conversation and the board it uses are the kit's,
and `examples/contexts/brian/lib` is short enough to read in one sitting.

## Phase 1 — the audit (this ticket's first deliverable, a table on this ticket)

Walk every file under `examples/contexts/brian/{lib,contexts/*}` and classify it in one of four
rows, with the evidence (who imports it, what it knows about Brian):

| row | test | destination |
| --- | --- | --- |
| **feature** | a whole surface a person uses, with no Brian-specific rule in it (the desk's file tree, the file door, the conversation pane, the plan diagram, the monitors strip) | `packages/kit` (view) + `packages/tend` (verbs) + daemon where a host-side seam is missing |
| **primitive** | a small generic mechanism any station would re-spell (a durable file, a ledger, a pluralizer, `groupBy`, find-or-create-session, session rename, open-outside, asks, delegate-requests) | `packages/tend` (or `tend/kit` for view-side ones) |
| **workflow** | Brian's rules, vocabulary or providers (landing judgment, lane naming, the six hold criteria, prs settings, github budget, managed repositories) | stays in the user's configuration |
| **provider** | code that speaks one external tool (gh, linear, gcloud, pi on the devbox) | stays, behind the provider interface Brian asked for; a candidate for CFG-05 credentials |

Known starting candidates, to be confirmed by the audit, not assumed:

- feature: `contexts/workers/desk/{worker-desk,desk-file-tree,desk-file-door,desk-cue-renderer,desk-arrangement,desk-transport,desk-attachment,desk-answers,desk-standing}` — the desk; `contexts/workers/conversation-pi.tsx` — the conversation; `contexts/workers/workflows/{workflow-panel,plan-diagram,node-panel}` — the board; `contexts/workers/monitors/*` + `lib/monitor-runtime.ts` — monitors; `contexts/workers/folders/*` — folders as a generic grouping of sessions; `lib/ask-answer.tsx` + `lib/asks*.ts` — asks as rows.
- primitive: `lib/durable-file.ts`, `lib/ledger.ts`, `lib/text.ts` (`countWord`), `lib/group-by.ts`, `lib/find-or-create-session.ts`, `lib/session-rename.ts`, `lib/session-continuation.ts`, `lib/lane-session.ts`, `lib/open-outside.ts`, `lib/requests.ts` + `lib/delegate-requests.ts` (SDK-08 already files the inter-context request), `lib/board-actions.ts` + `lib/board-authoring/*` (SDK-09 already files these), `lib/private-state.ts`, `lib/decode.ts`, `lib/slot.ts`, `lib/card.ts`, `lib/search-fields.ts`, `lib/display-name.ts`, `lib/lanes/*` (the store, memory, tree — a lane is "a session working a subject", not a Brian idea), `lib/babysit.ts` (the protocol, not the PR rules).
- workflow: `lib/landing-judgment.ts`, `lib/lane-naming.ts`, `lib/prs-settings.ts`, `lib/workflow-profile.ts`, `lib/profile-workers.ts`, `lib/managed-repositories.ts`, `lib/model-route.ts`, `lib/model-catalog.ts`, `lib/worker-brief.ts`, `lib/delegation-admission.ts`.
- provider: `lib/github*.ts`, `lib/devbox-agent.ts`, `lib/tunnel-requests.ts`, `contexts/workers/gcloud-*.ts`, `lib/managed-command.ts`, `lib/managed-workspaces.ts` + `workspace-*.ts` + `clone-*.ts` (a managed clone is generic; the catalog is not — split).

For every "feature" row the audit answers: what daemon seam it needs that does not exist (the
desk today reads files through `desk-backend.ts`'s own transport; the conversation pane wraps
pi's JSONL — CFG-02's boundary), and what of it is really Brian's (the desk's cue language? the
folder names?). For every "primitive" row: the two-or-more stations that spell it, and the
name it takes in the SDK.

## Phase 2 — the moves

One PR per feature, primitives batched by module; each move: the kit/SDK gains the thing with
its tests, the setup's copy is deleted and its importers switch, `examples/contexts/brian`
shrinks by that much, the collector test (`source-collection.test.ts`) stays green, the
context-view surface table promises the new kit exports (alpha gates). The shipped Workers
station (#270) is retargeted at the kit's desk/conversation/board as each lands.

## Acceptance criteria

- [ ] The audit table on this ticket: every file under `examples/contexts/brian/{lib,contexts/*}` in one of the four rows with its evidence; the "feature" rows name the missing daemon seam; the "primitive" rows name two stations that spell it.
- [ ] Brian has ranked the feature rows (the desk, the conversation, the board first unless the audit says otherwise) and struck the ones he wants to keep as his.
- [ ] One ticket per feature move filed under the area it lands in (desk → `backlog/desk`, conversation → `backlog/chat-surface`, board → `backlog/whiteboard`), primitives as SDK-11+ batches; SDK-08 and SDK-09 adopted rather than refiled.
- [ ] After the moves: `examples/contexts/brian/lib` under 40 modules; no `.tsx` under `contexts/workers/desk` that is not Brian's own cue language; the shipped Workers station's transfer snapshot is under half its 2026-09-20 size.
- [ ] Nothing moved carries a Brian-specific sentence, repository, host or model into the SDK — the audit's "workflow" row is the fence.

## Comments

- 2026-09-20 — Filed from Brian's ask during the #270 rework. The lib simplify passes and the
  eviction of workers-only lib (PR #269) made the line visible: `lib/` is 85 modules after
  the eviction and most of what remains is either generic or a provider. The audit is the
  first deliverable on purpose — the last pass that "knew" what was generic moved a
  `Rule/Section` walker into the SDK and Brian refused it ("has no semantics"); the fence is
  the test in the table, not a feeling.
