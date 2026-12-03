# DK-05 — One destination from the Worker row, and the stage methods it deletes

ID: DK-05
Status: ready-for-agent
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Brian: "I don't think we need a pair verb at all… when you open a worker, I expect it to be
pairing with it. Like, that's just the default workflow for a worker." And: "all of those methods
from stage I think that are a little bit too specific and can be deleted. We just simplify."

## Problem

A Worker row has four affordances reaching three destinations, two of them named "beside":
the row press opens the session in place, **Pair** opens the desk beside, and ▣ opens the session
beside. The desk-versus-session distinction is carried by neither the glyph nor the word — and it
stops being a distinction at all once the desk is peer regions, because a desk holding only its
conversation *is* the session view. The hovered row also loses its age: the verbs take its place.

## Outcome

One destination, three placements. Pressing the row opens the desk; ▣ opens it beside; ⌘-click
opens it in a new tab. `Pair` is gone and `stage.openSession` with it.

## Acceptance criteria

- [x] The row press opens the Worker's desk in the focused pane; ▣ beside; ⌘-click as a new tab — all via `stage.open(id, how)`.
- [x] The `Pair` verb is removed from `contexts/workers/tend.view.tsx`.
- [x] ~~`stage.openSession` is removed from `RegionStage`~~ — **amended twice on 2026-09-10, see the finding below.** It stays, keeps its name, and the Workers row stops using it; changing what it *does* is [DK-09](09-one-way-in.md). This is not a rename of what opens: `Shell.tsx` and `tab-id.ts:33,36` show `open` producing `d:<contextId>/<key>` and the session opener producing `s:<sessionId>`, distinct `TabRef` variants — the Worker row now makes desk tabs where it made session tabs, which is the whole point, and a persisted tree still decodes both.
- [x] `packages/renderer/src/shell/DefaultContextView.tsx` is handled deliberately — it ships no view, so it exports no `Desk`, so it keeps the session tab through `openSessionTab`.
- [x] `DetachedBoardWindow.tsx:204,216` are left alone: they call an identically named but unrelated `detachedWindowPort().openSession`. Verified untouched.
- [x] The verb column is reserved on every row so hovering shifts no chips and hides no age — the kit row's last track is `minmax(74px,auto)`, so a row's own verb widens the track instead of spilling over the age (`packages/kit/src/rows.tsx`, with a test).
- [x] Rows without a session (a delegation whose spawn was lost) keep their `Clear` verb unchanged.
- [x] Rendered evidence of a row at rest and hovered, showing the age present in both.

## Finding, 2026-09-10: the verb cannot be deleted, only demoted

Removing `openSession` from `RegionStage` outright breaks views that are not wrong to use it. Checking
every call site, as this ticket asked, turns up three kinds:

1. **A desk key that IS the session id** — the Workers page. `open` serves it. This is the ticket.
2. **A session that is not a desk key** — `contexts/prs`' lane workers (its desk key is a PR number,
   so `open(sessionId)` would stage a desk for a PR that does not exist) and `contexts/shells`' rows
   (that view exports no `Desk` at all). Both legitimately want `s:<sessionId>`.
3. **The shell's own pieces** — the default interior's rows, and the subagent `⋯` menu inside a
   conversation, whose child may belong to another context entirely.

So the verb stays, and DK-05 delivers what it actually wanted — one row, one destination — by having
the Workers row use `open` for all three placements.

**Brian's answer, the same day:** "I don't think we need to delete the open session. We just need to
change the behavior and use it everywhere, like the tab or the whole full-screen workers view." That
is better than demoting it, and it is [DK-09](09-one-way-in.md): one verb, and its destination
becomes the session's desk for every caller, with a conversation-only desk where the context has no
desk of its own. An interim rename to `openSessionTab` was made and reverted inside this round — under
DK-09 the verb is not an exception, and its name should not advertise the mechanism (a session tab)
that DK-09 deletes.

## What this fixes for a person, and what it does not

**Brian, 2026-09-10:** "Clicking a worker to go inside it from the sidebar or from the big list has
a different behavior. One shows the file explorer correctly and the other one doesn't show it
initially." That is this ticket, exactly: the sidebar's rows target `{ desk: sessionId }`
(`profile-visibility.ts:60`, so they open `d:workers/<id>` — the desk, with its file region) while the
list row opened `s:<id>`, the bare session view. Both now open the same desk tab, and so does the
row's `⋯`.

**Known limit, not fixed here.** The row's reserved verb track only widens while the flexible tracks
have slack: the desktop grid's hard floors sum to about 660px, so in a pane narrower than that the
whole row overflows — age included — as it did before this change. That is the row's column set being
chosen from *window* width (`useScreen()`) rather than pane width, which predates DK-05 and belongs to
whoever gives the row a container query.

## Evidence

A Worker row at rest and hovered, `visual.html?state=desk-workers&layout=single` at 1440×900:
[at rest](../evidence/dk-05-row-rest.png) · [hovered](../evidence/dk-05-row-hovered.png). The age
(`2h`) prints in both, the chips do not move, and the hover verbs are ✎ ▣ ⋯ — no `Pair`.

## Open questions / prerequisites

Also on `RegionStage`, and **not** deleted by this ticket — recorded so the next person does not
have to rediscover them:

- `menuFor` is a hover detail (keeping a row's hover state while its ⋯ menu is open) that the
  shell can own itself.
- `intakeRequest` / `consumeIntake` are the shell asking a page to open its intake form. That is
  not staging, and they sit on a type called Stage. Wrong home rather than wrong existence.
- `open`, `close`, `key` and `sessionMenu` stay — the ⋯ menu is real shell furniture a view
  cannot build.

It depends on no other DK ticket, so it can go first — but it is **not** a trivial rename (see the two criteria about tab kinds above), and persisted pane trees mean a wrong swap is visible to users on next launch.

## Design reference

[The Worker desk — design record](../design.html) §7, and the artboard *The Worker row*.

## Comments

2026-09-09 — The `Pair` verb had only just started rendering when Brian reviewed it; it works, and
is being deleted for better reasons.
