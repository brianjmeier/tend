ID: GDN-18
Status: ready-for-agent
Type: feature
Created: 2026-12-04
Project: gardens
Spec: [Gardens](../README.md)

# The sidebar reorders gardens and moves one into any other by drag, at any depth

**Why**: Brian, 4 Dec: "the sidebar should allow reordering and drag and drop to move gardens around, no matter the nesting." Remember the rule: everything I can do agents can do.

**What**: A garden's row in the sidebar drags up or down to change its order among its siblings, and onto another garden's row to grow there, at any depth. Order is kept. An agent orders and moves with the same tools.

**How**: The move is `garden.move` (`toolkits/garden/index.ts:151`, GDN-01 slice 1), today the person's "Grows in" in a row's ⋯ menu (`region-kinds/regions.tsx:331-354`). Order has no owner yet: add it to the garden's record and one tool to set it. The drag lives in `parts/gardens/gardens.tsx`, beside the existing drag of a row into a pane. Reach, ruled 4 Dec (replaces FD-R539's narrowing): an agent moves any garden, as the person does. Brian: "yes but the Gardeners should agree and be notified. No need for my approval since this is not destructive. Both my action and the agent's should notify / handshake the Gardeners. The tool should be something like \"I want to grab this from you because of X organization reason\" so there's always context and traceability." So every move, by his drag or an agent's call, is a request with a required reason, sent to the Gardener the garden leaves and the one it joins; it lands when they agree, and both are told. The reason stays on the garden's history. What FD-R539 guarded against (a moved Tendy takes the settings and secrets of where it lands) is now the receiving Gardener's agreement, made knowingly.

**How it is proved**: In the WebKit bed, a row drags to a new place and into a nested garden; a reload keeps both.

## Comments

- 2026-12-04: design pass (three designs, each attacked for security and for flows-in-code, then synthesised). The plan follows. Waits on open question 1; slice 1 (order) needs no answer.

### GDN-18 plan: any Tendy may move any garden, and both Gardeners agree

The winner is design 3, "move asks", with parts taken from design 1. A move is a request with a reason. Both heads agree explicitly before it lands. The request is kept on the roster record, with no new owner and no change to the asks store. Brian's ruling of 4 Dec is the starting point: the person's reach for everyone, no need for his approval, and both Gardeners agree and are told.

#### Tool surface (one path for the page and for agents, in the base `garden` toolkit so every head can answer)
- **`garden.move {of, to, why}`** and page procedure **`tendies.move {tendy, parent, why}`**. These replace `tendies.adopt`/`Adopting` and the `adopt` act. All three fields are required.
  - `of` is any live Tendy on this machine that is not a helper.
  - Says: "Asks to move a Tendy, with every Tendy in its garden, to grow in another garden, for the organisation's reason you give. The Tendy whose garden it leaves and the Tendy whose garden it joins each agree or refuse. A side you head is agreed by your asking. Nothing moves until both agree. You are told how it ends."
  - Answers: `done("parent")` when no other head is waiting. Otherwise `queued("waiting on Reviewers, Builders", {move})`.
  - Refusals:
    - blank `why`;
    - `why` over 300 characters or more than one line;
    - "already grows in P";
    - "X has a move asked by Y, waiting on A: wait for it";
    - "B refused this move at T: <words>; ask again once B's garden changes";
    - "you have 3 moves waiting: wait for one to settle";
    - "X, its garden or the new one is on M: moving across machines is not built";
    - every existing `moveRefusal` and launch refusal.
- **`garden.answerMove {move, answer: "agree" | "refuse", words}`**. Only the head of a waiting side may call it.
  - Says: "Agrees to or refuses a move asked of your garden; words is your reason, which the asker reads."
  - Refusals: `denied` "Q and P answer this move: you are neither"; `gone` "settled at T: …"; `invalid` "you already agreed".
  - The person answers on the head's sidebar row ("Agree / Refuse move of X"), through the app-only procedure `tendies.answerMove`.
- **`garden.order {of, after: "first" | sibling}`** and **`tendies.order`**. Says: "Places a Tendy among the Tendies beside it: first, or after the one named. Nobody is asked or told." A sibling in another garden is refused. A Tendy on another machine is refused with "its own machine orders it".
- **Presses drawn by a Tendy never act for the person.** A pressed call of `garden.move` or `garden.answerMove` counts as the Tendy that drew the press (`Pressed.drawnBy`, runtime/index.ts:615). This closes the "click OK" laundering path.

