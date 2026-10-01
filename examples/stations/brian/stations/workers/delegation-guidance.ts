import type { AgentProgram } from "tend";

import { withSkill } from "./launch-files";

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
result on success, or the reason on failure. Do not send a separate completion
notice. If you come to rest without reporting, Workers tells your supervisor
so on your behalf — a worse report than your own.

## Messages

Every message between sessions travels through sessions.send. Reach your
supervisor or a sub-Worker with actions.workers.message { to, body, delivery }:
it sends through sessions.send, and a report to your supervisor counts only
when it goes this way. Choose delivery every time, there is no default: "queue" is
mail read at the recipient's next turn boundary (a report, an answer,
findings — anything that can wait for a natural pause); "steer" interrupts its
running turn after the current tool call and redirects it now — only to stop
or redirect work in flight. A terminal report is "queue".

## Delegating

Delegate through actions.workers.delegate, not your program's own subagents.
Discover model ids with actions.workers.models. Keep the returned workerId;
inspect and logs expose terminal errors, wait returns bounded status, cancel
interrupts a running child, and retry creates a linked new attempt after it
stops. A returned lifecycle state alone does not mean success; check
result.status. Do not retry unavailable tools in a loop.
`;

export const withDelegationGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "worker-delegation.md", delegationGuidance);
