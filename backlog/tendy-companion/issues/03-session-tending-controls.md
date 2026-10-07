ID: TENDY-03
Status: needs-triage
Project: [TD-POLICY — Per-session tending policy](../projects/session-tending-policy/spec.md)
Type: feature
Created: 2026-10-06
Spec: [Session tending decisions](../session-tending-decisions-2026-10-06.md)

# Per-session tending with agreed termination and persistent Pause

## Scope

Implement per-session tending independently of AFK, preserving each instance's identity, history, owner and existing authority. User and Tendy agree on an enforceable termination condition per assignment, potentially from presets. No universal indefinite default and no model-controlled self-extension.

Pause suppresses every activation rule for that session until explicit Resume, including across restart. It does not implicitly stop the underlying session. Preserve admitted outcomes and distinguish desired tending from actual available coverage.

## Acceptance

Use the runtime/control acceptance scenarios in the linked decisions. Preserve old AFK coverage's bounds; prevent duplicate effects when multiple rules contribute; fence late claims/grants/sends on Pause or expiry. Show the condition, active rule sources and unavailable coverage honestly. Do not broaden grants or implement domain-specific rules in core.

## Open implementation work

Choose the smallest deterministic condition representation and presets, define observable completion events and handback outcomes, and design migration/in-flight recovery against the current code. This filing is not implementation completion.

## Comments

### 2026-10-06 — User decisions filed

Brian explicitly chose case-by-case agreed deterministic/bounded termination and confirmed Pause overrides every activation rule until Resume. This replaces the proposed default “Until I stop.”

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.
