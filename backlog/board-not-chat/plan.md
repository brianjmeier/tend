# A board, not a chat: the build plan

Written 24 November 2026. The why and the outcomes are in
[`spec.md`](spec.md); the review's claims against the code are in
[`claims.md`](claims.md); what was decided, by debate on 25 November, is in
[`rulings.md`](rulings.md). Nothing here is built.

A block is one piece that can be built, checked and merged alone. Each says
what it **changes**, what it **proves** (true after it and not before),
what it **keeps** (true before and still true after), its **check** (the
test file that shows both, written first and seen to fail) and what it
**needs**. Each names, in one line, the larger thing it would be wrong to
build. Every block also runs `bun run check-types` and `bun run check-deps`,
and one that changes what the window shows carries a demo.

## What already delivers each outcome

The outcomes are the eleven in the spec. "Built" is on `main` today.
Blocks of the [own-toolkits plan](../own-toolkits/plan.md) are pointed at
by name, never rewritten.

| # | Outcome | Built | Another plan | This plan | Left |
| --- | --- | --- | --- | --- | --- |
| 1 | One place per question | An ask stands once on every board above its asker; the answer goes to the asker as Tend's letter; asks cross the link | | STATUS-3 (the words that send lanes to ask) | Nothing makes an agent ask instead of writing prose |
| 2 | A question that changes stays one | A pick of a label no longer offered is refused | | ASK-2 | |
| 3 | What waiting costs, current | The card shows its asker; the wait kind is kept | | ASK-2 | |
| 4 | Where the work stands, overwritten | A Tendy's line shows on every board above it, but it is its last message's tail | DRAW-1 (`board.draw`, built) for a region | STATUS-1, STATUS-3 | Whether a status is true |
| 5 | Nothing older than it looks | A row's age is how long ago its Tendy started (`apps/daemon/src/tendies/index.ts:1533`), not how old its line is | BOARD-1, BOARD-2 (in flight): whether the code that keeps a board current still runs | STATUS-1, STATUS-2 | |
| 6 | What a Tendy decided alone stays | An ask can wait on an assumption the Tendy acts on | | ASK-1, STATUS-3 | |
| 7 | A line of your own counts as yours | A typed line crosses the link; Safety takes it | | ASK-4 (words on a question), SAY-1 (a line to a Tendy) | A press still reaches only its own machine |
| 8 | The argument has room; the record keeps it | `board.page`, comments by element, threads | PAGE-1 (planned) is not needed | ASK-2 (versions in the letter), ASK-3 (the card opens the page) | |
| 9 | Something brings you back | One notification when a new ask arrives and the window is not in front | | ASK-5 | The phone has no push (decision F8) |
| 10 | The transcript is a record | Home's board and the Gardener's have no conversation; the board's Tendy opens its chat in a tray (`apps/app/src/board/board.tsx:142-146`); a garden picks a role's board | COMP-2 (built) | | Rulings 4 and 11 |
| 11 | What you do outside Tend has a row | An ask with one option, "Done" | | STATUS-3 (the words) | Nothing checks it was done |

### What the other plan should say

For Brian to carry over; that plan's file is left alone.

- **VAL-1** needs nothing for this work. The "seen" tick the review gave it
  is an ask waiting on an assumption (ASK-1). Its "Proves" stands as written.
- **DRAW-2** should add to its "Proves": the tool returns `tend.draw`'s
  answer to the agent that called it, so the agent hears that the person
  sees the drawing and should not describe it (STATUS-2 puts those words in
  the answer). Otherwise a kept tool that draws is the one drawing that
  invites a restatement.
- **HAND-4** (built) raises trouble as an ask in the Tendy's name
  (`apps/daemon/src/asks/index.ts:347-356`). ASK-2 adds a key and a
  holds-up line to every ask, so the trouble a toolkit raises must give
  both. HAND-4's "Built on" notes should say so once ASK-2 lands.
- **DOC-1** should add the words this plan brings, once built: an ask's
  key, changing an ask, what it holds up, a Tendy's standing.
- **PAGE-1**, **COMP-4**, **PR-6**, **BOARD-1** and **BOARD-2**: nothing.

