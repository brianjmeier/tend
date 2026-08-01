# Shared canvas PoC

An experiment in **meaning-in-perception**: the person and an agent share one
whiteboard and communicate only by drawing on it, with the same five primitives
(stroke, text, rect, ellipse, arrow — plus erase). There is no predefined
vocabulary and no semantic component types: the agent reads the board the way a
person would (multimodally), and whatever conventions the two parties develop
are theirs. This is the counter-position to the board API's closed 26-type
vocabulary, scoped per `docs/board-api.md`'s freeform caveat.

It began as a sibling surface and stopped being one: the shared canvas is now
the board's main path in the product — the `canvas` component type, drawn in
`ui/src/ArtifactPanel.tsx`, where the same two hands share one paper — and the
typed vocabulary sits beside it rather than above it. This directory stays the
readable original: the whole idea in one server and one prompt file.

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

## Delta-protocol notes (mined from external research)

A separate research thread (a "Scene Delta Protocol" design: revisioned
semantic deltas, ink classification into mark types, named object references,
screenshots off the primary path) was mined for improvements. Adopted — all
mechanical, none semantic:

- **Deltas carry removals, not just additions.** Erasing is speech: the
  agent's look includes `removedSinceYourLastLook` with each dead element's
  author and remover, and a `yourMarks` summary (how many of its marks are
  still standing, how many the person erased). Facts only — what an erasure
  *means* stays with the perceiver. Additions are split by author
  (`fromThePersonSinceYourLastLook` / `fromYouLastTurn`) because each turn is
  a fresh stateless process: "what you drew last time" is genuinely news.
- **The diff cursor (`agentSeenRevision`) is persisted** so a server restart
  cannot silently blur what "new since you last looked" means.
- **Ids are never reused** after deletion (they anchor the removal log).
- **Auto mode**: pausing is the handover — a checkbox makes going quiet for a
  few seconds hand the board over, like stepping back from a whiteboard. The
  button remains the explicit boundary when auto is off.

Rejected, deliberately: compiling edits into a semantic transaction vocabulary
(`move`/`rebind`/`encircle`…), classifying ink into predefined mark types with
confidence scores, and demoting the image to a fallback. All three relocate
meaning from the perceiver into a protocol — a new closed vocabulary one layer
down, which is the exact move this PoC exists to test the alternative to. The
research's anti-screenshot argument (models miss subtle pixel diffs) is
defused here by the hybrid look: the PNG carries gestalt, the element diff
carries exactness.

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
