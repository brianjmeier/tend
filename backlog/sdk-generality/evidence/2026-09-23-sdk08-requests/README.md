# SDK-08 evidence — a durable request from one context to another

Tend holds requests and shows them through the SDK's own read, with no
surface of its own: the daemon keeps them, `requests.list` reads them, and
`tend call` is the person's hand on all four verbs. A station that wants its
requests seen draws them on its own board (the kit's `RequestList` is there
for that). The station-header count and drawer an earlier round shot here
were removed: the plan retired the Inbox and rules out a native mailbox
drawer or unread badge.

- `03-tend-call-requests-list.txt` / `.png`: `tend call` against a test daemon on a temporary home (never `~/.config/tend`): an action opens a request, `requests.list` shows it pending, the daemon restarts, it still stands, the receiver's loop settles it, the sender reads the outcome; a request to a context the daemon does not hold is refused.
- `04-acceptance-restart-test.txt` / `.png`: `TEND_ACCEPTANCE=1 bun test ./tests/acceptance/requests.test.ts` and the owner's suite, test names listed.