#### Flow
1. **Common core.** `roster.move(by, {tendy, parent, why})` replaces `roster.adopt` in `apps/daemon/src/tendies/index.ts`.
   - Code works out the heads: `from` is the current parent and `to` is the new parent, which is Home's Tendy for Home.
   - A side headed by the mover counts as agreed. The two sides are always different Tendies, because "already grows there" is refused.
   - Code stores `moving: {id, by, why, from, to, at, due, sides, changes}` on the Live record.
   - Each waiting head gets keyed mail (`move-<id>-<side>`) **from the mover**, with the normal sender framing (mail/index.ts:296), not from Tend.
   - The mail opens with the changes code worked out, and only then shows the reason, quoted as "Builder-3 wrote: '…'". The changes are listed in the next section.
2. **The person drags, or uses "Grows in".**
   - Dropping on a row opens a required one-line "Why move X into Q?" on that row. Esc cancels.
   - The person is never a head, so both heads are asked. The row reads "moving to Q · waiting on P, Q".
   - He may answer either side himself from that head's row. He never has to.
3. **An agent calls.**
   - Builder-3 grabs Fixer-2 into its own garden: only Builders is asked ("I want to grab this from you because …").
   - P moves its child X under its child Q: P's side is agreed and Q is asked. Q now agrees knowing what it takes on.
4. **Landing.** When the last side agrees, code checks the request again before anything moves:
   - it runs `moveRefusal` again on the tree as it is now;
   - it compares the stored `changes` fingerprint and both head chains with fresh ones.
   - If anything differs, the request settles as `stale` and the mover is told to ask again. Otherwise the parent is set, the Tendy goes last among its new siblings, and `moves[]` gains `{by, why, from, to, at, agreed}`.
5. **Notices.** Both heads, the moved Tendy and the mover each get an fyi, which does not wake them, unless they are the mover: "X moved from Builders into Reviewers, asked by Builder-3 because '…'; agreed by Builders and Reviewers."
6. **A head refuses.** The request settles as `refused` and the other ask is withdrawn. The refuser's words reach the mover and the other head. A Tendy mover gets them by mail. A person mover sees them on the row's line.
7. **A head is absent.**
   - Mail waits while the head is asleep (mail/index.ts:248).
   - One day after the ask, the request **lapses, and nothing moves**. Silence never lands a move.
   - The scope task in the roster uses the injected clock.
8. **A head or the moved Tendy ends, or the tree changes under it.** Every way a request can settle goes through one function, `settle(moveId, outcome)`: agreed, refused, lapsed, ended, stale, or answered by the person. So `moving` can never stick.
9. **Home.** Home's Tendy never moves. As the receiving or departing head it answers like any other head. Nothing in the code is specific to Home.
10. **Across machines.** If X, its parent or the new parent is far, the move is refused as "not built", ahead of every other step.

#### How FD-R539's concern is met
- **The real exposure is inherited settings, not secrets.** Secrets are `homeAlone` and come from Home whatever garden a Tendy grows in (settings/index.ts:202). So the mail never shows a secrets list that would always be empty.
- **The ask names what actually changes** (`changesOf`, injected and bound to `showing.above`):
  - Safety before and after, read through `gating.safety`, so an unset reviewer counts as "lets every call through";
  - each inherited setting whose source garden changes, by name only, never its value, for X and every Tendy under it, roles included;
  - the change of control: "Q may then end, rename, change the role of and move X and its N Tendies".
- **Critical changes go to the person.** A move whose `changes` touch any setting declared `critical` (Safety and its rules, fallbacks, programs, carried roles) is a critical change made by another route. After both heads agree, it lands only when the person presses the same card that `settings.change` already uses (change.ts:307). This rule replaces the daemon-only guard at compose.ts:651. It lives in the roster, so the fake garden and the bench get it too. This is open question 1.
- **Every move is kept** on Live and Ended records, so it survives the Tendy ending. A refused, lapsed or stale request is kept too.

