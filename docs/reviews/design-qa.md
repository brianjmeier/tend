# Tend prototype design QA

Design status: locked by Brian on 2026-07-14. Production follow-up: show a
cursor-following session preview during drag-to-transfer.

Revision 2026-07-16 (Brian): the "two voices" identity adopted — the machine
prints, agents handwrite. Static chrome is firm: symmetric radii, soft
elevation shadows, opaque surfaces, sans/mono print. Handwriting (vendored
Caveat, `--hand`) appears only on agent-authored text (`session-card__agent-status`,
`context-region__margin-note`) and the wordmark. Living states (running,
"needs you", error) render as rubber-stamp chips; passive states print
quietly in mono. Exploration evidence:
`docs/ui-audit-2026-07-16/hybrid/`. The Chalkboard SE guidance below is
superseded by this revision.

Revision 2026-08-01 (Brian): the count stays two, and what the two languages
encode is **dynamic vs static**. Anything alive and communicating — the shared
canvas the user and the agent both draw on (`ccd8dbf0`), agent statuses in
their own hand, the living rubber-stamp states — speaks the sketch language:
handwritten, wobbled, breathing. Everything static — chrome, controls, machine
receipts — prints firm. A "three voices" framing was tried for the shared
canvas and rejected as confusing: on the canvas, authorship still reads by
texture (agent charcoal doubles loosely, the user's fineliner runs clean,
machine receipts stay mono), but that is texture inside the one dynamic
language, not a third language. Dynamic vs static is the whole taxonomy.

Revision 2026-08-02 (Brian, tickets 15/16): the sketch had crept past the
taxonomy — buttons, stamps, context statuses and helper text all spoke it at
once, and the app got hard to read. The line is redrawn at authorship:
**dynamic means the agent's live voice**, nothing else. The hand survives in
exactly three places — the agent's own session line, the wordmark, and the
board's drawn marks (only elements stamped `author: "agent"` sketch; user
marks and unstamped context-authored elements print). Configured presentation
is static by definition: statuses and margin notes print firm small sans with
their tone color, stamps are straight bordered chips (no rotation, no worn
mask), authored buttons are real buttons, checkboxes are clean squares. The
landing mirrors the app one-for-one (ticket 16): the hero shows what a fresh
install shows — no board surfaces (the board is experimental, off by default,
disclosed in its own act) — and the page's narrative margin notes remain the
one hand that isn't the agent's, because there the page itself is the
narrator. Evidence: `docs/ui-audit-20260802-app-simplify/`,
`docs/ui-audit-20260802-landing-align/`.

