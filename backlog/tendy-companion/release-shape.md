# Tendy release shape

Status: intended release experience. Historical alpha.75 delivery is separate; Tendy has partial isolated candidate implementation and local design-only canvases. No general Tendy release is claimed.

## The promise

Tend is where you tend your agents. Tendy helps you understand their work, discuss it visually, and act when your involvement matters. Stations provide the tools and rules for a kind of work; a board makes that work visible and takeable.

The first release preserves what Day already does. Today remains the daily starting point. The inherited assistant is one Tendy instance, reachable across Tend with the same history, memory, model, permissions and outstanding proposals. Station instances and doubles are also Tendy; they retain their separate identities, owners and scopes.

## A concrete first journey

1. Open Today. The existing Goals, calendar commitments, planned blocks and Needs me work are present.
2. Select a planned block. Choose **Ask Tendy**. The conversation opens beside the board with a visible reference to that block. The question is a draft; opening it does not send it.
3. Ask how to make room for a review. Continue editing the day while Tendy considers it. Its contribution identifies the facts it used.
4. Inspect the proposed change beside the current Agenda. The current plan remains the source of truth. Changing a relevant fact marks the proposal as needing a fresh check.
5. Take the proposal through the existing station action. The action validates current facts and authority, then shows the actual committed, refused or unknown outcome. A refusal preserves the draft.
6. Answer an existing Worker question directly or discuss it with Tendy. Workers retains the question, recipient and action ownership.
7. Restart. Conversation identity/history and saved facts remain. Layout, drafts, pending decisions and recoverable action outcomes require separate proofs before a release claim.

## The recurring pattern

Working name: **Work review**, following Day's Astra recommendation. Use concrete labels in the interface: **Review plan**, **Review changes**, **Answer question**.

An agent brings evidence, an explanation and a next step into the shared conversation/board. The person can inspect, question, revise or delegate further. Existing authorization may allow action before review; the pattern must not manufacture an approval checkpoint. The station owns validation and effects, and the outcome remains visible.

| Moment | What the person sees | What Tendy contributes | What remains deterministic |
|---|---|---|---|
| A Worker needs an answer | The question, author and relevant work | A useful explanation or suggested answer | Opening the question, editing and sending the actual answer |
| A plan needs revision | Current commitments and blocks | Alternatives with a stated basis | Moving a block, conflict checks and recording the result |
| A PR is ready for review | The evidence and native artifact | A synthesis and proposed next step | Navigation, current status and the owning PR action |
| A station fails | The actual failure and last usable view | Diagnosis and a staged repair candidate | Keeping work, validating source and activating a verified replacement |

Station repair is a later capability. It must not silently add filesystem, shell or replacement powers to the inherited assistant release.

## Stations, boards and plugins

**Station:** a tool and working place for a kind of work. It owns rules, state, sessions, connections and actions. This refines Brian's definition: where you tend agents and the tools they use to talk to you.

**Board:** an arrangement of live elements, evidence and annotations. It can combine views of several stations without taking over their state or granting access.

**Project:** a grouping of related work across stations. It supplies context, not implicit authority.

**Plugin:** an installable package of capabilities. It can contain a station and useful defaults; it need not become another daily navigation concept.

“Tell Tendy how you work” can be the authoring surface. Tendy adapts a built-in and shows what it reads, remembers and does. Rules express intent; connections, durable state, validation, exceptions and maintenance still need owners. A rules-first authoring experience does not mean a rules-only runtime.

## Board primitive and consistency

Working layout, agreed with Day and Astra: a flat Goals strip above Agenda and Needs me, beside the existing resizable conversation pane. A ready proposal announces availability without opening a pane, moving the board or stealing focus. **Review proposal** opens a comparison inside Today beside the relevant item; it adds no third persistent panel. On a phone, Today and the same conversation are switchable surfaces, and return restores the exact selection and scroll.

Preserve existing assistant session boards and their controls/preferences. The current SDK already supports station-owned boards through `board.patch/read({station, board})`, separate from conversation-owned boards. Prefer an existing Day-owned board for Today's template and keep Tendy's discussion boards intact. Shared rendering does not require merging distinct saved work. The missing primitive is the live element host, rather than a new board owner or a second persistence API.

Use three separate owners: the board owns arrangement; the trusted station owns source facts and actions; the renderer owns focus and interaction drafts. A source update never changes arrangement or creates an undo entry. Adding an element never grants a capability.

Compiled authored components update from revisioned projections. A model is absent from ordinary clicks, typing, dragging, source refresh and action admission. Tendy contributes asynchronously beside these controls. Templates are instantiated once; later layout changes are proposals, with the person's customization preserved.

Start with one live element and one existing authored action. The Goals edit proves deterministic dispatch and a durable effect; it does not prove stale-edit rejection because reviseGoal has no expected-revision input today. Then compose Today from Goals, Agenda and Needs me. A second PR surface and an unrelated plugin fixture must prove the host remains generic before converting other stations. See [the proposed element contract](live-board-elements/spec.md) and [the adversarial review](live-board-elements/adversarial.md).

## Preserve identity before simplifying names

