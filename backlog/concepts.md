# What is Tend's, and what is yours

A note on vocabulary, written 2026-09-10 from Brian's clarification, because
several tickets read as if *decoupling Tend from a personal setup* meant
*Tend has no concepts of its own*. It does. This page says which ones, so a
ticket can be about the right thing.

## Station is the word

Brian chose **station** on 2026-09-26 for this Tend concept everywhere: UI,
SDK, authored files, internal code and folders. A station is a place that owns
workers and can run on a machine; users write which stations exist and what
they do. `context` remains the right word for an LLM's context window and for
React context. Existing `contextId`, `defineContext`, `tend.context.ts` and
`contexts/` spellings are migration inputs, not alternative product names.
[ST-28–ST-34](stations/spec.md#station-vocabulary-migration) stage the change
without losing saved sessions or breaking the installed setup.

The six sentence tests from [ST-02](stations/issues/02-the-name.md) are:
"move this worker to another station"; "install a station" and "switch a
station off"; "this station's agent is at 41% context"; "the station decides
the tools, loop and arrival"; a cold explanation to an AI engineer; and
`defineStation` with **Stations** in the sidebar. The word must work in all
six places without an extra synonym.

> A worker is a frontend concept, even though the worker's context is not in
> Tend's own configuration for my setup. … There is a concept of a worker
> inside Tend. That's why the SDK allows you to move a worker to another
> context, for example, because a worker and a context are concepts from
> inside Tend, regardless of any user configuration.

The quote records Brian's 2026-09-10 wording; the chosen term is station.

## Tend's own concepts

These exist whether or not anybody has written a station. Tend implements
them, ships them, and may name them in its own code, tests and docs.

- **A station** — the place sessions live in and move between.
- **A worker (a session)** — *the unit that holds an agent and the chat
  interface.* A worker belongs to a station, can be moved to another one, can
  be archived, revived, renamed. The SDK's `sessions.move` is the proof that
  this is Tend's concept and not an authored one: nothing user-written would
  be allowed to define what it means to move a worker between two stations.
- **The conversation surface** — the transcript and **the composer**. Tend
  provides these; a station does not build a chat.
- **The board** — the whiteboard beside the conversation. Tend's, in the same
  way and for the same reason.
- **The desk** — the frame those regions stand in, and the regions' own
  behaviour: sizing, tucking, opening, remembering.

## What is the user's

- **Which stations exist, and what they mean.** "Workers", "Pull requests",
  "Planner" are Brian's; Tend ships examples of the shape, never the meaning.
- **A station's actions and its draw** — including everything the desk's file
  region talks to (`filesList`, `filesRead`, `filesSave`, `filesComplete`,
  `filesReveal`). Files on a desk are Tend's *surface* over an authored
  capability: Tend renders an editor, the station decides which roots exist,
  who may read them, and on which machine.
- **A station's view** — its rows, its grouping, its verbs, its desk
  composition.
- **Naming and workflow conventions** — `worker:<slot> · goal`, profiles,
  slots, repos, branches.

## The line, where it is not yet drawn

Brian, in the same clarification: *the separation of where a worker stops
being Tend's territory and starts being user territory is not clear right
now — that's future work.* This page is not pretending otherwise. What it
fixes is the failure mode where a ticket, aiming at decoupling, deletes or
avoids a concept that is Tend's to hold.

The desk is exactly where the line runs through the middle of one screen: the
conversation and the board are Tend's, the file region is Tend's surface over
the station's actions, and the rows around it are the station's own. A ticket
touching the desk should say which of those it is changing.

## What this means for the decoupling tickets

[LD-04](launch-decoupling/issues/04-personal-vocabulary.md),
[SDK-01](sdk-generality/issues/01-await-and-spawn-key.md) and
[SDK-05](sdk-generality/issues/05-names-are-text.md) decouple Tend from
**one person's workflow conventions** — a machine called devbox, a naming
convention core parses, examples that name Brian's stations. None of them is
an argument against Tend knowing what a worker is. When such a ticket says
"remove X from core", read it as *remove this convention*, never *remove this
concept*.

Two tests that settle most cases:

1. **Would it still make sense with no authored stations at all?** Moving a
   worker, opening its desk, typing in its composer: yes — Tend's. Grouping
   workers by repo, `worker:<slot>`, a "Personal / Work" profile: no —
   the user's.
2. **Could a station legitimately do it differently?** If yes, it is the
   station's, and core must not infer it (AGENTS.md: "Context-specific
   behavior belongs in trusted context code, never Tend core"; `decisions.md`
   D-01).

## The word: Station

2026-09-23 — Brian: the rename is done. The user-facing and SDK word for the
unit `defineStation` declares is **Station** (`defineContext` stays a
deprecated alias). Where this page says "context", read "station" for
anything a stranger or an agent reads. Wire keys keep their old names until
the state document's next version. Recorded as ST-02's close.
