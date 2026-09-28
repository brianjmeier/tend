# Implementation readiness: configuration and saved workflows

> Governing product decisions are in [the sweep](../sweep.md). Subsequent answers override early alternatives here: minimal SDK/context-owned actions and policy application; immediate interruption on authored Pause; no non-Pi or mail-capacity work; mail is agent coordination and batched human diff comments go through chat; file editing with LSP, no snippets; focus-preserving reveal; configured roots; frozen code pins.

2026-09-05. Recommendation, not an adopted API or implementation. Reviewed
CFG-01, WF-01–05, WC-02–03 and AG-01 (subsequently removed from this delivery by
Brian). Source HEAD is `4cb75282`; the working
tree also contains the authored-reload implementation. This review read source,
the complete project specs/issues, `docs/rebuild-plan.md`, and all three current
ADRs. It inspected authorized AI Sharing source under
`/Users/brianmeier/dev/ai-sharing/brian-setup/tend/`; it did not access installed
configuration, run a live agent or install software. Bounded existing unit tests
were run after the source review; exact results are recorded below.

## Superseding recommendation — contexts and tools only

Brian rejected the run/retention framing. Do not implement the earlier proposed
workflow package with shared stage definitions, run records or a required journal.
Prove the PR continuation and chunked-build examples as ordinary contexts and
their actions, with user-owned views and optional helpers. Any example-specific
state is ordinary authored data; it creates no Tend concept or required common
schema. Historical suggestions below concerning run models, workflow membership
or journals are superseded, not implementation requirements. Primitive source
facts and observed failure boundaries remain useful.

## Verified foundations and gaps

| Evidence | Consequence |
| --- | --- |
| `session-host.ts:1541` moves the existing record; `:1600` retains session/run/mail/token/agent draw, clears context draw and parent; `:1623` invokes arrival without awaiting it. | Move preserves the worker but is not completed stage entry. Record entry separately. |
| `session-host.ts:570` requires the same machine and terminal, or machine and agent-program ID for conversations. | An incompatible destination must offer an explicit new-worker handoff, never disguise replacement as movement. |
| `transport/procedures.ts:279` makes direct move user-only; `context-hosting.ts:704` validates context/action access. | Agent routing belongs in an authored action exposed by its current owner. Cross-context actions are deliberately published, not universal privileges. |
| `context-hosting.ts:601` calls the arrival hook; failure becomes a frame. Spawn does not invoke arrival. | No durable entry queue, retry/completion record or stage policy application exists. Initial spawn needs the same authored entry controller. |
| `state-document.ts:167` and `:275` retain present session facts, archive and invocation answers. | There is no core workflow run, visited-stage history or transition reason. Author these records; sampled telemetry cannot replace them. |
| `context-hosting.ts:1326` retains removed populated contexts as unavailable. Lifecycle owner survives move (`session-host.test.ts:3862`). | Retirement must preserve cleanup code while retained sessions/resources depend on it. Deleting node files is not sufficient lifecycle management. |
| `packages/kit/src/view.tsx:136` supplies a closed Conversation; `:223` supplies only the current context through `TendViewRuntime`. | Chat parts and a cross-context live projection need supported composition/read seams. A custom view must not import private App state or open its own competing stream. |
| `packages/tend/src/index.ts:195` configures model, thinking level or compaction. | Stage instructions can be prompted, but replacing/enforcing tools and system policy is not an existing generic control. Do not claim a prompt enforces a tool restriction. |
| `AgentProgram` is only launch arguments (`index.ts:1158`); `conversation-host.ts:830` always launches Pi RPC. | Terminal CLI participation and native conversation support are distinct AG-01 outcomes. An argv wrapper is not a second protocol adapter. |

Source paths above are relative to `apps/daemon/src/` unless prefixed otherwise.

## CFG-01: close the composition seams, reuse completed reload