Revision 2026-08-14 (agent, pending Brian's ratification): the stylesheet is
now a Tailwind v4 build — tokens in `@theme`, named text voices
(`@utility type-*`), the semantic component classes unchanged — see
`docs/design-system.md`. A QoL pass rode along, all inside the locked
language: the glance-tier floor rose from 9px to 10px (`--text-stamp`),
card/region/hand title sizes snapped to clean ramp steps (13/14/16px), muted
contrast bumped in both appearances (`#676460 → #5d5955` light,
`#b7ac9a → #c6bba8` dark, dark hairline alpha 52% → 58%), the focus rail
widened 264 → 276px with taller rows (30px) and airier groups, and board
padding snapped onto the 4px scale. Gated geometry (chip clamp 140px, CTA box
7px 16px / 34px, fold 340ms, card click overlay) is unchanged.

## Comparison target

Source visual truth:

- /Users/brianmeier/.codex/generated_images/019f4de6-bd9c-7853-bb15-523d1625e316/exec-37af877d-96ee-402f-8206-fe67f56290cb.png
  — canonical context canvas.
- /Users/brianmeier/.codex/generated_images/019f4de6-bd9c-7853-bb15-523d1625e316/exec-66906146-e961-468c-851a-ca0b28d26996.png
  — canonical focused session.
- /Users/brianmeier/.codex/generated_images/019f4de6-bd9c-7853-bb15-523d1625e316/exec-6f533629-bd50-438b-be0d-7f1dff3b1222.png
  — multi-window behavior and z-order.

Browser-rendered implementation evidence:

- /tmp/tend-prototype-qa/canvas-final-1280x720.png
- /tmp/tend-prototype-qa/canvas-handoff-final.png
- /tmp/tend-prototype-qa/canvas-revision-1280x720.png
- /tmp/tend-prototype-qa/focused-revision-1280x720.png
- /tmp/tend-prototype-qa/errors-revision-1280x720.png
- /tmp/tend-prototype-qa/focused-1280x720.png
- /tmp/tend-prototype-qa/multi-1280x720.png
- /tmp/tend-prototype-qa/stale-1280x720.png
- /tmp/tend-prototype-qa/errors-1280x720.png

Viewport: 1280 × 720 CSS pixels at device-pixel ratio 2. The source mocks are
1672 × 941. Both are 16:9 desktop frames; comparison normalized proportions
across the intentional compact-height breakpoint instead of pretending the
captures had identical pixel dimensions.

State: living canvas, one focused session, two independent session windows,
retained stale canvas, and context error/unavailability.

## Full-view comparison evidence

Each source and its corresponding implementation capture was opened together in
one comparison input. The final canvas preserves the two-up top contexts and
full-width Workers region, the paper/ink palette, sparse cobalt actions, green
text-labelled health state, thin imperfect borders, and generous negative
space. The revised focused screen gives the session surface the full window with
a compact 56px title bar, icon-only window chrome, and even inset padding rather
than a bottom drawer. The multi-window screen keeps the canvas visible under two
independent, movable, resizable session windows and uses a cobalt frame for the
active window.

The 720px-tall implementation intentionally compacts vertical gaps and padding
so all three context regions remain visible. The 941px source proportions remain
the canonical large-window layout.

## Focused region comparison evidence

Separate focused-region crops were not needed because the original-resolution
full views kept the header controls, context headings, session rows, window
chrome, transcript text, and bottom input strip legible. The focused-session
frame and multi-window chrome were also captured as their own full-screen states,
which provided a closer comparison than cropping the canvas view.

## Required fidelity surfaces

- Fonts and typography: Chalkboard SE is the primary macOS hand-lettered face,
  with the system monospace stack reserved for live session content and safe
  error copy. Scale, normal weight, and line height match the source hierarchy.
  Long titles truncate in session windows and wrap in context headings.
- Spacing and layout rhythm: desktop now uses a compact 56px app and session
  title bar, two-column context grid, spanning Workers region, 1px ink borders,
  and shallow radii. The 720px breakpoint reduces only vertical space; it does
  not collapse the canvas into a list.
- Colors and visual tokens: warm paper, charcoal ink, restrained cobalt
  interaction/focus, green healthy state, and red load/connection errors all
  retain readable text labels and accessible contrast.
- Image quality and asset fidelity: these screens contain no product imagery.
  Window, archive, add, retry, source, and settings controls use self-contained
  Lucide source assets rather than CSS art, inline SVG, emoji, or text symbols.
- Copy and content: no progress model, ETA, workflow terminology, transport
  terminology, or Tend-owned stop control appears. Closing a window explicitly
  preserves the running session. Error copy is actionable and contains no
  private path.
- States and interactions: open, raise, maximize, minimize, resize, close without
  stopping, reattach, send mock input, create mock context, start mock session,
  drag-to-move, direct archive, connection recovery, and actionable
  context-load recovery were exercised.
- Accessibility: semantic regions and non-modal dialogs have accessible names;
  form controls are labelled; disabled, focus-visible, hover, active, and text
  status cues are present; targets are at least 44px; motion respects
  prefers-reduced-motion.

## Comparison history

### Pass 1 — blocked

- [P2] The Workers status was pushed to the far edge instead of sitting beside
  the title. Fixed with a wide-region-specific header grid.
- [P2] The session input was clipped because its visually-hidden label wrapped
  the input. Fixed by associating a separate hidden label with the visible input.
- [P2] The transparent fixed overlay produced broken layered captures. Fixed by
  making the window layer absolute inside the app shell and isolating each
  session window's paint layer.
- [P2] Focus mode left the canvas header visible and lacked the source's inset
  session frame. Fixed by moving the focused layer to the full app frame,
  relocating Return to canvas to the left, and adding the 18px inset frame.
- [P2] The 720px desktop viewport clipped the Workers rows. Fixed with a compact
  vertical breakpoint that preserves the spatial canvas.
- [P2] Initial multi-window sizing overwhelmed the smaller desktop viewport.
  Fixed with responsive 38vw/49vh sizing and a practical tiled starting layout;
  users can still drag and resize both windows.

Post-fix evidence is recorded in the final canvas, focused, and multi-window
captures listed above.

### Pass 2 — Brian's focused-screen revision

- [P2] Focused-screen padding and oversized title chrome were replaced with a
  compact 56px title bar and consistent 12px session-frame inset.
- [P2] Focus, Detach, and Return to canvas text controls were replaced with
  maximize, close, and minimize Lucide controls with accessible names.
- [P2] More was removed. Each session now has a direct archive control, while
  moving is performed by dragging the session row onto another context.
- [P2] Healthy Connected text was removed globally and from session windows.
  Connection UI now appears only on failure and includes a retry action.
- [P2] The ambiguous unavailable state was replaced with a specific load-failure
  explanation, retained-session behavior, disabled creation, Retry, and Open
  source actions.
- [P2] Context status now sits directly beside the context title. Create context
  is a plus control on the canvas; Find was removed; Settings is icon-only.

Post-fix evidence is recorded in the revision captures listed above.

## Findings

No actionable P0, P1, or P2 fidelity or usability findings remain.

## Follow-up polish

- [P3] Keep the approved leaf mark and validate the closest Lucide production
  asset against the packaged app.
- [P3] Tune the precise paper grain and state-change drawing choreography only
  after Brian approves the prototype behavior; the current motion intentionally
  demonstrates timing and reduced-motion behavior without locking a production
  animation technique.
- [P3] Replace the prototype-only context form with the approved Tend-guided
  interview session during production wiring.

## Primary interactions tested

- Attach → close the window without stopping → reattach the same session.
- Open, maximize, minimize, raise, drag, and resize independent windows.
- Send mock session input.
- Direct archive → remove the session from the active canvas and represent its
  program/session runtime as closed. Restore UI is intentionally deferred.
- Drag one session atomically between contexts.
- Add a temporary context and start a temporary session.
- Retain stale canvas state while reconnecting.
- Keep contexts with load failures visible with their retained sessions.
- Checked a fresh browser tab for console errors and warnings: none.

## Implementation checklist

- [x] Canonical context canvas matches the approved spatial composition.
- [x] Focused session is a practical full-window surface.
- [x] Multiple session windows are independent and non-modal.
- [x] Focused title chrome is compact and icon-driven.
- [x] Moving and archiving match the revised direct-manipulation model.
- [x] Connection and context-load failures are specific and actionable.
- [x] Core prototype interactions work with realistic mock state.
- [x] Error, stale, archive, and transfer states remain truthful.
- [x] Reduced motion and keyboard focus are represented.
- [x] Browser console is clean in a fresh tab.

final result: passed
