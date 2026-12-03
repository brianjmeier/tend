# DK-03 — The file is an editor: a selection bubble, and the agent's cue as a mark

ID: DK-03
Status: in-review
Status was: built — evidence below
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: [SS-04](../../session-sheets/issues/04-human-code-contributions.md) — direct editing
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Brian: "the whole thing is not a file viewer, it's a file editor with an LSP and all of that
running. So I expect that sort of thing already. I don't need a proper edit call to action." And
on where a verb belongs: "ask can be done by simply selecting the text and a bubble appearing when
you select the text… way better than a call to action at the top of the bar, which is totally
disjointed with the selection."

## Problem

The file carried a row of verbs — Ask, Edit, Pin, Copy link, Open in editor — stranded above the
code they act on. "Edit" was a name collision: it means "propose a change to these lines; nothing
has been written" and never edits, sitting on a file that could not be typed in. And the agent's
cue and the human's selection competed for one bar that never said which would ride the next
message.

## Outcome

The file is editable with LSP. Selecting raises a bubble at the selection carrying one verb. The
agent's cue is a mark in the file — wash, lens line, ruler tick, and a line in the conversation —
not chrome. The composer chip says what rides, with provenance.

## Acceptance criteria

- [x] The file is directly editable; a caret, current-line band, changed-line gutter mark and position readout are present.
- [x] LSP completion **where it is served**, and the helper's own reason shown where it is not. `lib/desk-backend.ts:16-19`: the platform guard is `isVerifiedPlatform` (Darwin arm64, Linux x64) and completion *additionally* refuses where owned process-group retirement is unproven — **Linux today**. Work-profile Workers run on the devbox, so on that profile files work and completion does not.
- [x] Selecting lines raises a bubble anchored at the selection (hanging from where the pointer let go) that covers none of the selected text; it hides during a drag.
- [x] The bubble carries one primary verb — add the range to the conversation — plus `⋯` for Copy link. No Ask/Edit intent toggle.
- [x] The composer chip shows range **and** provenance, using `provenanceWords`' own strings: `saved <rev>`, or the unsaved form styled distinctly; switching sheets never silently leaves a stale selection attached.
- [~] The agent's cue renders as: a wash on the cued lines, a lens line naming it with a dismiss, a tick in an overview ruler so it is findable when scrolled off, and a line in the conversation whose range is the reveal target. **Three of the four are built and shot; the conversation line is not** — see "Not met, and why" below. It is the SAME gap as [DK-02](02-open-a-region.md)'s open trace-line criterion, not a second one: both wait on a way for a context to post into a conversation, which no ticket owns yet.
- [x] Agent cue and human selection are visually distinct and can coexist; the cue is standing (one at a time, replaced on the next `filesReveal`, persists until dismissed) and the selection is transient.
- [x] Tapping the lens selects the cued range, so one bubble serves both.
- [x] The kit's **Share selection line is removed or reworked** — `packages/kit/src/file-editor.tsx:406-421` renders a strip *below* the editor (`name · lines a–b · saved <rev>`) with an accent **Share** press calling `onShare`. That strip is the thing the bubble replaces; a criterion about a bar *above* the file would otherwise pass while leaving it in place.
- [x] What is sent is specified, not just what is shown: the range reaches the agent through `DeskProps.Conversation`'s `attach` (`packages/kit/src/view.tsx:136-142`) as a `fileBlockOf` block (`examples/contexts/brian/lib/worker-desk.tsx:268-280`) under `TEND_FILE_HEADER = "[tend file]"` (`lib/desk-types.ts:89`), carrying path, range, provenance and exact text.
- [x] Deleting the intent toggle deletes the sentence that carries SS-01's "nothing has been written" guarantee (`worker-desk.tsx:275`). State what replaces it.
- [x] Exactly one place dismisses the agent's cue. The design record shows it on the lens line and lists it in the bubble's `⋯`; pick one.
- [x] No verb bar remains above the file.

## Open questions / prerequisites

**Sequencing:** SS-01 is scoped read-only, which is why the early drawings looked like a viewer.
This ticket needs SS-04's direct editing; shipping SS-01 alone would ship the surface Brian
rejected. Either SS-01 absorbs direct editing or SS-04 lands with it.

