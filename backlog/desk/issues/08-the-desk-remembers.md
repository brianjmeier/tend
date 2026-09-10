# DK-08 — A new Worker opens as a conversation, and the desk remembers what you opened

ID: DK-08
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: [DK-01](01-peer-regions.md) — the regions and their sizes, [DK-02](02-open-a-region.md) — the doors that open one
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Brian, 2026-09-10:

> By default, only the chat should be visible: no board, no file explorer, none of those by default.
> That's the initial view you see on a new worker. After that if you open a board or you open a file
> and you go somewhere else, that state should be saved on the daemon (so that you can close it and
> come back and then the worker is in the same setup when you're back). The default one is just the
> composer interface, the chat.

This finishes the sentence DK-02 started. DK-02 says regions are *opened, not implied* — a file can
open with no board, nothing is conjured. DK-08 says what a desk holds before anyone has opened
anything (one region: the conversation), and that what you opened outlives the tab.

## What DK-02 already did

The board is no longer in a desk until its door is pressed, and the desk holds an `opened` list of
regions ([DK-02](02-open-a-region.md)). So half the default is in place: what is left for this ticket
is the **file region** waiting too — a Worker opens as a conversation alone — and the **memory**,
which is the whole daemon question below. `opened` and the row's `{ sizes, tucked }` are two lists
today; whoever builds this should decide whether they become one before persisting both.

## Problem

Today's desk mounts Files, Board and Chat together, always, for every Worker — the layout preset only
changes their proportions. A Worker you have never opened a file in still pays for a file region, a
tree listing and a board; and a Worker you *have* arranged forgets the arrangement the moment the tab
closes, because nothing about the desk is written down anywhere.

## Outcome

A Worker opened for the first time is a conversation, full width: the transcript and the composer,
nothing else. Regions arrive only when a person or an agent opens one. What the desk holds — which
regions, in what order, at what sizes, which are tucked, and which file is open — is remembered per
Worker by the daemon, so closing the tab and coming back lands on the desk you left.

## Acceptance criteria

- [ ] A Worker with no remembered desk opens as one region — the conversation — filling the desk. No file region, no board, no rail stubs, and no listing or board fetch is made for it.
- [ ] Opening a region (DK-02's `+`, `⌘P`, the board glyph, an agent's reveal) adds it to that Worker's desk and to what is remembered.
- [ ] Closing the tab and reopening the Worker restores: which regions are open, their order, their sizes, which are tucked, and the file the file region held.
- [ ] The memory is the **daemon's**, not the browser's: it survives a renderer reload, a different window, and a desktop restart, and it is per Worker.
- [ ] Say what happens when the remembered desk cannot be restored — the file is gone, the workspace is gone, the machine is unreachable — and prove it: the desk opens on what it can, and says what it dropped rather than failing whole.
- [ ] The remembered shape is small and opaque to Tend core: no workflow meaning, no PR/Worker/ticket semantics inferred from it (AGENTS.md, D-01).
- [ ] Nothing about a *session's* own state moves into this: it remembers the desk's arrangement, not the conversation.
- [ ] Rendered evidence: a first-open Worker (conversation only), the same Worker after a file and a board are opened, and the same Worker reopened from a fresh renderer.

## Open questions / prerequisites

**This is the first DK ticket that needs the daemon.** `backlog/desk/spec.md` says "None of this
needs a daemon or protocol change" — that was true of DK-01…DK-07 and is not true here. Decide, and
record, where the arrangement lives:

- a per-session opaque preference the daemon already keeps, if one exists;
- a context's own durable state, written by the authored context through an existing action rather
  than by Tend core (this keeps core ignorant, which D-01 wants);
- or a new protocol field, which needs the same conversation as any new SDK verb.

Prefer the one that does not teach Tend core what a desk is. The renderer already remembers a
*window's* pane tree (`workspace-layout.ts`); a desk's interior is a different thing at a different
scale, and putting it in the same place would make the shell own something the desk owns.

**The board's own arrival.** A conversation-only default means a Worker whose agent draws on its
board has a board it has not opened. Decide whether an agent's first stroke opens the board region
(and so writes the memory), or whether it stays closed with the board glyph lit. DK-02's rule —
nothing is conjured by the UI — is about the human's presses; an agent drawing is a fact, not a
press, and the two answers are both defensible.

## Design reference

[The Worker desk — design record](../design.html) §2 and §4. The record's artboards all draw a desk
that already holds regions; none of them draws the first-open state this ticket defines.

## Comments

2026-09-10 — Opened from Brian's ask above, in the same round as DK-05's landing.
