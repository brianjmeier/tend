ID: AFTER-152
Status: done
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A Safety ask reads in plain words, and one yes covers the calls it was for

**Why**: 30 Nov (FD-R302), seen on his board: the ask is titled "Safety refused garden.start: let it run?" and its body shows the call as raw JSON, a procedure's name and escaped quotes in what a person reads. One yes to five gardens raised five asks of the same title, told apart only by opening each. To the Tendy on Claude Code a refused call reads "The user doesn't want to proceed with this tool use ... STOP what you are doing and wait", which is not what happened: Safety refused, the person did not.

**What**: The ask names what the Tendy wanted to do in plain words ("start a garden for <project>"), with the call's details behind a press. Asks raised by one turn for the same tool are one ask, or at least each says which call it is. The Tendy is told Safety refused and that the person was asked, not that the person refused.

**How**: The title and body come from the safety-rules toolkit's refused words; the per-program text of a refused call from the program's adapter. Agent-read text: try it before it lands.

## Comments

- 2026-12-01: Built on brian/safety-ask-words: the ask's question names what the Tendy wanted from its tool's first sentence and the inputs that tell the call apart, the call as it was made is written out plainly at the end of the context, and a Tendy whose refused call raised an ask is told the person did not refuse it, was asked, and to leave the call until told. One ask per call stays; the call details stay in the context, since the ask surface has no press for a longer body.
- 2026-12-01: A question for the owner. When a Tendy's call is refused five times since you last spoke, Safety stops its turn. Five garden starts refused in a row reach exactly that, and stopping the turn is most likely what made Claude Code tell the Tendy "The user doesn't want to proceed with this tool use … STOP what you are doing and wait", words Tend cannot change (not proved). There are two ways. (1) Every refusal counts, as now: a Tendy that keeps making refused calls is stopped after five, even when each of them is waiting on an ask to you; the risk is that a Tendy which did nothing wrong but make five calls you were asked about is stopped, and on Claude Code it reads that you refused. (2) A refusal does not count while its ask to you is open: the Tendy is not stopped for calls you have not answered yet; the risk is that a Tendy can make many different refused calls, each raising its own ask, without ever being stopped, so you could get a long row of asks from one turn. Which do you want?
- 2026-12-01: on main (FD-R305). Two rules keep a Tendy's text from passing for Tend's own: every value sits inside Tend's quotes and cannot end them, and every line of the written-out call starts with a mark only Tend writes. Asks of one turn stay one per call, each saying which call it is. What is left is AFTER-157.
