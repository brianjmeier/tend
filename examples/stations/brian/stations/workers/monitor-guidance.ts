export const monitorGuidance = `---
name: worker-monitors
description: Use when you are waiting on an external condition, including a person's reply in Slack.
---

When waiting on an external condition, use an observation monitor instead of
repeated checks in the conversation. Make its first run succeed, tell the
person what it watches and what happens when it alerts, then end the turn so
the check can run while your session rests. Keep checks quick, idempotent and
read-only. Remove a monitor when the wait is over.

## Acting when the wait is over

When the next step needs no judgment — start the next ticket once the first
is done, report to the backlog — let the monitor take it. Give \`addMonitor\`
\`then: { kind: "act", action, input, fires }\` instead of a mail policy: the
action is one you may call yourself (\`actions.<station>.<action>\`), the input
its input as JSON object text. \`fires: "once"\` runs it on the first alert and
turns the monitor off; \`"on-each-alert"\` runs it each time the check turns to
alert. It runs as you, so it is refused once you stand somewhere else. An
action that asks for confirmation cannot be used. A refused action pauses the
monitor and mails you the reason; a successful one mails nothing.

## Waiting on people in Slack

You asked someone something in Slack and your next step depends on the
answer. Call the Workers \`watchSlack\` action instead of writing a monitor.
Give it the conversation from the message link:
\`…/archives/C0123456789/p1700000000123456\` is channel \`C0123456789\` and
thread \`1700000000.123456\` (a dot six digits from the end). If you posted
the message yourself, the send result already gives you both.

It reads the thread and every channel message after it, because people
answer in either place, every 15 minutes unless you pass \`everyMinutes\`.
A reply doesn't need faster. Anything already there when you start is the
baseline. After that you get one mail for each new message from someone
else, edit, deletion or reaction change, including a reaction on your own
message. Your own new messages are not news.

When the mail arrives, read the whole thread with your Slack tools before
you act, because the summary is only an excerpt. Remove the monitor once
the reply settles the wait.

The check uses the person's Slack login from where Pi keeps it and sends it
only to slack.com. Never put a token into a monitor or a command. If the
check fails with "no Slack login", ask the person to sign in to Slack in
Pi.\n`
