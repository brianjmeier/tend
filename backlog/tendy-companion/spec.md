# Tendy — inherited assistant, session tending and live station boards

Created: 2026-10-04
Updated: 2026-10-07
State: Program with scoped projects; design delivery complete, isolated runtime WIP partial
Start here: [Scoped projects](projects.md) · [Agent onboarding](HANDOFF.md) · [Roadmap](roadmap.md) · [Implementation checkpoint](implementation/README.md)
Designs: [HTML canvas](design-system-2026-10-07/index.html) · [Discussion](design-discussion-2026-10-07.md) · [NIGHT integration](night-integration-2026-10-07.md)

Brian initially parked the companion behind the audit, then authorized isolated
product and implementation work. The audit's alpha.75 delivery is complete;
Tendy has partial application code but is not installed. A new agent should
continue after the completed [TENDY-05](issues/05-integrate-live-view-contract.md), which repaired
known strict type integration seams before another feature is added.

## Project boundaries

The [project map](projects.md) is the current delivery structure: six UI/platform
projects plus five independent policy/research/capability projects. Each charter
has one outcome, responsible modules, exclusions, milestone dependencies and a
completion gate. TENDY-01 coordinates the program; canonical tickets remain
in their original files and have exactly one primary project.

The design library (TENDY-14) is complete. Interaction prototype (TENDY-13) and
future production rollout (TENDY-15) are separate deliverables.
[NIGHT’s seven projects](../night-reliability/projects/README.md) own existing
reliability work and do not depend on adopting the new general tending policy
or visual treatment. Filing these scopes starts no application implementation.

## Current product contract

Tendy is one recognizable identity expressed through many instances.
**“Tendy is tending your sessions.”** The first proof preserves Day's existing
assistant identity, conversations and current powers; Today holds planning.
Station helpers and session tenders retain their separate owners, histories
and authority. Per-session tending is independent of AFK. User and Tendy agree
on deterministic and/or bounded termination; Pause suppresses every activation
rule until explicit Resume. The model cannot extend its own assignment.

The live board proposal gives authored stations a generic display host. Board
layout, source facts/actions and renderer drafts have separate owners. Ordinary
updates and controls use deterministic code with zero model calls. Begin with
one real Goals element on the existing Day-owned station board. Broader station
conversion, new powers and MCP/tool promotion are separate later slices.

[Framing](framing-2026-10-06.md) and [latest human decisions](session-tending-decisions-2026-10-06.md)
own the product choices. [Current policy](current-tending-policy.md) describes
what doubles actually do today; the new policy has not been implemented.
[The roadmap](roadmap.md) separates the first useful demonstration, general
tending, mobile and portability gates. The [handoff](HANDOFF.md) maps code,
collaboration, isolation, evidence and unresolved choices.

## Historical idea and prototypes retained

The Day assistant has grown beyond organizing a day. Explore Tendy as a continuing assistant identity, with Today as one planning workspace. Conversation, Working for you and Preferences are separate destinations. Stations keep ownership of work; the character is an optional expression of the assistant.

The original POC uses a sprout character tied to Tend's leaf and indigo accent. Character, Compact and Hidden preserve access. Its handoff/pause/review controls are simulations, not runtime controls. The follow-up deliberately narrows the experiment to discoverability, readable questions, named station ownership and optional presence before considering those authority semantics.

## Preserved artifacts

- [Portable interactive HTML](prototype/tendy-poc.html): embedded JS, CSS, fonts and original mascot; no external runtime dependencies.
- [Readable React/CSS source](prototype/src/App.jsx), [styles](prototype/src/styles.css), [original asset](prototype/public/assets/tendy.png) and its [provenance](prototype/public/assets/tendy.provenance.json).
- [Full source archive](prototype/full-source.zip): 97 source/support/evidence files, including build scripts, package manifests and template infrastructure. Excludes borrowed node_modules, transient cache and duplicate dist output. Extract to a separate prototype directory when resuming. Keeping template tests in this archive avoids adding them to Tend's ordinary test discovery.
- [Design QA](prototype/design-qa.md), [verification/evidence index](prototype/verification.json), [Astra review](prototype/concept-review.json), [resolution record](prototype/review-resolution.json), [screenshots](prototype/evidence/index.json).
- [POC readme](prototype/README.md) and [portable HTML hash](prototype/standalone-provenance.json).

Original reports retain their historical local paths and source-task metadata. The durable copied artifacts and full-source archive above are the resume point; the temporary preview URL is convenient while its server lives, not the archive's dependency. The source visual of Day is now also committed at [the audit capture](../ui-audit-2026-10-04/report/screenshots/067-001-day-main.jpg).

## Reference research

