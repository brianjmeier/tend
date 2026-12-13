ID: SLACK-02
Status: done
Landed: 72a94ac09b
Type: feature
Created: 2026-12-04
Project: slack
Spec: [Slack](../spec.md)

# A Tendy watches a Slack channel or thread and is woken when it changes

**Why**: Before Gardens a Worker could watch a Slack conversation. Given a channel's or a message's link as Slack copies it, a monitor read the channel, or the thread and the channel after it, every few minutes (15 by default, a day at most) with the person's own Slack sign-in, and alerted once per change: a new message from someone else, an edit, a reaction, a deletion. Brian picked it back on 4 Dec from the review of what Gardens lost. On 9 Dec a Tendy turning a Slack thread into a ticket wrote its own listener into a skill to watch that thread, because nothing in Tend could: every Tendy that follows such a skill arms its own copy. Brian, 9 Dec: "code like the listener does not belong in a skill", and of the ways to build it, "I would do 2 is simpler", a tool to watch and one to stop.

**What**:

- `slack.watch` takes `channel_id` and, for a thread, `thread_ts`: the ts of the thread's first message, or of a message whose replies the Tendy wants to hear. With no `thread_ts` it watches the whole channel.
- Its answer carries what is there now that the Tendy was not shown, as `since`, and that counts as shown from then on.
- Tend looks every minute through the same listener as the wait for a reply ([SLACK-04](04-a-tendy-reads-the-thread-and-the-channel-before-it-sends.md)), at the thread and the channel's latest 15 messages, and mails the Tendy what is new. A watch does not end on news, nor after a day.
- `slack.unwatch`, by the same `channel_id` and `thread_ts`, stops it. Unwatching a place the Tendy does not watch is refused. A Tendy that ends leaves no watch behind.

**Decisions taken while building, for Brian to overrule**:

- It works over Slack's MCP server on Tend's proxy, so the person's Slack sign-in is the proxy's and no token reaches the toolkit. The old token handling in **How** below no longer applies.
- It takes `channel_id` and `thread_ts`, the way `slack.send_message` does, not a link: the Tendy has both from its reads, and a link is cut into them as the reads' answers show.
- It looks every minute, as the wait for a reply does, and takes no interval and no label.
- The person's own messages count as new like anyone's, as SLACK-04 decided: a Tendy posts as its person, so the author cannot tell them apart.
- An edit or a reaction makes a message new again, since what a Tendy was shown is kept by the words of Slack's detailed answer. A deletion is not told.

**Not covered**: a deleted message; a thread longer than one page of Slack's read is looked at by that page only. Nothing here ran against the real Slack.

**How**: `toolkits/slack/waits.ts`: a wait is of kind `reply` or `watch`, and `endsWait` ends only a `reply`. The old code is on `origin/backup/main-before-gardens`: `examples/stations/brian/stations/workers/monitors/slack-watch.ts` and `lib/slack-link.ts`.

**How it is proved**: `toolkits/slack/index.test.ts`, "a Tendy watching a Slack thread or channel it did not write in", over the pretend Slack: what is there when the watch starts is answered and never mailed; each new reply is mailed once and the watch goes on; channel news is mailed for a thread watched; a watch still stands after a day; after `slack.unwatch` nothing is mailed, and a second unwatch is refused; a whole channel is watched with no thread. Making a watch end like a reply wait fails a test.

**Ref**: The review of 4 Dec of what the station app did that Gardens lost, item 10 of its ten. Brian, 9 Dec 2026, on the ticket-from-slack skill.

## Comments

- 13 Dec 2026: on main as 72a94ac09b. The landing lane's full suite passed. It is in no release yet, and it has not watched the real Slack.
