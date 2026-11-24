# The review's claims, checked against `main`

Every claim [`fifteen-asks.html`](fifteen-asks.html) makes about Tend, read
in the code at `b744da860b` on 24 November 2026. "Its mark" is the review's
own: built, built with a limit, missing, planned. Where a line it cited has
moved, the line here is today's.

## The four it left open

The review read these in the plan only, or not at all. Each is settled here
by the code.

| The question | Answer | Where |
| --- | --- | --- |
| Is a press refused when its region no longer holds it? | **Yes.** The daemon runs a press only if the region holds, now, a press at that place with that label, that tool and that input. One whose drawing changed under the same label, tool and input still runs: the check is of what was drawn, not of what it meant. | `packages/tend/src/press.ts:54-66`, called from `apps/daemon/src/draws/index.ts:196` |
| May a press's tool mail a Tendy as the person? | **Yes, on the board's own machine, as a pressed line.** A tool run by a press that mails is turned into a line said to that Tendy, kept as pressed; to a Tendy on another machine it is refused and nothing is said. A pressed line is never cited as typed. | `apps/daemon/src/runtime/index.ts:448`, `apps/daemon/src/compose.ts:497`, `packages/tend/src/press.ts:79`, `toolkits/safety-rules/review.ts:124` |
| Can a garden give a Builder the tools of a toolkit in the person's folder? | **Yes.** A toolkit a role carries in a garden gives that role's Tendies all its tools; any loaded toolkit with a tool or a listener can be carried, the person's folder included. A test carries the folder's review loop on the Builder. | `packages/tend/src/holding.ts:49-56`, `:112`; `apps/daemon/src/compose.test.ts:7042-7094` |
| Does an answer typed into an ask card count as the person's typed word for Safety? | **No.** An answer goes to the asker as a letter from Tend, a mail row; Safety reads only the person's own rows, and takes only typed ones. The composer's answer to an ask goes the same way. And for an ask a Tendy raised, typed words would not even reach it: the letter is built from the picked labels only, so words become an empty answer. | `apps/daemon/src/asks/index.ts:368-371`, `apps/daemon/src/turns/transcript.ts:242-251`, `apps/daemon/src/tendies/index.ts:1488`, `toolkits/safety-rules/review.ts:223`, `apps/app/src/conversation/conversation.tsx:287-288` |

## Every claim

