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
- A prep queue for the refinement scope that specs tickets one at a time: each
  ticket ends with a spec and its open questions written where Brian will see
  them at the meeting.
- An agent may propose splitting a ticket or moving it to another project.
  Brian takes each proposal (the tracker changes only on his press), through
  Backlog's own verbs.

**Day: act on the meeting.**
- Day recognises a refinement meeting on the calendar in station code (a
  title pattern, like standup), and before it starts asks Backlog to prepare
  through a request (Day never touches Linear).
- The assistant proposes a prep block before the meeting on the timeline;
  progress shows on that block in Backlog's own words.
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

## Open questions for Brian (built with the stated default until answered)

1. **Scope.** Which tickets are in a refinement? *Default: the next cycle's
   tickets plus unscheduled tickets in projects Brian marks for refinement (a
   setting); grouped by project.*
2. **How prep is specced.** Background drafts, spec conversations, or both?
   *Default: the background spec lane drafts every ticket (held as drafts for
   Post, not posted); tickets whose draft has open questions get a "Spec with
   me" row in Needs you.*
3. **Where the prep lives.** *Default: the spec stays a Linear comment (as
   today); the per-project summary is a Backlog page section and a Day row that
   opens it.*
4. **Timing.** *Default: Day asks Backlog to prepare 24 hours before the
   meeting (a setting), and the assistant proposes a one-hour prep block the
   morning of the meeting.*
5. **Recognising the meeting.** *Default: an event whose title matches
   `/refinement|grooming/i` (a Day setting).*

## Comments

2026-10-01 — Brian asked whether the grooming/refinement feature existed and,
since it does not, asked for this ticket and a separate PR built by its own
agent, stacked on tend#449.
