# DK-03 — The file is an editor: a selection bubble, and the agent's cue as a mark

ID: DK-03
Status: ready-for-agent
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

- [ ] The file is directly editable; a caret, current-line band, changed-line gutter mark and position readout are present.
- [ ] LSP completion **where it is served**, and the helper's own reason shown where it is not. `lib/desk-backend.ts:16-19`: the platform guard is `isVerifiedPlatform` (Darwin arm64, Linux x64) and completion *additionally* refuses where owned process-group retirement is unproven — **Linux today**. Work-profile Workers run on the devbox, so on that profile files work and completion does not.
- [ ] Selecting lines raises a bubble anchored at the selection (hanging from where the pointer let go) that covers none of the selected text; it hides during a drag.
- [ ] The bubble carries one primary verb — add the range to the conversation — plus `⋯` for Copy link. No Ask/Edit intent toggle.
- [ ] The composer chip shows range **and** provenance, using `provenanceWords`' own strings: `saved <rev>`, or the unsaved form styled distinctly; switching sheets never silently leaves a stale selection attached.
- [ ] The agent's cue renders as: a wash on the cued lines, a lens line naming it with a dismiss, a tick in an overview ruler so it is findable when scrolled off, and a line in the conversation whose range is the reveal target.
- [ ] Agent cue and human selection are visually distinct and can coexist; the cue is standing (one at a time, replaced on the next `filesReveal`, persists until dismissed) and the selection is transient.
- [ ] Tapping the lens selects the cued range, so one bubble serves both.
- [ ] The kit's **Share selection line is removed or reworked** — `packages/kit/src/file-editor.tsx:406-421` renders a strip *below* the editor (`name · lines a–b · saved <rev>`) with an accent **Share** press calling `onShare`. That strip is the thing the bubble replaces; a criterion about a bar *above* the file would otherwise pass while leaving it in place.
- [ ] What is sent is specified, not just what is shown: the range reaches the agent through `DeskProps.Conversation`'s `attach` (`packages/kit/src/view.tsx:136-142`) as a `fileBlockOf` block (`examples/contexts/brian/lib/worker-desk.tsx:268-280`) under `TEND_FILE_HEADER = "[tend file]"` (`lib/desk-types.ts:89`), carrying path, range, provenance and exact text.
- [ ] Deleting the intent toggle deletes the sentence that carries SS-01's "nothing has been written" guarantee (`worker-desk.tsx:275`). State what replaces it.
- [ ] Exactly one place dismisses the agent's cue. The design record shows it on the lens line and lists it in the bubble's `⋯`; pick one.
- [ ] No verb bar remains above the file.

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