#### Subtracted
- The FD-R539 line (garden-tree.ts:45) and the separate wording for a Tendy at :35. One wording remains.
- `outOfReach` on moves, the fake garden's `oneLevelDown`, and the compose.ts:649-653 guard and wrapper.
- `tendies.adopt` and `Adopting`, the `adopt` act, and the `ownLive` limit on `garden.move`.
- Nothing new is added to the asks store, mail or order storage. Order reuses roster `INDEX.ids`, which the view already follows (fill.ts:174). `AnsweredBy: "tendy"` stays unused.
- The contract cases at contract.ts:3350-3410 are replaced, not kept beside the new ones.
- The ticket's "existing drag of a row into a pane" is struck: no such drag exists.

#### Drag to reorder
- New pointer drag in `apps/app/src/descriptions/parts/gardens/gardens.tsx`.
- Dropping between siblings shows an insertion line and calls `tendies.order`. Dropping onto a row at any depth opens the why field and calls `tendies.move`.
- Drop targets come from `mayHold` (fill.ts:203), so a far row or a row inside the dragged Tendy's own garden is never a target.
- Keyboard: the ⋯ menu gains "Move up", "Move down" and "Grows in", each with the why field.

#### Slices, in build order
1. **Order** (independent): `roster.order`, `garden.order`, `tendies.order`, and the same in the fake garden. *Proof:* contract cases for first, after a sibling, a non-sibling refused and a far row refused. The view lists the new order after the daemon reopens.
2. **Move by agreement** at today's reach:
   - `roster.move` with `why`, sides, self-agreement, mail from the mover, `answerMove`, one `settle`, lapse, `moves[]` and fyi notices;
   - `tendies.move` and `tendies.answerMove`; the fake garden and the bench.
   - *Proof:* contract cases for both heads asked, refuse, lapse (nothing moves), stale at landing, a head ending, the moved Tendy ending, a repeat refused, the cap of 3, a blank or multi-line why, and Home as either side.
3. **What a head reads, and the critical rule:**
   - `changesOf` bound to settings, the fingerprint check at landing, the person's card for critical changes, and drawn presses counting as their Tendy;
   - delete the compose.ts:651 guard.
   - *Proof:* contract cases for: reviewing into yolo waits on the person's press; a critical setting changed meanwhile makes the request stale; a Tendy-drawn press cannot answer as the person; the mail puts the code's changes before the quoted reason.
4. **Full reach:** delete garden-tree.ts:45, `outOfReach` for moves and `oneLevelDown`; `of` comes from the whole roster; refuse far moves. *Proof:* rewritten contract.ts:3350 cases where an agent moves a garden outside its own, against both the daemon and the fake garden.
5. **The page and the drag:**
   - the why field, the "waiting on" line, Agree/Refuse on the head's row, the drag and the keyboard path;
   - glossary entries in `toolkits/garden/words.ts`;
   - a superseded note on FD-R539 in GDN-01.
   - *Proof:* in the WebKit bed, a reorder and a nested move both survive a reload, with the move landing after the fake heads agree. Design reviewer pass.

#### Open questions for Brian
1. **A move that changes a critical setting (Safety, rules, fallbacks, programs, carried roles):** (a) heads agree, then your press, as with `settings.change`; (b) the heads' agreement is enough. **Lean (a).** It is the one case where a move is a critical change by another route. Your "not destructive" holds for every other move.
2. **A head that never answers:** (a) after one day the request lapses and nothing moves; (b) silence counts as agreeing; (c) it becomes a needs-you for you. **Lean (a).** Silence must never hand over control of a Tendy.
3. **Does the mover's own side count as agreed?** (a) yes, when the mover heads that side; (b) every head is always asked. **Lean (a).** Asking yourself adds nothing, and question 1's rule still covers Safety.
4. **Who may reorder siblings?** (a) anyone, with nobody asked or told; (b) only that garden's head or you. **Lean (a).** Order changes no setting and no control.

- 2026-12-04, ruled: open question 1 is (b). Even a move that changes Safety or another critical setting lands when both Gardeners agree; the person is told afterwards, never asked. So slice 3 drops "the person's card for critical changes": the heads' mail still names what changes (Safety before and after, inherited settings by name, control), and the notice after landing goes to the person as well when a critical setting changed. Questions 2 to 4 take their leans: an unanswered request lapses after one day and nothing moves; the mover's own side counts as agreed; anyone reorders siblings, nobody asked.
- 2026-12-05, slice 1 (order) built on `brian/gdn-18-slice1-dec5`. Nothing already ordered gardens: the sidebar follows the roster index, so there was nothing to remove; the fake roster now keeps a Tendy's place when its record changes, as the daemon's index already did. Leans taken:
  - `orderRefusal` and `orderedAfter` live beside `moveRefusal` in `packages/protocol/src/garden-tree.ts`, one owner for the daemon and the fake garden.
  - `roster.order` takes no hand, since anyone orders (question 4).
  - A Tendy still starting is refused until it has started, since it has no place in the index yet; placing a Tendy after itself is refused.
  - `tendies.order` is a kept call, like `tendies.adopt`, so a drag made while the link is down waits and lands once. It is not offered to the page yet: the drag and its offer come in slice 5.
