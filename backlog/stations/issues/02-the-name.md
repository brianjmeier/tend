# ST-02 — The name: choose it

ID: ST-02
Status: done
Type: research
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: PO-02

## Problem

"Context" puts a listener elsewhere at once: Tiago heard the context window
(38:45); Nakul, once the boxes were explained, heard the box and voted to keep
the word. Both are right, which is the problem: the word works after the
explanation, and a stranger gets none. Tiago offered "profile"; Brian dislikes
it, and his own definition rules it out: "it's not that you just change tools
or skills, you change how the agent is called" (40:07). A profile is a set of
settings, not a place, and nobody moves a worker to another profile.

Seven senses of the word today, counted on `main`:

1. The Tend unit: the sidebar's "Contexts", "New context", "Reload contexts",
   the contexts root in Settings, `defineContext`, `contexts.*` — ~50
   user-visible strings, 5 SDK names, `contextId` ×18.
2. The agent's window: `contextPercent` ×28, compaction ×80, the babysit verb.
3. The action's caller: `ctx: ActionProps` ×78, written next to "context".
4. Source and views: "context source", "context view", the surface table, the
   manifest — daemon 1,346 words, renderer 1,140.
5. React's `createContext` ×14 in the renderer and kit.
6. What the model hears: nine action descriptions in the examples say
   "context" to the agent ("users must name a session of this context"). A
   model reading that hears its window first. A prompt-quality bug, not taste.
7. The plugin: with ST-06/ST-07 the unit becomes a thing you install and pin.
   "Install a context" reads as context injection.

Rename cost, words and files: docs 1,595 / 88; daemon 1,346 / 64; renderer
1,140 / 56; Brian's examples 637 / 109; SDK 120 / 5; protocol 88 / 9; kit
70 / 16. The user-facing rename is small (~50 strings, 5 SDK names, the
Settings tab, getting-started); wire keys (`contextId`) lag as documented
legacy under CS-05's state versioning, the way `INBOX_KINDS` keeps "pr".

## The shortlist

Six candidates read against the six sentences the product must print (move
this worker to another ___; install a ___ / switch a ___ off; this ___'s agent
is at 41% context; the ___ decides the tools, the loop, the arrival; heard cold
by an AI engineer; `define___` and the sidebar's plural). Clean of six:
Station 6, Bench 5, Profile 4 (fails Brian's definition), Post 3, Room 3,
Context 2.

- **Recommended: Station.** A place with its tools where a worker stands for a
  shift and is moved from. "Stations" in the sidebar, `defineStation` in the
  SDK, "install a station", "the station's agent". Nothing in AI vocabulary
  owns it. Its one cost is flavour: industrial next to the leaf.
- **Runner-up: Bench.** The workbench, the potting bench; carries the garden
  tone. "Benches" reads oddly in a sidebar and "install a bench" makes people
  smile. Say it aloud once before choosing Station.
- **Nakul's vote: keep Context.** Not recommended with an "add-on" word beside
  it: two words for one thing is the failure concepts.md was written to stop,
  and sense 6 stays.

## Outcome

Brian chose **Station** on 2026-09-26 as the product, SDK, code and folder word,
not just the UI label. The decision and its six sentence tests are recorded in
[concepts.md](../../concepts.md). The remaining migration is filed as the
ordered [ST-28–ST-34 series](../spec.md#station-vocabulary-migration).

## Acceptance criteria

- [x] Brian's choice is recorded in `backlog/concepts.md` with the six
  sentences as the criteria.
- [x] The remaining public names, agent-facing descriptions, authored files,
  code and folders, state/wire migration and alias retirement have explicit
  acceptance criteria in ST-28–ST-34. The old proposal to do this in one
  LD-04 PR is superseded; LD-04 still owns personal vocabulary unrelated to
  this product concept.
- [x] The `backlog/stations/` directory already has the chosen name.

## Comments

2026-09-18 — Filed from the canvas (PO-02, Naming, NameSenses, NameCandidates
artboards) into the Stations project. Needs Brian: the word.

2026-09-26 — Brian chose Station throughout the product and implementation.
ST-02 closes the naming decision; it does not claim the implementation is done.
ST-28–ST-34 carry the unfulfilled work, with compatibility and daily-driver
upgrade evidence required before legacy names are removed.
