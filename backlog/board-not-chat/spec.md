# A board, not a chat: what "hold" means

Written 24 November 2026 from the review in
[`fifteen-asks.html`](fifteen-asks.html), checked against `main` at
`b744da860b`. What each claim of the review is worth today is in
[`claims.md`](claims.md); what gets built is in [`plan.md`](plan.md); what
is Brian's to rule is in [`rulings.md`](rulings.md).

## The thesis

Brian, 24 November: "This exactly the kind of issue I see us fixing by
removing the chat interface at all. You just send a signal through the
board (not necessarily text) and the agent updates the board. My take,
thesis, is that a stateful page is much better, much easier to understand
and stay in the loop, for long running tasks that a conversation."

## What the recording showed

One agent chat, not Tend, read from a screen recording with no sound. A lead
agent passed on the news of two other agents working in parallel. Every
time one of them reported, the lead woke for a short turn, wrote the person
a status report, and closed it by restating the two decisions it still
needed. The review counts fifteen such reports over at least 46 minutes.

- **The same two questions, every turn.** One was printed thirteen times
  and the other fifteen, in nearly the same words.
- **An option changed after a measurement.** One option was measured,
  found too slow at scale, and withdrawn for a new one. The old option
  stayed on screen a few turns up, so the chat held two versions of one
  question.
- **The stakes grew while nobody looked.** A question that first held up
  one piece of work came to hold up a second, then failing tests, then
  "the only thing holding both".
- **Decisions taken without the person** scrolled away with the rest.
- **One option ended in something the person does outside the tool**, and
  nothing would have recorded that it was done.
- **No reply for the whole recording.** The person scrolled for most of it
  and selected the restated block six times.

## The review's verdict, and the debate

The thesis holds on that case for the state of the work, for coming back,
and for answering. It does not yet hold for a free typed line that carries
the person's authority, or for the reasons behind a choice.

Two agents argued it, one for removing the conversation and one for keeping
it. What each conceded:

- The side for removal: "The root cause is a missing ledger, not chat as
  such." The lead had nowhere to keep what was open, so it printed it again.
- The side for the conversation: "The stale-answer point is theirs, and it
  is stronger than mine." A pick on a board that changed is refused; a
  typed "d" is not.
- Both: whoever has the question should raise it, so the messenger goes;
  ruling repetition out by construction beats asking an agent to behave;
  and a press today is not the person's general authority.

Left unanswered by the side for removal: a press hands words only to a
Tendy on the board's own machine. Left unanswered by both: who owns a
decision that two agents and a lead all touch, and what brings the person
back.

## What would have to be true

Each is an outcome a person can check on a real long-running job, not a
feature. The review listed seven. Here they are tested against the contract
and the code; three are split or added, none dropped.

| # | Outcome | From the review's seven |
| --- | --- | --- |
| 1 | **One place per question.** Every question that waits on the person stands once: on the board of the Tendy that needs the answer and on every board above it. No other Tendy carries it, and the answer reaches the asker with no Tendy woken in between. | 1, without "with a key" |
| 2 | **A question that changes stays one question.** When its options, its lean or its reason change, the card changes in place and says what changed and why. An old option can no longer be picked. Asking the same thing again changes the card; it never adds a second. | 1's key, and the first half of 2 |
| 3 | **What waiting costs is on the card, and current.** A line says what the question holds up now, and the card says how long it has waited. | the second half of 2 |
| 4 | **Where the work stands is overwritten, never appended.** Each working Tendy's state is one short line that its next report replaces, shown on every board above it. The Tendy is told the person sees it, and does not say it again in prose. | 3 |
| 5 | **Nothing on the board is older than it looks.** Every status line and drawn region says who wrote it and when, and says so when its Tendy has ended. | added |
| 6 | **What a Tendy decided alone stays until you have seen it.** A choice made without the person stands on the board with its reason until the person keeps it or reverses it. | added, from "Decided without you" |
| 7 | **A line of your own, from the board, counts as yours.** The person can type a line to any Tendy, or words on a question in place of its options, without opening a transcript. It reaches the Tendy as a typed line: Safety takes it as the person's word, and it crosses to a Tendy on another machine. | 4 |
| 8 | **The argument has room, and the record keeps it.** A question that needs more than a line opens a page with its argument, which the person comments on by element. A question keeps its earlier versions, and the answer reaches the asker with them. | 5 |
| 9 | **Something brings you back.** A question past the time its asker gave tells the person again, outside the board, once. Meanwhile the Tendy either waits or goes on with an assumption it named on the card. | 6 |
| 10 | **The transcript is a record, not the workplace.** A board for long-running work shows no conversation; a Tendy's transcript opens from its line when the person doubts the board. | 7 |
| 11 | **What you must do outside Tend has a row.** A step handed back to the person ("do this by hand") stands as a question they answer when it is done. | added, from the review's gaps |

