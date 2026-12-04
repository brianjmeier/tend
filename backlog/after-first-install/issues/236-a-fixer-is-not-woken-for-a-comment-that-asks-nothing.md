ID: AFTER-236
Status: done
Landed: 7b1e4acdec
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A Fixer is not woken for a comment that asks nothing

**Why**

The owner, 2 Dec: "on stations we had a fix for this. A chpear
model would check if the comment was "relevant" check the old
code and implement the same thing in the Fixer's workflow to not
wake up the Fixer for useless comments. The fyi tool can come in
handy here." A Fixer had been woken by a comment that asked
nothing and spent a turn to say so.

**What**

A comment or thread that asks nothing wakes no Fixer; the Fixer
learns of it by an fyi and reads it on its next turn. Code decides
what code can; the rest is read by the reader on the garden's
cheaper model. Nothing is silently lost, and a review that asks
for changes reaches the Fixer whatever a model says.

**How**

A map of the old check on the kept branch against the reader main
already has (`pr.readFirst`, off); the core of `messages.fyi`
(AFTER-199); then the reader made fit to be relied on.

**How it is proved**

Composed-daemon tests with a fake reader: nothing wakes no Fixer
and queues one fyi; the other verdicts wake it; the cases code
decides start no reader; a failing model owes at once. A trial of
ten made-up comments on the cheapest Claude model.

- 2 Dec, 17:25 (FD-R460): started on `brian/fixer-quiet`, the map first.
- 2 Dec, 17:40 (FD-R461): the map is done and answered; the reader keeps no program tools. 17:50 (FD-R465): slice 1, the fyi core, built; slice 2, the reader, started.
- 2 Dec, 19:02 (FD-R472): two independent reads done; a last small round from the second (a close through Tend is told, no repeat letters after draft and back), then the lane lands. The install wakes no Fixer.
- 2 Dec, 19:52 (FD-R476): landed on main through 7b1e4acdec. `pr.readFirst` is off unless set.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 7b1e4acdec.
