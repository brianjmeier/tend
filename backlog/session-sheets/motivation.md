# Visual pairing with the agent

Brian’s governing motivation, 2026-09-05. This direction applies to session
sheets, board evidence cards and the agent skills that make them useful. It
supersedes any reading of the design artifact that prevents this interaction.

## Why we are building this

Help the human and agent pair on engineering work through a shared board.
The human stays involved in the reasoning, tradeoffs and code as the work
develops. Move from a long prompt followed by excessive delegation toward a
conversation where both participants can point, draw, prototype and write code.

The board carries the high-level discussion and gives both people a place to
point to an idea. The agent can answer in chat, draw on the board, show code
and ask what the human thinks, or build a browser prototype to make an idea
concrete. The human can also write code and point to it on the board. These
are ways to communicate engineering ideas, not just outputs to approve after
an agent has completed the work.

## Required experience

- Keep the board visible and usable while discussing a browser prototype or
  code. Merely switching between mutually exclusive board/file/page tabs does
  not satisfy the goal. Decide responsive and detached layouts around this
  requirement, including an honest supported experience on narrow screens.
- Both participants can initiate an idea, choose a reference and respond to
  each other’s contributions. Preserve their distinct selections and show
  what accompanies a message; a selection does not authorize an edit or spawn.
- Human-authored code is a first-class contribution. Brian selected lightweight
  file editing with LSP autocomplete and syntax highlighting, without snippets.
  Provide a complete path from that code to an exact board reference the agent
  can read and discuss. External editor handoff may supplement the shared editor.
- Code ranges, page elements and board shapes retain an explicit connection
  to the question being discussed. The human should not have to restate the
  whole prompt whenever the conversation changes medium.
- Help the human steer consequential engineering choices before the agent
  proceeds far past them. Ask for focused feedback at useful decision points;
  do not turn every mechanical action into a permission checkpoint. Honor a
  request to delegate when that is what the human wants.

## Agent skills are part of delivery

Correct primitives are necessary; agents also need shipped, discoverable skills
that teach when and how to use them for pairing. Develop this guidance alongside
each primitive, then prove the integrated behavior in SS-05. A command reference
alone does not meet this requirement.

Teach the agent to read the shared board and current selection before acting;
choose chat, a diagram, code or a runnable prototype to make the next point;
show the smallest useful example; invite specific feedback; incorporate the
human’s drawing or code; and keep the shared discussion coherent as it evolves.
Teach exact referencing, current-versus-stale evidence, tool limits and graceful
fallbacks. Avoid needless redrawing, taking over the human’s focus or substituting
an autonomous plan-and-execute workflow for the requested pairing conversation.

Agent behavior belongs in skills and authored workflows. Core supplies neutral
primitives through the shared SDK and does not infer engineering intent from
arbitrary draws, impose a workflow, or add a separate agent-only implementation.

**No forks → configuration.** The human must be able to choose and change this
behavior and its UI without changing Tend source. Pairing guidance must be
selectable and replaceable user configuration; installing or updating Tend
must not overwrite user-owned guidance. Contexts under their current definition
need not own every preference. See the [configuration proposal](../configuration/spec.md).

## Demonstration that proves the goal

1. The human sketches an engineering question on the board and points to a part.
2. The agent reads that reference, discusses a tradeoff and shows a small browser
   prototype while the board remains visible.
3. The human points to the prototype and the board; the agent adjusts the idea
   and shows a relevant code range to ask for the human’s view.
4. The human writes a different code fragment and points to it on the board.
5. The agent reads that exact contribution, compares the alternatives and
   revises the prototype or proposed code in response to the discussion.

Success means both participants can follow and influence the reasoning through
these transitions. Prove that the installed agent skills lead to this behavior,
not merely that every tool call succeeds. Record where context, control or shared
understanding is lost and repair the relevant primitive or guidance.

## Collaboration and reference

Codex and Fable 5.1 will build this together, with access to the
[design artifact](https://claude.ai/code/artifact/d4b7f42e-a83f-40cd-a354-b28707a8ff73?org=349ce479-cb17-468c-9749-7b605e085cc3).
The artifact supplies visual proposals; Brian’s motivation above governs how
those proposals are evaluated. Architecture, layouts and editing technology
remain decisions to resolve together.
