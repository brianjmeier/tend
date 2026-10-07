# Compact Tendy presence and source notices

Project: TD-PRESENCE
Status: needs-triage
Kind: production feature
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

The existing Tendy conversation is opened from a quiet character launcher, with truthful source notices in the accepted compact tray.

## Current state and ownership

Renderer shell notice/companion presentation and SessionSurface; authored Day instance selection. Shared token changes coordinate with TD-ROLLOUT.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-04](../../issues/04-instance-appearance.md)
- [TENDY-06](../../issues/06-prove-inherited-assistant.md)

## In scope

- Adopt TENDY-06’s completed continuity proof; retain existing instance/session/role/history/model/memory/grants.
- TENDY-04: factual instance markers/context accents, accessible labels, distinct reaction families and production visual validation.
- Character click opens the exact existing conversation; replace the persistent Talk pill and current bottom-right station-notice presentation.
- Source-labelled info/decision notices, exact Open target, local Clear, stable recipient/draft/focus/input anchor, explicit Minimize/Restore and reduced motion.

## Out of scope

- New activation, termination or Pause rules (TD-POLICY); deciding which authored rule interrupts the user (TD-ATTENTION).
- A durable notification inbox/history, a singleton conversation, ordinary worker marks implying tender coverage, or replacing bottom-center Toasts/local validation.
- Rewriting inherited continuity or granting broader powers through color.

## Dependencies and sequence

[TENDY-06](../../issues/06-prove-inherited-assistant.md). Dependency gates are milestone-specific; see sequence below.

- TENDY-06 is done as an isolated candidate/draft PR; preserve it as dependency evidence, not installed behavior.
- TENDY-04 first resolves factual identity/appearance and the compact launcher; then migrates existing station notices with continuity cases.
- Use separate PRs for launcher/identity and source-notice delivery; keep them pointed at the established feature branch.

## Completion gate

- Opening from multiple locations targets the preserved instance and sends/retargets nothing.
- Info, needs-you, failure/unknown-outcome, incoming-while-composing and minimized notice states retain source/action meaning.
- Notice arrival does not move the input, steal focus or lose a draft; minimize never means Pause and does not auto-restore.
- Keyboard, touch, theme contrast, text enlargement and reduced-motion evidence cover actual controls; marker and target sizes are measured separately.

## First bounded slice

One renderer/authored-presentation slice replaces the persistent Talk entry with a character launcher while proving the inherited draft/recipient stays unchanged.

## Open decisions

- Detailed instance/owner labels and production token mapping remain implementation/design work. The accepted palette and local tray do not need reopening.

## Evidence and design references

- [Original four-pose animation exports and verification](../../animation-sprites/README.md)
- [Deferred seated foot articulation](../../animation-sprites/deferred-foot-motion.md)
- [Tendy state guide](../../notification-states/README.md)
- [Approved tray and colors](../../notification-states/local-leaf/README.md)
- [Continuity receipt](../../implementation/continuity/README.md)
