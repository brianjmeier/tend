# Tendy implementation handoff

Updated October 7, 2026. **The Tendy visual direction is approved. Preserve the
implementation WIP and the verified TENDY-05/06 draft PRs; runtime integration
and prototype verification remain work.**

`codex/tendy-companion` now starts from main `6ad90d9f1` and carries three
commits: [#532](https://github.com/brianjmeier/tend/pull/532) (TENDY-05),
[#534](https://github.com/brianjmeier/tend/pull/534) (TENDY-06), merged
2026-10-07 after a rebase, and `611fe006f`, the 81bf checkout's uncommitted
TENDY-07/08 candidate reconciled onto them. GitHub jobs still do not start because of account
billing/spending limits; each merge records its local types and tests. Actual Goals desktop proof passes. Phase07's latest small
refinements need final retakes/PR. Phase08 transport/isolation works, but the
actual scaled Goals modal is unusable on phone/tablet. Do not mistake approved
mockups for a resolved native host or completed phase.

## Main backlog checkpoint

Main carries the local design library, discussion/spec records and scoped
project charters. The application candidate lives on `codex/tendy-companion`,
not main. Start Tendy work from that branch; the frozen patches under
`implementation/` are superseded recovery records based on `41a82ffe8` and
must not be applied on top of it.

## Scoped projects — current entry point

Read the [eleven project charters](projects.md) before selecting a slice.
They adopt the existing canonical tickets rather than duplicating phase work.
TENDY-14 records the completed design library; TENDY-13 owns the unresolved
station/board interaction prototype; TENDY-15 owns future shared UI/station
adoption. Existing runtime work keeps its separate evidence gates.
[NIGHT’s seven project charters](../night-reliability/projects/README.md) adopt
its twelve existing tickets and preserve the implemented double’s role.
Current work is backlog organization, with application WIP unchanged.

## Current local design artifacts and NIGHT context

The current request is designs/specifications in the backlog, with no new
application changes. Open the [HTML component canvas](design-system-2026-10-07/index.html),
[coverage/review notes](design-system-2026-10-07/README.md) and
[discussion record](design-discussion-2026-10-07.md).
[NIGHT integration](night-integration-2026-10-07.md) considers all twelve NIGHT
tickets from freshly fetched main `eefa7d2ae`, with a new Last night board and
connected Today/Workers variants. NIGHT remains authored Day/Workers workflow;
the existing double impersonates Brian under scoped authority. Proposed
presentation is not completed NIGHT implementation. Earlier phase evidence
keeps its original application base and date.

## Current approved visual direction

The [original animation sprite bundle](animation-sprites/README.md) adds
portable four-pose artwork and five scarf contexts, with source art, an HTML
preview and export verification. The additional seated foot articulation is
[deferred](animation-sprites/deferred-foot-motion.md). These assets do not
complete companion or notification runtime integration.

Brian selected the exact Leaf Tray, asked to remove its pointed upper-left
corner and soften its crisp blue, then approved the color-and-size study with
**"love it!"**. Read the [selected component and approval record](notification-states/local-leaf/README.md)
and [latest product decisions](session-tending-decisions-2026-10-06.md).

- Keep station UI ordinary. The stronger leaf belongs only to the small
  companion notice/composer; use the rounded, nearly-white Leaf Tray with the
  stem-to-hand connection and soft lavender/dark-plum controls.
- Tendy stays bottom right unless minimized. Clicking the character opens the
  existing composer; remove the persistent Talk to Tendy button.
- Tendy replaces the current bottom-right notice presentation. Retain exact
  source/destination and distinct Open/Clear semantics. Opening or clearing a
  notice sends nothing and answers no source question. Current notice counts
  do not imply a new durable inbox/history.
- Starting markers: 32px inherited companion, 24px station instance, 16px
  session tender, with independently usable hit targets. Mockup labels are
  targets, not measured native controls.
- Approved muted context associations: Today sage, Workers lavender, Pull
  Requests ochre, Backlog rose. Keep bodies cream, sprouts green and canonical
  purple on the inherited companion. Foreign notices affect their own small
  context cue, not the whole current avatar/composer.
- Keep changing status in separate readable text/indicators. Color is context
  association, not ownership or authority: Day-owned helpers can tend Workers
  subjects. Preserve exact instance, owner, subject, history, recipient and
  grants.
- Four distinct silhouettes: seated Quiet, leaning Attentive, side-facing
  Working with a neutral note, extended-arm Presenting. Text remains
  authoritative; Minimize never means Pause.

The [17-frame state guide](notification-states/README.md) carries the agreed
interaction intentions, and the selected local-leaf study supersedes its old
similar pose key. Older full-page leaf/page alternatives in
[the debate record](leaf-convergence-2026-10-06.md) are historical; do not resolve
a new implementation from their option numbers. No further palette approval is
needed. Production token values, theme contrast, keyboard/text enlargement,
actual sizes, notice/draft continuity and mobile host behavior still need proof.

The broader station/board interaction should be established in a runnable
prototype before dependent production host changes. Preserve the portable
candidate and separate phase gates. This approval does not authorize PR merges
or installing over Brian's daily driver.

## First 20 minutes

1. Read the repository's current `AGENTS.md`, [SDK](../../packages/tend/README.md)
   and [architecture](../../docs/architecture.md), plus relevant ADRs. Main
   retired the historical rebuild plan; dated proof references retain their
   original contract, rather than restoring a mandatory retired document.
2. Read [confirmed framing](framing-2026-10-06.md), then
   [latest session-tending decisions](session-tending-decisions-2026-10-06.md).
   Later explicit human choices win over older proposals.
3. Read [implementation checkpoint](implementation/README.md), inspect
   `git status`, and compare [the current manifest](implementation/snapshot-tendy05-2026-10-06.json).
   The originating 81bf checkout contains the WIP; a fresh main checkout
   contains backlog artifacts only. Recovery uses a checked matching base or
   a reviewed reconciliation to newer source; never apply it twice or discard
   another checkout’s work to obtain a clean tree.
4. Read [roadmap](roadmap.md). [TENDY-05](issues/05-integrate-live-view-contract.md)
   now passes strict union integration, all three type projects, real two-owner
   persistence/restart and generic compiled desktop source-refresh/edit proof.
   [TENDY-06](issues/06-prove-inherited-assistant.md) also passes independently.
   Keep [TENDY-07](issues/07-live-goals-today-board.md) final retakes/PR and
   [TENDY-08](issues/08-isolated-mobile-live-views.md) parked while the broader
   station/board prototype establishes the preferred interaction; retain their
   separate gates and portable WIP.
5. Read [release shape](release-shape.md),
   [current tending policy](current-tending-policy.md), and the
   [live element contract](live-board-elements/spec.md). Use the adversarial
   records for failure cases; do not restore superseded singleton language.

## Product in one paragraph

Tend is where people tend their agents and see their work. Tendy is a shared
recognizable identity expressed through many instances: the inherited Day
assistant, station instances and session tenders/doubles. **“Tendy is tending
your sessions.”** Today is the planning surface. Agents bring evidence,
questions and proposals into reviewable work; the person stays involved when
it matters and delegates when it does not. Ordinary UI updates and actions do
not depend on a model. Stations own workflows; Tend carries the generic SDK,
connections and display.

## Decisions to carry forward

| Confirmed | Consequence |
| --- | --- |
| Audience priority: technical solo builders, small teams, broader use | Inspectable rules/tools and useful built-ins first; built-ins save developers setup too |
| Inherit Day's current conversations and powers first | Keep session/role refs, memory, model, pinned instructions, grants and outstanding work; do not spawn a replacement persona |
| Tendy is many instances | Each has its own owner, history and scope; appearance does not merge them |
| Tending is per session and independent of AFK | Manual/rule-derived coverage must survive Back when its own agreement still applies |
| Termination agreed case by case, deterministic and/or bounded | Presets can help; no universal indefinite default or model-controlled renewal |
| Pause overrides every activation rule until explicit Resume | Persist it; fence late claims/grants/sends; show admitted in-flight outcomes honestly |
| Size hierarchy accepted as starting point: 32/24/16px | Inherited companion/station/session markers; keep real hit targets larger and independently usable |
| Subtle color may extend into session/board surfaces | Pale edges/tints should reinforce station/state/phase association while preserving theme and flat surfaces |
| Compound instance titles were rejected | Do not ship “Tendy · Today”, “Tendy · PRs” or “Tendy tending … · Workers” as agreed names |
| Interruption rules belong to the user | Combine Day and Needs me behavior through authored policy, not a universal core priority model |

Approved context palette: Today sage, Workers lavender, Pull Requests ochre
and Backlog rose, with canonical purple on the inherited companion. Still
proposed: detailed phase/instance labels, exact production token mapping,
control vocabulary and end-condition presets. These remaining questions do not
reopen the approved visual palette or alter existing authority.

## Scope and useful first demonstration

The first coherent **demonstration** is deliberately smaller than converting
all stations:

- Open the same inherited Tendy instance from two locations, without replacing
  an unsent draft, changing its role or sending a message on navigation.
- Put one actual Goals component inside an existing Day-owned board. Update a
  source fact while typing: the editor/focus/draft and geometry remain; save
  through the existing authored action; verify the durable effect independently.
- With Tendy/model unavailable, Goals controls and source updates still work.

The subsequent general-tending gate (TENDY-03/04) proves A tended while present,
B untended when backgrounded, deterministic termination and persistent Pause,
with Back affecting inherited away coverage while independent coverage follows
its own agreement. It also proves distinct instances with accessible labels
and the agreed starting size hierarchy; color is an additional orientation cue.

Inherited navigation and a live Goals host are separate checkpoints. Do not
claim a general per-session Tendy release before TENDY-03's policy/migration
proof. Agenda/Needs me composition follows the Goals proof. PR portability,
station authoring/repair (TENDY-11), interruption refinement (TENDY-12)
and shared MCP promotion are later slices, not reasons to
rewrite everything before one useful interaction works.

## Stable build versus this checkout

Brian's installed alpha.75/mobile1117 came from main `41a82ffe8` and was
verified on Mac/dev-brian. That is the stable baseline; the Tendy WIP is **not**
installed. The prior rollout receipt and installation postmortem were referenced in the
originating checkout, but those two archival files are unavailable in this
package. The committed [alpha.75 identity](../ui-audit-2026-10-04/delivery/alpha75-release-identity.json)
and [gate record](../ui-audit-2026-10-04/delivery/alpha75-gates.json) retain their
own scope; they do not replace missing installation/rollback evidence. No new
installation or current daily-driver verification is claimed here.

Current working branch at snapshot: `codex/alpha75-delivery-evidence` in
`/Users/brianmeier/.codex/worktrees/2c4b/tend`. Local documentation checkpoints
sit above the production commit. The Day decision branch
`codex/tendy-tending-decisions`, commit `138df9ef3`, supplied the newest human
choices; its four docs were incorporated locally as `aabc569d2`.

Use Git state, not a transient chat title, as code provenance. Refresh main and
check the patch against the new base before rebasing. Preserve all unrelated
changes; do not assume new upstream work is already in this snapshot.

Current continuation: `/Users/brianmeier/.codex/worktrees/81bf/tend`, application
base `41a82ffe8`, detached HEAD with owned uncommitted changes. The originating
28-file patch was hash-checked and applied once here; the source checkout was
not changed. [The current complete patch](implementation/integrated-wip-2026-10-06.patch)
reconstructs 40 application/test files plus three proof sources from that base.
It replaces the original recovery patch for a fresh checkout; never apply both.
[The receipt](implementation/evidence/tendy05-2026-10-06/README.md) records the
additional LazyBoardCanvas fix discovered by the real browser proof and cleanup.

## Code map and parallel ownership

| Slice | Files/seam | Next work |
| --- | --- | --- |
| Shape/parser/geometry | [Geometry](../../packages/boards/src/board-geometry.ts), [fit](../../packages/boards/src/board-fit.ts), [SVG](../../packages/boards/src/board-svg.ts), [public exports](../../packages/tend/src/index.ts), [catalogue](../../packages/tend/src/catalogue.ts) | Closed `view` shape exists in WIP; integration/persistence proof remains |
| Named authored components | [Kit view contract](../../packages/kit/src/view.tsx), [kit exports](../../packages/kit/src/index.ts), [module loader](../../packages/renderer/src/stations/RegionView.tsx) | `BoardViews<Region,Card>` and optional `boardViews` registry; existing per-href loader/cache |
| Desktop host | [Live host candidate patch](implementation/integrated-wip-2026-10-06.patch), [canvas](../../packages/renderer/src/boards/BoardCanvas.tsx), [stage](../../packages/renderer/src/boards/DeskStage.tsx), [pen](../../packages/renderer/src/boards/pen.ts), [delta](../../packages/renderer/src/boards/board-delta.ts) | Current station props/action dispatch, event ownership and fallback; real compiled proof remains |
| Integration completed | [Daemon boards](../../apps/daemon/src/sessions/session-boards.ts), [optimistic operations](../../packages/renderer/src/boards/apply-ops.ts), [flowchart constructor](../../packages/kit/src/board-authoring/flowchart-revision.ts), [Mermaid constructor](../../packages/kit/src/board-authoring/mermaid-state-revision.ts), [lazy canvas](../../packages/renderer/src/boards/LazyBoardCanvas.tsx) | Green types; strict link admission; durable two-owner round-trip; stable lazy component identity |
| Inherited Tendy entry | [Instance selector candidate patch](implementation/next-phases-wip-2026-10-06.patch), [presentation](../../examples/stations/brian/stations/day/presentation.ts), [command center](../../examples/stations/brian/stations/day/command-center.ts), [Day view](../../examples/stations/brian/stations/day/tend.view.tsx) | Finish continuity evidence; declared Day header alias remains open |
| Tending policy | [Runtime](../../examples/stations/brian/stations/day/doubles/runtime.ts), [claims](../../examples/stations/brian/stations/day/doubles/claims.ts), [book](../../examples/stations/brian/stations/day/doubles/store.ts), [station owner](../../examples/stations/brian/stations/day/station.ts); [policy inventory](current-tending-policy.md) routes the other helpers | New per-session agreement/Pause/termination, preserving existing book/epochs/grants |
| Today Goals composition | [Day view](../../examples/stations/brian/stations/day/tend.view.tsx), [projection](../../examples/stations/brian/stations/day/draw.ts), [Goal actions](../../examples/stations/brian/stations/day/station.ts) | No registry export or template is implemented yet |
| Mobile host | [Mobile isolation](../../apps/mobile/web/src/isolated-view.tsx), [bridge entry](../../packages/renderer/src/stations/RegionView.tsx) | Select named registry component through isolation; no parent import shortcut |

Assign explicit non-overlapping paths before parallel changes. Coordinate the
shared shape/API with the renderer owner. Backend policy and Day presentation
should not independently rewrite the same `station.ts`/view. Other agents are
not alone in the checkout and must preserve one another's work.

## Generic live element boundary

Current candidate contract:

```ts
{ id, kind: "view", x, y, w, h,
  source: { station, view }, group? }
```

Persist only explicit binding and geometry. `source.station` uses the canonical
station-ID validator; the named view is bounded. No arbitrary URL/code, draw
snapshot, link, color or metadata bag joins this shape. The component is an
own entry in an existing trusted view module's `boardViews` registry.

The board owns arrangement; the station owns facts/actions/external acquisition;
the renderer owns focus and interaction drafts. A draw update must not issue
`board.patch`, change board revision/undo or remount the input. Mounting a view
creates no new collector/process. The public import is **`tend/kit`**; historical
plan passages naming `tend/ui` do not override the current served-module boundary.

Do not widen `isFramedKind` to make the new shape a session link. It should have
rectangle geometry without inventing session/workflow meaning. Raster export
can show a labelled binding; it must not run React or fetch live source facts.
The current desktop host refuses isolated mode explicitly until TENDY-08 lands.

## Migration and action pitfalls

- Current doubles require an AFK epoch; renaming them does not decouple it.
  Preserve existing active claims/epochs and their original bounds. Starting a
  new epoch blindly can duplicate work or collide with the durable assignment.
- Rest/archive are not Pause: mail can wake a resting helper; archive can leave
  a conflicting book assignment. Implement Pause in its owning authored policy.
- The feed has no proven “person is watching” signal. Do not reuse Catch up's
  `isUnattended` as attention sensing. Explicit rules or a separately designed
  generic presence seam are needed.
- Existing Back allows a ten-minute handover for admitted undecided claims.
  Distinguish preventing new tending from interrupting the underlying Worker.
- Current `reviseGoal` has no expected-revision input. A live editor must not
  claim stale-edit rejection unless the owner action gains and proves it.
- Current Take may relocate an expired block. An exact-placement comparison
  needs a separate authored basis guard and must distinguish applied local plan
  from pending/failed calendar sync. See TENDY-09.
- `compose` can replace an unsent conversation draft. Ordinary Tendy opening
  omits it; selected-item discussion needs a deliberate draft/context policy.
- Pinned launch skills/files are not changed by branding. Forking a session
  creates new identity and does not preserve role refs/grants automatically.

## Verification and isolation

Use the maintained [verify-tend skill](../../.agents/skills/verify-tend/SKILL.md)
and its feature recipe. Explicit local runtime: `/opt/homebrew/bin/bun` 1.4.2;
PATH previously selected an older Bun. Use existing dependencies; do not install
new browsers/runtimes/packages without the task's authorization.

Core/UI/examples types now pass. Continue running meaningful changed
geometry/renderer/presentation/owner tests, dependency/runtime checks, and the
real compiled daemon/client flow. Unit mocks establish their named port only.
A real action additionally needs independent CLI/disk evidence and retained
invocation/cleanup proof. Keep per-command source provenance and platform skips;
never sum overlapping suites into a fabricated whole-tree pass.

For the first live proof, create explicitly owned temporary state/stations/socket
and a deterministic provider fixture, a production `TendApp` client, and a real
compiled named registry. Capture before/after screenshots, ARIA, trace, actual
RPCs and durable board/source values. Exercise refresh while typing, resize,
source unavailable/recover, model outage, restart, action refusal and cleanup.
Measure input/rendering separately from model/provider latency.

No installed app, default socket, `~/.config/tend/`, live ai-sharing setup or
real provider prompt belongs in isolated verification. Mobile Safari responsive
screens do not establish the packaged sealed mobile shell or physical gestures.
Use the reviewed native preview harness for native work; inspect its seed before
launch. Any later daily-driver install needs a new explicit scope, synchronized
build IDs under the current [release contract](../../docs/releases.md),
exact-main artifact parity and preservation.

## Collaboration, questions and update discipline

Only the Day chat, **Allow Day agent to use board**
(`01a10cad-bd8e-7470-91c0-0eee6b16e92a`, local), is authorized as an external
product-design collaborator. Read it before relying on newer decisions; use its
Astra partner for pro/adversarial critique. Other referenced chats are context,
not workers to command. A new agent must obtain authorization before sending
messages if the current user session does not carry it.

Keep unresolved design choices in the relevant ticket. Brian's accepted
termination/Pause/many-instance decisions do not need to be asked again. While
he is unavailable, continue independent reversible work, document assumptions,
and do not treat silence as an answer or an access grant.

After each slice update its ticket, implementation manifest and evidence links.
Keep this onboarding page short enough to route readers rather than copying all
old documents into it. Mark older prototypes/advice historical when a decision
supersedes them. Commit only owned paths; this tree may contain parallel WIP.
Do not deploy a slice with failing integration types.

## Copyable kickoff prompt

> Read current AGENTS.md, packages/tend/README.md, docs/architecture.md and
> backlog/tendy-companion/HANDOFF.md. Historical proof snapshots retain their
> original contract; do not restore the retired rebuild plan.
> Inspect the implementation snapshot and current Git state without resetting
> anything. TENDY-05's strict integration and generic compiled desktop proof are
> complete; preserve shape validation, session-link meaning and stable mounting.
> Work in isolated state with explicit path ownership, run the three type
> projects and meaningful affected tests, and update evidence and the ticket.
> Continue with inherited Tendy continuity and one real Goals element according
> to the roadmap. Preserve many-instance identity, agreed bounded termination,
> persistent Pause, and all existing roles/history/grants. Do not touch the daily
> alpha.75 build or live station directories. Keep questions/assumptions in the
> backlog and use the authorized Day/Astra design collaboration when available.
