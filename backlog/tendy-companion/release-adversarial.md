# Tendy: adversarial release-shape review

Product/specification review, 2026-10-06. Grounded in `backlog/tendy-companion/framing-2026-10-06.md`, `live-board-elements/spec.md`, its adversarial review, the rebuild plan, the design-system contract, and the relevant authored Day action semantics. No application, live-setting, or external-system changes; no tests or visual inspection performed. The alternatives below are described directions, not rendered or verified mockups.

## Reading this historical review at the handoff

This is advisory source/design analysis, not runtime evidence. Later human
choices in [session-tending decisions](session-tending-decisions-2026-10-06.md)
supersede any singleton or indefinite-default reading below. Preserving one
inherited assistant from multiple entry points does not make every station or
session tender that same runtime instance. Assignments have agreed,
deterministic/bounded termination; Pause suppresses all rules until Resume.
The [roadmap](roadmap.md) separates inherited continuity, general tending and
board-platform portability. [The implementation checkpoint](implementation/README.md)
records partial desktop code and failing types; the full journey proposed
here remains unverified.

## Release judgment

The smallest convincing release is **one inherited assistant helping with one real planning decision, with its evidence and resulting change visible together**. A useful board is part of that proof, but a board toolkit is not the release's reason to exist.

Prove: open the same Day assistant as Tendy from Today and one other existing station; select a Goal; visibly attach that exact subject to a question; receive one proposed block beside the live Agenda; apply an owner-validated change through the existing action boundary; reopen after restart and find the same conversation, proposal/outcome, and plan. Goals, Agenda, and Needs me are deterministic live collection elements throughout. Normal controls and source updates continue when Tendy's model is unavailable.

Keep two milestones separate. **Inherited Tendy** proves continuity, visible context, useful reasoning, action, and recovery. **Portable board hosting** proves unrelated authored elements can share the host without workflow-specific core. A PR element, fifth plugin, all-stations migration, and generic station repair are not prerequisites for the first loop. Conversely, calling a static composed page a powerful board would evade the proposal: demonstrate at least one real element rearrangement whose placement survives while its source keeps updating.

The strongest case for the direction is that the person can see why a change is suggested and act without translating chat back into UI. The strongest case against it is that it can make the person maintain three things—the plan, the canvas, and a conversation—when the existing Day page already handles the plan. The release must remove that translation burden, not merely provide more places to display the same work.

## Product ambiguities that change the build

| Ambiguity | Concrete failure | Smallest useful decision |
| --- | --- | --- |
| “Tendy everywhere” | Opening it in Workers creates another assistant, loses the current draft, or implies it can operate Workers merely because that station is visible. | One existing assistant/session identity, opened from multiple places. The current station and attached subject are visible context; permissions remain the existing exact grants. |
| “Inherit conversations” | A new persona copies old messages into a new transcript and calls that inheritance. | Preserve existing IDs, transcript/history links, drafts and relevant proposal associations. Historical conversations can remain separately addressable; do not silently concatenate them. Rebranding is presentation until an explicit owner-preserving migration is proven. |
| “Selected item” | Clicking another row while typing changes what the model will act on. A selection in a second window silently retargets the first window's draft. | An explicit **Ask Tendy about this** attaches an authored subject reference and quoted observed context to the composer. Keep a visible removable “Using: Goal …” strip. Once attached, it stays pinned until the person changes it. Selection itself sends nothing. |
| “Proposal beside facts” | A ghost calendar block looks scheduled; fresh live facts silently rewrite the proposal's original reasoning. | A visibly labelled Proposed placement plus authored reason and observed basis. Keep the proposed artifact stable; live facts update independently. Committed blocks use the ordinary Agenda treatment. |
| “Needs me” | Every optional suggestion becomes an interruption or a count the person must clear. Opening a request dismisses it. | Reuse current authored Day/Needs me rules. Seen, answered, dismissed, and optional remain distinct. A proposal appears as a need only if the existing rules classify it that way. No universal priority sort or automatic interruption policy in core. |
| “Immediate” | An action paints success before the owner accepts it; model latency blocks typing. | Input feedback is immediate; pending, committed, source-sync pending, refused, and unknown outcomes remain different. Only reasoning waits on a model. |
| “Board” | Moving a calendar element moves its events, or Undo undoes a business action unexpectedly. | Layout controls act on elements; controls inside elements act on authored source state. Arrangement is an explicit mode/handle with separate undo. The default Today composition is useful without any arrangement work. |

