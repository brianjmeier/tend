# The Board Agent

A session says what it means. A companion beside it decides what the board
should show, and draws it.

That is the whole pattern. It is not a mode, not a switch, and not a kind of
session — Tend cannot tell a board agent from any other companion, and nothing
here is enforced. Copy the directory, change the prompt, delete what you don't
want.

## Why bother with the extra agent

Drawing a good board is a different job from doing the work, and it wants
different things in front of it. An agent halfway through a migration has the
facts but is thinking about the enum; asked to also decide what the surface
should look like, it writes a wall of text. And it has no memory of what the
board looked like an hour ago, so each attempt starts over.

A companion's conversation is keyed to `(sessionId, companionId)`, so the board
keeper accumulates the board's history. It can revise rather than replace, which
is what makes a board readable at a glance twice in a row: same board, one thing
different.

## What's here

| file | what it is |
|---|---|
| `board-agent.ts` | the base prompt, the skills, and the `board(intent)` tool |
| `tend.context.ts` | the wiring — a context whose sessions each get a keeper |
| `board-agent.test.ts` | what the pattern promises, including that this directory loads |

## Installing it

Copy the directory into `~/.config/tend/contexts/`, rename the context id and title,
and restart nothing — the daemon reloads a changed context on its own.

Sessions in the context get one tool:

```
board("two of five files migrated; the enum is the tricky one")
```

The agent says what happened in its own words. It never draws the board itself,
and it does not wait: `board` returns as soon as the work is queued, because an
agent mid-task should not block on someone else's drawing. If you want the agent
to see what got drawn before deciding its next move, swap `dispatch` for
`consult` in `boardAgentCommand` — that is a one-word change and the reply comes
back as structured JSON.

## Changing the prompt

`boardAgentBasePrompt()` is a default that works, not a rule. It is assembled
from `boardAgentSkills`, each one a named fragment:

```ts
import { boardAgentBasePrompt, boardAgentSkills } from "./board-agent"

const skills = [
  ...boardAgentSkills.filter(({ name }) => name !== "ask only when stuck"),
  { name: "our house style", guidance: "Lead with the deploy state. Always." },
]

boardAgentCommand({ basePrompt: boardAgentBasePrompt(skills) })
```

Rewriting the prose wholesale is expected. The skills are phrased as things to
do rather than things to avoid, which is worth keeping: a prompt made of
prohibitions produces an agent that writes nothing and calls it restraint.

## The runner needs the board tools

A companion granted `board` still needs a tool surface that reaches the rails
the grant opens. For pi that means naming the Tend extension:

```ts
boardAgentCommand({
  runner: { kind: "pi", extensions: ["/path/to/profiles/tend/pi-extension.ts"] },
})
```

Without it the companion has permission to author a board and no way to do it,
and the first sign is a consult that answers with prose instead of drawing
anything.

## What it costs

One agent process per consult, spawned and resumed against a saved
conversation. Boards are cheap to keep and not free to keep *often* — call
`board` when something changed that a person would want to see, not on every
step. The prompt says so too, but the tool call is yours to place.

## When not to use it

If your context's board is a summary of things the *context* knows — a fleet
status, a queue depth — write it from the context's own watcher with
`toolkit.setBoard`. No agent needed, and no conversation to keep. This pattern
earns its cost when the board is about what one session is living through, and
the only thing that knows is that session.
