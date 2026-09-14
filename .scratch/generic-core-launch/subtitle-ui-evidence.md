# SDK-05 Slice B — presentation and verification

Allocated exact renderer/test list in immutable map2210883e, plus generic Workers
and canonical Brian worker-delegation demonstrations. Whiteboard released
BoardCanvas; Installation has no Shell/App overlap. Settings and updater excluded.
Implemented on codex/session-subtitle-ui from verified Slice A f709c9c9. PR198
has merged at d72b22aa. Whiteboard188 merge1db93736 is a verified ancestor of the
source base; its geometry/title/whitespace/arrow implementation remains intact.
Astra owns UI/spec; Sol
owns TS models and authored example plumbing. No dependency or installed-config edits.

Rows and subagent cards print a separate optional secondary line using existing
muted text voices, retaining independent state and agent hand/last-message text.
An absent subtitle adds no line. Tabs with subtitles need two lines and a taller
strip; strips without subtitles keep existing geometry. Session headers carry
name, subtitle, then metadata and expand on desktop and phone. Inspect actual
flex sizing and overflow; viewport evidence is not physical-device acceptance.

Explicit authored navigation/search subtitles win; fallback requires a verified
session target. A desk key alone is not a session identity. All default, archive,
detached, subagent and authored session-row surfaces receive the same literal fact.

Linked-card priority: retain existing authored title/state behavior; secondary
details drop when space runs out. Drop hand first, then subtitle, then the existing
name/state choice (gone cards prioritize last-known name). Existing old-card title
fitting remains unchanged. Subtitle is one truncated visible line when it fits;
the complete subtitle remains in the accessible label/title even when omitted for
height. No change to shape geometry, title wrapping, whitespace or arrow editing.
Unknown sessions acquire no inferred subtitle; only observed facts may be retained.

Workers retain identifier matching and display-name policies. Ticket title is the
subtitle at spawn and explicit ticket-title update; manual first-message description
is the authored subtitle. Generic name-only rename preserves it. Brian's authored
goal remains in its existing model; no new core interpretation or key redesign.

QA fixture allocation: subtitle-qa.html, subtitle-qa.tsx, subtitle-qa.mjs in this
directory. Render real surfaces under existing Vite/Chromium at desktop and phone
widths, including narrow rows/tabs/headers, absent subtitles, authored precedence,
normal/small cards and full accessible text. Teardown browser/server after proof.

Additional exact grants: packages/protocol/src/presentation.ts optional navigation
subtitle and presentation-validation.ts/context-presentation.test.tsx actual
validation/fallback. Navigation previously had no subtitle contract; this now
matches search's optional string without coercion or daemon/schema changes.

Tests first reproduced missing visible text (kit/linked-card: two semantic
failures) and missing surface forwarding (six semantic failures) before their
UI implementations. Canonical session-desk tabs had a separate failing regression
before their correction. Sol's model tests failed five subtitle expectations
before propagation; navigation validation accepted null before the new refusal.

Verification:

- Model/Workers/Brian/presentation suites: 109 pass, 309 assertions.
- Kit/BoardCanvas/default rows/authored rows/detached/archive/Shell batch:
  214 pass, 1,214 assertions. The final Shell route changes were then checked
  with its full suite: 50 pass, 264 assertions.
- Design system/adoption, sidebar nesting/folders, screen behavior and actual
  SessionSurface cards: 101 pass, 594 assertions.
- Linked-card extra clear-before-disappearance regression: 1 pass, 8 assertions.
- Full core/UI/examples types, dependency/runtime gates and whitespace pass.
- Desktop and mobile production builds pass; standard Vite chunk-size advisories.

Chromium fixture at1440x1000,820x1180,390x844: distinct subtitle lines, bounded
header/tab/row text, no horizontal page overflow, absent subtitle adds no row,
normal/small linked cards and full accessible text. Actual app sidebar keeps
authored subtitle; direct session tabs/header retain persisted subtitle; opening
the authored row uses its subtitle on the canonical session-desk tab while the
session header retains the persisted description. Phone navigation, rename
cancellation and desktop tab-close interactions pass.
All three final runs report zero page exceptions and zero console errors; each
browser page/context closes and the local Vite server was stopped after proof.
Screenshots are under
/private/tmp/tend-subtitle-{desktop,tablet,phone}.png and corresponding app files.
This is viewport evidence, not physical phone/iPad, Tauri packaging or live model
acceptance. Initial fixture-only width/navigation expectations were corrected;
the isolated fixture reuses its React root across hot reloads.

Canonical session desk routing is verified against an actual current session in
that context; arbitrary/bare desk keys receive no fallback subtitle. Names keep
their existing behavior. Known linked subtitles may survive snapshot removal in
renderer memory; an observed clear removes that memory. Extremely small legacy
cards retain existing title/state fitting limits; subtitle never forces a resize.

No new dependencies, installed config changes, Settings/updater edits or merges
by this lane. SDK-05 visible acceptance is submitted for independent review.