Use **Today** as the displayed planning name without changing the existing station ID or moving its sessions. Expose **Tendy** as the assistant's product name without spawning a replacement persona. Preserve the authored role references, memory and grants until a deliberate migration proves continuity.

Existing launch skills are pinned. A visual rename cannot silently replace the assistant's instructions or broaden its powers. Any later instruction/capability migration must use a supported, reviewable path and verify the same identity and history afterward.

## Architecture interpretation

The current SDK and architecture define the product contract: one catalogued SDK, plain async authoring, framework-owned lifecycle and opaque authored draws. MCP makes the same operations available to agents. Connectors acquire facts; authored stations define workflows; Tend displays and carries them.

The referenced architecture session describes owners, ports, rules and obligations. It is not evidence of a decided Deno runtime replacement. Use its ownership discipline to simplify the implementation, without presenting an unverified runtime change as the product story.

## Release cutline

Prove inherited assistant continuity, contextual conversation, usable Today, existing proposals/Needs me actions, and interruption/recovery behavior. Keep broader station generation, new authority, shared team permissions and conversion of every station outside this first proof.

The decisive failure test: disconnect Tendy for a minute. The person can still edit a Goal, move a block, answer a question, arrange the board and receive live facts. Reconnect it, change a relevant fact while it reasons, and verify that a stale proposal cannot apply against the wrong state.

### Existing Take is not an exact placement contract

Day's current `takeDayProposal({id})` rereads state, but an expired block proposal can be repositioned at take-time. Its drawn original span and resolved placement can differ. It is not a blanket source-revision or calendar-overlap guard. Inheriting that action preserves its current semantics; the prototype must not imply otherwise.

For a new **Apply this placement** interaction, Day's authored action needs an exact placement-basis guard: the proposal identity and effective contents/version, referenced work, resolved span, relevant occupied intervals and placement constraints. Derive interval membership from current state so a newly added meeting participates; compare canonical facts in stable order. Recompute under the same serialized mutation owner, then commit that validated candidate without recomputing it again. A changed basis performs no write and replaces Apply with **Review updated placement**, showing the old and current candidate. That press refreshes the review only; applying it is a separate press. An unrelated Goal rename or distant meeting must not invalidate the proposal. This is a proposed guard, not implemented behavior.

Exact placement does not establish conflict freedom: an unchanged interval set can already contain an overlap. Preserve and disclose current behavior until an authored exclusion policy is separately defined. The honest guarantee is **Applied the reviewed placement against Today's latest observed facts**. Local serialization cannot lock an external calendar. Show **Applied in Today**, **Calendar sync pending**, and **Calendar sync failed** as distinct outcomes. Day and its Astra partner agreed with these refinements.

## Questions awaiting Brian

- The common review pattern name is provisional; “Work review” is a working name. Refine the station definition Brian gave—where you tend agents and the tools they use to talk to you—and how much board arrangement freedom helps the first experience.
- Automatic context: selected item plus visible context, the whole current station, or all stations with a visible scope control?
- Unsupported rules: keep prior behavior, activate an explicitly partial rule, or resolve the rule before activation?
- Interrupted work: which loss hurts most—unsent drafts, pending decisions, or action outcomes—and what must be recoverable?

No unanswered question above is treated as approval. The isolated prototype can use explicit selected-item context and retain current behavior as stated working assumptions.

## Accepted session-tending language and multiplicity

**“Tendy is tending your sessions.”** Use this in place of “Workers are being doubled.” Tending is per session and independent of AFK: unattended focus, autonomous/repetitive work and back-burner work are useful cases. It is not a global all-or-nothing assistant mode.

Tendy has many instances. Shared character identity connects the inherited assistant, station helpers and doubles; size and color distinguish them. Labels and source identity keep the meaning readable, and visual differentiation never implies additional authority. The latest human decisions accept the 32/24/16px starting size hierarchy, subtle surface color association, agreed deterministic/bounded termination and Pause overriding every rule until Resume. Final tokens/labels, enforceable preset events, in-flight recovery and migration still need design and proof. See [the latest decisions](session-tending-decisions-2026-10-06.md) and [current policy](current-tending-policy.md). See [the confirmed framing](framing-2026-10-06.md#session-tending--brians-accepted-direction-october-6).

## Implementation checkpoint

This is the intended experience, not a release receipt. [The handoff](HANDOFF.md)
and [roadmap](roadmap.md) own current sequencing. The preserved desktop WIP
has a strict source-bound view shape, inherited continuity and real desktop
Goals proof. TENDY-05/06 have separate verified draft PRs; phase07 final
retakes/PR remain. The isolated mobile bridge works, but scaled actual Goals
editing is unusable; general per-session policy also remains open. Keep the
historical alpha.75 baseline separate from this candidate.

The current [HTML design system](design-system-2026-10-07/README.md) and
[NIGHT integration](night-integration-2026-10-07.md) are design/spec artifacts.
Last night can be presented before its narrative report without a model call;
work outcome, observation freshness and the existing double decision remain
separate facts. Proposed UI does not close the existing NIGHT runtime tickets.
