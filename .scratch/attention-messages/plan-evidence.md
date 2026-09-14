# Attention and messages launch lane

Supervisor: `01a09d6d-46b9-7002-8af2-83edd5c331e5`.
Coordinator: `01a09c27-6e97-7581-9014-b8fd1f9aee4b`.
Reviewer: `01a09d43-0f50-7013-bf5f-56f1ec1464cb`.
Worktree: `/Users/brianmeier/.codex/worktrees/3c19/tend`.
Verified clean starting HEAD: `41c5be931eb079b3cf4daf2d8c3848e1e0fec884`.
Canonical tickets/decisions: `/Users/brianmeier/.codex/worktrees/80fb/tend/backlog/`.
Own HR-04, WC-04 and remaining DK-03 trace only. SDK-04 retired; HR-05 deferred.

## Standing boundaries

Unplanned blockers require evidence to Brian and a paused lane, never detour
fixes, expanded scope, weakened checks or design/scalability compromises.
Every delegate receives this rule. Preserve daemon-owned delivery and wakes,
message provenance and compact monitor summaries. No publication grant pruning.
Do not edit canonical shared workflow files or other lanes. Coordinator/reviewer
own any authorized Brian-config test sync. Product edits wait for coordinated
implementation slot and exact shared-path reservations, not renewed product approval.
No PRs exist; PR heartbeat begins when there are open PRs to monitor.

## Resolved prerequisite: UI dependencies

Coordinator assigned implementation slot 1 and approved the first slice's exact
shell paths plus listed test/visual fixtures. Created branch
`codex/attention-remove-native-inbox` at the starting HEAD; no product edits.
Branch creation required the normal sandbox escalation for shared Git metadata
and succeeded. Coordinator authorized feature-branch push/draft PR, never main.

Before writing behavior tests, ran `bun test packages/renderer/src/shell/Shell.test.tsx`
at `41c5be931eb079b3cf4daf2d8c3848e1e0fec884`: **0 pass, 1 fail, 1 error**,
`Cannot find module 'react/jsx-runtime'` from that test file. Expected the current
UI suite to load; actual suite cannot start. The earlier 14 pure navigation
tests passed because they did not require this runtime.

Coordinator reports the same missing-dependency prerequisite in other lanes and
has asked Brian whether coordinator may provision dependencies and resume them.
At that checkpoint, lane paused under the hard-stop contract; no installation, symlink workaround,
product changes, tests weakened or alternate ticket execution. Resumption required Brian's direction relayed by coordinator, received below.

## Inspected gaps and proposed slices

### 1. HR-04 native surface removal (Astra)

Remove Inbox sidebar/phone/rail entry, page, menus and Inbox-specific reply/read
affordances. Preserve ordinary session conversation request answering and authored
actions. Legacy `p:inbox` layout/history must recover to Home without dropping
other tabs, sessions or messages. Do not mutate daemon data in this slice.

Requested paths under `packages/renderer/src/shell/`:
`Shell.tsx`, `Shell.test.tsx`, `Sidebar.tsx`, `Sidebar.nesting.test.tsx`,
`Sidebar.folders.test.tsx`, `tab-id.ts`, `tab-id.test.ts`, `history.ts`,
`history.test.ts`, `InboxPage.tsx`, `InboxPage.test.tsx`, `inbox-model.ts`,
`inbox-model.test.ts`, `clock.test.tsx`.
Also reserve `tooling/visual/src/visual.tsx` for obsolete Inbox preview references.
No design-token edits. Shared Shell reservation must coordinate with configurable
chat. Product documentation amendments need separate exact reservation with
Generic core and Builder lanes; existing architecture docs describe retained
backend truth and must distinguish staged removal from completion.

Verification: behavior-first removal and legacy multi-pane/history restoration
tests; existing sidebar/shell/clock tests; ordinary conversation request interaction;
UI typecheck, desktop/mobile builds; actual desktop, phone and collapsed-rail
interaction QA. A passing unit test alone is not runtime/UI acceptance.

### 2. WC-04 Messages copy and channel affordance (Astra)

The rendered label is `mail` in `packages/kit/src/chat.tsx`'s `MailTurn`, mounted
by `packages/renderer/src/sessions/Transcript.tsx`. Rename shipped user-facing
copy to Messages and explain agent communication without inventing human/agent
provenance. Audit published message UI for a competing human composer. Preserve
wire kind `mail`, public identifiers unless separately agreed, delivery ordering,
identity/access and new daemon wakes. Guidance/doc changes coordinate with Builder.

Proposed shared reservations: kit `chat.tsx` and its tests, renderer
`sessions/Transcript.tsx` and `Transcript.test.tsx`. Enumerate remaining message
affordance/guidance files before reservation. Validate delivered-message rendering
and existing ordering/auth/wake tests, plus ordinary human chat and diff submission.

### 3. HR-04 backend/contract removal (Sol after Astra specification)

`apps/daemon/src/sessions/inbox.ts` currently combines native feed inference,
authored-row decoding, shared naming and read/kept storage. It projects questions,
human-addressed messages, authored rows and failed invocations. The state document
also carries `inboxItems`; do not erase context-owned attention or session mail by
deleting everything matching inbox. Specify migration and preservation map with
Generic core before committing to exact paths. Native feed removal and public
projector retirement are distinct contracts requiring explicit reconciliation.

Dependencies/reservation discussion: protocol `client.ts`, `wire-vocabulary.ts`,
`context-view-surface.ts`; tend `index.ts`; daemon state, hosting, bootstrap,
transport and sessions/inbox owners. Tests must prove old documents preserve
unrelated data and generic requests still settle across restart. Runtime ownership,
boundaries, wire/schema and relevant native checks follow any boundary change.

