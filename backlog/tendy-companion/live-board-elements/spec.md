# Live board elements — draft contract

Status: proposed contract with partial isolated desktop WIP; not release-ready. Product owner: this chat with the Day chat as Astra design partner. [Adversarial review](adversarial.md), [handoff](../HANDOFF.md), [implementation snapshot](../implementation/README.md).

## Product intent

Tendy brings work into a shared place the person can inspect and act on. Today’s calendar, Goals, blocks and Needs me can be a board template composed from live elements. PRs, Workers and other stations can author different compositions of the same display primitive. A station remains where the person tends agents and the tools they use to communicate back.

The first Tendy release still inherits Day’s conversations, identity, permissions and current powers. This board proposal is a separate implementation slice; it must not turn that migration into a rewrite of every station.

## Baseline and current candidate

- The alpha.75 baseline has native geometry, file cards and inert HTML, without a live interactive view shape. The isolated candidate adds a strictly decoded `view` shape, geometry/SVG support and a desktop registry host. TENDY-05 types, two-owner persistence/restart and a generic compiled desktop edit/source-refresh proof now pass. Actual Goals, inherited continuity and mobile proofs remain open.
- HTML is deliberately scriptless. Making its iframe run arbitrary JavaScript is not this proposal.
- Authored station views already render daemon projections and dispatch station actions; Tend must not infer calendar, Goal or PR semantics.
- Whole-board compare-and-swap is available in board.patch, while current canvas edits and whole-shape undo are not sufficient for independently changing live configuration/state.
- PR held controls currently live beside/below borrowed boards; they do not behave like a true board element for layout, selection, links or comments.

## Three owners

| Owner | Owns | Does not own |
|---|---|---|
| Board document | Element identity, placement, dimensions, binding configuration, connections and person/agent board annotations | External facts, business state or action authority |
| Trusted source/station | Projection values, source revisions/freshness, subscriptions/adapters, domain validation and durable action effects | A person’s layout or unsent local draft |
| Renderer | Focus, interaction mode, local drafts, selection/viewport and optimistic paint | Durable source facts or resource lifetimes |

A feed update never issues a board patch. It cannot move an element, create an undo step, overwrite text the person is editing, or apply a business action.

## One generic element, not a universal workflow engine

Current WIP shape (the earlier `binding/source/subject` sketch is superseded):

```ts
{
  kind: 'view', id: 'goals', x, y, w, h,
  source: { station: 'day', view: 'goals' }, group?
}
```

Persist only bounded station/view identity and geometry. No subject/config bag,
arbitrary URL/code, draw snapshot, session link, color or metadata is admitted.
The own named entry in a trusted compiled view module's `boardViews` registry
renders current station props and uses existing station-scoped dispatch. No
Goals registry or Today template has been authored yet. Current public imports
use `tend/kit`.

The component is movable/resizable board geometry, but it does not become a
session-linked shape. Keep `isFramedKind`'s existing meaning. Future config,
source-item annotations or link policy need an explicit generic contract and
evidence; they are not capabilities of the current patch.

Reuse existing station draws/actions/manage, compiled view loader/cache and
station-board persistence. Desktop WIP has scoped component tests; isolated
mode explicitly shows unavailable pending the mobile bridge. It creates no new
source collector or daemon resource owner on mount.

## Subscription contract

- Authored source projections should make their own revision/freshness and unavailable/stale states explicit where the domain needs them. These are source-owned values, not a universal envelope that Tend interprets. The WIP reuses current station draw/props and adds no generic freshness protocol.
- Trusted station activation owns network access and resource lifetime through existing managed work. Identical source bindings share acquisition in authored station code. A mounted element selects daemon-published data; visibility can suspend painting but cannot create, stop or replace the underlying external owner. No per-element process or timer farm.
- Board and source revisions are separate. Layout changes use the board’s concurrency boundary; actions carry the source revision or owning action’s equivalent domain precondition.
- Source replacement is atomic and versioned. It preserves stable element/session identity and compatible drafts; incompatible changes expose a recovery choice instead of silently resetting data.
- Adding, linking, copying or importing an element grants no access. Source reads and actions must pass the viewer/caller’s existing daemon authorization. Remote data stays attributed to its machine/station.
- Offline views may show an attributed last-known snapshot and freshness. They cannot imply that a write succeeded. Reconnect must not replay an ambiguous command without its idempotency receipt.

## Interaction and authority

