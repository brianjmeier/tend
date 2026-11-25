# A board, not a chat: what is Brian's to rule

Decided on 25 November 2026. Brian, asked about these: "you decide with
debate." Two agents argued them, one for every lean and one against, each
read the other's argument and answered it, and the facts they disputed were
checked in the code. What was decided is in "Decided by debate" below the
table. The table is the questions as they were asked, with two citations
corrected. Ten leans stand and one fell (6). A block that waits on a ruling
says which in [`plan.md`](plan.md).

| # | The question | Options | Lean, and why | Waits on it | To change it later |
| --- | --- | --- | --- | --- | --- |
| 1 | Is a decision an ask that gains a key and a change in place, or a toolkit of your own beside the asks? | (a) The ask, in core. (b) A `decisions` toolkit in your folder that draws rows, as the review proposed. (c) Both: asks in core, and a toolkit that draws a summary. | **(a).** An ask already stands on every board above its asker, is counted in Needs you, crosses the link and is answered on the phone. A toolkit's drawing lands on the calling Tendy's own board (`packages/tend/src/press.ts:110`: a drawing made in a Tendy's tool call; a toolkit's own code draws on the garden's board, `:111-113`), is on none of the others, and its presses reach only this machine. Two concepts for one thing is the cost of (b). The cost of (a): a core change, argued in the plan as general. | ASK-2, and through it ASK-3, ASK-4, ASK-5, STATUS-3 | Medium: the ask's shape on the wire, and the phone app with it. |
| 2 | Are words the person writes on an ask card, or in the composer as an answer, the person's typed word for Safety? | (a) Yes: they reach the asker as a typed line. (b) No: they stay Tend's letter, as today. (c) Yes on the composer only. | **(a).** The field is drawn by Tend, not by an agent, as the composer is, so nothing an agent wrote can put words there. Today words are refused on a Tendy's ask, and would be lost if allowed (`apps/daemon/src/asks/index.ts:368`). | ASK-4 | Low: how one kind of answer is delivered. |
| 3 | Where does a line of your own go on a board with no conversation? | (a) "Say…" on each Tendy's line, a field Tend draws. (b) A region with one field, placed by a board. (c) The board's Tendy's chat only, as today. | **(a).** It reaches every Tendy in the list, not only the board's own, and adds no component. (c) is the transcript again. | SAY-1 | Low: where one field is drawn. |
| 4 | Does the conversation leave one garden's board, as a test, or leave Tend? | (a) A test: the head's board has none (it already has none), the Builders keep theirs. (b) A test with no conversation on any board of that garden. (c) Removed from Tend. | **(a)** for TRY-0 and TRY-1. It needs no code and no setting. Decide (c) only after TRY-1 holds; the review's own advice. | TRY-0's setup; removing anything | Removing it is costly to undo; (a) costs nothing. |
| 5 | Who owns a question that two Tendies wait on and a lead touches? | (a) The asker alone revises it; another Tendy mails the asker. (b) Several Tendies share it by its key, and the answer goes to each. (c) The head of the garden owns it. | **(a).** It is what the code does for withdrawing today (`apps/daemon/src/asks/index.ts:416-422`), and with lanes asking for themselves the one that measures is the one that asked. (b) lets a Tendy hear an answer it did not ask for; (c) makes the head a messenger again, against your ruling of 22 November. | ASK-2 (who may revise) | Low before ASK-2 lands, medium after. |
| 6 | What brings you back when a question has waited too long, and whose time is it? | (a) One notification at its time, the card says overdue, the asker is not woken; the time stays the fixed hour (`toolkits/messages/index.ts:3`). (b) As (a), with the time set by the asker per question. (c) The asker is also told, and may move to an assumption. | **(a).** The asker already chose to block or to go on with an assumption when it asked. Waking it costs a turn and tells you nothing new. Let the asker set the time only once the hour proves wrong in TRY-1. | ASK-5 | Low. |
| 7 | Must a role that reports set its standing and not write prose? | (a) Words in the role, no refusal. (b) A supervisor that refuses a message that restates. (c) A role with no way to write a message. | **(a).** Code cannot tell a restatement from a new sentence, and a role without messages cannot answer you. TRY-1 measures whether words are enough. | STATUS-3 | Low. |
| 8 | Is where a Tendy stands a line, a drawn region, or both? | (a) One line the Tendy sets, shown in every list above it. (b) A drawn region on its own board. (c) Both. | **(a).** A line already shows on every board above its Tendy; a region shows on its own board only (`packages/view/src/fill.ts:274-276`). A region is still there for a Tendy that wants one (`board.draw`). | STATUS-1 | Low. |
| 9 | Does an ask that changed notify again? | (a) When its options change; not when only what it holds up changes. (b) On every change. (c) Never. | **(a).** A change of options makes what you read before wrong. A growing holds-up line is shown, and the overdue notice (ruling 6) covers time. | ASK-2's app half | Low. |
| 10 | May a press ever carry more than the one call it ran? | (a) No, as decision R13 stands. (b) Yes, for a press drawn by Tend itself. | **(a).** Nothing in this plan needs it: the person's authority travels as a typed line (ASK-4, SAY-1), which also crosses the link where a press does not. | Nothing, while (a) | High once a press can lift other gates. |
| 11 | What happens to the transcript? | (a) Kept, as a record you open from a Tendy's line or the board's Tendy. (b) Gone. | **(a).** It is the record ASK-2's letters write into, and the place to look when the board is doubted. | Nothing until ruling 4 says remove | (b) cannot be undone for what it dropped. |

## Decided by debate

| # | Decided | What the debate turned on |
| --- | --- | --- |
| 1 | **(a)** The ask, in core. | Both sides ended here. A Builder that keeps a decision through a toolkit's tool draws on its own board, not the head's. A toolkit that withdraws and raises again changes the ask's id, which notifies again and breaks the check that an answer is of the version read. The cost conceded: the ask changes on the wire, so the phone app is rebuilt with it. |
| 2 | **(a)** Words on an ask are your typed line. | Not contested. The field for it is already on the wire (`ownWords`, `packages/protocol/src/ask.ts:13-17`) and the messages toolkit sets it to none, so ASK-4 is smaller than the plan says. |
| 3 | **(a)** "Say…" on each Tendy's line. | Not contested. |
| 4 | **(a)** A test on one garden's board. | Not contested. It needs no code and removes nothing. |
| 5 | **(a)** The asker alone revises or withdraws. **Open beside it:** a Tendy that also waits on an ask says so, by the ask's id, and code sends the answer to each that waits. | Both sides agree on who owns the question. They did not agree on when the second part is built. For it now: under (a) alone the answer reaches a second Tendy only if the asker passes it on, which is an agent remembering who receives its output, and an asker that ends closes its ask with nothing told to the one that waits. Against it now: it is an addition that can follow ASK-2 without changing its shape, and in the recording the second lane waited on the first lane's work, not its question. **My call:** (a) now, and the second part as a block of its own after ASK-2, built if TRY-0 shows a Tendy waiting on another's question. |
| 6 | **(b)** The asker sets the time, on every ask and every revision, with a floor. **The lean fell.** | The side defending the lean conceded. The spec's outcome 9 says "the time its asker gave". The fixed hour never fires in a test where you are away for 45 minutes, so the lean's own condition for changing it, "once the hour proves wrong in TRY-1", could never be met. A time for each question is already in core for a program's questions (`apps/daemon/src/asks/index.ts:322`). The cost: one more input an agent can set badly, so it is required and has a floor. |
| 7 | **(a)** Words in the role, no refusal. | Not contested for now. An option nobody had listed came up and is kept for after TRY-1: a role that reports holds its standing and its asks, and its free mail to its own head is narrowed, so the channel goes and no code judges prose. |
| 8 | **(a)** One line the Tendy sets. | Not contested. |
| 9 | **(a)** Notify again when the options change. | The other side withdrew "also when it holds up more": that line is prose an agent writes. If the second part of 5 is built, "another Tendy now waits" is a fact code knows, and this is asked again then. |
| 10 | **(a)** No. | Not contested. |
| 11 | **(a)** Kept, as a record. | Not contested. |

Found by the debate and in no block yet:

- Another Tendy can close an ask that was revised since it looked
  (`apps/daemon/src/asks/index.ts:424-435`). Nothing says whether a close
  must name the version it read, as ASK-2 requires of an answer.
- A question past its time notifies on the Mac only. The phone is told
  nothing while it is away (decision F8).
- Trouble a toolkit raises is an ask in a Tendy's name
  (`apps/daemon/src/asks/index.ts:347-356`). Whatever 5 decides about who
  hears an answer has to cover it.

Found while planning and not in the review:

- Ruling 8 replaces the review's "every role that reports can overwrite a
  region".
- Ruling 9 is new: a revised ask keeps its id, and the app notifies only for
  an id it has not seen (`apps/app/src/asks/notices.tsx:66-80`).
- Ruling 10 is answered by the plan's shape, not by a block, and is listed
  so that no block depends on it silently.