## Exact action semantics: what can be promised now

The first proof should use a **new text block linked to the selected Goal**, not a whole morning cut, a PR landing operation, or a Later-row conversion. That narrows the effect to one existing planning action and makes the comparison understandable.

Existing source already provides the proposal/action path:

- `examples/stations/brian/stations/day/station.ts` exposes `proposeBlock` and `takeDayProposal`. The latter accepts `proposalInput`, currently just `{ id }` (`action-inputs.ts`). It enters `taking`, loads current Day state under `inTurn`, refuses while a calendar step is pending, applies `takeProposal`, saves/queues calendar work through `saveWithCalendar`, then redraws. This is current-state validation by the owning station, not a second board command bus.
- `assistant-proposal.ts`'s `placedSpanOf` keeps the original proposed span while its end is in the future. If the entire span has passed, it calls `freeForDuration` over the current blocks/rail and can choose a new time. `drawnProposalOf` explains “Take places it …” in its headline while its `span` and `spanLabel` still describe the original proposal. The next instant can change that computation again.
- `takeBlock` checks that the Goal/Later row still exists; `cutBlock` in `block.ts` checks positive duration and appends the block. That path is **not** a general exclusion check for overlapping calendar commitments. `arrange` accepts `{ id, start, end }`, and `reviseGoal` accepts the Goal ID and line; neither is a blanket expected-source-revision guard. `approveGoalProposal` has an expected existing-Goal revision, but it is a different proposal flow from the assistant's `takeDayProposal`.

**Promise now:** Take asks Day to perform its existing placement behavior using current state, which may reposition an expired suggestion. Preserve that behavior and its visible wording when reusing the existing Take UI. Do not relabel it **Apply exactly 14:00–14:45**, **Conflict-free**, or **Still matches the facts I reviewed**. A disclaimer or nicer preview cannot supply the missing owner check.

**Smallest guard for the new exact-placement UI:** extend the existing authored acceptance action with an expected *placement basis*. For this one-new-block slice, bind it to the durable proposal ID, the resolved start/end the person reviewed, and the identities/time spans/cancellation status of commitments intersecting that proposed interval. The owner recomputes that basis from its current observed source state inside the same serialized `taking` admission, before saving or enqueuing effects. Require the Goal to remain a valid target through its existing check. Reject a mismatch without mutating anything. A meeting outside that interval, another Goal's edit, an unrelated worker update, or a canvas move does not invalidate this guard. Do not use the whole board or whole Day revision.

The basis can be one opaque authored value derived from those dependencies; core only carries the existing action's declared input. It adds no authority or universal scheduling primitive. If the proposal claims an interval is free, the owning action must actually check relevant occupancy; retaining existing Take's overlap-permitting behavior cannot prove that claim. External calendar freshness remains bounded by the observed source state—the UI must not imply the owner has transactionally locked an external calendar.

## Concrete changed-facts state

Keep the original Proposed block visibly fixed at **14:00–14:45** in a slim proposal lane beside the Agenda. A newly observed meeting occupies **14:15–14:45** in the live lane. The proposal reads **Facts changed — meeting added at 14:15** with the new meeting title; below, show the deterministic refreshed candidate, for example **15:00–15:45**, as a second labelled placement. Do not slide the old proposal and keep its old reason as though it were the model's new conclusion.