**SS-01's criteria diverge** — see the design record §11; amend before judging this against them.
The "nothing has been written" guarantee survives but is no longer carried by a button, so it
needs a different proof.

The lens line is a non-code row inside code (an editor view zone). Normal in VS Code; may not be
wanted here — fallback is wash plus ruler tick with the note only in the conversation (§12c).

The editor selection is drawn at 12% ink because the palette's `selected` at 6% cannot anchor a
bubble; that needs a real token rather than a local literal.

## Design reference

[The Worker desk — design record](../design.html) §5, and the artboards *The desk* and
*A file, no board*.

## Comments

2026-09-09 — Ask/Edit/Pin/Copy link/Open in editor were drawn as a two-row reference bar in an
earlier round and rejected outright. Open in editor is deleted; Copy link deferred to `⋯`.

2026-09-10 — DK-04 is rewritten: the word "pin" leaves the product, the gesture is a drag, and a
second card kind (a whole file, drawn as a tab) joins the code card. Nothing in this ticket's
bubble changes — it still carries one verb plus `⋯` — but the `⋯` overflow is where the touch
equivalent of the drag lands, so leave room for it.

2026-09-10 — **Built.** Branch `claude/dk-03-file-surface`, stacked on `claude/dk-02-open-a-region`.

### What building it changed

**The bubble is raised by the selection, not by the anchor.** The first cut hid the bubble whenever
the pointer geometry was unavailable, which made it vanish in tests and after a share. Now the
*selection* decides whether there is a bubble and the anchor only decides where it hangs — with the
box's corner as the fallback when `coordsAtPos` has no window to measure in (happy-dom throws
`Window is not defined`, caught and treated as no geometry). Sharing no longer drops the anchor:
the selection survives the press, so the bubble stays at the lines it acted on instead of
teleporting to the corner.

**The cue's dismissal is carried inside the cue.** A `CustomEvent` from the widget reached a
CodeMirror that had already detached, so the host never heard it. The dismissal is now a
`dismiss: () => void` stored in the cue's own `StateField` value, called by the lens line's `×`.

**Dismissal folds the whole cue, and so does a cue that cannot land.** The lens `×` marks the cue
seen, which takes the path bar's reveal glyph with it — one gesture, not two. And a cue whose lines
the file no longer has never becomes a mark at all: the desk says so in amber and folds it, because
a glyph that can only repeat that sentence is dead chrome. A *refused open* is deliberately not
this: there the reveal is withdrawn and the cue still stands, so discarding the draft and pressing
again works.

**The position readout replaces what the Share strip used to say.** Deleting the strip
(`name · lines a–b · saved <rev>`) also deleted the only place the file said where you were. The
editor's status row now carries `Ln n, Col m`, and `· lines a–b selected` while a selection stands.
It sits beside the status sentence rather than inside it, so a screen reader is not told the caret
position on every keystroke — tests read the sentence through the row's first child.

### Not met, and why

- **"…and a line in the conversation whose range is the reveal target."** The desk cannot write
  into the conversation: `DeskProps.Conversation` is the shell's surface and takes an attachment
  from the human, never a turn from the view. The cue reaches the human as the mark in the file and
  the path bar's glyph. Writing a line into the transcript needs a way for a context to *post* to a
  conversation, which nothing in the desk round provides. This is the criterion's only unmet half —
  everything else it lists (wash, lens line with dismiss, ruler tick) is built and shot.

### Evidence

1440×900, `state=desk-workers&layout=x1workers`:

- [`dk-03-cue-marks.png`](../evidence/dk-03-cue-marks.png) — the cue as a mark: the wash on
  127–130, the lens line in the agent's own words with *Select these lines* and `×`, the ruler tick,
  and the bubble at the selection. No row above the desk, no verb bar above the file.
- [`dk-03-selection-bubble.png`](../evidence/dk-03-selection-bubble.png) — the same frame after the
  bubble's one verb: the composer's card reads
  `focus.ts · lines 127–130 · saved d5965a5 / rides with your next message`, and the bubble has
  stayed at its lines.