Disposition: retain, refine into a first implementation slice and explicit
follow-ups. The statement that authored Profile reload is still in progress is
stale. The accepted [reload ADR](../../docs/adr/2026-09-05-authored-context-reload.md),
`packages/renderer/src/app/App.tsx:756`, `contexts/RegionView.tsx:404` and
`app/authored-reload.test.tsx` show it is implemented. AI Sharing's Profile view
selects the optional capability, refuses saving without it, saves authored
selection/pending intent, waits for apply, then acknowledges it. Its own
controller owns profile semantics. No built-in profile subsystem is needed.

Recommended first slice: expose a read-only conversation view model and scoped
controller through public kit contracts, then make footer and activity rendering
replaceable by component composition. Supply the existing default through that
same contract. The renderer keeps subscription/request/draft lifetimes; authored
components never receive another mutable conversation store. Shared authored
imports express defaults; explicit local component/prop overrides win. Avoid a
new core precedence registry when ordinary composition works.

Follow-ups remain real: move pi-ask-user sentinel interpretation and multi-step
response correlation into a selected integration; replace tool-name heuristics
with integration rendering plus a generic raw fallback; make board/workflow skill
selection replaceable; preserve literal names and authored ordering; migrate
legacy inbox attention to explicit authored facts without losing read state.
These are related passes, not acceptance criteria for every new footer.

Public contracts must be platform-neutral and supported by installed author
types/bundling. A user-owned module remains untouched by Tend upgrades. Missing
optional capabilities produce an explicit unsupported state, following reload.
Prefer composition parameters over arbitrary executable code in persisted JSON.

Meaningful proof: the same daemon conversation renders two different authored
footer/loading experiences; change presentation during streaming and reconnect;
verify one subscription owner, preserved drafts, exact pending request identity
and no duplicated response. Repeat compact/narrow viewport layouts with keyboard
and touch. Request integration tests include cancellation, out-of-order events,
reconnect and unknown extensions, not only a sentinel string snapshot.

## WF-01: model and saved executable proof

Disposition: retain as the first workflow gate; the architecture can be
recommended now rather than asking Brian to design storage or APIs.

Use a versioned authored stage definition with purpose, entry instructions,
desired model/tools, completion criteria and named routing actions. Use an authored
run record holding membership, work items, delegation origins, dependencies,
accepted results and an ordered transition journal. Each worker assignment pins
the applicable stage revision. Show configured and observed policy independently.
Completion is an authored decision with evidence; process rest is not success.

Recommend a single authored owner per run journal and explicit calls/messages to
that owner. Other stages do not independently read-modify-write the same file.
Stage projections can be published through their existing opaque draws; combine
them in the workflow view using a supported read-only global snapshot projection.
If runtime code needs global facts for reconciliation, expose a neutral bounded
read through the common catalogue instead of privately reading daemon state.

The initial saved proof can use current file authoring, context discovery,
authorized actions, move/spawn, draws and model controls. Record gaps explicitly;
do not claim that tool-policy enforcement or crash-safe entry is already solved.
Keep fixture code in the repository, with no dependency on daily-driver config.

## WF-02: reliable transition and stage entry

Disposition: retain; combine its first runtime design pass with WC-02 and the
Effect session/context owner slices, but not with all telemetry or performance.

Recommended protocol: persist authored intent with stable operation ID and
expected owner/stage revision; perform the admitted move or destination spawn;
record observed identity/ownership; apply entry policy; record entry completion;
only then enable normal routing/work. Show intent, entry pending, entry failure
and active distinctly. Destination spawn records distinct identity and explicit
handoff; it does not imply full-history copying or coordinator termination.

Recovery reconciles intent against observed state and operation receipts before
retrying. Completed RPC answer replay is not an atomic authored intent + spawn
transaction: a crash after a child commits but before the authored journal records
its ID must not create another worker. Prove the exact gap and extend the existing
neutral invocation/receipt machinery if needed. Do not add a second generic job
engine or named workflow fields to SessionRecord as a shortcut. Durable receipt
retention/admission must have bounded cleanup and authority semantics.

