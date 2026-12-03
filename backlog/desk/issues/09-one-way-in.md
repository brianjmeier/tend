# DK-09 — One way in: opening a session opens its desk, everywhere

ID: DK-09
Status: ready-for-human
Created: 2026-09-10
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

- [x] `openSession` opens `d:<contextId>/…` for the session's own context, in all three placements, from every caller: the default interior's rows, the subagent `⋯` menu inside a conversation, `contexts/shells`, `contexts/prs`' lanes, the shipped `examples/contexts/workers` and `examples/ui/session-rows`. Every one of them asks `stage.openSession`, so one shell implementation answers them all — and four more ways in came with it: an inbox row about a session, a card's take-over, a board window's linked card, and the header chip that jumps to a linked shape.
- [x] A context whose view exports **no** `Desk` renders the session for such a tab, not a refusal note. `DeskStage.tsx`'s note survives only for a key that names nothing. **Read the difference:** it is not "the conversation alone" but the shell's whole session surface — the header with every verb, the conversation and its sheet, and a shell's terminal. DK-08 is not on this branch, so the empty desk it makes the default does not exist yet to fall back to; drawing less than the session tab drew would have lost the terminal (`contexts/shells` has no conversation at all), the sheet toggle and the header's verbs. See *What building it changed*.
- [x] A desk key may name a session: `session:<id>`, now the kit's own `sessionKey` / `sessionOfKey` (`packages/kit/src/session-key.ts`), which `delivery-workflow` re-exports instead of spelling twice. **`contexts/workers` did need a branch** — one line — and its rows and presenter now spell the same key. See *What building it changed*.
- [x] `contexts/prs`' `Desk` answers a session key with that session's conversation instead of staging a PR that does not exist (`examples/contexts/brian/contexts/prs/tend.view.tsx`, tested in the new `tend.view.test.tsx` beside it).
- [x] Persisted pane trees holding `s:<sessionId>` still decode and still render — `tab-id.ts`'s `session` variant stays. Proved three ways: `tab-id.test.ts` decodes one, `Shell.test.tsx` renders a saved tree holding `s:w1` (its surface, its tab, its ⋯ verbs), and the harness's own `s:w-extract` layouts still draw ([evidence](../evidence/dk-09-saved-session-tab.png)). A desk key saved in the older spelling (`d:workers/<sessionId>`) renders too, and keeps its name ([evidence](../evidence/dk-09-old-desk-key.png)).
- [x] Nothing in the product creates a new `s:` tab, pinned by a test that walks every source and names the three files allowed to say `sessionTab(` (`tab-id.test.ts`). **One caller remains, and it does not create one:** archiving a session closes the tab that held it, which is a session tab when the tree was saved before this ticket.
- [x] `⌘K`, the sidebar and every row land on the same tab for the same session — the proof Brian's 2026-09-10 report asks for, at every entry point rather than the two DK-05 covered. **The two that did not:** `palette-index.ts:182` and `sidebar-model.ts:182` — the fallback rows for a context with no presenter — now ask `sessionDeskTab(context.id, session.id)`, and so do the authored rows whose target is `{ session }` (`contexts/prs`' solo lanes are the shipped example). Both rows still label themselves with `goalOfName`: the destination was this ticket's, the label is [SDK-05](../../sdk-generality/issues/05-names-are-text.md)'s and is untouched.
- [x] Rendered evidence: the same session opened from a sidebar row, a list row and `⌘K`, landing on one tab — see Evidence below.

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

## What building it changed

**The fallback is the session surface, not a bare conversation.** The ticket assumed DK-08's empty
desk would be under this one. It is not (this branch is DK-07 · DK-05 · DK-01 · DK-02), and the
inventory its own open question asks for is why that matters. What an `s:` tab carried:

