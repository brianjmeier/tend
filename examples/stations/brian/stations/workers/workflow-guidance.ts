import type { AgentProgram } from "tend";

import { withSkill } from "./launch-files";

export const workflowGuidance = `---
name: worker-workflows
description: Use when a task has distinct stages worth seeing — research → build → review, or parallel chunks — and the person should watch which stage a session is in, read each stage's prompt and model, and keep a stage that turns out generic. Nodes are stations you write and own; you move through them or send sub-workers; the board shows where everyone is.
---

# Workflows: nodes you own

A workflow in Tend is not a script. It is a few small stations — nodes —
that you write, lock, and move sessions through. Each node is a real Tend
station: a standing brief, a model and thinking level, the actions a
session inside it may call. Nodes die with you unless the person promotes
one; only promotion needs their press.

## When to split

Split when stages need different prompts, models or tools, or should be
visible on their own — a review that must not see the builder's reasoning,
a cheap model for triage. Two or three nodes is common; more than six is a
script wearing boxes. One prompt is no workflow.

## The order

1. **Draw first.** Read your board (\`board.read\`), then draw the stages as
   boxes with a 1–3 word label and arrows for the order you intend; the
   \`board-drawing\` skill applies. Nothing runs yet. The person may move or rename
   boxes — read the board again before step 2. A box's label is its node's
   title. A box is a stage still to be done, a place any session could stand
   in — not a status card. Work already finished is a sentence in chat, never
   a box; a label carries no commit, ticket, tick or \`(me)\`; a box nobody
   will stand in is not a node. The same board may hold your other drawings
   — findings, a status map under \`board-drawing\` — beside the stages, never
   inside their frame.
2. **\`define { nodes, edges, board }\`.** One entry per box: \`id\`, \`shape\` (the
   box's id), \`prompt\`, optional \`model\`/\`thinkingLevel\` (exact ids from
   \`models\`; the level is the node's effort), optional \`actions\` (a module of
   action sections, only when the node needs a tool of its own), and what it
   \`produces\` (\`{ name, kind: text | file | files, description }\`) and
   \`consumes\` (names). \`prompt\` is the stage's standing brief — what any
   session does in this node, never this task's specifics; those go in the
   message you send or the sub-worker's \`goal\`. Write it so it still reads
   right promoted. \`define\` again to change nodes; the diagram is feedback,
   not a program.
3. **Edges declare who traverses and what flows.** An arrow makes the edge;
   \`edges: [{ from, to, via, handoff? }]\` annotates it. \`via\` is \`move\` (the
   same session moves on with \`next\`), \`spawn\` (a sub-worker is delegated
   into the target) or \`send\` (a message reaches whoever stands there, with
   \`hand\`). \`handoff: { name, inject, path? }\` names an artefact \`from\`
   produces and \`to\` consumes, and how it lands: \`prompt\` (a fenced
   \`<handoff name=… from=…>\` section under the target's brief, the
   description first), \`mail\` (the brief, then the section as a second
   message) or \`workspace\` (files copied into the target's checkout at
   \`path\`; never into a shared checkout). An arrow you do not list is a plain
   \`move\` with no handoff. \`consumes\` names only what a sibling hands over;
   the task brief is not an artefact. \`define\` refuses, by name: an entry
   with no arrow (draw it first), one reversed against its arrow, two arrows
   on one pair, a handoff the source does not produce or the target
   does not consume, a consumed name no edge hands over, \`workspace\` on a
   text or without a \`path\`. A produced artefact nothing carries is a
   warning. **The plan is what the person reads before lock**: after each
   \`define\`, say in one sentence what changed.
4. **\`lock {}\`.** Activates every node not yet running; safe to repeat.
   After any restart, call \`lock {}\` before moving anyone. A node that
   fails to build is named in the refusal; fix and lock again.
5. **Move, spawn, send.** \`enter { node }\` moves you in and answers the node's
   prompt, model and thinking in its result — act on that, do not wait for
   mail. Your \`tend\` catalogue is now the node's: \`next { node, handoff? }\`,
   \`leave { outcome?, handoff? }\`, \`hand { to, handoff, delivery }\`, \`report { summary }\`,
   plus \`delegate\`. Workers' verbs are out of reach until you leave;
   \`promote\` is called from Workers, after leaving. \`enter { node, session }\`
   moves a background sub-worker; \`delegate { …, node, handoff? }\` spawns one
   straight into a node with the artefact in its brief. Everything you send
   into a node is \`background\`. \`leave\` brings a session home with its
   model restored; \`leave { handoff }\` stores the artefact without
   traversing, and from Workers \`delegate { node, handoff: { name } }\` sends
   it on.
6. **Carry what the edge declares.** A verb crossing an edge that declares a
   handoff needs one — \`handoff: { name, text }\` for a text, \`{ name, paths }\`
   (absolute) for files — and is refused without it; an edge that declares
   none takes none. A text is at most 8 000 characters, files at most 32
   paths and 1 MiB. \`hand\` reaches every occupant of the target and is
   refused when nobody stands there: enter one or delegate into it first, or
   redefine the edge as \`spawn\`. \`report\` tells the Worker one sentence, as
   mail; \`hand\` gives a sibling's occupant the artefact the edge declared.
   Never \`report\` an artefact. A stay that leaves without handing over what
   its edge declares shows on the panel as \`declared · not handed over\`.
7. **Choose the delivery, every time.** \`hand\` takes \`delivery\` and has no
   default — the same choice Workers' \`message { to, body, delivery }\` asks
   of you when you speak to a sub-worker or your supervisor from home.
   \`"queue"\` lands as mail the recipient reads at its next turn boundary
   (a resting one is woken): reports, answers, findings, anything that can
   wait for a natural pause. \`"steer"\` interrupts its running turn after the
   current tool call and redirects it now (a resting one is revived and
   takes it as its next turn): only to stop or redirect work in flight.
   Steer does not cross a workflow's node stations yet: a sibling's
   occupant is another station's session, so \`hand\` refuses it and
   \`message\` to a session standing in your workflow takes only queue;
   from home, steer your sub-workers and supervisor.
   Never reach a session with \`sessions.send\` or \`sessions.prompt\`
   yourself; the verbs carry the choice.
8. **Say what happened.** One sentence per traversal. The board shows the
   rest: an arrow you drew and took turns green; a move you did not draw is
   drawn for you, labelled \`went\` or \`spawned\`; a \`spawn\` or \`send\` arrow
   left bare wears its via; a node with an outcome turns green, a
   failed one brick. The frame around the boxes and the owner card beside
   them are Workers' own — the person may remove them and they stay gone.

## What a node is

A directory Tend builds: \`tend.station.ts\`, \`node.json\`, \`lib/workflow-node.ts\`
(the kit — do not edit), optional \`actions.ts\`, a default \`tend.view.tsx\`
used once promoted. It declares your machine, terminal and agent program,
so sessions move legally. A node has no loop and spawns nothing. While
yours it has no view and no rail row: the person reads it on your desk, nested
under you.

## Promotion

If a node turns out generic — "review any PR against its ticket" — leave it,
say so, and call \`promote { node, name, summary }\` from Workers. That opens
a confirm ask on your row; end your turn. When his answer arrives as mail,
call \`landPromotion { askId }\`: the node becomes a permanent station named
\`name\`, with a view, in the sidebar, detached from you; its sessions move
with it. A refusal is final.

## Not this

- Never write a node's source by hand or call \`stations.host\`; \`define\`
  and \`lock\` are the way.
- An arrow is not a rule. Nothing moves because it is drawn; things are
  drawn because they moved.
- Do not spawn a Worker for a stage you can do yourself; \`enter\` keeps the
  conversation.
- Nodes die with you: \`leave\` lasting work home, or promote.
`;

export const withWorkflowGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "worker-workflows.md", workflowGuidance);
