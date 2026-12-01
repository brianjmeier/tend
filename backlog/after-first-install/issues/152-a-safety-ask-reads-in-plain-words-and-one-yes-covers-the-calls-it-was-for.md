ID: AFTER-152
Status: todo
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A Safety ask reads in plain words, and one yes covers the calls it was for

**Why**: 30 Nov (FD-R302), seen on his board: the ask is titled "Safety refused garden.start: let it run?" and its body shows the call as raw JSON, a procedure's name and escaped quotes in what a person reads. One yes to five gardens raised five asks of the same title, told apart only by opening each. To the Tendy on Claude Code a refused call reads "The user doesn't want to proceed with this tool use ... STOP what you are doing and wait", which is not what happened: Safety refused, the person did not.

**What**: The ask names what the Tendy wanted to do in plain words ("start a garden for <project>"), with the call's details behind a press. Asks raised by one turn for the same tool are one ask, or at least each says which call it is. The Tendy is told Safety refused and that the person was asked, not that the person refused.

**How**: The title and body come from the safety-rules toolkit's refused words; the per-program text of a refused call from the program's adapter. Agent-read text: try it before it lands.
