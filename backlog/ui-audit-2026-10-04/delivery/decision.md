# Collective UX/UI delivery

The collective candidate combines the audit quick wins with Day’s compact agenda, separate Settings and Log dialogs, subject reviews in ordinary conversation tabs and native boards. Tendy remains a documented, fictional prototype in backlog.

The branch started from alpha.69 (`957d94bd3991e384617ca00c2fc5439fc1413c2b`). Alpha.70 is a distinct install identity. The dirty main checkout and unrelated ai-sharing edits are preserved.

## Effective production safeguards

1. **One Settings owner.** General contains the staged settings form. Calendars and Assistant state their immediate effects. Embedded StationSettings retains the navigation on phones.
2. **Readable touch surfaces.** Day dialogs use 44px controls and 16px fields at phone widths; desktop keeps its comfortable density.
3. **Actions explain their result where pressed.** Local failures stay beside the relevant row or form with an actionable cause.
4. **Daily closure remains available.** The settled Wrap up shelf remains visible; discussing wrap-up opens a review, while ending the day is a separate explicit command.
5. **Reviews keep their identity.** The named review population and count precede the Attention filter. Calendar occupancy remains visible; only provider evidence identifies meetings. Titles never classify them.
6. **Questions preserve their depth.** Read question opens the existing Worker conversation; More preserves its other choices.
7. **Pending work stays usable.** A synchronous owner coalesces identical submissions, with subject/edit/unmount generation fences for callbacks. Busy is paint, and people can edit or close. Closing does not claim to undo a dispatched write. Durable world facts may still exclude an action.

Item 7 supersedes the earlier mock-only convergence requirement that disabled edits/Cancel/Escape while busy. Current `docs/design-system.md` requires optimistic interaction, and the production implementation follows it without widening the disabled-on-busy allowlist.

Review sessions coalesce by authored subject identity. Existing `sessions.await` checks daemon presence before returning a recently spawned ID, separating snapshot publication delay from a removed session. The view waits for normal session admission before opening a tab, fenced by the latest navigation intent.

Review reach consists of its own board, authored reads and proposals awaiting the person. It does not inherit the standing assistant’s direct authority. Provider program tools are not a sandbox; review instructions are not a security guarantee.

## Preserved architecture work

SSC-01 (settings values after controller replacement) remains deferred. Alpha.69’s retirement fix does not establish hydration. Cold admission and actual saved non-default values must be checked during install QA before any General Save. The five original architecture proposals remain separate backlog decisions.

## Evidence

- [Original audit implementation and paired screens](../execution/index.html)
- [Day convergence mock and adjudication](../convergence/index.html)
- [Install and paired rollback plan](install-plan.md)
- [Provisional failures, explicitly not final proof](gates-provisional.json)
- [Tendy exploration](../../tendy-companion/experiment/index.html)

Final source gates, PR/merge identity, setup integration, packaged build and actual daily-driver QA are recorded separately as they complete. No provisional result substitutes for an actual installation.