| what a session tab held | where it is on a desk |
| --- | --- |
| the 50px header — name, inline rename, crumb, state, `N inside`, sheet toggle, `⋯` (split · rename · board · move · copy id · archive · kill · revive · open in a window), the parent and link chips | on the desk, unchanged: the shell draws the same `SessionPane` |
| the conversation — transcript, composer, attachments, stash | unchanged |
| **the terminal attachment** | unchanged — and load-bearing: `contexts/shells`' sessions have no conversation at all, so a "conversation alone" desk would have been an empty chat where a terminal was ([evidence](../evidence/dk-09-shell-desk.png)) |
| subagent cards and their `⋯` | unchanged, and their own opens are desks now |
| mail (a note on a diff line) | unchanged — it rides `SessionSurface` |
| the board sheet beside the chat, and its toggle | unchanged **on this fallback**; a view's own desk (Workers) draws its own board region instead, and the header verb that toggles a session pane's sheet does not reach it — see the Comments below |

So `Shell.renderBody`'s session case became `sessionBody(...)`, and a desk is handed it as furniture
(`renderDesk(contextId, key, stage, active, { header, session })`). `DeskStage` decides *when* to draw
it: a staged key that names a session, and a view with no `Desk` of its own — otherwise the view's desk
stands, exactly as before. Nothing else may draw a session pane, so the two surfaces cannot drift.

**`contexts/workers` did need a branch.** The ticket says its desk key IS the session id, so no change.
But then core would have to know which contexts spell a session key that way and which spell
`session:<id>` — and it cannot, so ⌘K and the row would land on two different tabs for one Worker,
which is the bug this ticket exists to kill. One canonical spelling was the only way to hold the last
criterion, so: `WorkerDesk` reads `sessionOfKey(staged) ?? staged` (both spellings, one Worker), and the
Workers rows and presenter emit `sessionKey(id)`. A desk tab saved in the old spelling still opens the
same Worker and still wears its name.

**`RegionStage.sessionMenu`'s `opens` is deleted.** DK-05 added it so a Workers row's `⋯` would split
and rename the desk the row opened rather than a session tab. With one destination there is nothing to
choose, and a parameter that always answers the same way is a lie about the model.

**Six places asked "is the tab in front a session tab?"** — the `R` key's rename, `E`'s archive, the
`B` sheet key, a tab's own `⋯`, the detached sheet's bring-back, and the ring a board's linked cards wear.
Each read `decodeTab(...).kind === "session"`; each now asks `sessionOfTab`, which answers for a desk
keyed by a session as well as for the session tab an older tree holds. The sidebar's row menu asked the
same question of its tab and now asks the row (`row.sessionId`), which is where the fact lives.

**The phone draws one bar.** The shell drew `PageHeader` above every desk; above a session surface that
would be a second bar over the session's own. The bar moved into the desk's furniture, so the desk
draws it over a view's desk and never over the session.

## Evidence

- [dk-09-list-row.png](../evidence/dk-09-list-row.png) — the Worker opened from the context page's own
  row: `d:workers/session:w-extract`.
- [dk-09-sidebar-row.png](../evidence/dk-09-sidebar-row.png) — the sidebar's row for the same Worker:
  the same tab, no second one.
- [dk-09-palette.png](../evidence/dk-09-palette.png) · [dk-09-one-tab.png](../evidence/dk-09-one-tab.png)
  — `⌘K` for the same Worker, landing on that same tab. The scripted run printed the tree at each step:
  `[d:workers/session:w-extract, workers]` after the list row, after the sidebar row, and after `⌘K`.
- [dk-09-shell-desk.png](../evidence/dk-09-shell-desk.png) — `contexts/shells` exports no `Desk`, and
  its row opens `d:shells/session:sh-zsh`: the session header over the live terminal, not a refusal.
- [dk-09-saved-session-tab.png](../evidence/dk-09-saved-session-tab.png) — a pane tree holding
  `s:w-extract` still decodes and still renders.