Actions use the same catalogue and caller authority as ordinary station controls. Views do not receive unrestricted fetch or a second command bus. The station validates the actual current facts; stale actions explain the changed source and preserve the person’s draft. Reviewed delegation permits action without invented checkpoints.

Board gesture mode and element interaction mode must be explicit. Selection/move/resize cannot intercept a form click; text selection and scrolling cannot pan the canvas. Enter focuses an element’s controls; Escape returns to the board without losing its draft. Overview zoom may simplify content, but focused controls must remain readable and touch-sized. Board tab order, named regions and accessible descriptions must work without pointer input.

## Persistence, undo and comments

- Persist binding/configuration and geometry, not every feed payload. An explicit evidence snapshot is a separate frozen artifact with provenance.
- Board undo handles layout/binding edits only; source actions have their own station-owned undo or compensating action, if any.
- Fix or constrain current whole-shape undo/CAS before live references are editable by multiple actors. Undo cannot restore old source state or erase another person’s configuration.
- Comments anchor to element identity and optional stable source-item identity/revision. Removed/revised content becomes an explicit stale anchor; comments are not silently retargeted by DOM position.
- Duplicate/template instantiation preserves references according to an explicit policy and creates new board element IDs. It never copies secrets or grants.

## First bounded implementation slice

1. Render one read-only live element in a real board, supplied by one trusted station projection. Exercise remote/stale/error/removal states.
2. Add one existing authored action and a local editable draft, with refusal/recovery and authority tests. Goals editing can prove dispatch/durability now; reviseGoal has no expected-revision input, so stale-edit rejection needs a separate owner contract. Exact-placement guarding remains TENDY-09.
3. Compose a Today template from three stable collection elements: Goals; Agenda containing calendar commitments and planned blocks; Needs me containing questions and proposals. Each domain view/action remains authored Today code. Ordinary annotations sit alongside them. Instantiate the template once; later template changes are explicit bounded proposals, never a recurring layout reset.
4. Bring one existing PR held surface into a board element to prove a second domain without PR-specific core logic.

## Immediate UI, asynchronous reasoning

The normal interaction path contains **zero model calls**. Compiled authored views render source projections; existing station actions perform ordinary domain updates. Tendy chooses a template, composes elements and contributes explanations or proposals asynchronously. It does not regenerate the calendar, list markup or action wiring on every source change.

| User experience | Deterministic path | Where a model may help |
|---|---|---|
| Calendar commitment changes | Source acquisition publishes a revision; Agenda updates the stable keyed row | Explain implications or propose a new plan afterward |
| Add/edit a Goal | Local draft and immediate acknowledgement; existing action validates and commits | Interpret an open-ended ambition into a proposed Goal |
| Move a work block | Local drag preview; existing action validates relevant item revision | Suggest a better schedule when asked |
| Answer Needs me | Existing question/action, local pending outcome, receipt reflected everywhere | Explain tradeoffs or prepare a proposed answer |
| Arrange the board | Guarded geometry/config edits; no source write | Propose a composition without replacing the person's arrangement |
| Repair/build a station | Existing view remains active while a candidate is compiled and verified | Generate candidate source and explain the proposed change |

“Immediate” means input feedback, not fabricated completion. Pending, committed, refused and outcome-unknown are distinct. Optimistic paint follows the existing design-system contract; a conflict preserves the draft and explains recovery. External latency remains visible independently of model latency.

Freeze Tendy and these interactions must still work. A lost model request leaves its contribution pending/failed beside usable facts and controls. Model text is attributed and tied to the source item/revision it used; it cannot masquerade as live source truth. An outdated proposal remains inspectable and must be revalidated before action.

## Consistency across runs and updates

- A template selects registered, versioned authored elements with bounded validated configuration. Routine model output is structured composition/proposals, not arbitrary generated renderer code. Stable element and item IDs preserve focus, drafts, annotations and action association.
- Publish a compatible renderer, configuration schema and action contract together. Validate candidate source/configuration before activation; retain last working code and original bytes on failure. Generated station code uses the same build/type/behavior gates as human-authored code.
- Source revisions, binding generation, renderer generation and invocation IDs remain distinct. Out-of-order source messages cannot replace a newer accepted state; a late response to an old binding cannot update the replacement. Unrelated source refreshes do not invalidate every action: the authored action specifies its relevant precondition.
- Deterministic rendering means equal accepted state/configuration yields the same controls and layout. It does not claim equal model prompts produce identical prose or plans. Save the actual proposed artifact and its provenance so it is reviewable later.
- Repair changes and template upgrades describe their exact effects and preserve user-owned layout. Customizing a template forks/configures the composition, not a second copy of calendar or Goal truth.