Arrival can be an optimization that wakes reconciliation, not the sole record
of pending work. Do not globally redefine move to run arbitrary stage policy.
For instructions, keep a clearly marked entry message and effective revision;
for tool policy, require an adapter capability with acknowledgement or refuse
unsupported entry. Tell the user when changing an existing worker requires a
safe turn boundary or a distinct new session. Stage edits apply to future entries
by default; explicit reapply migrates a current assignment.

Tests: crash before/after move, spawn and policy acknowledgement; duplicate
request after restart; concurrent human redirect and agent completion; source
activation retirement; destination disappearance; failed entry; unsupported tool
policy; repeated cleanup; remote reconnect. Prove no duplicate workers, no stale
authority, preserved conversation and original cleanup custody, and no false
completed entry. Use fault injection, not timing sleeps.

## WF-03: global authored map

Disposition: retain, can start against fixtures while WF-02 matures after WF-01
fixes shared data contracts. Recommend an authored Workflow context as the first
visual home. It composes the whole saved workflow from a public read-only snapshot
and its authored run model; Tend's shell merely opens/navigates it. Context-stage
references persist independently of current sessions. Do not add workflow meaning
to the existing board's session-link arrows.

Use a graph plus equivalent stage/run list: graph on wide views, accessible list
and focused details on phone, both available everywhere. Distinguish possible,
proposed and traversed routes, unresolved decisions, move versus delegation, stage
version, source links, actual model and entry failures. A stale remote source
remains visibly stale. Open worker chat/code/board beside the map where space
allows; narrow layouts retain navigation context rather than force simultaneous
panes. Useful time/count/model summaries should reflect real recorded data;
unknown cost or quality remains unknown.

Tests: saved empty stage persists; moving one worker keeps its visible identity;
parallel chunks remain distinct; histories survive parent clearing; unavailable
stage and filtered runs are honest; cycles and dynamic additions render; narrow
keyboard/touch interaction reaches the same actions. Performance fixtures should
scale stages, workers and journal depth independently.

## WF-04: steer through acknowledged authored actions

Disposition: retain after WF-02/03; define controls alongside transition model so
the map does not promise impossible mutations. Brian confirmed that **Pause
immediately requests interruption of active turns and closes new admission and
routing**. This supersedes the earlier admission-only Pause recommendation.
Context-exposed actions implement that behavior; no central autonomy controls
are added. Resume continues pending work deliberately without recreating sessions.

Existing support is narrower than the complete pause contract:
`conversation-host.ts:1612` sends Pi an `abort` request and waits for its response;
it does not itself wait for an idle snapshot, persist a paused workflow or roll
back tool effects. `session-host.ts:733` checks current context ownership before
abort; `tend-handle.ts:425` checks the calling activation is live. Direct wire
abort is user-only, while an authorized context action can abort its own sessions.
Cross-stage pause must invoke each owning stage's exposed action through supported
dispatch, not borrow another context's handle. Each stage closes its authored
admission/routing gate and immediately issues aborts for its active targets.
Show interruption requested until observed turn settlement, and pending/failed
targets when a machine is unreachable. A request acknowledgement is not proof
that an external tool or detached process has stopped. Effects already committed
remain committed; pause promises no rollback.

Authored completion/reconciliation loops and queued follow-up admission must
respect the paused state so an abort is not immediately followed by another
turn or route. Inspect provider queue behavior before promising that all queued
prompts were cleared. Do not use existing Worker `stopTree` as pause: AI Sharing
`worker-delegation.ts:1889` archives background sessions and can reclaim resources,
which differs from keeping a paused worker and its conversation available.

Redirect/reapply behavior is still a product decision; the proposed safe-boundary
default is not confirmed. Per-worker overrides do not mutate stage defaults.
Whether saved default changes reapply to existing assignments remains pending.
Every control carries an expected authored revision, rechecks current ownership
at execution and returns an accepted/refused/pending outcome. Two devices see
the same committed outcome; local optimism must not claim success.

