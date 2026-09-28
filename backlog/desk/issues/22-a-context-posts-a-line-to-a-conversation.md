# DK-22 — A context can post a line into a session's conversation, so the agent's file-open and the cue leave a trace

ID: DK-22
Status: ready-for-agent
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-02](02-open-a-region.md) criterion "a trace line in the conversation" (closing proof row #6) and [DK-03](03-file-surface.md) cue criterion (closing proof rows #6, #17): one gap
Difficulty: L
Model: Fable 5.1
Effort: high

## Problem

Two desk criteria wait on the same missing primitive, and no ticket owned it
([closing proof](../../closing-proof-2026-09-23.md): DK-02 row #6 and DK-03 rows #6 and #17,
"NOT DONE, no home"). The 2026-09-22 prioritization said "move … to a new ticket", but none was
filed. SS-01 mentions the gap only in a proposed criterion.

- DK-02: when the agent opens a file into the desk, a line in the conversation names the file and
  range.
- DK-03: the cue is a wash, a lens line, a ruler tick **and** "a line in the conversation whose
  range is the reveal target". The first three are built and shot. The line is not.

Both are `[~]`/open because a view's `DeskProps.Conversation` takes an attachment from the human and
never a turn from the view. Nothing lets trusted context code post into a conversation.

## Outcome

A context can put an author-stamped line into a session's conversation. It goes through the SDK,
not the desk: the desk renders and the context speaks. The Worker desk posts one when an agent
opens a file into the desk, and one for each `filesReveal` cue. Pressing the line reveals those
lines in the desk's file region, exactly as the path bar's glyph does.

## Acceptance criteria

- [ ] The SDK gains one way for a context to post a line addressed to a session's conversation, or
  reuses one (e.g. mail). The line is author-stamped as the context and catalogued like every other
  verb. Tend reads nothing of its payload (rebuild-plan: Tend interprets nothing it is handed).
- [ ] The transcript presents such a line under the context's name, not as human chat, with its
  range as the reveal target. Pressing it reveals the cued lines in the desk's file region.
- [ ] The desk posts one line per `filesReveal` cue and one per agent file-open. A dismissed cue's
  line stays as history and reveals nothing new.
- [ ] Tests at three levels: the SDK (the verb is catalogued and delivered), the transcript
  (rendered under the author, reveal target wired) and the desk (one line per cue or open).
- [ ] An evidence frame of the line in the conversation beside the marked file.
- [ ] DK-02's trace-line criterion and DK-03's `[~]` cue criterion are closed by reference to this
  ticket. SS-01's proposed criterion on the same gap points here.

## Comments