- 2026-12-05, slice 1 review: something did already do the job. `withTool` and `derivedToolkit` give the person's call and the agent's tool one path, as `tendies.start` and `settings.change` do. `tendies.order` is now a tool procedure, and `garden.order` is derived from it in the daemon, the bench and the fake garden. `order` is gone from `Host`, `Tend`, the runtime's options and every stub host. Lean taken: `garden.order` takes ids (`tendy`, and `after` as first or an id), as `garden.start`'s parent does, and no longer picks by name. The order cases moved from `baseReads`, which ran only against the daemon, to `contract.gardens`, which runs against the daemon and the fake garden.
- 2026-12-05, slice 1 (order) landed on main: fix 12f9f029a6 (`garden.order` derived from `tendies.order`, one path for a press and an agent; a start's index write and an order share the roster's turn). Proved on the rebased head: check-types, check-deps and `bun run test` green (13743 pass, 0 fail across 888 files), with the order contract cases running against the daemon and the fake garden. The ticket stays open for slices 2 to 5.
- 2026-12-05, slice 2 (move by agreement) built on `brian/gdn-18-slice2-dec5`. Subtracted first: the hand-written `garden.move`, its pick by name and the move threaded through `Host`, `Tend`, the runtime and every stub host; `tendies.adopt` became `tendies.move`, which carries the tool, as slice 1 did for order. Leans taken:
  - One module, `agreedMoves` in `packages/tend/src/moves.ts`, owns a move request: ask, answer, one `settled` for every ending (landed, refused, lapsed, ended, stale), the one-day lapse on the injected clock, and the notices. The daemon, its bench and the fake garden all run it; the roster only says whether a move may be made (`movable`) and lands it (`adopt`, which now puts the Tendy last among its new siblings in the same write).
  - Requests and their history are kept in one `moves` part beside the roster, not on the Live and Ended records, so the records' constructors stay as they are and the history outlives the Tendy.
  - `garden.answerMove {tendy, head, answer, words}` finds the request by the Tendy asked to move, since one waits at a time; `head` names the side answered, so the person answers either side and a Tendy gives its own id. It is derived from `tendies.answerMove`, so every role holds it through the base garden toolkit.
  - "Once B's garden changes" is read as: the Tendies one level down in B's garden differ from when B refused.
  - The cap of 3 waiting moves counts every mover, the person included. A refusal must say why; an agreement's words may be blank.
  - A Tendy's ask is mailed from that Tendy; the person's is mailed from Tend, since the person sends no mail. A Tendy mover hears the outcome by mail; each head and the moved Tendy get it as an fyi.
  - Until slice 5 gives the person a why field, "Grows in" sends the fixed reason "the person chose another garden with Grows in", and the person answers only through `tendies.answerMove`, which the page does not offer yet.
  - The Safety guard at compose.ts stays until slice 3, and now applies at the ask and again at landing.
  - A head on another machine that ends is not seen here; its request lapses after a day.