- [dk-09-old-desk-key.png](../evidence/dk-09-old-desk-key.png) — a desk tab saved as
  `d:workers/w-extract` (DK-05's spelling) still opens the same Worker's desk.

## Comments

2026-09-10 — Built. Three findings outside this ticket's scope, left for their own:

- **`⋯` → Open board is dead on a desk.** `sessionMenuItems`' board verb opens the tab and toggles the
  session pane's sheet; a *view's* desk (Workers) draws its own board region and never reads that
  state, so the verb only opens the tab. This is DK-05's, not this ticket's — DK-05 first made a row
  open a desk — and [DK-08](08-the-desk-remembers.md) owns where a desk's board region lives.
  *(Fixed 2026-09-23, on the closing proof's finding that neither ticket had taken it: the verb
  no longer toggles the pane's sheet; it opens the tab and leaves one standing request per session
  (`Shell.tsx` `requestBoard`), which whichever surface draws that session's desk answers — the
  session pane with its sheet (`SessionPane.tsx`), or a view's own desk with its board region
  (`DeskProps.boardRequest`; `WorkerDesk` opens or untucks its board). The shell hands a request
  over exactly once and counts it delivered when the desk has been drawn with it (`DeskStage.tsx`),
  so a request that lands before the desk mounts still opens it, a delivered one is never repeated,
  a desk that reads no request leaves none standing for the next surface that draws the session,
  and a request for a session that leaves the board before any desk drew it goes with the session.
  Tests: `App.test.tsx` "⋯ → Open board on a row whose view draws its own desk asks THAT desk for
  its board…", "…whose view has no desk lands on the session surface…" and "a request for a
  session that leaves the board before its desk is drawn goes with it…"; `DeskStage.test.tsx` "the
  shell's Open board is handed to the desk once it is drawn…"; `worker-desk.test.tsx` "the shell's
  `⋯ → Open board` lands here as a request…".)*
- **`RegionView` refuses `stage.open` for a view with no `Desk`** (`RegionView.tsx:529`, a console
  warning). A view with no desk can therefore reach a session desk only through `openSession`, never
  through `open(sessionKey(id))`. Harmless today, because the shell always lends `openSession`, and
  the harness path in `delivery-workflow` is the only caller of the other shape.
  *(Fixed 2026-09-23: for a view with no `Desk`, `stage.open` of a key that names a session goes
  through to the shell exactly as `openSession` would; only a key naming anything else is still
  refused in the console. Test: `RegionView.test.tsx` "a key naming a session opens on the shell's
  stage as openSession would…".)*
- **A view bundle that fails to load still wins over a session key**: `DeskStage` prints "This
  context's desk failed — …" rather than the session. ~~That note is a fact about the context, not
  the dead end this ticket deleted, so it stands~~ — **fixed after review, see below.**

2026-09-10 — Opened from Brian's answer to DK-05's finding. DK-05 had renamed the verb
`openSessionTab` to mark it an exception; that rename was reverted in the same round, because under
this plan the verb is not an exception and its name should not say "tab" — the mechanism it names is
the one being deleted.

2026-09-10 — **Review on [#113](https://github.com/brianjmeier/tend/pull/113): the failed-bundle
case was this ticket's after all.** I had recorded it above as a fact about the context that could
stand. The reviewer's argument is better and I took it: the session tab used to open *independently
of the view*, and this branch is what routed ordinary opens through `DeskStage` — so a broken
authored view taking a healthy session's conversation, terminal and verbs with it is a regression
introduced here, not a pre-existing gap left alone.

A key naming a session now gets the session on the failure branch too, exactly as on the
no-`Desk`-export branch; only a key naming nothing else still gets the note. The regression renders
with `fetchViewBundle` rejecting and proves the session's own surface stands.

The other two findings above are unchanged and still belong to DK-05 and to whoever next reconciles
`RegionView`'s `stage.open` with the desk key.

2026-09-24 — #295's code proof is replayed on current main, including the
shell's Open board delivery and a no-Desk view's session key. Brian's final
acceptance of the one-way-in behavior remains open.

### Historical planning-branch notes carried from 242d0cac4

- **`⋯` → Open board is dead on a desk.** `sessionMenuItems`' board verb opens the tab and toggles the
  session pane's sheet; a *view's* desk (Workers) draws its own board region and never reads that
  state, so the verb only opens the tab. This is DK-05's, not this ticket's — DK-05 first made a row
  open a desk — and [DK-08](08-the-desk-remembers.md) owns where a desk's board region lives.
- **`RegionView` refuses `stage.open` for a view with no `Desk`** (`RegionView.tsx:529`, a console
  warning). A view with no desk can therefore reach a session desk only through `openSession`, never
  through `open(sessionKey(id))`. Harmless today, because the shell always lends `openSession`, and
  the harness path in `delivery-workflow` is the only caller of the other shape.
- **A view bundle that fails to load still wins over a session key**: `DeskStage` prints "This
  context's desk failed — …" rather than the session. ~~That note is a fact about the context, not
  the dead end this ticket deleted, so it stands~~ — **fixed after review, see below.**

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: S · Brian (human) · low effort — The work reads complete; keeping model=human here only because the ticket's own Status/launch-priorities both say ready-for-human and no evidence in this review explains why — flagging for Brian's one-line confirmation rather than silently overriding a filed human-gate.

Out of date:

- Status: ready-for-human likely stale for the same reason as DK-01/02/05/08 — recommend Brian or a closing pass confirm and flip to done rather than treating it as awaiting his input.

Definition gaps:

- No unresolved decision is stated anywhere in the ticket body — all acceptance boxes are checked, two review rounds (#113 and a follow-up) recorded as fixed, and sessionKey/sessionOfKey exist in packages/kit/src/session-key.ts today. The ready-for-human status appears to be the same forgotten-Status-update pattern as DK-01/02/05/08 rather than a live Brian-blocker; see indexMismatches.

Needs Brian:

- Brian should confirm there's no residual reason this is 'ready-for-human' (e.g. an unrecorded verbal note) before an agent auto-closes it, since launch-priorities.md repeats the classification rather than contradicting it.

Still waits on: DK-08.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — There is no Inbox on main, and Brian removed the concept from the backlog. "Inbox rows" in the callers listed above are gone. See [IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md).

### 2026-09-23 — live check

**PASS for every entry point the UI offers**, on the real app (main 615df5b3, build alpha.46, an
isolated world, and a Worker on the scripted fake pi). For each entry I read the pane tree from the
page's saved document:

- **Desktop, one Worker, same tab every time.** The Workers list row opens
  `d:workers/session:<id>`. The sidebar row and `⌘K` after it land on that same tab, with no second
  tab; the tree stays `[d:workers/session:…, workers]`. The sidebar row and `⌘K` from a clean
  workspace also open `d:workers/session:…`.
- **Shells (a view with no `Desk`).** The list row, the sidebar row and `⌘K` all open
  `d:shells/session:<id>`: the session header over a live terminal, with no refusal note.
- **A no-desk view calling `stage.openSession(id)`** opens `d:<context>/session:<id>` with the
  session.
- **Placements.** The sidebar ⋯ "Open beside" and "Open below", and `⌘↵` in the palette, open a
  second pane holding `d:workers/session:…`.
- **Saved trees.** A saved `s:<id>` tab and an old `d:workers/<id>` key both decode and render the
  session, but see the two new bugs below.
- **Phone** (paired over the loopback gateway, 390×844). The Home row for the Worker opens its
  conversation, the Home row for the shell opens its terminal, and "Jump to…" search lands on
  `d:workers/session:…`.

**Not applicable on main:**

- **Deep links.** No URL route opens a session. `live.tsx`/`main.tsx` read only `?detached=` for
  board windows, and there is no `tend://` session scheme. Neither this ticket nor any other ticket
  asks for one, so none was filed. It is out of scope here.
- **The inbox row** named among the callers above is moot. There is no Inbox
  ([IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md)). A real ask recorded as the
  Worker's agent was returned by `inbox.list` with `target: {kind: "session"}`, but no surface
  mounts it.

**Remaining live checks (not run).** These need linked cards or subagents, which the fake pi
cannot produce:

- a card's take-over;
- a board window's linked card;
- the header chip that jumps to a linked shape;
- the subagent `⋯` menu inside a conversation.

**Both known bugs from the 2026-09-10 comments reproduce.** Fixes are on branch
`claude/close-gaps-desk`.

1. **⋯ → Open board does nothing on a view's own desk (Workers).** The tree is unchanged and no
   board region appears. The desk's own header button "Open the board · B" works.
2. **`stage.open("session:<id>")` from a view with no `Desk` opens nothing.** The console says
   "The view for … exports no Desk", and `stage.openSession(id)` from the same row works.

**Two new bugs.**

- [DK-14](14-restored-old-tab-paints-its-neighbour.md): a restored `s:` or old-key tab also paints
  the pane's inactive tab underneath, as two 422 px panels. The new key draws one.
- [DK-15](15-old-tab-wears-its-raw-name.md): an old-format tab shows the raw
  `worker:<slot> · goal` name. The acceptance box above says it "keeps its name"; live, it does not.

Evidence ([desk/evidence/2026-09-23-live/](../evidence/2026-09-23-live/)):
- Desktop entry points:
  [list row](../evidence/2026-09-23-live/dk-09-b-01-worker-from-list-row.png),
  [sidebar, same tab](../evidence/2026-09-23-live/dk-09-b-02-worker-from-sidebar-same-tab.png),
  [⌘K, same tab](../evidence/2026-09-23-live/dk-09-b-04-worker-from-palette-same-tab.png),
  [shell desk](../evidence/2026-09-23-live/dk-09-b-07-shell-from-list-row-terminal.png),
  [open beside](../evidence/2026-09-23-live/dk-09-h-01-open-beside.png),
  and the video [dk-09-entry-points-desktop.webm](../evidence/2026-09-23-live/dk-09-entry-points-desktop.webm).
- Phone:
  [worker row](../evidence/2026-09-23-live/dk-09-e-03-phone-worker-from-row.png),
  [shell row](../evidence/2026-09-23-live/dk-09-e-04-phone-shell-from-row.png),
  [search](../evidence/2026-09-23-live/dk-09-f-02-phone-worker-from-search.png).
- Known bugs:
  [session menu](../evidence/2026-09-23-live/dk-09-g-02-bug1-session-menu.png),
  [Open board: nothing](../evidence/2026-09-23-live/dk-09-g-03-bug1-after-open-board-nothing.png),
  [header button control](../evidence/2026-09-23-live/dk-09-g-04-bug1-control-desk-board-button.png),
  [stage.open: nothing](../evidence/2026-09-23-live/dk-09-g-06-bug2-after-stage-open-nothing.png),
  [openSession control](../evidence/2026-09-23-live/dk-09-g-07-bug2-control-openSession-desk.png).
- Saved trees:
  [s: tab](../evidence/2026-09-23-live/dk-09-b-11-saved-s-tab.png),
  [old key](../evidence/2026-09-23-live/dk-09-b-12-old-desk-key.png),
  [new-key control](../evidence/2026-09-23-live/dk-09-c-02-control-after-reload.png).

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-desk`** (not merged yet):
  - #11: `⋯ → Open board` now reaches a view's own desk. The shell hands the desk a request that is
    delivered once and is dropped when the session leaves the board.
  - #12: `RegionView`'s stage, for a view with no `Desk`, forwards a key that names a session.
  - The branch also adds dated "Fixed 2026-09-23" notes under the two Comments findings.
- **New follow-up:** [DK-21](21-shell-b-key-over-a-desk.md) (`needs-info`). It asks what the
  shell's B key does over a view's own desk.
- **Needs Brian:** #13, the ticket's own yes. It is filed `ready-for-human`, and prioritization row
  122 asks for it. Both live findings are fixed.
- **Closes when `claude/close-gaps-desk` merges and Brian says yes.**
