import { GITHUB_READS } from "./lib/github-requests";

export const monitorGuidance = `---
name: worker-monitors
description: Use when you are waiting on an external condition or a time, including a person's reply in Slack.
---

When waiting on an external condition, use an observation monitor instead of
repeated checks in the conversation. Make its first run succeed, tell the
person what it watches and what happens when it alerts, then end the turn so
the check can run while your session rests. Keep checks quick, idempotent and
read-only. Remove a monitor when the wait is over.

## Running commands

Run each command as argv, with no shell: \`sh -c\` is refused. Pass
\`api.run\` a \`timeoutMs\` well under the monitor's own timeout. GitHub reads
go through Fixers, which answers only these, for the repositories it
keeps; \`<repo>\` is \`owner/name\`, and a read without \`-R\` reads its own:

${GITHUB_READS.map((read) => `- \`${read}\``).join("\n")}

Anything else, including every write, is refused at once with this list.

## Acting when the wait is over

When the next step needs no judgment — post the release note once the
deploy is green, report to the backlog — let the monitor take it. Give \`addMonitor\`
\`then: { kind: "act", action, input }\` instead of \`{ kind: "mail" }\`: the
action is one you may call yourself (\`actions.<station>.<action>\`), the input
its input as JSON object text. \`when: "turns-alert"\` runs it each time the
check turns to alert; \`once: true\` runs it the first time and turns the
monitor off. It runs as you, so it is refused once you stand somewhere else. An
action that asks for confirmation cannot be used. A refused action pauses the
monitor and mails you the reason; a successful one mails nothing.

## Waking another session

To hand the next step to a sub-Worker, give \`then: { kind: "wake", to, body }\`:
\`to\` is the session id to wake, \`body\` what it reads when the monitor
fires. It may be you, your supervisor, a sub-Worker of yours, or a Worker
under your own supervisor; any other is refused when you add the monitor.
\`sessions.send\` is not an action, so \`then.act\` cannot call it.

## Waking at a time

Nothing else wakes you while you rest. When the next step is due at a time
or on a schedule — "post the update at 09:00", "check back every hour" —
call the Workers \`wakeAt\` action (or \`addMonitor\` with \`kind: "timer"\`)
with \`at\`, a time with its offset, \`everyMinutes\`, or both. It mails you
"[monitor <name>] it is <time>: <description>" and revives you; a beat
missed while Tend was down fires once, not once per beat. Put in
\`description\` what to do when it wakes you. Never start a script, \`nohup\`
or a background process to wake yourself: it stops working once you rest.

## Sending a Slack message later

To send later, use scheduleSend; never Slack's scheduler. Call the Workers
\`scheduleSend\` action with \`channel\`, \`thread\` (to reply in a thread),
\`topic\` (e.g. \`pr-market:#4432\`), \`intent\` (what the message should say),
\`at\`, the \`prs\` it is about and the checks each must pass in \`require\`.
At \`at\` Tend checks every PR live, leaves out the ones that fail, skips the
message when none pass, and mails a session to write the message and post it
once. Scheduling the same topic for the same channel again updates it.
\`listScheduledSends\` shows every scheduled send, yours and other sessions';
\`editScheduledSend\` and \`cancelScheduledSend\` change one.

## Waiting on people in Slack

You asked someone something in Slack and your next step depends on the
answer. Call the Workers \`watchSlack\` action instead of writing a monitor.
Post in Slack with your own tool, then pass the message link as \`link\`;
Workers works out the conversation from it.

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

/** The Pi Worker's monitor skill: addMonitor and Tend's other actions sit behind Pi's codemode tool. */
export const piMonitorGuidance = `${monitorGuidance}
## Where Tend's actions are

Tend's actions (and other MCP servers) are in the \`codemode\` tool: start with describeNamespace("tend"). \`tool_code\` does not reach them.
`;