## Where each piece lives, and why

The test for core: could any person build their own way of working inside
Tend with this, without Tend knowing that way?

| Piece | Lives in | Why there |
| --- | --- | --- |
| A question's key, its change in place, what it holds up, its versions (ASK-2) | Core: `apps/daemon/src/asks`, `packages/protocol/src/ask.ts`; the shipped `messages` toolkit | Asks are core already. Changing a question you asked, and saying what waiting on it costs, is true of any question in any way of working; nothing in it names a decision, a lane or a pull request. A second record beside the ask would be two concepts for one thing. |
| Words on a question as a typed line (ASK-4) | Core: `apps/daemon/src/asks`, `apps/daemon/src/turns` | How the person's words reach a Tendy, and what Safety takes, are core. |
| A question past its time (ASK-5), assumptions apart (ASK-1), the argument (ASK-3) | Core: `packages/view`, `apps/app` | The Needs you component and the ask card are Tend's own. |
| A Tendy's standing (STATUS-1) | The shipped `tendy` toolkit, and the Tendy record in `apps/daemon/src/tendies` | A Tendy saying where it stands is general; the line it replaces is already core. |
| A drawing's age and its answer (STATUS-2) | Core: `apps/daemon/src/draws`, the shipped `board` toolkit, `packages/view` | Ruled in on 12 November (`backlog/gardens/README.md:837-845`). |
| What the shipped roles are told (STATUS-3) | Role files: `roles/builder`, `roles/fixer`, `roles/gardener` | Role-specific behaviour belongs in a role. |
| "Say…" on a Tendy's row (SAY-1) | Core: `apps/app`, `packages/view` | Only a field Tend draws can carry a typed line; an agent's drawing cannot. |
| The trial's board (TRY-0, TRY-1) | Settings only, or a component in the person's folder | Which boards go without a conversation is the person's choice (COMP-2). |

### The review's `decisions` toolkit, and why it is not here

The review proposed a toolkit in the person's folder, `decisions`, whose
`keep` redraws one region with `tend.draw` and whose options are presses on
`decisions.pick`. Checked against the code:

- **The rows would land on the wrong board.** Inside a tool a Builder
  calls, `tend.draw` draws on that Builder's own board
  (`apps/daemon/src/runtime/index.ts:449-454`), and a region shows only
  its own Tendy's drawing (`packages/view/src/fill.ts:246-249`). Two
  Builders fill two boards; the head's shows neither. Asks already stand on
  every board above their asker (`packages/view/src/fill.ts:143`, `:222`).
- **It would be a second Needs you.** Its rows are not counted beside
  Needs you, do not mark the board's Tendy, and are not on the phone, which
  answers asks (decision F6) and draws no presses (decision F51).
- **A press reaches only the board's own machine** (decision R8). An ask is
  listed and answered across the link
  (`apps/daemon/src/machines/listings.ts:107`).
- **It would be two concepts for one.** Everything it adds to a question,
  an ask can carry.

What the toolkit gets right, an ask has to gain: a key, a change in place,
a line for what it holds up. That is ASK-2. Whether a decision is an ask in
core or a toolkit of the person's own is ruling 1.

## The order, as lanes

```text
TRY-0  (no code; any time)

Lane A, asks:     ASK-1 ── ASK-2 ─┬─ ASK-3
                                  ├─ ASK-4   (ruling 2)
                                  └─ ASK-5   (ruling 6)
Lane B, status:   STATUS-2
                  STATUS-1 (ruling 8) ── STATUS-3 (also ASK-2; ruling 7)
Lane C, saying:   SAY-1 (ruling 3; after STATUS-1)

TRY-1 after ASK-2, STATUS-1, STATUS-2 and STATUS-3; better after all.
```

**Where lanes meet.** Lane A owns the ask: `apps/daemon/src/asks`,
`packages/protocol/src/ask.ts`, `toolkits/messages`, the card and Needs you
in `apps/app/src/regions`, `apps/app/src/asks/notices.tsx`. Its blocks run
one after another, never side by side. Lane B owns a Tendy's line and the
drawn region: `toolkits/tendy`, `toolkits/board`, `apps/daemon/src/tendies`,
`apps/daemon/src/turns`, `apps/daemon/src/draws`. STATUS-1 and STATUS-2 can
be built side by side. Lanes A and B both change `packages/view/src/fill.ts`
and `apps/app/src/regions/regions.tsx`, in different functions: they land
one after the other and the later one rebases. SAY-1 changes the rows
STATUS-1 changes, so it follows it.