This uses authored action policy over neutral abort/configure/move/spawn and
receipt semantics, not core pause workflow types. Human/agent capability reach
can differ legitimately, while permitted controls share implementation. Tests
exercise concurrent devices, stale revisions, running turns, pending entry,
paused dependencies, incompatible destinations, partial interruption failures,
an abort acknowledged before idle, queued follow-ups, and a completion callback
racing Pause. Neither pause nor ordinary process rest may publish completion.

## WF-05: supported authoring, evolution and retention

Disposition: retain, combine authoring delivery with CB-01 and skill selection
with SS-05/CFG-01. Ship a full source workflow example and replaceable guidance.
Teach agents to explain why a stage or worker is needed, create persistent files,
expose instructions/completion criteria, and show route revisions while pairing.
Moving retains knowledge; delegation requires a concrete brief and result path.

Proposed, awaiting Brian: completion archives a run while keeping its reusable stage definitions.
Temporary stages remain explicitly marked and offer retirement when no active
assignments, pending entries or cleanup owners depend on them. Retirement disables
new admission before removal. Do not automatically delete all finished stages or
keep everything forever. Reuse creates a new run ID and preserves earlier history.
History retention is an authored setting, distinct from technical telemetry.

Test create → activate → run → edit → reload → reopen/reuse → retire in isolated
configuration. Include failed build/reload and retained-resource blockers. Skills
need scenario evaluations showing the agent actually chooses inspectable saved
structure and communicates consequential changes; file-existence checks are not
proof of good guidance. No desktop-only authoring writes in shared React.

## WC-02: cross-context delegation ownership

Disposition: retain but narrow and combine with WF-02; the new workflow direction
answers whether this is wanted. Do not ask that question again or call old shared
roster concerns a reproduced current bug.

AI Sharing `lib/profile-workers.ts:48–66` now allocates a profile-scoped,
context-namespaced roster, cleanup queue and workspaces. Workers uses the default
namespace; `contexts/prs/solo/context.ts:37` explicitly uses `prs`. This is a useful
ownership pattern. `lib/worker-delegation.ts:1979` still exports a legacy shared
singleton; audit its actual consumers before removal or shared-state expansion.

`lib/worker-roster.ts:380–427` serializes within each list instance; roster and
cleanup are separate queues, not a process-global/cross-process transaction.
`worker-lifecycle.ts:163` records cleanup intent before effects, patches the roster
then removes intent. This is recovery ordering, not atomic two-file writes.
Do not have separate contexts point independent instances at the same roots.
Keep resource rosters with their creation owners and have the single workflow
journal link them. Cross-context delegation uses the destination's authorized
creation action; original cleanup ownership stays authoritative after a move.

Required evidence: two separate contexts delegate concurrently without lost
records or cross-cleanup; reload overlaps old work without writes from a retired
owner; crash at each intent/effect/settlement boundary converges; moved workers'
results remain linked to origin. Exact once cannot be claimed merely because
each JSON replacement is atomic.

## WC-03: retain only meaningful live checks

Disposition: retain as a small verification plan and execution gate, not a new
collaboration rebuild. Acceptance already covers delegation/model argument routing,
peer inspect, bidirectional mail, scope refusal, reports, cascade, restart and
move/revive. `tests/acceptance/profile.test.ts` merely verifies external profile
suites exist and points to missing `docs/live-acceptance.md`; that pointer is stale.
Fake-Pi acceptance proves mechanics, not a real program's served tools or quality.

Retain a disposable real-Pi test for tool discovery and changed scope after move,
model/provider selection actually taking effect, and a non-Tend invocation keeping
its normal tools without inherited Tend credentials. Retain one rubric-based real
review exercise only if assessing model/skill usefulness; label it qualitative,
not a deterministic protocol correctness test. Include a second device steering
the same isolated workflow as part of WF-04 verification. Select a disposable
test environment; no daily-driver installation or devbox mutation is implied.

