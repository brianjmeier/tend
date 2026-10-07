# TENDY-11 — Make station authoring and repair reviewable through Tendy

ID: TENDY-11
Status: needs-triage
Project: [TD-AUTHOR — Reviewable station authoring and repair](../projects/station-authoring-repair/spec.md)
Type: research
Created: 2026-10-06
Priority: P2 — later product slice; not a gate on inherited continuity
Blocked by: TENDY-06, TENDY-10
Spec: [Tendy](../spec.md)

## User intent

A station is where you tend agents and the tools they use to talk to you.
Tendy should help choose useful built-ins and, later, build or repair an authored
station. Brian's concrete example: a station is broken; Tendy sees the problem,
iterates its tools and stages a replacement. A station can be a small set of
inspectable rules and views, rather than another hardcoded Tend feature.

## Bounded investigation

Inventory the existing assistant's station-source/stage/replacement tools and
record exact grants/publication conditions before designing new capabilities.
Reuse the catalogued SDK and framework-owned lifecycle. Inspect related
[stock-station work](../../alpha-launch/issues/01-stock-station-quality.md) and
[customization story](../../alpha-launch/issues/02-customization-and-station-story.md)
before creating duplicate launch requirements.

Prototype a single broken authored fixture and a staged repair with visible
before/after, validation results, changed source, preserved state and a return
path. Separately show selecting a built-in station from a fresh isolated setup.
Do not auto-publish, add core workflow semantics or assume the first inherited
assistant proof grants new powers.

## Acceptance of the research

- Identify which current actions suffice and which catalogued amendments are
  actually missing; distinguish existing capabilities from requested expansion.
- Show ownership, state compatibility, pinned launch instructions, validation,
  publication authority and rollback/recovery in one inspectable flow.
- Keep broken old code from restarting during a repair and preserve user work;
  define the admission/replacement boundary under the existing station owner.
- Establish an isolated proof plan before proposing a production conversion.

## Open choices

How much source/rules users see by default; the smallest comprehensible station
package; repair versus replacement; who publishes a team station. These need
concrete examples and design discussion, not an inferred runtime migration.

## Comments

2026-10-06 — Filed as a later Tendy product slice during onboarding. No station
builder, new authority or automatic repair is implemented by this filing.

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.
