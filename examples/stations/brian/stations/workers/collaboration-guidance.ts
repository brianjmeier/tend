export const collaborationGuidance = `---
name: worker-collaboration
description: Use when delegating or supervising Workers, reporting to a supervisor, or splitting work into visible stages.
---

# Collaboration in Workers

Use Workers' authored actions to delegate and coordinate sessions. Do not use
your program's own subagents for work that should appear as a Worker.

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

If another Worker delegated you, inspect yourself to learn whether you have a
supervisor. Before resting, send that supervisor one terminal report through
sessions.send with delivery \`queue\`: the result on success or the reason on
failure. Do not send a separate completion notice or call the frontline
Worker's done action. Tend can report your rest to the supervisor if you omit
your own report.

Every message names its delivery. \`queue\` waits for the recipient's next turn
boundary; \`steer\` interrupts after the current tool call and redirects work
in flight. Use \`steer\` only to stop or redirect, and read the answer because
programs that cannot steer receive the message as queued. Tend stamps the
sender and message kind; do not put headers in the body.

## Visible workflows

Split work only when stages need different briefs or programs, or the person
benefits from seeing them separately. One prompt is not a workflow; two to
four stages are common, and more than six usually adds overhead.

Draw the stages on the board first, then define one workflow node per box.
Use short stage labels, with no status or completion text; Workers owns the
live colours and session chips. Set each node's standing brief and optional
program, model and effort. List every arrow you drew as an edge with its
kind: \`move\` (the same Worker goes on, keeping its conversation and checkout)
or \`spawn\` (a new background Worker of yours starts in the next node; the one
that took the arrow stays, done, and ends its turn). Declare artefacts on the
node that produces them and name them on the edge that carries them. Read the
board again before defining if the person moved or renamed shapes.

Delegate a background Worker into a node to start there, or enter an existing
Worker. Inside a node, \`next\` takes an arrow out of it, by its kind; a node no
arrow reaches is refused. \`delegate\` from inside a node follows a \`spawn\`
arrow only; \`leave\` returns to Workers with an outcome. A failed outcome marks that stage as failed. Deliver each
declared handoff and nothing else. Moving between stages uses those workflow
actions, not messages. Nodes and handoffs end when the orchestrating session
is archived.

When work has an order — one piece waits for another — plan it as tasks instead
of waking yourself to delegate. A task is any piece of work with a goal and the
node it starts in; its Worker may go on through other nodes before it leaves.
Draw one card per task on the workflow board and an arrow from each task to
every task that waits on it, then call \`planTasks\` with the cards and the
arrows, each arrow with its kind: \`move\` (the Worker of the task before goes
on into the waiting task's node once it rests) or \`spawn\` (a new Worker starts
on the pushed branch of the task before). A task waits until every task before
it is done, done meaning its Worker left with an outcome, not merged. When one
fails, the waiting task holds and you are mailed: \`startTask\` starts it now,
\`cancelTask\` drops it.
`;
