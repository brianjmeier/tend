# Shared canvas PoC

An experiment in **meaning-in-perception**: the person and an agent share one
whiteboard and communicate only by drawing on it, with the same five primitives
(stroke, text, rect, ellipse, arrow — plus erase). There is no predefined
vocabulary and no semantic component types: the agent reads the board the way a
person would (multimodally), and whatever conventions the two parties develop
are theirs. This is the counter-position to the board API's closed 26-type
vocabulary, scoped per `docs/board-api.md`'s freeform caveat — explored here as
a *sibling surface*, not a board replacement.

## Run

```sh
bun run server.ts        # → http://localhost:4747
```

Draw, then press **hand to agent**. The turn takes a while (it is a real
headless `claude -p` call); the status chip shows "agent is looking…" and the
agent's marks stream onto the board when it answers.

## How the agent perceives and acts

Per turn the server writes `state/scene.png` (the board as pixels — the
multimodal read) and `state/look.json` (the same board as element data, with
`newSinceYourLastLook` as the diff), then invokes `claude -p` with
`agent-prompt.md` plus a fixed output contract. The agent replies with a JSON
array of elements in the exact format the browser posts — one intake path,
`normalizeElement()`, for both authors. It can also erase via
`{"kind":"delete","ids":[...]}`. Raw prompts/replies land in `state/turns.log`.

**`agent-prompt.md` is the interesting knob.** It is the entire "protocol": no
element semantics live anywhere else. Editing that file is how you shape what
kind of collaborator the agent is at the board.

## What this PoC deliberately establishes

- Both parties author through the same primitives and the same validation path.
- Perception = image + structured diff, matching what the field converged on
  (tldraw agent kit, Excalidraw MCP).
- Semantics live only in the perceiver: the agent decides what a circle around
  a word means. Nothing in the format knows.

## Known consequences (by design, worth feeling out here)

- **The agent is the event loop.** Nothing happens until the board is handed
  over; a canvas has no machine-speed dispatch and no ambient liveness. That is
  the trade against the structured board, felt honestly.
- A turn costs a real model call (image + JSON in the prompt).
- Agents draw crudely with strokes; they lean on text/shape elements. Expected.

## If it graduates into Tend

The natural landing is a `whiteboard` artifact kind riding the existing
artifact store (revisions, size caps, capability model unchanged), with a
companion-pattern agent as the standing perceiver. None of that is prototyped
here on purpose — this exists to answer "does drawing-as-the-only-channel feel
right", nothing else.