UI consistency and reasoning quality are different proofs. Shared controls and validated templates stabilize the interface. An LLM can still suggest a poor plan inside a perfectly valid template. Authored station constraints must reject impossible times, unsupported actions and missing authority; richer judgment should be evaluated against recorded, concrete user scenarios. Keep the accepted plan and actual model proposal as inspectable artifacts. Re-running Tendy must not silently replace an accepted plan just because its reasoning differs. When evidence is missing or contradictory, retain the uncertainty instead of inventing a completed or approved state.

## Optional gdp-ts experiment

The [gdp-ts repository](https://github.com/rauchg/gdp-ts) connects checked facts to exact named values at compile time. A narrow internal experiment could make a sensitive helper require evidence about the same caller, source/item, binding generation and relevant revision that it uses. That can catch a missed check or a proof for the wrong resource during agent/human implementation.

This is optional inspiration, not an adopted dependency or new public SDK requirement. Its [documented limits](https://github.com/rauchg/gdp-ts/blob/main/skills/gdp-ts/references/limits.md) explicitly say facts can become stale and races need transactions/constraints. Its types do not provide runtime identity, revocation, durable receipts, external freshness or correct checks. Keep current runtime authority and revision validation inside the operation's serialized/transactional boundary; never store a long-lived proof in a board, model prompt or renderer. Types can improve internal composition without exposing proof machinery on the plain async authoring surface.

## Latency and consistency proof

Targets are proposed experiment criteria, not measurements or release claims:

- Local typing/click/drag feedback p95 under 100 ms; pointer-to-paint p95 under 50 ms on the stated desktop test device. Measure real renderer latency separately from provider and model latency.
- After the client receives an accepted source revision, a visible affected element should paint within 250 ms p95 under the declared load. Report provider observation age and end-to-end lag separately; a slow connector cannot be hidden by a fast paint.
- Pause model replies for 60 seconds and then fail them. Goal edit, block preview, Needs me response, source updates and board arrangement remain usable, without a model dependency or a false completed state.
- Deliver duplicated and out-of-order source revisions, and late action/model replies after rebinding/reload. No rollback, cross-resource result, lost draft, new layout undo entry or repeated external effect.
- Reject an invalid template/configuration and an incompatible generated renderer. The prior usable view/layout/history remain and the exact candidate failure can be inspected.
- Re-render identical accepted inputs and replay a recorded update/action trace. Stable controls/keys/outcomes remain; prose variation does not change authority or executable actions.
- Prove four different interactive views (calendar, Goal editor, editable block, work-review list) inside the three-element Today composition, then a small unrelated plugin fixture without core workflow changes. Agree a separate real-emulator performance target rather than extrapolating desktop timings.

Do not migrate every station before these two domains prove the boundary. Station creation/repair by Tendy and broader Tendy powers remain separately framed.

## Acceptance evidence

| Scenario | Required evidence |
|---|---|
| Source changes while person types | Updated source facts, preserved local draft/focus/layout, no board undo pollution |
| Person/agent edits race | Deterministic refusal/rebase; no whole-shape rollback of someone else’s binding |
| Stale action | Owning station rejects/reconciles against current revision; draft remains; no claimed success |
| Unauthorized imported binding | No data/actions leaked, no new grant; explain missing access |
| Source disappears/replaced | Stable board/session history and explicit recovery; no silent content swap |
| Board hidden/reopened | Producer lease counts and teardown/recovery; no leaked process/listener |
| Many elements share source | One shared producer, bounded memory/event work, delta rendering and measured budgets |
| Phone keyboard/zoom | Real emulator capture of controls, gestures, focus and dynamic clearance |
| Conversation plus board | Same Tendy session/history; actions and outcomes trace back to source/evidence |
| Repair/replacement | Staged verified source, retained work/layout/history/permissions and reversible activation |

## Release limits

This is a display composition primitive. Rules, connector ownership, durable business writes and authorization are still necessary. A powerful board reduces duplicated presentation shells; it does not make those contracts disappear. Global Tendy must not inherit broader program/shell authority merely because it can see more surfaces.

## Handoff precedence

[The roadmap](../roadmap.md) owns the next bounded slices. The latest
[human decisions](../session-tending-decisions-2026-10-06.md) supersede any
singleton/indefinite-tending interpretation. This host does not itself implement
tending policy, termination, Pause, station generation or expanded authority.
