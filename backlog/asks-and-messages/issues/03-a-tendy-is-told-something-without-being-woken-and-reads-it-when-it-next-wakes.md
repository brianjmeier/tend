ID: ASK-03
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-12-02
Project: asks-and-messages
Spec: [Asks and messages](../spec.md)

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

Ruled by the owner, 2 Dec, 07:12: "I like messages.fyi. A waiting message
shows, yes. A keybind: enter -> send / steer, cmd + enter -> send /
queue, cmd + shift + enter -> fyi. If a tendy IS running fyi works just
like steer. If an agent never wakes it never gets the message, that's
fine."

- **The name** is `messages.fyi`.
- **A waiting fyi shows** on the Tendy's conversation until it is read.
- **The composer's keys**: Enter sends, or steers a Tendy that is
  running; Cmd+Enter sends, or queues behind the running turn;
  Cmd+Shift+Enter is an fyi. Each has its press with a glyph for touch.
- **To a Tendy that is running**, an fyi is a steer: it is read in the
  turn that runs.
- **A Tendy that never wakes** never reads it. No cap, no expiry, no
  word about it.
- Still to settle while building: whether the sender can take one back
  before it is read (lean yes), and the first user in code, the review
  bot's clock (AFTER-192) telling the Fixer what it posted.

**How**

A map first: what exists of a queued steer, what mail does at the head
of a turn, and where the old PRs station kept "told on the next turn"
(`origin/backup/main-before-gardens`, read with `git show`).

**How it is proved**

To be written with the spec. At the least: queueing starts no turn (the
bench counts turns); the next turn, started by something else, carries
everything queued, once, in order; taking one back before it is read.
- 2 Dec, 17:25 (FD-R460): the owner named its first user, the reader that keeps a Fixer from being woken (AFTER-236); the core is built in that lane, the composer's keys after.
- 2 Dec, 17:50 (FD-R465): the core is built on `brian/fixer-quiet` (`messages.fyi`, `messages.unfyi`), not landed. Left: the composer's keys, a press to take back a Tendy's fyi.
- 2 Dec, 19:52 (FD-R476): the core (`messages.fyi`, `messages.unfyi`) landed on main through 7b1e4acdec. Left: taking one back across machines, composer keys for the person's own fyi.