- [Grok Bot](https://x.ai/news/introducing-grok-bot): familiar continuing teammate and conversational handoffs.
- [OpenAI Dots](https://openai.com/index/introducing-dots/): named personal agent, visible identity and activity.
- [ChatGPT Mini/Pets](https://help.openai.com/en/articles/11391654-chatgpt-business-release-notes): desktop companion/pet reference confirmed by Brian; optional quick access. Mini behavior was documentation-grounded, while Dots' example workspace was visually inspected.

The POC's “The idea & references” view holds the complete reasoning, naming alternatives, IA recommendation, tradeoffs and questions.

## Design work still open

Tendy and Today are the working product direction, with continuity and many
instances explicitly chosen. The original Kip/Bud naming alternatives are
historical explorations. Final mascot asset, labels, exact theme tokens and
end-condition presets still need concrete prototypes. The accepted 32/24/16px
starting hierarchy and subtle color association are recorded in the latest
decisions; rejected compound labels must not be restored as agreed names.

The prototypes are frontend simulations. They do not prove real agents,
grants, background execution, expiry, Pause acknowledgement, draft-version
binding, native persistence or the new mobile host. The current desktop WIP
now has green core/UI/examples types, a real two-owner persistence/restart test
and a generic compiled desktop source-refresh/edit proof. Inherited continuity
passes independently; actual Goals desktop proof passes with final retakes/PR
pending. The mobile bridge works, but actual scaled Goals editing remains
unusable and parked while station/board interaction is prototyped. [Recoverable patch and exact scopes](implementation/README.md).
Workflows remain authored station code; generic hosting never recognizes
Day/Tendy semantics.

## Current design-system and NIGHT specification

The local HTML study covers all eight stations and 96 public visual component
families. It carries the approved palette, compact rounded Leaf Tray,
click-to-compose, distinct reactions and independent context/status channels.
The [discussion record](design-discussion-2026-10-07.md) separates human
approvals from proposals and historical imagery. Application source is not
changed by this design study.

The [NIGHT contract](night-integration-2026-10-07.md) adds an always-openable
Last night ledger, explicit work outcomes/freshness, attributable decisions and
the existing double handoff. Main is pinned at `eefa7d2ae`; NIGHT ticket owners
retain runtime implementation and proof. No new reviewer role, ninth station,
core workflow parser, permission expansion or durable notification inbox is
introduced.

## Deferred tool promotion

[Promote MCP or tool to Tend](mcp-promotion.md) would let Tendy help the user
bring an MCP server or portable custom tool from Claude Code, Codex, OpenCode
or Pi into a shared daemon-owned instance. Tend-launched sessions would use it
through Tend MCP. Deterministic inspection, planning, application, verification
and undo helpers would handle repeatable work; Tendy would resolve preferences
and exceptions with the user, including who gets access. Brian deferred this
nonurgent idea on 2026-10-06. It adds no runtime authority or changes to the
retained companion prototypes.

## Tickets

- [TENDY-01 — Coordinate inherited Tendy, session tending and live station boards](issues/01-revisit-companion.md)
- [TENDY-02 — Promote MCP or tool to Tend interactively — P3 deferred](issues/02-promote-mcp-or-tool.md)
- [TENDY-03 — Per-session tending, agreed termination and Pause](issues/03-session-tending-controls.md)
- [TENDY-04 — Instance appearance and simpler labels](issues/04-instance-appearance.md)
- [TENDY-05 — Integrate the live view contract without widening session links](issues/05-integrate-live-view-contract.md)
- [TENDY-06 — Prove inherited Tendy navigation and conversation continuity](issues/06-prove-inherited-assistant.md)
- [TENDY-07 — Prove a real Goals element on the existing Today board](issues/07-live-goals-today-board.md)
- [TENDY-08 — Host named live views through the isolated mobile bridge](issues/08-isolated-mobile-live-views.md)
- [TENDY-09 — Review changed facts and recover uncertain action outcomes](issues/09-guarded-work-review.md)
- [TENDY-10 — Prove the board host beyond Today before converting stations](issues/10-board-station-portability.md)

- [TENDY-11 — Reviewable station authoring and repair](issues/11-station-authoring-and-repair.md)
- [TENDY-12 — User-controlled interruptions and immediate handback](issues/12-interruptions-and-handback.md)

- [TENDY-13 — Station/board interaction prototype](issues/13-station-board-interaction.md)
- [TENDY-14 — Completed design-language library](issues/14-design-language-library.md)
- [TENDY-15 — Shared-kit and station visual rollout](issues/15-shared-kit-station-rollout.md)

## Comments

### 2026-10-04 — Parked by Brian

“for tendy just keep it in backlog with prototype and all so we can pick it up later.” The audit is the current priority; this remains a separate deferred feature.

### 2026-10-06 — Agent onboarding checkpoint

Later authorization supersedes the initial parked state. The start-here guide,
roadmap, current-policy inventory, portable 28-file WIP and eight bounded tickets
make resumption possible without reconstructing the chat. No application work
was completed or installed by this documentation checkpoint.