~~**Both shots show the file tree stacked above the editor.** That is [DK-10](./10-classes-that-never-compile.md),
opened from this round: the desk's `@min-[480px]/files:*` classes are written inside an array
literal, and the context-view style compiler drops every class between a `[` and its `]`. Nothing
in this ticket causes or fixes it; re-shoot when DK-10 lands.~~ **Re-shot 2026-09-23**, after DK-10
(the tree stands beside the editor) and after the bubble's placement was fixed: the 2026-09-22
proof found both frames with the bubble *on* the selected lines — `anchorFor` hung it from the
head line, which for a selection of many lines is inside the selection. It now clears the
selection's whole height (over its first line block, lens line included, or under its last), is
measured against the editor's own box rather than the region's (its x was off by the file tree's
width), and is hung again when the editor's box changes (a divider dragged re-wraps the lines).
The rule is `bubblePlace` in `file-editor.tsx`, tested on its own; the frames show it standing.

2026-09-10 — **Review pass (`/simplify`, four agents).** What it changed, beyond tidying:

- **The cue's extensions are built per view**, closed over the host ref the way every other
  extension in `file-editor.tsx` already is, instead of carrying a `dismiss` closure inside the
  CodeMirror `StateField` value. That closure pinned a whole render's state — both full file texts —
  for the life of the cue.
- **The `×` reports; it does not decide.** The cue is the host's standing state, so dropping the
  prop is what removes the mark — the same rule reveal and find follow. The editor no longer keeps
  a second opinion about whether a cue is standing.
- **`onCueMarked({ nonce, applied })`** is the twin of `onRevealed`, fired from the effect that
  already computes the offsets. A cue whose lines are gone now says so *even when its file is the
  one already open* — before, it silently drew nothing and left a glyph standing forever, which is
  exactly the dead chrome the fold was meant to remove. `onRevealed` reports only the success.
- **The cue's nonce is the identity it already has.** `DeskReveal.at` is a new cue by definition,
  so `FileEditorCue.nonce` is a string and the desk's `Map<string, number>` (which never shrank)
  is gone.
- **`Window` is handed across in `packages/renderer/test-support/test-dom.ts`.** The try/catch
  around `coordsAtPos` was a product-code patch for one missing global in the test DOM; the guard
  it left also swallowed real failures. Deleted, with `anchorFor` now returning a value.
- **The anchor is read in CodeMirror's own measure phase** (`requestMeasure`) rather than inside
  the update listener, which forced a reflow on every selection change — and a scroll measures
  again, so the bubble follows its lines. A head measured outside the box has no place to hang
  from and says so, rather than computing a `bottom` far off screen.
- **The gutter walks the document once** (`iterLines`) against a saved copy split once per save,
  through the editor's own `linesOf` — so the gutter and the offsets now agree about a trailing
  `\r`. The cue keeps its value when an edit does not move it, so its decorations are not rebuilt
  per keystroke.
- **The bubble's `⋯` is the kit's `IconButton name="dots"` and closes on an outside press or Esc**
  (`useDismiss`) like every other menu in the kit. It was the only one in the app that did not.
- **Vestiges of the deleted toggle**: the `Segmented` import, and — the one that mattered — the
  agent guidance in `contexts/workers/board-guidance.ts`, which still told the model the `[tend
  file]` block carries `intent: ask` / `intent: edit`. It now describes the line the block actually
  carries. `contexts/workers/tend.view.test.tsx` still asserted the deleted cue row.

Skipped, with reasons: deleting the bubble's `⋯` (an acceptance criterion here, and DK-04 needs it
for the touch equivalent of the drag); deriving `dragging` from the anchor (the selection raising
the bubble is the rule this ticket set, and the anchor is allowed to be unknown); routing the
bubble through `useInView` (a real improvement — one placement rule in the kit rather than a second
weaker copy — but it reshapes `overlays.tsx`, so it belongs in its own change).

### Historical planning-branch notes carried from 242d0cac4

