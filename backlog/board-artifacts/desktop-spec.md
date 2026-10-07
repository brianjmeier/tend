# Desktop artifact working view

Created: 2026-10-07
State: specified; [BA-06](issues/06-desktop-comment-review.md) is ready-for-agent

Provide a reusable working view for every board of every worker on desktop.
The person can see what the agent creates, use ordinary board operations,
comment and iterate on the same board. Full-width HTML review is one content
presentation within that workspace; entering a review task or having an HTML
shape is not required to use it.

## Availability and board identity

Expose **Artifact view** at board level through the shared board surface,
including its standard and detached desktop hosts. It is available regardless
of worker/provider type, station, workflow, board name or authored content.
Existing station-owned boards use the same surface and recipient rules.
Do not migrate every board to a new default as part of this delivery.

The view carries existing board records and operations. It creates no new
board/document/shape kind, store, permission mode or SDK namespace. Local mode,
focus and camera belong to the viewer and addressed board. Switching workers
or boards cannot leak drafts, updates or feedback into another board.

The [current SDK](../../packages/tend/README.md),
[architecture](../../docs/architecture.md) and
[board authoring contract](../../docs/board-authoring.md) govern this feature.
The daemon owns durable resources and writes. React owns ephemeral viewing
state. Tend carries authored content without interpreting its workflow.

## Content behavior

- An empty board can enter the view and receive content through existing UI
  and SDK operations; it needs no dummy HTML wrapper.
- Native-only boards retain existing geometry, navigation, creation, editing,
  drawing and shape comments. Reuse the board renderer; do not automatically
  repack authored shapes into a new layout.
- Explicitly focusing HTML presents it at the visible board pane width and
  readable scale, with one outer vertical scroller for page and pins. Saved
  shape height does not clip this projection. Do not add a second whole-page
  iframe scrollbar or request OS fullscreen.
- Mixed boards and several HTML items retain access to every item. The person
  chooses HTML focus, changes it or returns to native content within the same
  board workspace. No primary item is inferred from content or worker meaning.
- The conversation, board switching and other content remain accessible.
  Composer/thread chrome does not repeatedly reflow the focused page.

Viewing transitions, resizing and zoom do not patch stored source, shape
geometry or drawing revision. Intentional edits still use existing write and
revision checks. Returning restores the prior camera, selection and focus.

## Typed feedback and agent iteration

Use existing typed shape/element comments and draft/send/reply/resolve/reopen
operations. Hover/pick, keyboard input and wheel/trackpad navigation are the
desktop path. Viewing or typing does not wake the agent; explicit Send delivers
selected drafts once to the correct eligible session under current retry rules.

Unsent text and added target metadata remain private across all agent/CLI,
stream, prompt and delta boundaries. Source/layout evidence must be bounded
and backward-compatible, preserving existing coordinate meanings and original
sent evidence. Removed/reused/ambiguous targets are explicitly stale rather
than silently redirected. The daemon validates plain data; it does not parse
DOM or infer a requested change.

The recipient reads target identities and typed words through the same public
catalogue, reads the current board/revision, changes the same board/shapes,
replies and resolves. Other content and human edits survive. Image export,
`board.image`, screenshots and OCR are not used to interpret this feedback.
Copy-owned board guidance applies to all workers and teaches ordinary board
verbs and stable HTML ids where useful. HTML is never required for board use.

## Delivery boundary and completion

BA-06 excludes mobile layouts/gestures, Pencil/palm/Scribble, native recognition,
handwriting/refinement, new focused-HTML drawing behavior and vector/mixed
comment attachments. The separate mobile investigation is not a dependency.
Existing native-board tools remain usable. Preserve the HTML sandbox, theme,
keyboard, accessibility, contrast and ordinary-board regressions.

Done means the view works on empty, native-only, HTML and mixed boards for
arbitrary workers, with isolated switching/live updates, and both native-shape
and HTML feedback complete **view/work → pick/type → send → agent read/patch
→ reply/resolve → reopen**. Truthful targets, draft privacy and restart must
be proved. The implementation scope, ownership and exact acceptance checks
are in [BA-06](issues/06-desktop-comment-review.md).