Why each change:

- **The key moved from 1 to 2.** One place per question is mostly built:
  an ask stands once on every board above its asker, and its answer goes to
  the asker as a letter from Tend (`packages/view/src/fill.ts:143`,
  `:222`; `apps/daemon/src/asks/index.ts:370`). The key earns its place only
  for changing a question, so it belongs to 2.
- **2 is split into 2 and 3.** "Changed" and "holds up more now" are two
  things the person checks apart: the recording's option change and its
  growing stakes happened at different turns, and the second can happen
  with no change to the options.
- **5 is added** from the side that argued for the conversation: "a board
  that is stale is trusted and wrong." A board cannot know whether a line
  is true, but it can say how old it is and whether its writer is still
  there. That much code decides.
- **6 is added** because the review's mock board has a region for it and
  its seven do not name it. It needs no new concept: a question that waits
  on an assumption the Tendy already acts on is exactly a choice made
  without the person, offered for keeping or reversing
  (`toolkits/messages/index.ts:20`).
- **4 says "line", not "region".** The review asked that every reporting
  role overwrite a region. A drawing shows on its own Tendy's board only
  (`packages/view/src/fill.ts:247`), so two lanes' regions are two tabs. A
  Tendy's line already shows on every board above it, and today it is the
  tail of its last message (`apps/daemon/src/turns/index.ts:1027`). A line
  the Tendy sets on purpose is the smaller change that reaches the head's
  board. Whether a region is also wanted is ruling 8.
- **7 adds the link.** The side for the conversation said a press reaches
  only a Tendy on the board's own machine. A typed line crosses the link
  today and a pressed one does not (decision R8), so the outcome asks for a
  typed line, not a stronger press.
- **8 keeps the history in the letter, not in a new list.** The review
  asked that each decision keep its history. The asker's transcript already
  keeps the answer letter, so the letter carries the versions; no screen of
  closed questions is asked for.
- **11 is added** from the review's own gap: an option that ends outside
  Tend. A question with one option, "Done", is built today.
- **1 and 4 still rest on the agent.** Nothing makes an agent ask instead
  of writing prose, or stop restating what the board holds. Code cannot
  tell a restatement from a new sentence, so this stays prompt work, and
  the finish line measures it.

## The finish line

The review's test: a real job of the recording's shape, run in Tend. Two
Builders in one garden, each opening a pull request, one depending on the
other. The person starts it, looks at the board for a minute, and leaves for
45 minutes. They come back and work from the head's board.

It is run twice: first on what is built today (TRY-0 in the plan), so there
is a before, and again once the plan's blocks are in (TRY-1).

**The thesis holds if all of these are true:**

1. On return, the person answers every open question from the board,
   without opening a transcript or a terminal.
2. A question that changed shows as one card that says it changed, not as
   two questions; a pick of the withdrawn option is refused.
3. Each card's line of what it holds up matches what it held up then.
4. The head's board shows where each Builder stands in one line, and each
   line says how old it is.
5. The Builders' own messages get shorter: none restates an open question
   or the line the board shows.
6. Anything the person needed to say outside the options was said from the
   board, and reached the Builder as a typed line.

**It fails if any of these happens:**

1. The person opens a transcript or a terminal to decide. Once is a missing
   reason on a card; more than once is the thesis failing.
2. The person needs to say something that has nowhere to go on the board.
3. The board says one thing, the work is somewhere else, and the person
   acted on the board. Once is enough.
4. The agents keep the board current and also restate it in prose wherever
   they can still write.

What the test does not settle: whether the conversation leaves Tend. That
is ruling 4, after the run.
