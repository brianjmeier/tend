# Session tending — decisions from Brian, October 6, 2026

Status: accepted product decisions with implementation work still pending. This document records the Day design conversation and Brian's explicit annotations. It is not runtime verification or authorization to install a build.

## Product and identity

**“Tendy is tending your sessions.”** Replace the user-facing description that Workers are “being doubled.” Tending is per session, independent of AFK: it is useful for unwatched sessions, autonomous/repetitive work and back-burner work. Those scenarios do not silently enable tending.

Tendy is one recognizable identity expressed through many instances: the inherited Day assistant, station instances and session tenders/doubles. Preserve each instance's session ID, history, owner, memory and grants. Do not merge conversations or infer shared authority from their appearance. The inherited Day assistant is one preserved instance, not a singleton architecture for all Tendy instances. This supersedes earlier singleton product framing.

Planning belongs in Today. Tendy is available across Tend. Keep the existing internal Day identity and its saved work; visible naming is not a state migration or a grant expansion.

## Confirmed termination decision

Brian: “configurable on a case by case bases. Tendy and the user agree on a termination condition and there might be some predefined ones. Ideally these are deterministic and/or bounded and not decided by Tendy, risking this being stuck”.

Each assignment has an agreed termination condition. There is no accepted universal “Until I stop” default. Tendy can help formulate the condition, but ordinary runtime code must evaluate the enforceable condition or bound. Do not let the model repeatedly decide whether it is finished and thereby extend its own tending indefinitely.

Candidate presets (design examples, not a finalized list): a specific run reaches a defined terminal state; a specified time arrives; a fixed attempt budget is exhausted. A semantic condition that cannot be evaluated reliably needs an agreed deterministic bound and a visible handback outcome. Expiry must not silently renew or enlarge authority. Existing temporary AFK coverage keeps its original end condition during migration.

## Confirmed Pause decision

Brian accepted: **Pause suppresses every activation rule for that session until explicit Resume.**

A source refresh, restart, scheduled rule or navigation change must not silently reactivate a paused session. Pause applies to tending, not automatically to the underlying work session. Preserve history, proposals and outcomes. New tending work must be fenced; an already admitted action may finish and must retain its truthful outcome. Exact in-flight admission/recovery behavior remains implementation work, not something proven by the label.

## Confirmed visual direction

Brian accepted the proposed size hierarchy as a good starting point: 32px inherited companion, 24px station instance, 16px session tender. These are provisional visual markers, not fixed production dimensions or permission levels. Interactive hit targets remain independently usable.

Brian additionally proposed extending the character color into the session UI / Tendy board through a pale treatment or subtle border, without disrupting the theme. The intent is recognizable association with a station and a situation, state or workflow phase. Keep the established flat surfaces; this is not permission to add decorative nested gray or colored panels.

Size and color supplement readable context. Distinct instances must remain understandable in monochrome, with text enlargement and with assistive technology.

### Approved visual palette and context association

Use a stable station-associated identity accent, expressed sparingly through an edge, active tab underline or very pale tint. Use a smaller labeled indicator for changing state/phase so the station association survives progression. Workflow-specific phase colors remain authored presentation. Avoid recoloring the whole surface on every state change, confusing status colors with identity, or treating a visual token as authority.

Brian approved the concrete color-and-size study in this session with
**"love it!"** in response to "Does this palette feel right?". The selected
visual mapping is **Today — sage, Workers — lavender, Pull Requests — ochre,
Backlog — rose**, with canonical purple on the inherited companion. Cream
bodies and green sprouts remain consistent. Use the accents sparingly on
scarves and source/context cues; preserve the soft lavender/dark-plum controls.
Changing status remains a separate readable label/indicator, rather than
recoloring the instance or entire surface.

