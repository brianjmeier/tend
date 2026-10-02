import type { AgentProgram } from "tend";

import { withSkill } from "./lib/launch-files";

export const workflowGuidance = `---
name: worker-workflows
description: Use when a task has distinct stages worth seeing — research → build → review, or parallel chunks — each best done by its own sub-Worker, possibly on a different program (Claude Code, Codex, OpenCode, Pi). You orchestrate from Workers; the stages are boxes on your board the person watches live and taps into.
---

# Workflows: stages on your board, sub-Workers in them

A workflow is not a script. It is your board: a box per stage, arrows for
the order you intend, and your sub-Workers standing in the boxes while they
work. Each box becomes a node — a small station of yours with a standing
brief and the program, model and effort a sub-Worker starts on there. The
person sees every stage's state on the board and taps any box or chip to
open the Worker in it. You stay in Workers and orchestrate; you never
stand in a node yourself.

## When to split

Split when stages need different briefs or programs, or should be visible on
their own — a review that must not see the builder's reasoning, Codex for a
build and Claude Code for its review, a cheap model for triage. Two to four
nodes is common; more than six is a script wearing boxes. One prompt is no
workflow: do it yourself.

## The order

1. **Draw first.** Read your board (\`board.read\`), then draw the stages as
   boxes with a 1–3 word label and arrows for the order you intend; the
   \`board-drawing\` skill applies. No status and nothing finished in a label:
   Workers colours the boxes as the work moves. The person may move or rename
   boxes — read the board again before step 2.
2. **Define.** \`defineWorkflow { board, nodes, edges? }\`: one node per box —
   \`id\`, \`shape\` (the box's id), \`prompt\` (the stage's standing brief,
   written so it reads right for any task), and when it should differ from
   yours, \`program\`, \`model\` (from \`models\`) and \`thinkingLevel\`. A node
   that hands something on declares it in \`produces\`; an arrow that carries
   it says so in \`edges: [{ from, to, handoff: { name, path? } }]\` — \`path\`
   puts handed-over files into the receiver's own checkout.
3. **Start work.** \`delegate { role: "background", goal, node, workspace }\`
   starts a sub-Worker in that node on the node's program, model and effort;
   it moves in when its session lands and reads the node's brief. The goal is
   this task's specifics. A sub-Worker you already have goes in with
   \`enter { node, session }\`. Several sub-Workers may stand in one node —
   fan a chunked build out that way.
4. **Inside a node** (what your sub-Workers do): \`next { node, outcome,
   handoff? }\` moves on along an arrow, keeping the conversation and its
   program; \`delegate { role: "background", goal, node, handoff? }\` starts
   another sub-Worker in the next node instead, on that node's program;
   \`leave { outcome }\` comes home to Workers and tells you. An outcome that
   starts with “failed” marks the stage failed on the board.
5. **Change it** by calling \`defineWorkflow\` again with the whole list. A
   node nobody stands in may be dropped; a node's brief, program or model may
   change while someone stands in it.

## Rules

- A \`next\` keeps the Worker's program — a conversation never changes
  program. To hand a stage to a different program, \`delegate\` into that node
  with the artefact the arrow carries, then \`leave\`.
- A node's brief and every handoff arrive as mail through sessions.send,
  tagged \`brief\` or \`handoff\` by Workers.
  Moving between stages is \`next\`, \`enter\`, \`delegate\` and \`leave\` —
  never a message.
- Hand over what the arrow declares, every time, and nothing it does not.
  The task brief is not an artefact.
- The board is the person's view of the work: never write status into box
  labels, never move or resize their boxes. Workers owns the colours, the
  links, the chips under a box, the frame and the orchestrator card.
- Your workflow dies with you; its nodes and handoffs go when you are
  archived.
`;

export const withWorkflowGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "worker-workflows.md", workflowGuidance);
