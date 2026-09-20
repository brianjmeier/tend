# CFG-01 — Customize conversation presentation without a fork

ID: CFG-01
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: none
Project: [Stations](../../stations/spec.md)
Spec: [Audit and proposed solution](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Several presentation and extension conventions require changing Tend source.
Context page composition and an argv-only agent adapter do not provide the
public configuration seams these customizations need.

## Outcome

Ship a public conversation composition surface used by both Tend's default and
an authored footer/loading presentation. Preserve one controller/subscription
owner and ordinary editable React. Shared authored modules can supply defaults;
contexts are not forced to own all configuration.

## Acceptance criteria

- [ ] TDA-06, TDA-08–10, TDA-12, TDA-24 and TDA-36–37: implement the conversation proposals through the configurable composition surface; coordinate Pi command adaptation with CFG-02.

- [ ] Include the merged Fable conversation defaults: bounded tool-argument layout with accessible full content, quiet empty transcript, nearby overflow control, complete model identity and distinguishable dark human turns. These remain replaceable via the same public composition surface.

- [ ] Present the narrow composition design and ownership rationale, then build
  the first default/custom experience through that same public interface.
- [ ] Reuse the authored Personal/Work profile pattern from the referenced task;
  inspect its completed UI/reload integration before proposing new core profile
  machinery. Distinguish missing primitives from configuration already possible.
- [ ] Decide configuration scopes and precedence, ownership of user-authored
  presentation and skills, and the protocol/extension integration boundary.
- [ ] Deliver a first vertical proof: configurable chat footer and loading
  presentation over the same public interface used by Tend's default UI.
- [ ] Specify regression evidence for lifecycle, authority, drafts and requests.
- [ ] Keep extension interpretation, skill selection and legacy display-policy
  migrations in CFG-02–04; settle shared contracts together without one giant diff.
- [ ] Record the adopted decision in the domain/architecture docs and ADR;
  keep authority, lifecycle and request custody in their existing owners.
- [ ] Verify phone/iPad/desktop and public author types/bundling. No new SDK verb
  or second agent program is required by this composition change.

## Open questions / prerequisites

Use public read-only conversation facts and scoped controller callbacks supplied
by the existing renderer owner, with replaceable presentation parts and droppable
defaults. The public kit defines the interface and never imports application
implementation. Shared authored imports and explicit local composition determine
defaults/overrides; no new core profile or precedence registry. Test replacing
presentation during streaming and reconnect without lost drafts, duplicate
subscriptions/responses or reset request identity. See the researched brief.
Copied source is never overwritten automatically. No product question blocks
this first slice; implementation must validate the narrow public contract.

## Comments

2026-09-05 — Brian clarified that the requirement is user configuration without
changing Tend, not ownership by contexts under their current definition.

2026-09-05 — The referenced task subsequently implemented global profiles in
AI Sharing and began an authored Profile UI using a generic reload capability.
The spec records this counterexample to needing a built-in profile subsystem;
the UI follow-up was still in progress when inspected.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-workflows-configuration.md).
