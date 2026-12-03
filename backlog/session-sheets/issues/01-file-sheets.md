# SS-01 — Show and discuss files beside a session

ID: SS-01
Status: ready-for-agent
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: S
Model: Fable 5.1
Effort: low

## Motivation

[Visual pairing with the agent](../motivation.md) governs this ticket: the board is the
shared place to reason together, and this surface helps both participants show,
question and revise engineering ideas. Develop the supporting agent guidance
alongside the primitive; [SS-05](05-visual-pairing-skills.md) verifies the integrated behavior.

## Problem

When discussing code, a user needs to see the actual file and share a precise selection with the agent without leaving the conversation.

## Outcome

The user or agent opens a read-only file from the session’s machine beside the chat. The agent highlights a range; the user selects lines and sends an accurately scoped question or edit instruction.

## Acceptance criteria

- [ ] Coordinate the merged audit's session overflow/focus and navigation changes with the same Shell owner; keep board and file coexistence and focus preservation ahead of the older exclusive-tab mockup.

- [ ] Implement and demonstrate shared board/file composition, tabs/divider and supported detached behavior, preserving board access and human focus.
- [ ] Demonstrate a local file and a file on the session’s remote machine, with a collapsible file tree, line numbers, range reveal and find.
- [ ] Distinguish the agent’s highlight/presence from the user’s selection; show which selected path and line range accompany the next message.
- [ ] Ask and Edit send the intended selection as context; Edit-as-instruction does not replace the human-authored code path required in SS-04; neither action implicitly writes a file.
- [ ] Define and demonstrate Copy link and Open in editor for the supported machine/editor combinations.
- [ ] Missing, changed or inaccessible files have clear recovery states; switching sheets does not silently attach a stale selection.

- [ ] Keep the board visible while the agent shows code and asks for the human’s feedback; demonstrate reference continuity between board, file and chat.
- [ ] Accompany the file primitive with agent guidance developed and exercised under SS-05.


## Superseded in part by the desk redesign (2026-09-09)

Brian's review on 2026-09-09 changed three of the criteria above. The behaviour now agreed is in
[the Worker desk design record](../../desk/design.html) and its tickets in [backlog/desk](../../desk/spec.md);
[DK-03](../../desk/issues/03-file-surface.md) owns the file surface. Specifically:

- **"Ask and Edit send the intended selection as context"** — there is no Ask/Edit toggle. Selecting
  text raises a bubble at the selection which attaches the range; the sentence typed is the intent.
- **"neither action implicitly writes a file"** — the guarantee stands, but it is no longer carried by
  a button, so it needs a proof other than "the UI has two buttons".
- **"Define and demonstrate Copy link and Open in editor"** — Open in editor is removed ("a free feature
  that came out of nowhere"); Copy link is deferred to the bubble's overflow.

Also: this ticket is scoped read-only, which is why its surface reads as a viewer. Brian now expects
click-and-type with LSP as the baseline, which is [SS-04](04-human-code-contributions.md). Shipping
SS-01 alone would ship the surface he rejected — either this ticket absorbs direct editing, or SS-04
lands with it.

## Open questions / prerequisites

Show in the active session beside the board without stealing focus/selection;
background sessions receive a cue. Scope reads to the session working directory
plus explicitly configured roots; enforce canonical paths and symlinks at the
owning daemon. First supply list/read/reveal and exact versioned selection through optional
context libraries, existing actions and public composition. Do not infer approval
for new SDK verbs from the requested file features; prove any missing capability
before proposing it. Include supported author types. SS-01 owns the first vertical resource/reference implementation reused
by SS-02–04 and WB-04/05. Final layout should be prototyped by Fable/Opus across
phone/iPad/desktop; geometry is an engineering/design proposal, not a core workflow
policy. Frozen pinning is WB-04 and file writing with LSP is SS-04.

## Design reference and collaboration

[Tend Audit and Explorations](https://claude.ai/code/artifact/d4b7f42e-a83f-40cd-a354-b28707a8ff73?org=349ce479-cb17-468c-9749-7b605e085cc3) — X1 Files, X1 Files dark, and the FILES / shared-sheet notes.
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

2026-09-09 — Desk redesign round. Three acceptance criteria above are superseded; see the section
added before "Open questions". The file surface, the selection bubble and the agent's cue now live in
[DK-03](../../desk/issues/03-file-surface.md).

2026-09-09 — Backlog check: `c26dba18` and `7c81271b` landed acceptance evidence for remote-daemon file custody (SS-01).

### 2026-09-22 — spec review

Spec: **stale**. Proposed status: **needs-triage (rewrite against DK-03's landed behavior before further agent work)**.
Ranked **#71 (P2)** in the 2026-09-22 prioritization.
Assignment: S · Sonnet 5 · low effort — The reconciliation/rewrite itself is mechanical (haiku-level), but the one real remaining gap -- a context-to-conversation post primitive shared with DK-02 -- is a new SDK-adjacent capability with real ambiguity, which is why the ticket as a whole should route through Opus rather than being treated as pure documentation cleanup.

Out of date:

- 'Implement and demonstrate shared board/file composition, tabs/divider and supported detached behavior' describes the pre-desk-redesign layout model; the desk (DK-01/02) replaced tabs/dividers with peer regions, per backlog/desk/spec.md and concepts.md.
- 'Define and demonstrate Copy link and Open in editor' -- ticket's own 2026-09-09 section already says Open in editor is removed and Copy link deferred to the bubble's overflow; DK-03 confirms this shipped that way.

Definition gaps:

- The ticket's own checkboxes (file tree/line numbers/find, distinguishing agent highlight from user selection, Ask/Edit send-as-context, Copy link/Open in editor) are unchecked, but DK-03 (status: built, with screenshot evidence) already ships equivalents for nearly all of them under different names (selection bubble, lens-line cue, composer chip with provenance) -- the ticket has not been reconciled with that landed work beyond a partial 2026-09-09 note.
- The one criterion DK-03 explicitly says is NOT met -- 'a line in the conversation whose range is the reveal target', blocked on a still-nonexistent way for a context to post into a conversation -- is not called out anywhere in SS-01's own text; a reader of SS-01 alone would not know this is the one real remaining gap.

Proposed acceptance criteria:

- [ ] Rewrite SS-01's acceptance criteria to reference the desk's actual shipped primitives (DK-01-04) rather than the pre-redesign tabs/verb-bar model, keeping only the genuinely open item: a way for a context to post a line into the conversation for the agent's cue (shared gap with DK-02).
- [ ] Verify SS-01's file tree / remote-machine file listing and find-in-file on a context other than examples/contexts/workers, since all cited evidence is from that one context.

Needs Brian:

- Whether SS-01 should simply be closed as done-via-DK-03 with the conversation-post gap moved to its own ticket (shared with DK-02), or kept open as the umbrella -- this is a backlog-organization call, not an engineering one.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Fable 5.1 at the same effort.