**Where they meet the lanes in flight.** BOARD-1 and BOARD-2 change
`apps/daemon/src/boards`, `packages/view/src/fill.ts` and
`apps/app/src/regions/regions.tsx`: lane B lands after BOARD-2. PR-6
changes `roles/fixer`: STATUS-3 lands after it. VAL-1 is a new toolkit and
meets nothing here. ASK-2 and STATUS-1 change the wire, so each moves the
wire's mark and the phone app is built again with it, as COMP-3 did.

## The smallest first slice: TRY-0

Run the finish-line test on what is built, before building anything. It
can be run today, badly, and it gives the "before" that every later run is
measured against.

The review's slice was a new toolkit, a new board and the case replayed.
Corrected against the code, the toolkit is not needed to run the test at
all:

- **The head's board already has no conversation.** The Gardener starts on
  `board.home` (`roles/gardener/index.ts:21`): the list of its Tendies and
  Needs you (`packages/protocol/src/garden-starter-boards.ts:24-27`).
- **Two Builders started inside it raise their own asks**, which stand on
  the head's board (`roles/builder/index.ts:63`, `packages/view/src/fill.ts:143`),
  and are answered straight to them.
- **Each Builder's line in the head's list** is the tail of its last
  message (`packages/view/src/fill.ts:167`). Bad, and measurable.
- **The only new thing is words**: the Gardener's brief to each Builder.

What it deliberately leaves out, and so measures: a changed question is
withdrawn and asked again; what it holds up is prose in its context; where
a Builder stands is its last words; a line outside the options needs the
Builder's own tab. Each of those is a failure line of the spec, and TRY-0
says which happen most. That decides whether lane A or lane B goes first.

---

## The trial

### TRY-0. The test, run on what is built

- **Changes:** nothing in code. A garden whose head is a Gardener, on its
  own board, with no conversation. Two Builders started inside it on a real
  job of the recording's shape: two pull requests, one depending on the
  other. The Gardener's brief to each says: raise each question with
  `messages.ask`; when it changes, withdraw it and ask again, starting the
  context with what changed and why and a line "Holds up:"; never restate
  an open question in a message. The person looks for a minute, leaves for
  45, comes back and works from the head's board. They write down each line
  of the spec's finish line that held or failed, and when they opened a
  transcript and why.
- **Proves:** which of the spec's failure lines happen on what is built.
  That is the "before".
- **Keeps:** everything; nothing changes.
- **Check:** the written result, appended to the ticket.
- **Needs:** a real job and Brian's 45 minutes; ruling 4 for whether the
  Builders' boards keep their conversation (lean: they keep it, and only
  the head's goes, which needs no setting).
- **Wrong to build:** anything first. The run costs no code and says which
  block matters most.

### TRY-1. The finish line

- **Changes:** nothing in code. The same test, on a new job of the same
  shape, after ASK-2, STATUS-1, STATUS-2 and STATUS-3 at least. The
  Gardener's brief no longer carries the words STATUS-3 put in the roles.
- **Proves:** the spec's finish line: holds, or fails, line by line.
- **Check:** the written result, beside TRY-0's.
- **Needs:** those blocks; Brian's 45 minutes.
- **Wrong to build:** a scripted replay of the recording as a test. It
  would pass on what an agent writes in a test, not on what one does in 45
  minutes of real work.

## Asks

### ASK-1. What a Tendy went ahead on stands apart

