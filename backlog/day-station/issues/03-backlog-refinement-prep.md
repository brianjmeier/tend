# DAY-03 — Prepare backlog refinement: Backlog by project, specs one by one, Day acts on the meeting

ID: DAY-03
Status: ready-for-agent
Type: feature
Priority: alpha
Created: 2026-10-01
Blocked by: tend#449 (Day assistant, requests between stations, calendar triggers, Needs you)
Spec: [Day station plan](../plan.md)

## Problem

Brian prepares for his backlog refinement meeting by splitting work into
Linear projects, reading the backlog by project instead of by sprint, and
speccing tickets one by one so each arrives at the meeting with a spec and its
open questions. None of this is built. What exists today is only pieces:

- Backlog's projection carries projects with their tickets, and its filter can
  narrow to one project, but the page groups by status within a cycle, never
  by project.
- Backlog has a `split` verb, a background spec lane, and (tend#449) a spec
  conversation with Brian, one ticket at a time.
- Day reads the calendar, and station code recognises a named meeting by its
  title (the standup pattern, plan v51).

## Outcome and acceptance

**Backlog: a refinement view and a prep queue.**
- A way to read the backlog by project rather than by sprint: projects as
  groups, each with its tickets and their spec state (`none · speccing ·
  specced`), blockers and open questions.
- A prep for the refinement Brian scopes: one agent per project (sub-agents
  per ticket where useful) that Brian specs with in conversation, and one
  presenting agent; each ticket ends with a spec and its open questions, and
  each agent's board shows its project visually.
- An agent may propose splitting a ticket or moving it to another project.
  Brian takes each proposal (the tracker changes only on his press), through
  Backlog's own verbs.

**Day: act on the meeting.**
- Day recognises a refinement meeting on the calendar in station code (a
  title pattern, like standup) and reminds Brian several times beforehand,
  spaced by how heavy the speccing looks; Brian starts the prep, and Day then
  asks Backlog to set it up through a request (Day never touches Linear).
- The assistant may propose prep blocks on the timeline; progress shows on
  them in Backlog's own words.
- Anything that needs Brian before the meeting (an open question, a proposed
  split) is a Needs you row in Backlog's group with a hop to the agent or
  conversation involved.
- At the meeting: one summary per project (what is specced, what is open, what
  was split), reachable from Day and from Backlog.

**House rules that apply.** Collaboration (each station exposes what the other
needs, never grants on another station's verbs); Tend core learns nothing
about refinement; the refusal-audit rule (a blocker becomes an attention row
plus an agent that can resolve it, not a dead end); nothing outward without
Brian's press; tests first; screenshots of the Backlog view and Day's prep
block in light and dark.

## Brian's answers (2026-10-01)

1. **Scope: Brian decides each time.** No automatic scope. Starting a prep
   asks him which projects (and tickets) are in this refinement; the choice is
   recorded on the prep.
2. **Agents, not a background lane.** One agent per Linear project (at least),
   possibly with sub-agents per ticket, plus one general agent that helps Brian
   present at the refinement meeting. Brian specs each project by talking to
   that project's agent himself. The project agents use Backlog's verbs to
   write specs, splits and project moves (his take on anything that changes
   the tracker stays his press).
3. **Where the prep lives: Linear and Tend, visually.** Linear projects and
   tickets stay the source of truth, and each agent's board, files and
   conversation hold the working material so Brian can organise it visually
   (Tend prefers visual over prose). The presenting agent's board is the
   meeting's material.
4. **Timing: reminders, Brian starts it.** Day does not start prep by itself.
   Ahead of the meeting it reminds Brian several times, spaced by how heavy the
   speccing looks (the number of tickets and projects not yet specced), and he
   decides when to start.
5. **Recognising the meeting:** a Day setting; the meeting is currently titled
   "Sprint Grooming", so the default matches that title (`/sprint grooming/i`).

6. **After the meeting: the Fireflies transcript turns grooming into planning.**
   The meeting is recorded in Fireflies. Once the transcript is available, the
   presenting agent reads it (Fireflies is an MCP already set up in Brian's
   program config, like Moneta) and turns what was decided into proposals Brian
   takes: ticket updates and specs, cycle and project assignments, estimates,
   splits, new tickets, plus the action points people took. Each proposal goes
   through Backlog's verbs (tracker changes stay his press); action points for
   Brian become Later rows or Day blocks through Day's assistant proposals. The
   presenting agent's board shows the result next to the prep it presented.

## Comments

2026-10-01 — Brian asked whether the grooming/refinement feature existed and,
since it does not, asked for this ticket and a separate PR built by its own
agent, stacked on tend#449.

2026-10-01 — Brian answered the five questions (above): he scopes each time;
per-project agents he specs with plus a presenting agent; Linear plus each
agent's board/files/conversation, visual first; reminders, he starts it.

2026-10-01 — Brian: the meeting's Fireflies transcript feeds back to turn
grooming into proper planning; there are always useful action points in it
(answer 6).

2026-10-01 — PR #454 follow-ups, Brian: a project agent's spec goes straight
through once he agrees in conversation (Post stays for splits, moves and
planning fields); proposals on one ticket stack; no per-ticket sub-agents yet;
Start prep picks several projects at once (multi-select menu choice);
previous/current/next cycles are enough. Others' action points: open.
Others' action points from grooming: on the presenting agent's board, and, when one maps to a ticket, a proposed comment on that ticket naming the owner (Posted by Brian). Grooming may reassign any ticket to any member, as a proposal he Posts.
