ID: AFTER-199
Status: todo
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy is told something without being woken, and reads it when it next wakes

**Why**

The owner, 2 Dec: "A lot of times there are things I want to tell an
agent that are not urgent. Is just that I want them to consider it, to
know. I was thinking we can have a "letKnow" tool (better names are
welcomed and encoragend pls) that will queue one or more messages on the
deamon and all of them are going to be seen by the agent ONLY when the
agent is awaken for whatever other reason. Queueing these msgs does not
wake the agent." And: "We had a similar situation in the PRs station
before, if the tend code did something we had incode instead of inside
the agent we didn't wake up the agent to say things like "I pushed", but
we would let it know on the next turn so is up to speed."

Today every message to a Tendy is a turn: mail wakes it, and a turn
costs money and attention. Code that acts for a Tendy (a clock that
posts a comment, a landing that pushes) either wakes it to say so or
leaves it not knowing.

**What**

To be specified with the owner before anything is built. The shape as
he gave it:

- One tool that queues words for a Tendy on the daemon. Queueing wakes
  nobody.
- Everything queued is read by that Tendy at the start of its next
  turn, whatever started that turn, in the order it was queued, once.
- The person, a Tendy and a toolkit's own code can all queue, through
  the same tool.

Open, with the lead's lean:

- **The name.** Lean `messages.fyi`: a word every person and model
  already reads as "no answer wanted, no hurry". Others: `messages.aside`,
  `messages.leaveWord`. Not "note": the board already has notes.
- **Where it shows while it waits.** Lean: on the Tendy's conversation
  as its own row that says it waits for the next turn, with a press to
  take it back until it is read. This is the same question as the
  "Queued" row still open with the owner.
- **How the person sends one.** Lean: the composer's send has a second
  press beside it, by glyph, for "tell it when it next wakes".
- **Whether a queue can grow without end** for a Tendy that never
  wakes. Lean: no cap; ending the Tendy drops what waits and says how
  many.
- **First user in code**: the review bot's clock (AFTER-192) tells the
  Fixer "asked the review bot at this head" and "told it to resolve"
  without a turn.

**How**

A map first: what exists of a queued steer, what mail does at the head
of a turn, and where the old PRs station kept "told on the next turn"
(`origin/backup/main-before-gardens`, read with `git show`).

**How it is proved**

To be written with the spec. At the least: queueing starts no turn (the
bench counts turns); the next turn, started by something else, carries
everything queued, once, in order; taking one back before it is read.
