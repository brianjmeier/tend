ID: SLACK-04
Status: done
Landed: eae3bfbbed
Type: feature
Created: 2026-12-09
Project: slack
Spec: [Slack](../spec.md)

# A Tendy reads the thread and the channel before it sends to Slack, and is woken by the reply it asked for

**Why**: Brian, 9 Dec: a Tendy plans a message, something unexpected lands in the chat, and it sends the planned message anyway because it read nothing new. And it sends a question and forgets it. His words: Tendies "should be forced to read", "aware of both threads and the full chat", and after each send "asked by the tool: does your message need a reply?", then "automatically start listening for that reply again, both in the thread and then the complete conversation chat channel".

**What**:

- The `slack` toolkit works over Slack's MCP server on Tend's proxy, the one at `mcp.slack.com`, and redefines three of its tools ([SLACK-03](03-a-toolkit-redefines-an-mcp-server-tend-proxies.md)): the send and the two reads. A machine with no Slack server there is told to add it under MCP servers and sign in.
- Before a send Tend reads the thread, when the message goes into one, and the channel's latest 15 messages. When either holds a message the Tendy was not shown, nothing is sent: the refusal carries those messages, and they count as shown from then on. The same send right after goes out.
- A message counts as shown when the Tendy read it with the toolkit's reads, got it in a refusal, got it in the answer of its own send, or was mailed it.
- The send takes `needs_reply`, true or false, and has no default.
- With `needs_reply` true Tend looks at the thread and the channel every minute and mails the Tendy what is new. A top-level message is watched through the thread under it.
- Something new in the thread ends the wait. Something new only in the channel is mailed and the wait goes on. After a day with no reply the Tendy is told so and the wait ends. A Tendy that ends leaves nothing behind.

**Decisions taken while building, for Brian to overrule**:

- Every role that holds its program's own tools holds the toolkit, as it holds the proxy. That is what makes the look for replies run for every Tendy that can reach Slack. Its cost: those roles list `slack.send_message`, `slack.read_channel` and `slack.read_thread` beside the proxy's three, about 1,600 characters of says, on a machine with no Slack too. Two ways out: Tend stops listing a tool that stands in for a server's tool, or a garden carries the toolkit and only its Tendies are woken.
- What a Tendy was shown is kept for each message as Slack's detailed answer writes it, by the key of its words (`shownKey`, as the pr toolkit keeps what a Tendy read). No date or id is parsed. An edit or a reaction makes a message new again.
- The toolkit's reads always ask Slack for the detailed form, whatever the Tendy asked.
- The person's own Slack message counts as new like anyone's. A Tendy posts as its person, so the author cannot tell the two apart.
- A send with `needs_reply` false leaves an earlier wait in that thread standing.
- When a wait ends is one function, `endsWait` in `toolkits/slack/waits.ts`.
- The send offers Slack's `channel_id`, `message`, `thread_ts` and `reply_broadcast`. `draft_id` and `unfurl_app_links` are not offered.
- `MCP_PROXY_RESULT`, the field a real tool's answer comes back in, is exported from the SDK, so the interface is 33.

**Not covered**:

- A program's own connection to Slack still sends unread: a Tendy on Claude Code with the Slack plugin holds both sends, and nothing makes it pick Tend's. Brian ruled on 9 Dec that this stays: "we leave the users's setup as it is, if there are conflicts is up to the user." Tend neither removes the program's connection nor refuses it at the gate. A person who wants every send read first takes Slack out of the program's own setup and keeps the one on Tend's proxy.
- Slack's scheduled send and its draft are left as the server has them. A scheduled message goes out later, unread.
- A thread longer than one page of Slack's read is looked at by that page only.
- Nothing here ran against the real Slack. The shape of its read answers was taken from one real read on 9 Dec. The answer of a real send is expected to carry the message's link or ts; when it carries neither, a top-level ask waits on the channel alone, and the first new message there ends it.
- [SLACK-02](02-a-tendy-watches-a-slack-channel-or-thread-and.md), watching a place a Tendy did not write in, stays open.

**How it is proved**: `toolkits/slack/index.test.ts`, 15 tests over a pretend Slack that answers in Slack's own form: a send is refused with the unseen messages and posts nothing; the same send goes out; a message that came later holds the next send back and is the only one shown; a channel message holds back a thread send; a send after the toolkit's reads goes straight out; a thread reply is mailed and ends the wait; channel news is mailed and the wait goes on; a top-level ask is woken through its own thread; a day without a reply is told once. Each rule was broken once by hand and a test failed. `apps/daemon/src/registry/index.test.ts` loads the shipped folder with the toolkit in it.

**Ref**: Brian, 9 Dec 2026, in the session that reworked Tendy's Slack voice.

## Comments

- 9 Dec 2026: on main as eae3bfbbed. The landing lane's full suite passed. It has not sent or read through the real Slack yet: the first real send is the test of the answer shape named under Not covered.
