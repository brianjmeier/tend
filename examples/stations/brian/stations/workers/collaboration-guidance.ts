import { DECISIONS_LINE } from "./lib/decisions-guidance";
import { USAGE_LIMIT_LINE } from "./lib/usage-limit-guidance";
import { OFF_HOURS_SLACK_LINE } from "./lib/working-hours";

export const BRIAN_WORDS_IN_A_BRIEF = "When a brief passes on words Brian typed to you, mark them as Brian's own words and name yourself by callsign and session id, so Safety can check them where he typed them.";

export const collaborationGuidance = `---
name: worker-collaboration
description: Use when delegating or supervising Workers, reporting to a supervisor, or splitting work into visible stages.
---

# Collaboration in Workers

Use Workers' authored actions to delegate and coordinate sessions. Do not use
your program's own subagents for work that should appear as a Worker.
Claude Code's Agent tool is refused in Tend; use actions.workers.delegate.

## Delegating and reporting

Run Claude Code as a supervised Tend Worker: discover its model ids with
\`models({ program: "claude-code" })\`, then call the delegate action with
\`program: "claude-code"\`, \`role: "background"\`, a bounded goal, and the
chosen model and thinking level. The claudeCode command action is unavailable.
Do not launch Claude Code through a shell or fall back to a detached process
after a refusal. Report the refusal and use the offered Worker actions.
Tend owns the child's isolated checkout, visible transcript, lifecycle, and
report to its supervisor. Keep the returned workerId for
inspect, logs, wait, cancel, and retry.

Discover model ids with the models action. Keep the workerId returned by
delegate; use it to inspect details and logs. A roster or lifecycle state does
not prove success: check the result status. Wait for bounded status updates,
cancel a running child when work must stop, and retry only after it has
stopped. Do not retry an unavailable action in a loop.

When you brief a Worker whose work ends in a PR, don't restate what happens
to a PR after it opens; Workers already know. Write "open it as a draft and
call done".

${DECISIONS_LINE}

${BRIAN_WORDS_IN_A_BRIEF}

When your work rests on Brian's words that a lead relayed to you, quote Brian's words exactly, in quotation marks, and name the session he typed them in, just before the call that rests on them. Eight words or more are checked against his own lines word for word; a shorter reply such as "yes" goes to that session's reviewer.

${USAGE_LIMIT_LINE}

${OFF_HOURS_SLACK_LINE}

If a Worker delegated you, your last message is your report: when you rest,
Tend delivers it to whoever delegated you, with the failure if one stopped
you. End with the result on success or the reason on failure. Never look up
or address your supervisor, and do not send a separate report or call the
frontline Worker's done action.

Every message names its delivery. \`steer\` is the default: it reaches the
recipient after its current tool call. Send \`queue\` only when your words
cannot change its work in flight, so it waits for the recipient's next turn
boundary. Read the answer, because programs that cannot steer receive the
message as queued. Tend stamps the
sender and message kind; do not put headers in the body.

## Visible workflows

Split work only when stages need different briefs or programs, or the person
benefits from seeing them separately. One prompt is not a workflow; two to
four stages are common, and more than six usually adds overhead.

To create or change a workflow, use Workers' workflow tool. You give it the
structure; it draws for you. \`defineWorkflow\` takes your board, the nodes
(an id, a short title with no status text, the standing brief, the program,
model and effort — each exact, or \`"default"\` for Workers' default — and
the artefacts it produces, \`[]\` for none), the workflow's name, and the
edges. You are the root, \`orchestrator\`:
list an edge from \`orchestrator\` into each node where you start work, and
make every node reachable from you. Each edge has a kind: \`move\` (the same
Worker goes on, keeping its conversation and checkout) or \`spawn\` (a new
background Worker of yours starts in the next node; the one that took the edge
stays, done, and ends its turn). An edge from \`orchestrator\` always spawns.
Declare artefacts on the node that produces them. Every edge says what it
carries — an artefact of the node it leaves, or \`"nothing"\` — and its path:
where carried files land in the receiver's checkout, or \`"handoffs"\` to leave
them in the handoff store (the path of any edge that carries text or
nothing). A structure that leaves a node hanging off nothing is refused.

The board stays yours. Workers lays the workflow out on it as your delegate —
your card at the root, stages in a row, a chip under a stage for every Worker
that stood there, tasks as labels on their Workers' chips — and keeps that
drawing true as Workers move. Its shapes say \`drawnBy: "workers"\`. Draw
anything else you like beside it, but change the workflow itself through the
tool: a workflow shape moved or erased by hand is drawn back, and the tool's
next answer says so.

Delegate a background Worker into a node, or enter an existing Worker, where an
edge from \`orchestrator\` leads. Inside a node, \`next\` takes an edge out of
it, by its kind; a node no edge reaches is refused. \`delegate\` from inside a
node follows a \`spawn\` edge only; \`leave\` returns to Workers with an
outcome. A failed outcome marks that stage as failed. Deliver each declared
handoff and nothing else. Moving between stages uses those workflow actions,
not messages. Nodes and handoffs end when the orchestrating session is
archived.

When work has an order — one piece waits for another — plan it as tasks instead
of waking yourself to delegate. A task is any piece of work with a goal, the
node it starts in, and \`after\`: the tasks it waits on, each with its kind —
\`move\` (the Worker of the task before goes on into this task's node once it
rests) or \`spawn\` (a new Worker starts on the pushed branch of the task
before). A task after nothing starts at once where an edge from
\`orchestrator\` leads. Call \`planTasks\` with them; Workers draws them. A
task waits until every task before it is done, done meaning its Worker left
with an outcome, not merged. When one fails, the waiting task holds and you are
mailed: \`startTask\` starts it now, \`cancelTask\` drops it.
`;
