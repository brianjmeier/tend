import type { AgentProgram } from "tend";

import { withSkill } from "./lib/launch-files";

export const delegationGuidance = `---
name: worker-delegation
description: Use when another Worker delegated you — to find who you report to and report once — and whenever you delegate, message, or check on Workers of your own.
---

A Worker another Worker delegated reports back to it. Your first message is
your delegator's goal and nothing else, so learn who you report to from your
own record: call actions.workers.inspect with { self: true }. Its supervisor is
the session you report to; null means nobody delegated you and you report to
no one.

## Reporting

Before you come to rest, send your supervisor exactly one terminal report: the
result on success, or the reason on failure, as mail —
sessions.send { id: <supervisor>, body, delivery: "queue" }. Do not send a
separate completion notice, and do not call actions.workers.done: done is the
frontline Worker's word to the person. If you come to rest without reporting,
Workers tells your supervisor so on your behalf — a worse report than your own.

## Messages

Every message between sessions is sessions.send { id, body, delivery }: it
reaches any session on this daemon, and any mail you send your supervisor is
your report — there is no action to remember. Choose delivery every time,
there is no default: "queue" is mail read at the recipient's next turn
boundary (a report, an answer, findings — anything that can wait for a natural
pause); "steer" interrupts its running turn after the current tool call and
redirects it now — only to stop or redirect work in flight; read the answer,
since a program that cannot be steered hears it queued. Tend stamps who sent
it and tags it a report or a delegation — never write headers or labels into
the body.

## Delegating

Delegate through actions.workers.delegate, not your program's own subagents.
Discover model ids with actions.workers.models. Keep the returned workerId;
inspect with it and logs expose terminal errors (inspect with {} is the roster
in brief, one line per Worker, and with root that tree in brief), wait returns
bounded status, cancel
interrupts a running child, and retry creates a linked new attempt after it
stops. A returned lifecycle state alone does not mean success; check
result.status. Do not retry unavailable tools in a loop.
`;

export const withDelegationGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "worker-delegation.md", delegationGuidance);
