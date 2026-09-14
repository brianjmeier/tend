# Scoped conversation composition receipt

2026-09-14. Branch `codex/configurable-chat-composition`, based on published
Messages PR #177 at `ad2e952e8df6b5f126b655e29a51f9ea1e2f9fb8`.
This delivers the authorized CFG-01/CH-01 presentation and widget slice. It does
not close all historical audit criteria, CFG-02, or CH-03.

## Change and ownership

- Public `ConversationPresentation` and four droppable kit defaults replace the
  previous footer, activity and first-page loading JSX, with a new widget default.
  Owner view exports supply defaults; an authored desk supplies partial overrides.
  Omitted/undefined inherits, null hides. Existing shared authored modules compose
  normally; there is no core profile registry.
- SessionSurface keeps its existing controller, editor, requests, attachments and
  history owners. Slot errors and lazy loading fall back locally. Owner imports
  use the existing cached bundle, fence stale completions, and retry failures on
  later owner revisions. Built-in and detached callers use this same host.
- Daemon widgets are complete accepted current-epoch snapshot values, with opaque
  global keys and two placements. Boundaries: key 128 UTF-8 bytes, count 64,
  line 64 KiB, canonical array 1 MiB. Refusal preserves valid state and logs a fixed,
  throttled diagnostic. No diagnostic claims an inline notification to the user.
  Progress carries no widget body; the existing coarse snapshot is authoritative.
- Existing content references carry oversized widget arrays. Widgets do not gate
  editing. Preview expansion retains complete text; each placement has a bounded
  scrolling area. Model identity and current nullable statistics reach the footer
  independently of retained default display facts.

Changed paths are confined to kit conversation/chat exports and props; protocol
widget types and the existing view export catalogue; renderer host, view import,
chat reduction and widget rendering; daemon widget reduction/paging and diagnostic
forwarding; their scoped tests; the visual fixture and registration; this ADR and
receipt. No dependency or lockfile changes.

## Verification

- Final focused command: plain `bun test` with 15 explicit files: kit conversation
  and design-system; renderer SessionSurface, Transcript, ConversationWidgets,
  print-line, RegionView, tend-view-runtime, DeskStage and chat-session; daemon
  install-context-types, conversation-state, conversation-pages,
  conversation-stream and conversation-host. **290 pass, zero fail, 1863
  assertions.** After strengthening the live-delta assertion, the two authored
  SessionSurface cases passed again with 29 assertions.
- Real authored view bundling, installed author types and runtime catalogue checks
  pass. A missing catalogue registration first failed the real bundle test, then
  passed with exactly DefaultConversationFooter, DefaultConversationActivity,
  DefaultConversationInitialLoading and DefaultConversationWidget registered.
  The resolver remains internal, with no public catalogue expansion for it.
- `bun run check-types` (core, UI, examples), `bun run check-deps` including runtime
  ownership, `bun run build`, `bun run build:mobile`, `bun run build:sidecar`, and
  `git diff --check` pass. Vite retains its chunk-size advisory.
- Browser fixture at `/visual.html?state=configurable-chat`: actual default and
  custom initial loading, empty snapshot, running and compacting states, text
  deltas before/after switching parts, unsent draft retention and unchanged
  subscription count across that switch. Reconnect adds one subscription and
  retains the draft. Widget preview expands to all 15 lines; clear and new epoch
  remove widgets. Screenshots inspected at 390×844 phone, 768×1024 tablet and
  1440×900 desktop, with light and dark appearances. Phone padding and bounded
  widget scrolling were corrected from this evidence. Viewport restored afterward.
  This is browser viewport QA, not native device or installed-app acceptance.
- Automated tests cover a pending input retaining identity and answering once
  after presentation changes, real live text deltas, owner defaults from a foreign
  desk, local overrides, owner replacement/stale imports/failure/retry, lazy/render
  fallback, raw zero/null facts, reconnect/epoch widget ownership and complete
  deferred content. Existing controller tests retain the attachment/draft authority
  paths. The host diagnostic test exercises reducer/helper behavior; it does not
  claim an end-to-end Pi child emitting widgets.

## Full-suite limits and matched baseline

The full `bun test` run was **interrupted and joined, exit 130**, after repeated
local socket/service failures. Observed before interruption: **1624 pass, 95 fail,
62 skip**. These are observed event counts, not a completed suite verdict. Exact
failed cases are retained in [composition-full-suite.json](composition-full-suite.json).
No all-tests-pass claim is made.

[Matched comparison](composition-base-comparison.json): export the exact unchanged
base with `git archive`, privately clone-copy existing locked dependencies without
installing, then run the same mobile-budget, launcher-palette and artboard tests
on base and head. Both produced 2 pass / 8 fail / 75 assertions. Six failures were
sandbox `EPERM` listening on private temporary Unix sockets. Both runs also had
the same dark palette mismatch and exact same G14MarkDark artboard hash mismatch.

With approved temporary socket access, **all six mobile streaming performance
checks pass on both base and head**, 56 assertions each. That matched result
supports no observed mobile budget regression. The remaining interrupted-suite
failures have not all been reproduced on the base and are not blanket-labelled
unrelated. Missing wrangler and unavailable local SSH are recorded skips, not
new dependency installs or acceptance passes. No gates were weakened.

## Dependencies and remaining integration

**Dependencies: none added.** Existing locked workspace dependencies only;
no new package, SDK verb, process-per-call seam or installed configuration writes.
The separate isolated Pi navigation proof and package/release choice are outside
this PR and are not production support.

Coordinator explicitly released SessionSurface/test for independent composition
on the published #177 baseline. Attention's unpublished WC-04b diff-note transfer
patch was neither imported nor published through this branch. That overlap needs
explicit conflict and behavior verification once its owner can publish. Current
annotation behavior is the published baseline; this PR makes no WC-04b claim.

The broader configurable-chat audit/default requirements and Pi command/tree
navigation decisions remain with the coordinator. No merge or main-branch push.