**Both shots show the file tree stacked above the editor.** That is DK-10 (closed 2026-09-23),
opened from this round: the desk's `@min-[480px]/files:*` classes are written inside an array
literal, and the context-view style compiler drops every class between a `[` and its `]`. Nothing
in this ticket causes or fixes it; re-shoot when DK-10 lands.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: S · Haiku 4.5 · low effort — Verified via grep (fileBlockOf/TEND_FILE_HEADER present); this is a closing pass, not implementation work.

Definition gaps:

- Same unmet criterion as DK-02 (posting a line into the conversation) — documented in the ticket itself under 'Not met, and why', with the reason (no context→conversation post channel exists anywhere). Recommend spinning out a dedicated ticket rather than leaving it as prose in two closed tickets.

Proposed acceptance criteria:

- [ ] If a new ticket is filed for the conversation-post gap: a context can post a line attributed to the agent into a session's transcript, tested by a unit asserting the transcript gains an entry with the file path and range when a cue is set.

Related open PRs: [#287](https://github.com/brianjmeier/tend/pull/287) (an open file follows every agent edit) and [#285](https://github.com/brianjmeier/tend/pull/285) (wrap and find); both are clean and wait only on CI.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — live check: **#287 and #285 PASS** on the real app (main 615df5b3, both merged). The
test Worker was hosted on the devbox, so its desk's file backend ran `git status` in the Worker's
checkout there. Each write went into that checkout, the same filesystem event an agent's write
makes.

- **#287, an open file follows every write.**
  - Rewriting an already-changed `notes.md` (git's list does not change, only the size and mtime)
    reached the open editor in 2.2 s. A third write reached it in 1.0 s.
  - Screenshots: [open v1](../evidence/2026-09-23-live/dk-03-pr287-pr285-02-editor-open-v1.png),
    [v2](../evidence/2026-09-23-live/dk-03-pr287-pr285-03-editor-after-write-v2.png),
    [v3](../evidence/2026-09-23-live/dk-03-pr287-pr285-04-editor-after-write-v3.png).
- **#285, wrap.** A ~450-character line wraps to 7 visual rows, and the scroller has no
  horizontal overflow ([wrapped](../evidence/2026-09-23-live/dk-03-pr287-pr285-05-editor-long-line-wrapped.png)).
- **#285, find.** Ctrl+F in the editor opens the app's find bar. "needle" found "1 of 1" and
  selected it ([find](../evidence/2026-09-23-live/dk-03-pr287-pr285-06-editor-ctrl-f-find.png)).

The whole run is in the video [dk-03-pr287-pr285-editor.webm](../evidence/2026-09-23-live/dk-03-pr287-pr285-editor.webm).
It started from the [file picker](../evidence/2026-09-23-live/dk-03-pr287-pr285-01-file-picker.png).

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-desk`** (not merged yet):
  - #3: the bubble covers none of the selection. `anchorFor` feeds it the selection's first and
    last line blocks, `bubblePlace` clears them, the stage is the bubble's containing block, it is
    re-hung when the editor's box changes, and it hides while the pointer is down. Tests are in
    `file-editor.test.tsx`, and the `dk-03-*` frames are fresh.
  - #9: the header docstring nit is fixed.
- **Moved:**
  - #6 and #17, the cue's line in the conversation → [DK-22](22-a-context-posts-a-line-to-a-conversation.md),
    shared with DK-02's trace line.
  - #4, a working Copy link → [DK-23](23-copy-link-copies-a-link.md). Its only other home, SS-01
    line 37, is slated to close.
  - #16, `useInView` → [DK-18](18-bubble-placed-by-useinview.md).
  - The resize re-measure's missing unit test → [DK-19](19-bubble-remeasure-test-seam.md).
- **Needs Brian:**
  - (a) Accept that the cue's conversation line closes against DK-22 rather than inside DK-03, or
    hold DK-03 open until a context can post into a conversation.
  - (b) Accept closing with an inert Copy link while DK-23 carries it. DK-23 itself waits on his
    choice of link scheme.
- **Closes when `claude/close-gaps-desk` merges,** if he accepts (a) and (b).
- The branch already struck the stale "re-shoot when DK-10 lands" paragraph and added the re-shoot
  note, so that edit is not repeated here.