## AG-01: removed from this delivery

Disposition: Brian explicitly removed non-Pi support from this delivery. It is
not an implementation pass, dependency, acceptance gate or pending question in
this sweep. The following preserves research only for a future separate scope:
a terminal agent using Tend's credentialed CLI and copied integration guide
would be the smallest first integration.
This directly addresses Brian's motivating workflow example with the smallest
integration surface. Support discovery, authored action calls, mail, own draw,
scope refusals, rest/revive and unchanged non-Tend usage. Verify the installed
program's actual capabilities in an isolated test when implementation starts;
this review did not inspect external CLI documentation or run that program.

Native conversation support is a distinct follow-up/proof of CFG's protocol
boundary. A real adapter must translate events, commands, capability discovery,
pending requests, persistence/replay and process retirement under daemon custody.
The UI consumes neutral facts with generic fallbacks. Do not call a process
Pi-compatible because it accepts different argv. Full native support for the
first program versus terminal-first is a product-depth choice; the architecture
recommendation does not depend on guessing its current SDK features.

## Combined passes and parallel constraints

1. CFG public view/controller design and WF-01 authored model can be researched
   together. Land public kit/protocol/author-type contracts under one owner before
   parallel consumers edit them. Existing reload is reuse, not new work.
2. WF-02 + WC-02 share transition identity, recovery and authored state ownership.
   Serialize changes to `session-host.ts`, `context-hosting.ts`, conversation host,
   state writer/document and transport/protocol catalogues with the corresponding
   Effect runtime slices. Do not independently refactor the same lifetimes.
3. WF-03 can build authored visuals using fixtures after contract agreement;
   CFG footer implementation is otherwise independent. AG-01 is excluded.
   WF-04 consumes the agreed transition/controller contract, not a separate one.
4. WF-05 + CB-01 share builder/template paths; SS-05 + CFG share launcher/skill
   selection. One edit owner should integrate `agents/source.ts`, public author
   types and template-copy tooling. Pi integration cleanup touches
   `conversation-host.ts`, `conversation-state.ts`, Pi RPC and chat controllers;
   it must not expand into removed non-Pi work.
5. Reserve `packages/kit/src/view.tsx`, renderer App/RegionView/SessionSurface and
   shared protocol files for coordinated integration passes. Desktop/iOS/Android
   adapters should require only neutral capability wiring; a new route also needs
   native allowlist coverage and dependency-boundary checks.

## Product decisions worth confirming

Recommended defaults are stated above; Brian need not choose storage engines,
React APIs or lock implementations. Remaining visible choices include whether
stage contexts normally share runs, current-worker policy reapplication, the
first global visual home, and retention of completed runs/temporary stages.
Pause interruption, context-action autonomy, both workflow demonstrations and
AG-01 removal are settled. Do not reopen those or the move/spawn, inspect/steer,
stage-policy and no-fork requirements.

## Verification performed

Existing isolated unit suites ran with Bun 1.3.2:

- `bun test apps/daemon/src/sessions/session-host.test.ts --test-name-pattern 'move|arrival|unlike homes|destination that is not running'`: 23 passed, 91 filtered, 0 failed; 74 assertions. The broad substring also selected several remove/cleanup regressions.
- `bun test apps/daemon/src/contexts/context-hosting.test.ts --test-name-pattern 'arrival'`: 2 passed, 86 filtered, 0 failed; 8 assertions.
- `bun test packages/renderer/src/app/authored-reload.test.tsx`: 5 passed, 0 failed; 25 assertions.

These prove the selected existing behaviors, not the proposed workflow project.
No full suite, type/build gate, device smoke, performance run or live agent check
was run. The testing-strategy skill was read; the explicit bounded research-test
scope and Tend's plain `bun test` contract apply instead of its generic Turbo
monorepo command. No implementation source was edited.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*
