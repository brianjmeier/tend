# User-controlled interruptions and handback

Project: TD-ATTENTION
Status: needs-triage
Kind: authored policy prototype
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

User-authored rules bring one actionable question, one unavailable assignment and one optional proposal to the person with immediate exact-source handback.

## Current state and ownership

Authored Day/Needs me rules and exact source action/instance association; TD-PRESENCE owns generic delivery/presentation.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-12](../../issues/12-interruptions-and-handback.md)

## In scope

- Inventory existing interruption/request rules; distinguish mandatory attention from optional review.
- Explain source/rule, exact work/recipient, seen/opened/answered/dismissed/deferred/completed and truthful action outcomes.
- Preserve drafts, paused agreements and no duplicates from overlapping rules or views.

## Out of scope

- Implementing the compact tray/launcher (TD-PRESENCE), a core/global priority model, durable inbox, automatic focus/pane changes or broader grants.
- Sending notifications or messages to other people, or requiring new general rules before preserving current Needs me behavior.

## Dependencies and sequence

[TENDY-03](../../issues/03-session-tending-controls.md), [TENDY-06](../../issues/06-prove-inherited-assistant.md). Dependency gates are milestone-specific; see sequence below.

- Document current Day/Needs me rules and one bounded fixture for each of the three cases.
- Prototype editable user rule examples and explicit handback/quiet behavior.
- Exercise overlaps, stale source, Pause/end, current draft, light/dark/keyboard/mobile/reduced motion.

The TENDY-03 dependency applies to the new-assignment interruption branch.
Existing question/proposal inventory and prototypes can proceed independently;
current Needs me behavior does not wait for a new policy rollout.

## Completion gate

- A person can explain/edit why an interruption occurs and act on its exact source.
- Opening/clearing/deferment are distinct from answers or work completion.
- No proposal moves layout/focus, resets drafts, silently resumes tending or duplicates an effect.
- Prototype versus validated actions and remaining escalation/deferral choices are labelled.

## First bounded slice

One existing authored question and one optional proposal with an inspectable rule/source distinction; reuse TD-PRESENCE delivery fixtures.

## Open decisions

- Grouping/deferral, focus/quiet rules, unresolved work at termination and team ownership. Local tray location and Open/Clear semantics are settled.

## Evidence and design references

- [Interruption prototype ticket](../../issues/12-interruptions-and-handback.md)
- [NIGHT source-attributed handback](../../night-integration-2026-10-07.md)
- [Notice state guide](../../notification-states/README.md)
