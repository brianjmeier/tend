# Desktop and mobile UX audit

Investigate the eight candidates in the [original research map](map.md) and
implement the assigned proposals from the finished Fable audit. The original
candidates remain hypotheses until reproduced. The map preserves prior evidence,
research references and temporary setup details; ticket files own current
status and acceptance criteria.

## Execution constraints

Use a new isolated local context with Pi on Brian’s Codex subscription. Do not
use devbox contexts, work APIs or the daily-driver configuration. The prior run
was blocked by a locked Mac; do not work around the lock. Temporary setup and
installed build facts must be rechecked rather than assumed current.

Check native iOS/Android behavior and include tablet coverage. Distinguish
emulator, physical-device and accessibility evidence. Physical camera/QR/cancel
and keyboard checks remain relevant from the release follow-up. Reproduce outstanding hypotheses before fixing them. The new audit identifies
source-confirmed issues and assigns scoped fixes to the existing tickets.

The full sweep now authorizes isolated verification and scoped fixes. Available
iOS simulator targets were checked: an iPhone 17 Pro is booted and several iPad
targets are installed. No native feature interaction was tested in this source
sweep. Use a shared isolated fixture/build for all eight issues and future UI
features; preserve installed daily-driver configuration. Device installation,
physical access and Android/assistive availability must be established explicitly
when needed. Do not portray browser resizing as native-device proof.

## Tickets

- [UX-01 — Verify touch controls on mobile](issues/01-touch-targets.md)
- [UX-02 — Verify composer and terminal with the software keyboard](issues/02-software-keyboard.md)
- [UX-03 — Verify pairing, scanning and recovery](issues/03-pairing-recovery.md)
- [UX-04 — Verify Home with empty and populated workspaces](issues/04-home-entry.md)
- [UX-05 — Verify session identity in dense navigation](issues/05-dense-navigation.md)
- [UX-06 — Verify process, activity and connection status](issues/06-status-clarity.md)
- [UX-07 — Verify keyboard and assistive navigation](issues/07-keyboard-accessibility.md)
- [UX-08 — Verify hierarchy, type scaling and contrast](issues/08-type-and-hierarchy.md)

## Finished Fable audit

The [Fable delivery contract and proposal map](../research/2026-09-05-fable-design-audit.md)
assign all 42 final proposals to existing owners, including UX-09 for recovery
and UX-10 for loaders. Fable implements the proposals and verifies pixel-perfect
visual fidelity; Codex reviews code, integration and behavior. The artifacts own
visual detail, subject to Brian's confirmed product decisions.

- [UX-09 — Recover visibly from a failed context view](issues/09-context-view-recovery.md)
- [UX-19 — A refusal toast wraps to the screen](issues/19-refusal-toast-wraps.md)

## Shared loader and motion

[UX-10 — Make the wind-blown leaf Tend's shared loader](issues/10-leaf-loader.md)
adds Fable-built wind motion, editable source and a Lottie deliverable, plus the
migration of generic loaders to the shared leaf. It joins the kit/conversation
passes and retains meaningful status text and reduced-motion behavior.

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [UX-11 — Capture reusable Blender workflow learnings](issues/11-blender-workflow-learnings.md) | ready-for-agent |
| [UX-12 — The live harness boots from the repo: `live.html` points at the real entry](issues/12-live-harness-boots.md) | ready-for-agent |
| [UX-13 — iPad: the header's recovery verbs are 24px presses on a touch screen](issues/13-tablet-header-verbs-are-touch-sized.md) | ready-for-human |
| [UX-14 — The rail's section label truncates at the 244px rail](issues/14-rail-section-label-truncates.md) | needs-triage |
| [UX-15 — Harness drift: `state=shell&layout=s2contexts` crashes the example PRs view](issues/15-harness-s2contexts-crashes-prs.md) | ready-for-agent |
| [UX-16 — A native device pass for the failed-view recovery states (iPhone, iPad, VoiceOver, touch)](issues/16-native-device-pass-for-recovery.md) | ready-for-human |
| [UX-17 — A context reload in flight shows nothing on the page](issues/17-reload-in-flight-is-visible.md) | needs-triage |
| [UX-18 — A Codex review pass for UX-09 (TDA-01 recovery)](issues/18-codex-review-of-ux09.md) | done |
| [UX-20 — On the phone, ⋯ → Move to… lists the destinations](issues/20-phone-move-to-lists-destinations.md) | ready-for-agent |