### 4. DK-03 truthful file/range trace (Astra)

Existing `DeskProps.Conversation` accepts `attach`, `head`, `composerLead` only.
`examples/contexts/brian/lib/worker-desk.tsx` owns the open/reveal cue. File editor,
selection bubble and cue marks are delivered; do not rebuild them. Prepare a narrow
authored presentation seam that names a real file/range and returns to it, with
truthful origin, identity and refusal behavior. Agree integration with configurable
chat before implementation. No arbitrary transcript writes, fabricated turns or
new SDK verb. Persistence and chronological placement must be specified, not
invented from renderer mount time. Brian reviews the concrete result.

## Evidence

- Initial `git status --short`: empty; HEAD exactly verified launch base.
- Read AGENTS.md, docs/rebuild-plan.md, canonical launch/reviewer/reconciliation
  records and the three assigned tickets. Current decisions supersede older copies.
- Ran `bun test packages/renderer/src/shell/tab-id.test.ts packages/renderer/src/shell/history.test.ts`
  at starting HEAD: **14 pass, 0 fail**, 69 assertions, Bun 1.4.2. This is a
  navigation baseline only, not full runtime or UI QA.
- Sent first milestone and requested reservations to coordinator before product edits.
- No implementation commits, branch PRs, runtime test claims or external publication.

## Next milestone and open coordination

Receive implementation slot/path window and adjacent design contact. Confirm
expanded first-slice fixture paths. Prepare full attention-preservation map and
DK-03 proposal independently. HR-04/WC-04/DK-03 retain explicit concrete human
review criteria; no repeated question about the settled Inbox/Messages decisions.

## Resumed HR-04 implementation

Brian's standing dependency authorization was relayed; canonical
`backlog/dependency-decisions.md` read. Coordinator restored existing locked
packages using a frozen install. No dependencies added/upgraded, no manifest or
lock changes. The previous blocked UI baseline now passes: 47/47 Shell tests.
Four new behavioral tests failed on the unmodified product as expected (desktop,
phone, legacy split/history and Inbox-only restoration).

Additional directly required regression fixture reservation before editing:
`packages/renderer/src/shell/Shell.screens.test.tsx` asserts the removed Inbox row
in phone first-connect loading. Replace that assertion with absence; keep loading
and navigation coverage. Existing generic tab/split tests use Settings or command
palette instead of the deleted Inbox affordance. Legacy Inbox tabs follow the
existing departed-tab pruning: siblings survive, history skips them, Inbox-only
workspace returns to the existing resting stage (phone Home). No schema migration,
new route alias or daemon mutation is needed for this renderer-only removal.


## HR-04 visible removal: ready for independent and Brian review

Implemented only reserved renderer/navigation/test files and the existing visual
layout fixture. Deleted `InboxPage` and `inbox-model` with their specific tests;
removed sidebar/rail/phone entries, unread chip and Inbox menu/read/reply/retry
handlers. No core/SDK/protocol/daemon changes and no authored data migration.
Legacy `p:inbox` is no longer a fixed tab, so ordinary liveness pruning drops it
and history skips it; other tabs remain, and an Inbox-only workspace reaches the
existing resting stage. Historical data remains readable by existing backend
contracts. Broader documentation/contract retirement and human review are still
open HR-04 work; this slice does not close the ticket.

Final verification on this branch's product diff:

- `bun test packages/renderer/src/shell packages/renderer/src/sessions/SessionSurface.test.tsx`:
  **359 pass, 0 fail**, 1,725 assertions across 32 files. Includes request answering,
  refusal, keyboard/custom answers, loading and history coverage. Four new removal
  tests were first observed failing on the unchanged product, then passed.
- `bun run check-types:ui`: passed.
- `bun run build`: passed (desktop browser bundle).
- `bun run build:mobile`: passed (mobile browser bundle).
- `git diff --check`: passed; no remaining product imports of deleted page/model.
- Builds report advisory chunks above 500 kB; no bundling changes or waived gates.

Hands-on QA via CUA in-app browser against this worktree's local Vite at port
5194 (no installed config/daemon access):

- `/visual.html?state=shell&layout=s2main`, default 1280×720: inspected sidebar,
  active session panes and screenshot. No Inbox. Selected Emit only on the
  existing human question; radio became selected and the other option faded.
- Clicked Collapse; inspected icon rail and screenshot: Home, contexts, Settings,
  Expand remain, no Inbox/unread dot.
- 390×844, `/visual.html?state=shell&layout=m2home`: inspected Home screenshot;
  context/session rows follow the header, no Inbox. Opened Assess Deadline,
  selected Emit only (checked), pressed Back and observed Home again. Restored
  viewport override afterward.
- Initial QA URL used nonexistent `state=s2`; fixture rejected it. Corrected the
  URL to the existing `shell` fixture, without product/harness changes.
- This is real browser interaction with the existing fake client, not native
  device testing or real-daemon delivery/restart proof. Such proof is not claimed.

Dependencies: **none added/upgraded**. Coordinator installed existing lockfile
packages only. No direct/transitive graph, manifest or lockfile changes. Used
Bun 1.4.2, existing React 19.2.7, Testing Library React 16.3.2/DOM 10.4.1 and
happy-dom 20.10.6 for UI tests, TypeScript 5.9.3 for checking and Vite 8.1.4 for
build/local serving; CUA provided browser interaction. No bespoke dependency
workaround. Canonical frozen-install alternative/rationale is in
`backlog/dependency-decisions.md` (coordinator checkout).

Next: publish focused draft PR, report exact head to coordinator/reviewer, start
hourly PR monitor. Independent reviewer currently paused on GitHub discovery;
that is not acceptance. Brian's concrete HR-04 review remains a checkpoint.
