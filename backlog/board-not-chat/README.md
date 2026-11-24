# A board, not a chat

Brian's thesis, 24 November 2026: "a stateful page is much better, much
easier to understand and stay in the loop, for long running tasks than a
conversation." You send a signal through the board, not necessarily
text, and the agent updates the board.

## The evidence

[`fifteen-asks.html`](fifteen-asks.html) is a review of a 31.7-second
screen recording of one agent chat: a lead agent relays two lanes in
fifteen status reports and restates the same two decisions in every one,
for at least 46 minutes, with no reply. Open it in a browser. It holds:

- what the recording shows, with seven frames;
- what Tend's board already solves, what it lacks, each with `path:line`;
- a mock board for the same 46 minutes that you can step through;
- a debate between two agents, one for removing the conversation and one
  for keeping it, with what each conceded;
- seven things that would have to be true for the chat to go entirely,
  and the smallest thing to build next.

It was written on 24 November from `main` as it was that morning, by
reading the code, not by running Tend. Blocks built since (COMP-3, for
one) are listed in it as planned. The frames are from a work chat.

## The work

- [`spec.md`](spec.md): the thesis, what the recording showed, and what
  would have to be true, as eleven outcomes and a finish line.
- [`claims.md`](claims.md): every claim of the review, checked against the
  code on 24 November.
- [`plan.md`](plan.md): the blocks, in lanes, with the first slice.
- [`rulings.md`](rulings.md): what is Brian's to rule, each with a lean.
- `issues/`: one ticket per block, indexed in
  [`backlog/README.md`](../README.md).