- 2026-12-05, slice 2 review fixes. `adopt` now runs `movable` inside the roster's turn, as `orderNow` does, so a move is checked against every roster write queued ahead of it; two moves given at once that would make a circle land one. Lean taken on withdrawing an ask: mail has no way to take back a keyed letter, and one already delivered sits in the conversation, so nothing is withdrawn. Instead the fyi a head still asked gets when the move settles (refused by the other side, lapsed or ended) says its ask is void and that an answer now is refused, and `garden.answerMove` refuses a late answer as before. Withdrawing a parked letter before its Tendy wakes is left out until a head is seen answering a settled move.
- 2026-12-05, slice 2 second review fixes. The refusal test for a still-starting Tendy now waits for that Tendy to name its conversation before it reads the revision: that launch write is the started Tendy's own, not a move's, and since `adopt` waits its turn on the roster it no longer lands before the read. Proved: check-types, check-deps, check-runtime and `bun run test` green (13759 pass, 0 fail across 888 files). A move that waits answers `queued("Lead and Moss to agree")`, so the strip reads "It waits for Lead and Moss to agree."; a queued answer still shows in the error tone, as `outcome.test.ts` rules for every queued answer. Hold for the lander, kept on purpose: once slice 2 is on main, the person's "Grows in" no longer moves anything by itself. It mails both heads, the strip says who it waits for, and it lands when they agree, which Brian's 4 Dec ruling asks ("no need for my approval"; he never has to answer). Until slice 5, the page shows no "waiting on" line on the row and no Agree/Refuse for the person, and a request nobody answers lapses after a day with nothing shown. Slice 5 adds both; building them here would be slice 5 in pieces.
- 2026-12-05, slice 2 (move by agreement) landed on main: fix ec52908931 (`garden.move` derived from `tendies.move`; a move is asked of both Gardeners with a reason, checked inside the roster's turn, and lands once both agree). Proved on the rebased head: check-types, check-deps and `bun run test` green (13782 pass, 0 fail across 889 files). The ticket stays open for slices 3 to 5.
- 2026-12-05, slice 3 (what a head reads) built on `brian/gdn-18-slice3-dec5`, under the 4 Dec ruling: no press for a critical move, the person is told afterwards. Subtracted first: the move and answer tools were made three times (daemon, bench, fake garden) and are now made once, by `moveToolkits` in `packages/tend/src/moves.ts`; the daemon's Safety guard on a Tendy's move (`yoloRefusal` in compose.ts) and its test are gone, since the Gardeners' agreement now decides. Leans taken:
  - What a move changes is one port, `changes(from, to)`, a list of settings by label with what each was and becomes. A Tendy stands in its parent's garden, so the list depends only on the garden it leaves and the one it joins. The daemon and its bench read it from the settings store (`movedSettings`: every setting whose source garden differs, by name, never by value); the daemon adds Safety's own before and after, read through `gating.safety`, so an unset reviewer counts as letting every call through. The fake garden names carried roles alone, the one per-garden setting it keeps.
  - An ask now opens with the move, then what changes (or that nothing does), then the control it hands over, and only then the asker's quoted reason.
  - At landing the move is checked again in order: the tree as it is now (`movable`), then the changes against those stored at the ask, then the gardens above both heads. Any difference settles it as stale and nothing moves. A rename of a garden named in a change also reads as a change; left as is until it is seen.
  - "The person is told" is an fyi to Home's Tendy, the person's own Tendy, when a move that changed a critical setting lands, carrying the changes. Nothing is asked of the person.
  - A press a Tendy drew asks or answers a move as that Tendy; a press no Tendy drew (a toolkit's or unknown) is refused, as settings.change does.
  - Gap left open: each role's models and accounts (`roles.<role>.models`, `roles.<role>.accounts`) are not in the list, since they are not listed garden settings; Fallbacks, Programs, carried roles and every other garden setting are. Naming them is a small follow-up in `moveChanges` if a move is seen to change them.
  - A request kept before this slice lacks the new fields and reads as no requests at all (`decodedOr`): slice 2 landed a day ago, so at most a waiting move and its day of history are dropped, once.
- 2026-12-05, slice 3 review fixes. A press acting as the Tendy that drew it is now one owner, `asItsTendy(tend, words, act)` in `packages/tend/src/tend.ts`: a Tendy acts as itself, a toolkit's or supervisor's own code is refused, the person's own call is the person's, and a press acts as its drawing Tendy or is refused. Comments, moves and `settings.read`/`settings.change` each pass only their two refusal words; `asCommenter`, `movedAs` and the settings `changerOf` are gone. A toolkit's own code now asks and answers no move (`MOVES_BY_A_TENDY`). The last lean above is withdrawn: release 0.1.57 carries slice 2, so its book may be on an installed daemon. `moveBook` now reads that book with `filledSince`: every kept move keeps its reason, with `changes: []`; a waiting move keeps waiting, naming no change and no gardens above, so at agreement it lands only when that still holds, and otherwise settles stale and its heads are told, as any stale move is. Lean: its stale reason then reads "the gardens above … changed since the move was asked", which is true of what that ask recorded.
- 2026-12-05, slice 3 review fix. What a move changes is composed by one owner, `moveChanges(settings, roster, safety)` in `apps/daemon/src/settings/tend.ts`, which compose binds to Home's gating and the bench to the Safety its own gate reads; `movedSettings`, `withSafetyMoved` and the two garden-name lookups are gone. The compose Safety case now also checks that Home's Tendy hears the landed move naming Safety's change. Lean: a garden no longer on the roster reads "a garden no longer listed" in a change line, where compose before fell back to the Tendy's archived name; the gardens a change names are the ones the setting was chosen at, which are live while the move is weighed.
- 2026-12-05, slice 3 (what a head reads) landed on main: fix c9c23a1abc (a move names what it changes before the asker's reason, goes stale when that changes, and tells Home's Tendy when a critical setting moved), with its review fixes 507d04832d and b57dd5fb78 and the tool unification e2bedcd2e0. Proved on the rebased head: check-types, check-deps, check-runtime and `bun run test` green (13834 pass, 0 fail across 892 files). The ticket stays open for slices 4 and 5.
- 2026-12-05, slice 4 (full reach) built on `brian/gdn-18-slice4-dec5`. Subtracted first, and the subtraction is the slice: the "grows outside your garden" refusal and the separate wording for a Tendy in `moveRefusal`, the daemon's `outOfReach` check on a move and the fake garden's `oneLevelDown` check on a move. `outOfReach` and `oneLevelDown` stay for ending, renaming and changing a role, which this ticket does not touch. With reach gone a move's hand decides nothing in the roster, so `movable` and `adopt` (and their ports in `agreedMoves`) no longer take one. The contract case at contract.ts:2375 is rewritten against the daemon and the fake garden: Sorrel, two levels down in Fern's garden, moves Moss into Mend the fence once both heads agree; the inside-its-own-garden and into-itself refusals stay, with the one wording. Leans taken:
  - "Refuse far moves" stays as it was: a move into a garden on another machine is refused. Refusing also when the Tendy, or the garden it leaves, stands on another machine was built and reverted: a Tendy started from Home on devbox is kept by both daemons, and moving it from either is proved working (compose.test.ts, "a Builder devbox moves under another Tendy" and "a new parent made through Home"), so that refusal broke a move the product already makes.
  - `garden.move`'s words now say `tendy` is any Tendy on this machine and `parent` Home's Tendy or any Tendy outside the moved one's own garden.
- 2026-12-05, slice 4 (full reach) landed on main: fix 94d690c41a (any Tendy asks to move any garden, wherever it grows; the one-level-down reach on moves is gone from the daemon and the fake garden, and a move into a garden on another machine is still refused), with the reverted far-Tendy refusal 043a6c29ad/725783f71c kept out. Proved on the rebased head: check-types, check-deps, check-runtime and `bun run test` green (13836 pass, 0 fail across 892 files), with the rewritten reach contract case running against the daemon and the fake garden. The ticket stays open for slice 5.
- 2026-12-05, slice 5 (the page and the drag) built on `brian/gdn-18-slice5-dec5`. Subtracted first: the pane drag's pointer handling (slop, capture, Escape, a drop that is no click) moved into one kit hook, `usePointerDrag` in `apps/app/src/kit/pointer-drag.ts`, which the pane drag and the garden drag both run on; the fixed reason `GROWS_IN_WHY` is gone, since the person now gives one. Leans taken:
  - The page sees a waiting move through a new `moves` list in the data stream (the waiting requests of this machine's move book); a write to the book touches the stream, so a held page sees an ask and its end without asking. A line from the last release has no `moves` and is refused, as the `homesAway` list was when it came: the page and the phone ship with their daemon.
  - What a row says of moves is worked out in the view (`movesOf` in `packages/view/src/fill.ts`): `up` and `down` (where Move up and Move down place it, through one `placedBefore` the drag uses too; a row on another machine offers neither), `moving` ("moving into Fern, waiting on Moss and Fern") and `asked` (a move waiting on this row as Gardener).
  - The why is asked in one dialog, `WordsDialog` in the kit, from the drag, from "Grows in" in the sidebar and from "Grows in" in a garden's Tendies list, rather than a field on the row: one component wherever the move is asked. Refuse asks its words in the same dialog. Its blank or too long reason is refused by the daemon, the one owner of that rule, and the refusal shows in the strip.
  - A Gardener's row, Home's included, shows each move asked of it as a line with a glyph Agree and Refuse; agreeing sends no words. The moved row reads where it goes and who it waits on. Nothing marks either as waiting on the person, since the person never has to answer.
  - Drag: a row's top or bottom quarter beside a sibling places it there (a line shows where), its middle grows it in that garden when that garden is one of the row's "Grows in" choices (the row is outlined). A drop where nothing changes does nothing. Mouse only, as the pane drag; the keyboard and touch path is the ⋯ menu.
  - Glossary: a `move` word in `toolkits/garden/words.ts`; FD-R539's superseded note is in GDN-01.
  - Proof: the ticket's WebKit bed holds no gardens page and no daemon, so the proof is split: the sidebar tests drag rows (onto a garden, Home, a nested garden, above and below siblings, and the drops that do nothing) and answer moves, the app tests check each act's call, and a daemon test sees a held data stream carry the move and drop it once both agree. That an order and a landed move stand after the daemon reopens was proved by slices 1 and 2. Evidence on the kit page at 1440: `.cache/evidence/gdn-18-slice5/`.
- 2026-12-05, slice 5 review fixes. A Gardener's row now shows, under "Move Willow from Moss into Fern?", who asked and why ("the person wrote: …") and each setting the move changes in the words an agent Gardener's mail uses ("Safety (critical): reviewing, then yolo"; one `movedSettingLine` in the protocol now writes that line for both). The glyph presses say the whole action ("Agree to move Willow from Moss into Fern", "Refuse moving Willow from Moss into Fern…"). The words dialog is no second shell: `Confirm` is a form whose verb press submits and stays off while `onConfirm` is null, and `WordsDialog` is `Confirm` with a field, its press off while the words are blank, so a blank reason no longer closes the dialog. Which rows a row is placed among is the view's alone (`moves.beside`, empty for a far row or a helper), and the leaf's own walk is gone. The order line below an open garden sits after the last row inside it and starts at that garden's depth. The design reviewer pass ran on the kit page (`.cache/evidence/gdn-18-slice5-look/`); its four findings are the ones above.
  - Hold for Brian: the ticket's proof ("in the WebKit bed, a row drags to a new place and into a nested garden; a reload keeps both") is still split into sidebar, app and daemon tests, since the bed holds no gardens page and no daemon. Keeping the split, or building a drag-then-reload check (bed or Playwright on the dev app with the fake daemon) before landing, is his call.
- 2026-12-05, slice 5 second review fixes. A press inside the name being typed no longer starts a garden drag: the name field stops a pointer press as it already stopped a click, a double click and a key. A move asked of a Gardener now stands under its row, not inside it, so hovering or pressing it never acts on the row, and it is asked from that row's side in one line ("Let Willow go to Fern?" on Moss, "Take Willow in from Moss?" on Fern), with the reason under it ("The person: the billing work lives in Fern now"); the view words both (`question` and `why` on `MoveAsked`). The agent Gardener's mail keeps its own wording. A garden a row would grow in reads as an accent wash with a hairline, no longer the focus ring; the row being dragged shows only its fade, with no hover wash or ring. A cover closing gives focus back the way the opener had it, so a row focused by a pointer gets no ring back after Escape or Ask to move (`useReturnsFocus` in the kit, for every cover). Checked in Chromium and WebKit on the kit page: `.cache/evidence/gdn-18-slice5-fix/`.
  - The hold above stands: whether the split proof is enough, or a drag-then-reload check is built before landing, is Brian's call.
- 2026-12-07, slice 5 end-to-end check, as Brian ruled: `bun tests/by-hand/garden-drag.ts <port>` starts a daemon on the stand-in under a scratch folder with Home, Ledger (holding Billing) and Archive (holding Intake), serves the dev page against it on the port, and drives it with `playwright-cli`. It drags Archive above Ledger, then Intake onto Billing, two levels down, and types the why; both Gardeners' rows show the ask and the why; Archive and Billing agree as themselves with `garden.answerMove`; the sidebar shows Archive first and Intake under Billing, and again after the page reloads. Safety is yolo there, since the stand-in reviewer refuses every call. It runs in Chromium: `playwright-cli` has no WebKit installed on this Mac. About 17 s, nearly all of it Vite and the browser starting; three runs passed, and with the drop's order call cut it fails at "Archive placed first in Home".
