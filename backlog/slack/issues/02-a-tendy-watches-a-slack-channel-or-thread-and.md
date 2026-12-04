ID: SLACK-02
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: slack
Spec: [Slack](../spec.md)

# A Tendy watches a Slack channel or thread and is woken when it changes

**Why**: Before Gardens a Worker could watch a Slack conversation. Given a channel's or a message's link as Slack copies it, a monitor read the channel, or the thread and the channel after it, every few minutes (15 by default, a day at most) with the person's own Slack sign-in, and alerted once per change: a new message from someone else, an edit, a reaction, a deletion. Gardens has nothing like it: "slack" appears only in `toolkits/garden/voice.ts`. Brian picked it back on 4 Dec from the review of what Gardens lost.

**What**:

- A tool takes a Slack link (a channel or a message), how often to look and a label, and adds a listener to the calling Tendy.
- The listener wakes its Tendy with what changed, each change said once: new messages by others (never the person's own), edits, reactions and deletions, with who wrote each one.
- The token is the person's own Slack sign-in. It is handed to each look and never reaches the listener's source, its store, a log or the Tendy's conversation.
- It shows in the Tendy's listeners and stops when removed.

**How**: The old code is on `origin/backup/main-before-gardens`: `examples/stations/brian/stations/workers/monitors/slack-watch.ts` (the check: `auth.test`, `conversations.replies`, `conversations.history`, `users.info`) and `lib/slack-link.ts` (a link to a channel and a thread). In Gardens it is a listener (`tendy.listen`) whose `when` reads Slack. The old code read the token from Pi's MCP login file; in Gardens where a Slack sign-in lives is the credentials module's (SAFE-11).

**How it is proved**: Against a fake Slack and a fake clock: a new message by someone else wakes the Tendy once, naming who and what; the person's own message wakes nothing; an edit and a reaction each wake once; a look before its time reads nothing; the token is in no stored record, log or letter.

**Ref**: The review of 4 Dec of what the station app did that Gardens lost, item 10 of its ten.
