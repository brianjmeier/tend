ID: AFTER-143
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# An agent calls for his attention when what he asked for is there to see

**Why**: 30 Nov, on a run that had finished 46 minutes before he asked about it (FD-R294, FD-R295), his words: "I think we could have a generalized version of \"needs you\" where the agent just send a message to me and \"calls for my attention\" when I need to see something I asked for." Today needs-you is a question, a proposal or a refusal: something he must answer. A thing that is only ready to be seen has no way to reach him but a mark on a line he has to be looking at.

**What**: One more case of needs-you: a call for attention. A Tendy says, in one sentence, what he asked for and that it is there, and points at its place on the board (a page, a result, a pull request line). It shows where what waits on him shows, marks the garden on the way to it, and reaches the phone as an ask does. It asks nothing and has no presses of its own; it goes when he has had that place in view.

**How**: First read what exists and reuse it: the mark a result leaves on a Tendy's line, an ask whose words are only shown, and the mark of AFTER-141 for a page that changed. A Tendy may call only about something he asked for; code holds that where it can (one call per place until he has seen it), the rest is one sentence in the role texts, tested the usual way. Related: AFTER-142.