The exact-application control is unavailable because its applicability predicate changed, with a visible reason. Offer **Review 15:00–15:45** and **Keep for later**/**Drop** only when the existing authored actions support them. Reviewing the new placement replaces the visible expected basis; **Add 15:00–15:45** submits it to the same owner for final validation. A race after that press can still refuse and retain the comparison. This extra review is caused by a changed action, not a manufactured approval checkpoint on unchanged authorized work. Tendy may explain the change later; recovering this state requires no model call.

For source unavailability, show **Last observed …; cannot validate this placement** rather than guessing an alternative. For an unknown action outcome, show **Checking whether this was added** and reconcile the original invocation. Never present a fresh Add button until the original result is known. These states are more valuable release proof than another successful generated plan.

## Three visually concrete directions

### A. Today board with a Tendy side conversation — recommended first

At a typical desktop width, the board occupies roughly two-thirds of the available work area and the existing conversation takes a narrow right-hand lane, separated by one light rule with no filled panel. Within the board, a narrow left column holds Goals above Needs me; the wide area is the Agenda's time rail. Section names, spacing, and aligned baselines establish hierarchy. All collection controls remain inside their actual board elements.

Select a Goal and choose Ask Tendy. Its name appears above the companion composer as the pinned context. The answer introduces a labelled Proposed block directly beside the relevant Agenda times, with Take/Drop or guarded exact-application controls beside that artifact. The conversation carries the rationale and an ordinary link back to the proposal. A global Tendy affordance opens this same conversation elsewhere; it does not create a new lane/session per station. Closing the lane preserves the board and draft.

**Strongest pro:** visible continuity and evidence/action comparison, with existing conversation behavior reused. **Adversarial tradeoff:** horizontal space is expensive; the companion can become the dominant UI while the board shrinks into a dashboard. Keep it dismissible, and do not move Agenda/Goal controls into the chat lane. On a phone, use a focused full-width companion view with a persistent compact subject strip and a direct return to the exact board item; do not shrink three columns plus chat to fit.

### B. Full board with an inline Tendy review margin

The board uses the full work width. Asking about a Goal places a short Tendy explanation and proposal in an open margin aligned with that Goal's Agenda target. Typography and a thin leader connect the subject to the proposal; no colored card background. The active composer sits immediately beneath that margin, while an **Open conversation** link reveals the same inherited transcript when history is needed. Only one active review margin is shown at once.

**Strongest pro:** the work stays dominant and the agent's contribution lives beside the thing it changes. **Adversarial tradeoff:** the user can lose conversational continuity as inline content moves or becomes crowded. A long reply, several proposals, or offscreen target makes this behave like a poorly located chat window. Do not create a separate message history per board element to solve that problem. This is the stronger visual direction if Brian prioritizes work-first presence, but it demands more focus/scroll/draft choreography than A.

### C. Focused comparison opened from the board

Today remains a spacious overview. Selecting a proposal opens a focused review spread: current Agenda on the left, the proposed difference aligned to the same time rail on the right, with Goal context and a short Tendy reason at the top. Actions sit beside the changed interval; existing conversation remains one reachable thread. Close returns to the preserved board viewport and selection. Both sides read the same authored sources; there is no cloned plan.

**Strongest pro:** clearest changed-facts and exact-effect review; useful on narrow screens and for large comparisons. **Adversarial tradeoff:** adds navigation before action and weakens the promise that the board is the working surface. Do not make this mandatory for every simple proposal. It is a fallback for complex comparisons, not the default first slice.

Use the current kit's typography, selection/focus tokens, action sizes, and explicit pending/refusal treatment in every direction. Agent attribution should be text, not an invented handwriting voice or mascot animation. Flat surfaces still need readable grouping, affordances, and focus; removing grey panels must not remove the boundaries users need to understand selection and action.

## First vertical slice and finite proof

1. **Continuity first.** The existing Day assistant is presented as Tendy. Today is the planning destination's visible name; retain current backing station/action identities unless a separate explicit migration exists. Open from Today and one other existing station, preserving session/history/draft. Existing capabilities remain independently checkable; entering a station adds none.
2. **One useful composition.** Instantiate Goals, Agenda, and Needs me as three real authored board elements once. Keep useful default placement. Select a Goal, change one ordinary source fact with existing controls, and move one element through arrangement controls; the fact and layout survive independently. Avoid destructive board removal in this first home template until recovery is proven.
3. **One reasoning turn.** Explicitly attach that Goal and ask for one 45-minute planning block. Show the selected subject and observed context before submission. Tendy uses its current authorized read/proposal path and saves one proposal with its basis and link to the same conversation. Receiving a source update never triggers another model call by itself.
4. **One honest action.** Put the proposal beside the Agenda. Either use current Take with its actual take-time semantics, or implement the small owner-side placement-basis guard before offering exact application. Exercise the changed-facts state above, then apply once through the same action/caller authority. Show committed local plan and external calendar synchronization separately where relevant.
5. **Two restart cuts.** Restart before acceptance: recover the same proposal and its observed basis, with current live facts beside it. Restart after owner commit but before the response is seen: reconcile the original invocation and show one block, not a second submission. Retain conversation identity, board placement and pending user draft. Reopening must not regenerate or automatically apply the proposal.
6. **Model unavailable.** Pause/fail Tendy's reply. Existing Goals/Agenda/Needs me controls and source updates still work. The one waiting contribution is clearly pending/failed; the rest of the surface is useful. Use the specification's existing latency criteria rather than inventing a new benchmark programme here.

This proves usefulness and continuity. It does not prove every station can become a board, cross-user sharing, new delegation powers, or automatic repair. Preserve existing capability checks and normal authorized direct action elsewhere; this proposal-specific Take flow is not a universal requirement that every Tendy action ask again.

## Architecture collisions to resolve explicitly

**Opaque draws versus global context.** Core cannot discover what a selected Goal/PR means by parsing arbitrary draw JSON or rendered DOM. The station must author the subject reference, human-readable context, and source/proposal association. The shell can carry that explicit context to the existing conversation; authorized station reads remain the route to current facts. This renderer-local selection/context seam is a design task, not an existing capability to assume. A displayed context chip is not an access grant.

**One SDK versus convenience action routing.** The companion and board must invoke existing catalogued actions as their real authenticated caller. The human's Take and Tendy's granted call must not use a hidden “apply proposal” endpoint with different validation. The proposed placement basis belongs in the owner's declared action input and implementation. Source semantics, including what constitutes an overlap or meaningful change, stay in Today-authored code.

**Persistent reasoning versus live facts.** Store the actual proposal and observed basis in the authored durable state that owns it; board geometry keeps a reference and placement. A latest draw is not an audit trail. Keep “the model used this then” distinct from “this is current now,” without persisting each feed tick into board history. The authored proposal must remain retrievable if the model is offline.

**Continuous assistant versus ownership migration.** “Today” and “Tendy” are product presentation decisions; changing the declared Day station ID is a lifecycle change under the rebuild plan. Do not casually rename that identity, copy the assistant into a new session, or merge transcripts. Separating the visible assistant from its planning surface need not move its daemon custody in the first release.

## Questions for Brian

1. Which default presence feels right: **a dismissible conversation beside the work (A)**, **Tendy speaking in an inline review margin (B)**, or **a focused comparison when you open a proposal (C)**? A is the lowest-risk first proof; B is the strongest work-first expression.
2. Should changing selection automatically change Tendy's draft context, or should **Ask Tendy about this** pin it until explicitly replaced? Recommend the latter so navigation and another window cannot silently change the subject.
3. When the suggested time no longer applies, should Take preserve today's “find a new slot now” behavior, or should the new review surface promise **exactly the placement shown**? Recommend the exact promise for the new comparison UI, with the small owner guard above; unchanged existing Take can keep its current behavior elsewhere.

These are product choices, not requests to reapprove existing permissions. Changed path: `.cache/verification/delivery-integration/tendy-release-adversarial.md` only. Verification: specification/source inspection and document whitespace check; no rendered visual evidence, tests, or live state operations claimed.