- **Changes:** Needs you draws the asks that wait on an assumption after
  the ones that block, under the assumption the Tendy works on ("Went ahead
  on: …"), so a choice made without the person reads as one. Its heading
  counts the two apart. No new field: the wait is already on the ask
  (`packages/protocol/src/ask.ts:24`).
- **Proves:** on a board with one ask that blocks and one that waits on an
  assumption, the first leads, the second stands under its assumption, and
  the heading counts both apart. Answering either settles it as now.
- **Keeps:** an ask that blocks is drawn and answered as now; the amber
  mark still counts every ask.
- **Check:** `packages/view/src/fill.test.ts`; a test beside
  `apps/app/src/regions/regions.tsx`. Demo.
- **Needs:** nothing.
- **Wrong to build:** a "Decided without you" store or region beside the
  asks, or a "seen" tick.

### ASK-2. A question changes in place and says what it holds up

- **Changes:**
  - Every ask a Tendy raises has a **key** (a short name, unique among its
    own open asks) and a **holds-up line** (what waiting on it holds up
    now). Both are required.
  - A new tool, `messages.revise`, takes a key the caller holds open, the
    new context, questions, wait and holds-up line, and a **change line**
    saying what changed and why. The ask keeps its id and changes in place.
    `messages.ask` with a key already open is refused, naming
    `messages.revise`; a revise of a key not open is refused, naming
    `messages.ask`. Two tools, because a field required only sometimes is
    read wrong by a model (decision C11).
  - The ask keeps its earlier versions, bounded as kept asks are.
  - The card shows the holds-up line, how long the question has waited
    since first asked, and the last change line with when it was made.
  - An answer names the version the card showed. An answer to an earlier
    version is refused in words that say what changed, and the card shows
    the new one. The composer's answer to an ask is checked the same way.
  - The letter to the asker carries the answer and each change line, so
    its transcript keeps the history.
  - A question from a program, and an ask kept before this block, have no
    key and read as now; a kept one shows "holds up: not said".
  - Trouble a toolkit raises (HAND-4) gives a key and a holds-up line too.
- **Proves:** an ask revised by its key keeps its id and stands once on
  every board above its asker, also from another machine; its card says
  what changed and why; a pick of a withdrawn option is refused; a pick
  sent for the first version after a second is refused even when its label
  still exists; another Tendy cannot revise it; the letter lists the
  changes.
- **Keeps:** withdraw, close, dismiss and a program's questions as now; a
  new ask notifies as now.
- **Check:** `apps/daemon/src/asks/index.test.ts`,
  `toolkits/messages/index.test.ts`, the ask codec's test in
  `packages/protocol`; a test beside `apps/app/src/regions/ask-card.tsx`;
  one case through the link in `apps/daemon/src/machines`. Demo.
- **Needs:** ASK-1 (same files). Ruling 1 (an ask, not a toolkit of the
  person's own). Ruling 5 sets who may revise (lean: the asker alone).
  Ruling 9 sets whether a change notifies again (lean: when its options
  change).
- **Wrong to build:** a decision record beside the ask, a screen of
  versions, or a way for one Tendy to change another's question.

### ASK-3. A question opens its argument

- **Changes:** an ask, raised or revised, says where its argument is:
  nowhere, or a region of the asker's own board that holds a page put up
  with `board.page`. Required, as a choice of the two. The card offers "The
  argument", which opens the asker's tab on that region, as Open does
  today. An ask naming a region that holds no page is refused.
- **Proves:** a card whose argument is a page opens it on the asker's board,
  where the person comments by element as now; also for an asker on another
  machine, whose pages are listed (`apps/daemon/src/machines/listings.ts:107`).
- **Keeps:** pages and their threads as now.
- **Check:** `apps/daemon/src/asks/index.test.ts`; a test beside
  `apps/app/src/regions/ask-card.tsx`. Demo.
- **Needs:** ASK-2.
- **Wrong to build:** room for long text on the card, or a page system of
  the ask's own.

### ASK-4. Words on a question are your typed line

- **Changes:** `messages.ask` and `messages.revise` say for each question
  whether it takes words (none or shown; masked stays for secrets). Words
  the person writes on a Tendy's question, on the card or in the composer,
  reach the asker as a line the person typed, answering that question, in
  place of Tend's letter. A pick still arrives as Tend's letter.
- **Proves:** words written on the card reach the asker as a typed line,
  and an allow that cites them stands as one citing a composer line does; a
  pick cannot be cited; words on a question that takes none are refused;
  words for a Tendy on another machine arrive typed.
- **Keeps:** a program's question gets its words as now; a secret stays
  withheld.
- **Check:** `apps/daemon/src/asks/index.test.ts`, the review's tests in
  `toolkits/safety-rules`; one case through the link.
- **Needs:** ASK-2. Ruling 2.
- **Wrong to build:** a text field on a drawn press counted as typed, or a
  press widened beyond the one call it ran.

### ASK-5. A question past its time tells you again

- **Changes:** an ask a Tendy raised carries the time its asker gave: a
  required input on every ask and every revision, with a floor (ruling 6,
  decided (b) on 25 November). One still open past that time is
  overdue, worked out from the clock the daemon is given. The card says how
  far past. The app posts one notification for it, whether or not the first
  one was seen. The asker is not woken.
- **Proves:** with a controlled clock, an ask open past its time shows
  overdue and one notification goes, once; one answered in time posts
  nothing.
- **Keeps:** a program's question is dismissed at its deadline as now.
- **Check:** `apps/daemon/src/asks/index.test.ts`;
  `apps/app/src/asks/notices.test.tsx`.
- **Needs:** ASK-2. Ruling 6, decided: the asker's time, and the asker is not woken.
- **Wrong to build:** a reminder schedule, an escalation up the tree, or
  waking the asker's parent.
- **Not solved by it:** the phone; it has no push (decision F8).

## Status

### STATUS-1. A Tendy says where it stands, in one line it overwrites

- **Changes:** the shipped `tendy` toolkit gets `tendy.standing`: one line,
  bounded in length, that replaces the last. It is kept with the Tendy,
  with when it was set, and survives a restart; today's line lives in
  memory (`apps/daemon/src/turns/index.ts:1011`). Every list that shows a
  Tendy's line shows it, with its age, on every machine. The tool answers
  that the line shows beside the Tendy's name on every board above it, and
  not to repeat it in its reply. A Tendy that never sets one shows its last
  words, as now; an open ask still leads its line, as now.
- **Proves:** a line set by a Builder shows on its head's board with its
  age, and a second replaces it; it is there after the daemon restarts; a
  far Tendy's line shows on the person's board.
- **Keeps:** a Tendy that never calls the tool is listed as now.
- **Check:** `toolkits/tendy/index.test.ts`,
  `apps/daemon/src/tendies/index.test.ts`, `packages/view/src/fill.test.ts`,
  `apps/daemon/src/machines/listings.test.ts`.
- **Needs:** ruling 8 (lean: a line). After BOARD-2.
- **Wrong to build:** a log of past lines, or drawn regions copied up onto
  the parent's board.

### STATUS-2. A drawing says it is shown, and how old it is

- **Changes:** a drawing and a page keep when they were made. A drawn
  region says under it who drew it and how long ago, and says so when that
  Tendy has ended. `board.draw` and `board.page` answer that the person sees
  the region now and that the agent should not describe it: the result
  ruled in on 12 November.
- **Proves:** a drawn region shows its maker and its age, and that its
  maker ended; the agent's answer carries the words; a drawing kept before
  this block reads and says its time was not kept.
- **Keeps:** what a drawing shows, and its presses, as now.
- **Check:** `apps/daemon/src/draws/index.test.ts`,
  `toolkits/board/index.test.ts`, `packages/view/src/fill.test.ts`; a test
  beside `apps/app/src/regions/regions.tsx`. Demo.
- **Needs:** nothing ruled. After BOARD-2.
- **Wrong to build:** a check that a drawing is true, or a timer that greys
  a region after so many minutes.

### STATUS-3. The roles that report use them

- **Changes:** the Builder, the Fixer and the Gardener pick
  `tendy.standing`. The Builder's and the Fixer's words say: raise each
  question once with `messages.ask` and change it with `messages.revise`;
  set where you stand after each step; a choice you made without the person
  is an ask that waits on that assumption, with keeping it and reversing it
  as its options; a step the person must do outside Tend is an ask with one
  option; never restate an open question or your standing in a message. The
  Gardener's say it does not pass on what a Tendy's line or ask already
  shows.
- **Proves:** each role is listed the tool; its words hold each sentence.
  What agents then do is proved by TRY-1, not here.
- **Keeps:** every other tool and word of those roles.
- **Check:** the roles' tests in `roles/builder`, `roles/fixer`,
  `roles/gardener`.
- **Needs:** STATUS-1, ASK-2. Ruling 7 (lean: words, no refusal). After
  PR-6.
- **Wrong to build:** a supervisor that refuses prose, or code that counts
  restatements. Code cannot tell a restatement from a new sentence.

## Saying

### SAY-1. A line typed on the board is your typed line

- **Changes:** each Tendy's line in the lists of Tendies, and the board's
  Tendy, offer "Say…": a one-line field Tend draws, which sends what the
  composer sends, through the same call. No transcript opens. The row then
  shows the line as sent and, after, the Tendy's next standing.
- **Proves:** a line sent from a row reaches the Tendy as typed, and an
  allow that cites it stands; to a Tendy on another machine it arrives
  typed; no view an agent draws can make this field.
- **Keeps:** the composer, and the board's Tendy's chat, as now.
- **Check:** a test beside `apps/app/src/regions/regions.tsx`,
  `packages/view/src/fill.test.ts`; one case through the socket in
  `apps/daemon/src/compose.test.ts`. Demo.
- **Needs:** STATUS-1 (same rows). Ruling 3.
- **Wrong to build:** a chat pane on each row, or a press whose text field
  counts as typed.

---

## The recording, block by block

| In the recording | What removes it |
| --- | --- |
| A lead relays two lanes | Built: each Builder asks for itself and is answered directly. STATUS-3 says so in the roles. |
| A question restated in every report | Built: the ask stands. STATUS-3's words; TRY-1 measures whether they hold. |
| The first "still waiting on you" list | STATUS-1: the standing replaces the report's tail. |
| An option measured and withdrawn for a new one | ASK-2: one card, changed, saying why; a pick of the old option refused. |
| Two turns a minute apart ending the same | STATUS-1 and STATUS-3. |
| Stakes grew while it waited | ASK-2's holds-up line, revised. |
| A case made with numbers | ASK-3: the card opens the page. |
| "I decided…" | ASK-1, with STATUS-3's words. |
| An option that ends outside the tool | Built: an ask with one option; STATUS-3's words. Nothing checks it was done. |
| An answer nobody offered | ASK-4. |
| A line nobody asked for ("stop", "reverse that") | SAY-1. |
| 46 minutes, no reply | ASK-5 on the Mac. Nothing on the phone. |
| The person scrolling back to find the current version | All of the above; TRY-1 measures it. |
| The person selecting the restated block | Not a block: it is the evidence. |

## The other side of the debate

| Point not answered | Where it goes |
| --- | --- |
| "A board that is stale is trusted and wrong." | STATUS-1 and STATUS-2 make age and an ended writer visible. Whether a line is true is **not solved**: no code can check it. TRY-1's third failure line measures it. |
| An argument with numbers needs room. | ASK-3, on the page that is built. |
| A line nobody asked for has no row. | SAY-1. |
| A press reaches only a Tendy on the board's own machine. | **Not solved for presses**, and not needed here: every signal this plan adds is an ask's answer or a typed line, and both cross the link. Ruling 10. |

## Held to the contract

- **Tend core learns no workflow.** Asks gain a key, a change and a line
  for what they hold up; a Tendy gains a line it sets; a drawing gains an
  age. None names a decision, a lane, a lead or a review.
- **No agent picks who receives its output.** An answer goes to the asker
  by code; a standing shows on every board above by code; nobody is
  addressed. A revise touches only the caller's own asks.
- **No tool takes control of what an agent owns.** Only the asker changes
  its ask; the person answers it.
- **IO is injected.** Overdue and every age come from the daemon's clock.

## Known gaps that are not blocks

- Nothing makes an agent ask instead of writing prose, or keep its standing
  true. Words and TRY-1 only.
- Nothing records that a step outside Tend was really done; the person's
  "Done" is the record.
- A question two Tendies wait on has one asker; the other learns the answer
  only if the asker tells it (ruling 5).
- The phone is told nothing while it is away from the desk (decision F8).