| # | The review says | Its mark | What the code says today | Right? |
| --- | --- | --- | --- | --- |
| 1 | A question stands once in Needs you, with options, until it is answered. | built | `toolkits/messages/index.ts:27-44`; the card `apps/app/src/regions/ask-card.tsx`. | Right. |
| 2 | Each option carries its consequence and which one the agent leans to. | built | `packages/protocol/src/ask.ts:9`, at most one lean `:19-22`. | Right. |
| 3 | A press of an option, or its letter key, answers in place. | built | `apps/app/src/regions/ask-card.tsx:136-143`, `:155-184`. | Right. |
| 4 | An ask cannot be revised, only withdrawn and raised again. | missing | The asks module offers raise, answer, undo, dismiss, withdraw and close; nothing changes an open ask (`apps/daemon/src/asks/index.ts:71-85`). | Right. |
| 5 | Nothing stops the same question being raised twice. | missing | Every `messages.ask` mints a new id (`toolkits/messages/index.ts:34`). | Right. |
| 6 | A press on the withdrawn option would be refused, because a press runs only if the board still holds it. | built | Right in effect, by another way. The cards in Needs you are asks, not drawn presses: an answer to an ask that was withdrawn is refused as settled (`apps/daemon/src/asks/index.ts:364`), and a label no longer offered is refused (`:197-205`). Drawn presses are refused as in the first table. | Right, wrong mechanism. |
| 7 | An ask has options and consequences and no line for what it holds up. | missing | `packages/protocol/src/ask.ts:55-65`. | Right. |
| 8 | The card draws a field for your own words and the wire carries it, but every ask an agent raises turns it off. | built, with a limit | Field `apps/app/src/regions/ask-card.tsx:93-105`; wire `packages/protocol/src/ask.ts:13`, `:17`; off `toolkits/messages/index.ts:38`. | Right. |
| 9 | Own words on the card is "one line away". | one line away | Wrong. Turning it on in `messages.ask` lets words through the check (`packages/programs/src/asking.ts:36-39`), but the letter to the asker is built from picked labels and writes nothing for words (`apps/daemon/src/asks/index.ts:368`, `:148-154`), and the words would arrive as Tend's letter, not as a typed line. Three places, not one. | Wrong. |
| 10 | `answerBy` is set to one hour and nothing acts on it. | missing | For an ask a Tendy raised, right: set at `toolkits/messages/index.ts:3`, `:41`; only a program's question gets a deadline timer (`apps/daemon/src/asks/index.ts:326`). | Right. |
| 11 | `board.draw` keeps one drawing per region. | built, with a limit | A drawing replaces the last in its region (`apps/daemon/src/draws/index.ts:168-170`); a region shows only its own Tendy's drawing (`packages/view/src/fill.ts:246-249`, cited as `:219-221`). | Right. |
| 12 | No shipped role holds `board.draw`. | built, with a limit | No role file names it (`roles/builder/index.ts:39-82`, `roles/gardener/index.ts:16`, and the rest). | Right. |
| 13 | A press with an open text field can be drawn; its words arrive as pressed, and Safety takes only typed lines. | built, with a limit | `packages/view/src/press.ts`; `apps/daemon/src/runtime/index.ts:448`; `toolkits/safety-rules/review.ts:124`, `:223`. | Right. |
| 14 | Nothing keeps a "seen" tick on a row; VAL-1 would. | missing | Right that nothing keeps one; VAL-1 is in flight and not on `main` (`toolkits/` has no `values`). Missed: an ask waiting on an assumption already is a choice made without the person, answered "keep" or "reverse" (`toolkits/messages/index.ts:20-23`), so no tick is needed. | Right, and missed a built way. |
| 15 | A board with no conversation is built. The conversation is one component of ten. | built | Home's and the blank board have none (`packages/protocol/src/garden-starter-boards.ts:24-27`, `:33`); the code board has none (`:41-45`). Ten components (`packages/protocol/src/garden-template.ts:23-34`). | Right. |
| 16 | If each lane had been a Builder raising `messages.ask`, the repetition could not have happened. | built | The Builder and the Fixer hold `messages.ask` (`roles/builder/index.ts:63`, `roles/fixer/index.ts:180`). | Right, for the repetition of questions; status reports still would (claim 20). |
| 17 | An ask stands on the asker's board and every board above it. | built | A board lists the asks of its Tendy and of every Tendy inside it, at any depth (`packages/view/src/fill.ts:143`, `:200`, `:222`). | Right. |
| 18 | The answer goes straight to the asker as a letter from Tend, waking no lead. | built | `apps/daemon/src/asks/index.ts:370-371`. | Right. |
| 19 | The Gardener does not hold `messages.ask`. | built | `roles/gardener/index.ts:16`. | Right. |
| 20 | Status reports would still go to the conversation, "a third of the garden starter board". | built, with a limit | The conversation is 4 of 12 columns and one of two rows, beside a canvas of 8 by 2 (`packages/protocol/src/garden-starter-boards.ts:28-32`): a third of the width, about a sixth of the area. Missed: a Tendy's line in every list above it is its last message's words (`apps/daemon/src/turns/index.ts:1027`, `packages/view/src/fill.ts:167`), so the tail of each report also shows on the head's board. That line is kept in memory only (`apps/daemon/src/turns/index.ts:1011`). | Partly wrong. |
| 21 | Decisions taken alone have no place; the code board's "Decisions" region is empty and nothing fills it. | missing | `packages/protocol/src/garden-starter-boards.ts:44`; nothing draws into it. See claim 14 for the built way. | Right. |
| 22 | Nothing brings you back. | missing | Partly wrong. The app posts one notification when a new ask arrives while its window is not in front (`apps/app/src/asks/notices.tsx:66-80`). Nothing posts again while it waits, and the phone has no push (decision F8). | Partly wrong. |
| 23 | Reasons fit on a page you comment on by element, with threads the agent answers and resolves. | built | `toolkits/board/index.ts:60-68`, `:113-143`. | Right. |
| 24 | The view type has an ask, a chip and progress, and the app's walker drops all but words, grids and presses. | built, with a limit | Types `packages/protocol/src/view.ts:76-96`; walker `packages/view/src/press.ts:74-88`. | Right. |
| 25 | VAL-1, DRAW-2, COMP-3, COMP-4 and PAGE-1 are planned, with no "Built on" line. | planned | COMP-3 is built (`backlog/own-toolkits/plan.md:1212`). VAL-1 is in flight. DRAW-2, COMP-4 and PAGE-1 are planned. | Wrong on COMP-3. |
| 26 | DRAW-1 proves a Tendy draws a press, but only a test toolkit draws one today. | built | `tests/own/toolkits/presses/index.ts`. | Right. |
| 27 | The composer answers an ask in words. | built | `apps/app/src/conversation/conversation.tsx:287-288`. | Right. |
| 28 | A line is typed or pressed, and nothing else. | built | `packages/protocol/src/transcript.ts:54`. | Right. |
| 29 | A result that tells the agent the person already sees the drawing is ruled in and not built. | missing | Ruled in `backlog/gardens/README.md:844-845`; `board.draw` answers only that it drew (`apps/daemon/src/draws/index.ts:170`). | Right. |
| 30 | A press hands words only to a Tendy on the board's own machine (row R8). | built | `packages/tend/src/press.ts:79`, `apps/daemon/src/compose.ts:497`. | Right. |
| 31 | A press is your word only for the one call it ran (rows R2 and R13). | built | `toolkits/safety-rules/review.ts:223`, `:240`. | Right. |
| 32 | The smallest slice: a `decisions.keep` tool that redraws one region with `tend.draw`, "which a toolkit's own code may call". | proposal | Wrong about where the region is. Inside a tool a Tendy called, `tend.draw` draws on that Tendy's own board, credited to it (`apps/daemon/src/runtime/index.ts:449-454`). Code draws for a garden as the toolkit only where it runs as the toolkit, which is a call run over Home or a Tendy's end (`:386`, `:559`). Two Builders calling it would fill two boards, and neither is the head's. | Wrong. |
| 33 | The slice's board: Needs you and two drawn regions, declared in the toolkit, with no conversation. | proposal | Possible only as a role's starting board (COMP-2). Shown inside another region with `board.show`, its drawn regions are not drawn (decision C12). | Right, with that limit. |
| 34 | Each option on the slice's board is a press that mails the Tendy that kept the row. | proposal | Works on one machine (first table). Not on the phone: a phone draws no presses (decision F51) and does answer asks (decision F6). | Right, with that limit. |

## What the review did not know

- **Asks cross the link.** A Tendy on another machine has its asks listed
  and answered from the person's board (`apps/daemon/src/machines/listings.ts:107`,
  `:117`). So a lane on the devbox can raise a question and get its answer;
  a press could not reach it.
- **COMP-3 is built.** A region shows a component a toolkit declared; an
  agent proposes one with `board.show` (`toolkits/board/index.ts:90-99`).
- **A Tendy's line is its last words.** The lists that show "where each
  Tendy is" read the tail of its last message, kept in memory
  (`apps/daemon/src/turns/index.ts:1011-1027`).

## Where I could not settle a claim

- **Whether the recording's app is T3 Code.** The review infers it from
  strings that are not in this tree. Nothing here depends on it.
- **The recording's counts** (fifteen reports, thirteen and fifteen
  printings, 46 minutes, six selections). I did not watch it and repeat the
  review's numbers as its own.
- **Whether an answer reaches a Tendy on another machine as fast as one
  here.** The routing exists (`apps/daemon/src/machines/route.test.ts`);
  I did not run it.
