# DK-09 — One way in: opening a session opens its desk, everywhere

ID: DK-09
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: [DK-08](08-the-desk-remembers.md) — the conversation-only desk this leans on
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Brian, 2026-09-10, reading DK-05's finding that `stage.openSession` could not simply be deleted:

> I don't think we need to delete the open session. We just need to change the behavior and use it
> everywhere, like the tab or the whole full-screen workers view. What do you think? Am I missing
> something?

He is not missing anything, and it is the better shape: DK-05 removed the second destination from one
row; this removes it from the product. One verb — *take me to this session's place* — and that place
is always the session's desk. The distinction between "the session view" and "the desk" is deleted
rather than renamed, which is what the design record already claims is true ("a desk holding only its
conversation IS the session view", §7) but the code does not yet do.

## Problem

`RegionStage.open` makes a desk tab (`d:<contextId>/<key>`); `RegionStage.openSession` makes a session
tab (`s:<sessionId>`). They render different surfaces, and which one a person lands on depends on
which affordance they used — the bug Brian hit on 2026-09-10, where a Worker opened from the sidebar
had its files and the same Worker opened from the list did not. DK-05 fixed that for the Workers row
by moving it to `open`; every other row in the product still chooses.

Two things stop `openSession` from simply becoming `open` today, and this ticket owns both:

- **`contexts/shells` exports no `Desk`.** A desk tab for it renders "This context's view exports no
  desk." (`packages/renderer/src/boards/DeskStage.tsx:235`).
- **`contexts/prs` has a `Desk` keyed by a PR number.** Handed a session id it would stage a desk for
  a PR that does not exist.

## Outcome

`openSession(sessionId, how)` opens that session's **desk** — in the focused pane, beside, or as a new
tab. Where the context's view has a desk for it, that desk renders; where it has none, the desk is the
conversation alone, which after [DK-08](08-the-desk-remembers.md) is what an untouched desk looks like
anyway. Nothing creates `s:` tabs any more; the ones already in saved layouts keep working.

## Acceptance criteria

- [ ] `openSession` opens `d:<contextId>/…` for the session's own context, in all three placements, from every caller: the default interior's rows, the subagent `⋯` menu inside a conversation, `contexts/shells`, `contexts/prs`' lanes, the shipped `examples/contexts/workers` and `examples/ui/session-rows`.
- [ ] A context whose view exports **no** `Desk` renders the conversation alone for such a tab, not a refusal note — the same empty desk DK-08 makes the default. `DeskStage.tsx:235`'s note survives only for a key that names nothing.
- [ ] A desk key may name a session: adopt `session:<id>` (`examples/contexts/delivery-workflow/tend.view.tsx:253` already ships `sessionKey` / `sessionOfKey` and a `Desk` that renders the conversation for one — reuse that shape rather than inventing another). `contexts/workers` needs no branch: its desk key IS the session id.
- [ ] `contexts/prs`' `Desk` answers a session key with that session's conversation instead of staging a PR that does not exist.
- [ ] Persisted pane trees holding `s:<sessionId>` still decode and still render — `tab-id.ts`'s `session` variant stays. Prove it with a saved tree, not by assertion.
- [ ] Nothing in the product creates a new `s:` tab: `sessionTab(...)` has no remaining caller outside decoding and the detached-window port.
- [ ] `⌘K`, the sidebar and every row land on the same tab for the same session — the proof Brian's 2026-09-10 report asks for, at every entry point rather than the two DK-05 covered. **The two that still do not:** `packages/renderer/src/shell/palette-index.ts:182` (`run: { kind: "open", tab: sessionTab(session.id) }`) and `packages/renderer/src/shell/sidebar-model.ts:182` (`tab: sessionTab(session.id)`, the fallback rows for a context with no presenter — Workers has one, so its sidebar already targets the desk). Both also label the row with `goalOfName`, which parses Brian's `worker:<slot> · goal` naming; the label is [SDK-05](../../sdk-generality/issues/05-names-are-text.md)'s to delete, the destination is this ticket's.
- [ ] Rendered evidence: the same session opened from a sidebar row, a list row and `⌘K`, landing on one tab.

## Open questions / prerequisites

**Sequencing.** This is cleanest after DK-08, because the fallback surface *is* DK-08's default. Doing
it first means writing the conversation-only desk twice, once as a fallback and once as the default.

**What a session tab was that a desk is not.** Before deleting the last caller, list what
`SessionSurface` carries in an `s:` tab (its header, the terminal attachment, subagents, mail) and
confirm each of them is reachable in a desk. Anything that is not is a hole this ticket must fill, not
a thing to notice afterwards.

**The detached board window** (`DetachedBoardWindow.tsx:204,216`) calls an unrelated
`detachedWindowPort().openSession`. It is not this verb; leave it.

## Relationship to the join-key tickets

A Worker's identity is carried in two different "keys", and only one of them is this round's:

- **The desk key** — `d:<contextId>/<key>`, a tab address. On the Workers page it is the session id,
  and the tab's title comes from the context's `present()`. Opaque id for identity, authored text for
  display: already right, and this ticket spreads it to every entry point.
- **The join key** — `worker:<slot> · goal` smuggled into a display name because `spawn` has no
  idempotency key ([SDK-01](../../sdk-generality/issues/01-await-and-spawn-key.md)) and parsed by core
  ([SDK-05](../../sdk-generality/issues/05-names-are-text.md)). This ticket removes two of its
  *destinations* and none of its *parsing*; SDK-05 owns the parser.

Do not let one ticket wait on the other: they meet only at the two file lines named above.

## Design reference

[The Worker desk — design record](../design.html) §7, whose "one destination" argument this generalises
beyond the Worker row, and §9's `stage.openSession` row.

## Comments

2026-09-10 — Opened from Brian's answer to DK-05's finding. DK-05 had renamed the verb
`openSessionTab` to mark it an exception; that rename was reverted in the same round, because under
this plan the verb is not an exception and its name should not say "tab" — the mechanism it names is
the one being deleted.
