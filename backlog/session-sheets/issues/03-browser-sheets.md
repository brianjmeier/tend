# SS-03 — Show and inspect browser pages beside a session

ID: SS-03
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

[Visual pairing with the agent](../motivation.md) governs this ticket: the board is the
shared place to reason together, and this surface helps both participants show,
question and revise engineering ideas. Develop the supporting agent guidance
alongside the primitive; [SS-05](05-visual-pairing-skills.md) verifies the integrated behavior.

## Problem

A user reviewing an agent’s work needs to see a running preview or cited page and point at the exact element under discussion, including a preview hosted on the session’s remote machine.

## Outcome

The agent shows a browser prototype while the human continues to see the board. Both discuss and point to parts of the idea; page navigation, visible agent activity and exact element references support the conversation and its next revision.

## Acceptance criteria

- [ ] Implement page-sheet composition through SS-01’s shared presentation behavior, keeping the board available and preserving focus.
- [ ] Show a remote development preview and an ordinary signed-in website, clearly displaying origin/machine and preserving the intended isolated browser session across supported devices.
- [ ] Provide Back, Forward, Reload and Open outside, with meaningful unavailable/reconnect states.
- [ ] The user can pick an element and see the selector or supported selection representation that will accompany the next message.
- [ ] Demonstrate the agent interacting with the page while its activity is visible to the user, with ownership of user-versus-agent input defined.
- [ ] Define supported desktop/mobile behavior, browser session ownership and page-isolation boundaries; clearly label any screenshot fallback that cannot support element picking.

- [ ] Demonstrate the agent prototyping an idea in the browser while the human still sees and uses the board, then revising it in response to the human’s feedback.
- [ ] Accompany the browser primitive with agent guidance developed and exercised under SS-05.

## Open questions / prerequisites

Brian confirmed both development previews and ordinary websites, including
signed-in sites. Prove a viable browser/session mechanism across supported
surfaces before broad implementation; research and present the architecture.
Preserve focus beside the board. Define isolated browser-profile lifetime and
credential handling without assuming access to the user's existing Chrome
profile. Authentication flows, remote previews and human/agent input ownership
are acceptance cases; a frozen screenshot alone cannot meet interactive scope.
Snapshot pinning is WB-05.

## Design reference and collaboration

[Tend Audit and Explorations](https://claude.ai/code/artifact/d4b7f42e-a83f-40cd-a354-b28707a8ff73?org=349ce479-cb17-468c-9749-7b605e085cc3) — X3 Browser — a page from the devbox, X3 Browser dark, and the BROWSER notes.
These are design proposals, not evidence of shipped behavior or approval of
a new SDK verb. Light/dark variants are references for the same feature.

Implementation will be built collaboratively by Codex and Fable 5.1. Brian confirmed that the implementing agents will have access to this artifact; consult it together for visual details and resolve its open questions before fixing the design.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

2026-09-05 — Brian requested adding the visible Files / Editor / Browser /
Board Cards explorations to the backlog, with Fable 5.1 collaboration and
access to the artifact during implementation.

2026-09-05 — Brian’s pairing motivation adds board coexistence, two-way
engineering discussion and accompanying agent skills as delivery requirements;
the visual artifact does not override those outcomes.