This approves the visual direction, not a completed runtime or exact pixel/hex
measurements. Production token values, contrast in both themes, monochrome
legibility and actual hit-area/focus behavior remain implementation checks.
Context color does not establish ownership: a Day-owned helper may tend a
Workers subject. Preserve the actual owner, subject, recipient and authority
independently. See [the approved study](notification-states/local-leaf/README.md#color-and-size-addition).

### Approved compact companion and reaction direction

Keep the station UI ordinary. The leaf belongs only around Tendy's compact
notice/composer surface. Brian selected the Leaf Tray, removed its pointed
upper-left corner and softened its crisp blue controls. Clicking Tendy opens
the existing composer; remove the persistent Talk to Tendy button. Tendy
replaces the current bottom-right notification presentation, retaining sources
and distinct Open/Clear semantics.

The accepted reactions use different silhouettes: seated Quiet, leaning
Attentive, side-facing Working with a neutral note, and extended-arm Presenting.
Text remains authoritative; a pose proves no progress, success or permission.
The earlier nearly identical pose key and full-page leaf directions are
superseded. Minimize remains a visual choice, distinct from Pause.

## Rejected labels and proposed replacement

Brian explicitly rejected these compound names:

- Tendy · Today
- Tendy · PRs
- Tendy tending billing migration · Workers

Do not implement them as the agreed naming scheme.

The subsequent recommendation, not yet explicitly accepted: keep **Tendy** as the name; put the work's existing title or owner in secondary context. A session might show a small character with “Tending”; details could say “Looking after this session.” Keep the exact instance identifiable and open its own conversation. Do not hide owner/scope information merely to shorten the primary name.

## State/control recommendations from Day + Astra

Candidate controls: Let Tendy tend, Pause tending, Resume tending, Rules.
Conversation opens by clicking the exact Tendy instance; the later local
companion decision removes the persistent Talk to Tendy button. Present the
exact instance, applicable rules, agreed termination condition and existing
scope. Missing authority leaves the affected behavior unavailable; activation
never silently broadens grants.

Separate tending intent and actual coverage from the work session's Running/Waiting/Resting status. Candidate tending states: waiting for work; reviewing a question; needs you with a specific reason; unavailable with a reason; pausing with an admitted action unresolved; paused. A helper process being alive alone does not prove effective coverage.

During AFK migration, preserve active away coverage and its original limits. Independently authorized per-session tending can continue when the person returns. If multiple rules cover one session, avoid duplicate tenders/effects; ending one rule must not erase another valid source. Manual Pause overrides all sources until Resume. Authored station code owns these meanings; Tend core carries generic identity, lifecycle, grants and presentation.

## Existing agreed architecture and release boundary

Ordinary UI interactions, action admission and source updates use deterministic authored components and existing validated actions, with no model call. Tendy reasons asynchronously. Today uses the existing Day-owned station board; conversation boards retain their separate owners. Live board element hosting is the missing generic display capability, not a new board owner or shared assistant transcript.

The first release preserves inherited assistant behavior/history/current powers. A first live Goals element can prove source-driven display and existing editing independently. Exact placement is a separate extension: today's Take may relocate expired proposals; it must not be relabeled as an exact-placement guarantee. Station generation, broader authority and conversion of every station are later work.

## Acceptance evidence to collect during implementation

- Enable tending for A while present; B stays untended when backgrounded.
- Apply a deterministic agreed end condition; no model judgment or silent renewal keeps the assignment alive.
- Pause A; scheduled rules, source updates and restart cannot reactivate it until Resume.
- Return from AFK: inherited away-only coverage ends under its old contract; independent coverage behaves under its own agreement.
- Race Pause/expiry with pending claims, grants and sends; prevent new admissions and recover already admitted outcomes without duplicate work.
- Open each visible Tendy instance and verify distinct preserved identity/history/owner/grants.
- Verify color/size association in light/dark themes, monochrome and enlarged text; preserve readable status and sufficient hit targets.
- Verify source refresh never resets board arrangement or uses appearance as permission/state authority.

## Open design work, not unanswered permission requests

Finalize the preset vocabulary and evaluable completion events;
recovery/handback behavior for each termination condition; final detailed
instance/owner labels; production size/color tokens and verified theme/access
behavior. The visual palette and compact companion direction are approved;
do not reopen them as unanswered permission questions.

## Related records

- [Product framing](framing-2026-10-06.md)
- [Release shape](release-shape.md)
- [Per-session controls and termination ticket](issues/03-session-tending-controls.md)
- [Instance appearance and naming ticket](issues/04-instance-appearance.md)

Later explicit user decisions in this document supersede conflicting earlier recommendations, including indefinite manual activation as a default and a single global Tendy conversation architecture.
