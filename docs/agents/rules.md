# His standing rules

The owner's rules for anyone building Tend, in his words where they were
kept. Dates are 2026. `FD-R…` is a row of `backlog/decisions-2026-11-23.md`.
Where he changed his mind, only the later rule is here. How a change lands
is in `landing.md`.

## Code

- IO is injected, in code and in tests alike: "we inject IO interfaces
  instead (both in code and in tests, not magically just on tests with
  mock() or fake())" (1 Oct). Logic takes the clock, ids, files, processes
  and network as parameters.
- Where Tend controls the values, the type is a union of literals, never
  `string`: "typesafety for things we can control. Comparing against
  "success" should have failed if the type was a union of literals instead
  of string. We should do that all across" (2 Dec, FD-R477). Code an agent
  writes against Tend is type-checked before it runs.
- Required fields, no defaults: "We should avoid optionality as much as
  possible because it causes these runtime uncertainties … remove it
  completely together with default values, those are worse" (1 Oct).
  Alternatives are a discriminated union, not several optional fields.
- No comment that explains what code does; fix the name or the shape. A
  comment may state a ruling or a non-obvious why (11 Sep).
- No nested ternaries, and no table of conditions standing in for one: the
  fix is the missing abstraction. No `continue`. Boolean functions are named
  as questions (`isAwaitingAuthor`). Null objects over `?? ""` and `?.`
  chains (11 Sep).
- If code can decide it, code decides it: "If code can solve it, code should
  solve it" (20 Oct). "100% skeptical about having the model decide on
  things that could be decided with an if statement" (18 Sep). A model may
  choose words and judge unstructured input, never a verb.
- Generic primitives, never his workflow: "We dont need to implement the
  specific, we need to make sure we have expressive enough tools" and "I
  want to make sure we stay flexible so we don't hardcode my workflow
  anywhere, as it changes a lot" (22 Nov). "simple primitives that let us do
  complex stuff, and not complex code that gets all cases covered" (16 Nov).
- His choices are his set-up, never core. Of a model ladder in the daemon:
  "this cannot be on the daemon, right? Is configuration" (1 Oct). Of how his
  work moves: "this should not be part of the core, of how a Builder works.
  Is a flow, a toolkit on MY setup, not tend itself. User space" (27 Nov). An
  empty configuration means the feature is off.
- No extra concept without a need: "Trying to not add an unnecessary concept
  here" (22 Nov).
- Home is not special: "Home is not special on the modeling sense", "just
  another role that has tools that apply over its garden" (16 Nov).
- "Each tool runs on the daemon of the machine the owner of that tool
  runs", and "there should be a polymorphic implementation of everything you
  can do across two agents and that same should be doable through the link
  if the agents are not on the same machine. This is really important" (16
  Nov).
- The render layer: "The ui layer is always openui, even if is not on the
  user or agent to control" (27 Nov). Which parts make up a screen is always
  a description; a part may be as deep as it needs inside. Navigation is
  kept whole: "I want to keep it" (RL-5).
- What must follow him across devices goes through the daemon's one general
  store: "the demon should expose a generic storage, no need to couple it to
  this" (28 Nov).
- The phone's relay: "The relay connection has to 100% e2e encrypted. No
  data get's read by the relay", "no login should be required", and "we do
  not couple to Cloudflare" (23 Nov). Sizes count too: padding frames "is
  worth it" (24 Nov).
- Where the old app did a job and the change is not part of the move to
  gardens, port its code whole: "you should be porting all the features of
  our composer completely, please, dont buld from scratch leaving stuff
  behind" (18 Nov). Settings is the exception: "for settings in particular I
  dont want to keep the current screens, they suck" (27 Nov); every setting
  that exists survives.
- When another module lacks what you need, change that module: "kit
  change, come on, code is not written in stone" (30 Sep).
- A root-cause finding inside the branch's own work is fixed in the branch:
  "they all need to be included. Some are just giveaways we are cutting
  corners instead of making good quality software" (9 Oct).
- Line counts are information, never targets: "dont delete just because",
  "dont force the metric" (7 Oct).

## Tests

- "Tests should be inherently fast" and "No test should take longer than
  2s" (29 Nov, FD-R186, FD-R193).
- A timeout is a slow test, never the machine's load: "I dont think we
  should blame tests timing out on the computer load" (29 Nov). Time it
  alone and make it fast on the spot: "if it timesout again I would just fix
  it" (29 Nov). Never raise its limit.
- Tests pass controlled IO through the same parameter the code takes; no
  real clock, no `mock()` patching (1 Oct).
- A test that runs a real agent program uses the machine's own Claude
  subscription, never an API key (28 Oct).
- Verify it yourself: "you should be able to test or verify anything" (14
  Nov). Run it, look at it, report what you saw; never hand him commands to
  run.

## Tools and agents

- One tool for the page and an agent: "they are the same code, the same
  tool … Tools should be the same, just with a differnt actor. This is a KEY
  element of tend" (30 Nov, FD-R235).
- Agent first, settings included: "Settings should be accessable tools …
  Tend is agent first always for everything. Of course this could be
  dangerous, but that's why we have roles and Safety" (30 Nov, FD-R241).
- No manual steps: "manual steps should not be a thing. Setting up mcps,
  changing settings, all that should be agent first … Critical
  configuration require confirmation just like merging a pr or deleting a
  garden, but they are still agent first" (2 Dec, FD-R442). A setting of his
  is something "an agent should be able to change … from inside tend" (2
  Dec).
- A harmless action needs no list: "the ask is the agent can just decide,
  no need for a list or check or anything" (2 Dec, FD-R428).
- An agent pushes its own branch. Of an agent that kept a finished review
  on its machine because the rules said agents do not push: "That is so
  wrong. We need to remove that" (4 Dec). Main stays the reviewed landings'.
- Agents see work, not routing: "Agents should not be exposed to those
  decisions that make the whole flows work when they are not needed" (20
  Oct). Routing state never lives in a brief, a skill or an agent's memory.
- Tools hold the map: "the dumb model could mess up and forget what lanes
  matches which pr, so we provide tools that abstract that from it" (20
  Nov).
- Roles never name each other: "The Reviewer does not message the Builder,
  it does not even know there's one" (22 Nov). The loop provides each
  Tendy's tools.
- "We should never wake a parent agent just to tell me to go talk to its
  child or make the parent a messenger between me and the child" (22 Nov).
- Gardeners "are not orchestrators, are frontends for their Tendies … no
  agent borocracy" (30 Nov).
- A tool assists, the agent keeps control: "Is the agents, lending control,
  and not the station taking over" (15 Oct).
- What a Tendy must know comes from the tool first: "if something can be a
  self-documented MCP tool instead of skill, that's even better" (30 Nov).
  The order is in `AGENTS.md`, What a Tendy reads.
- His proposals for a text an agent reads get the same trial as anyone's:
  "test again in the same fashion to see if my proposals are any good, don't
  just apply them blindly" (30 Nov).
- Never add words to the person's message; standing guidance is a skill:
  "this should not be a message, should be a skill" (2 Oct).
- A chat ask holds for every program: "my asks about the chat are always
  general, no just for pi" (8 Oct).
- "Use a subagent" is guidance, never a block: "I take back that being a
  hard blocker … There are cases (like running simplify) where a proper
  claude subagent is useful" (2 Dec, FD-R440).
- Propose a layout change only for what lasts: "It should be for things
  that are going to last, outlive this session … This is a one off and
  agents should be able to express those with the current kit" (1 Dec,
  FD-R310).
- Delegate on Opus: "use opus please, not fable at all" (8 Oct). He allowed
  Fable since for designing from concepts (26 Nov) and for one side of the
  rounds that simplify a text an agent reads (30 Nov).
- At most ten agents at once: "raise the limit to 10" (1 Dec). After each
  one reports, clear the agents, background jobs and worktrees whose work
  is on main (28 Nov).
- "Let's be more disciplined with worktrees from now on. I don't want this
  mess again" (14 Oct). A worktree is removed when its work lands or is
  dropped.

## What a person sees

- A press carries a glyph: "I don't like text only buttons" (9 Sep). In
  dense rows the glyph stands alone (22 Sep); a composer's presses are one
  row of glyphs: "We should lean more on icons and remove words" (28 Nov).
- Every glyph press has a tooltip with its whole action and its key: "the
  tooltips should include the keybind. Careful with keybinds and typing
  conflicts!" (28 Nov, FD-R137).
- Every action states its whole message: "Each button/action should come
  with a clear message to send Tendy, and that should also be clear on the
  ui. Not trucated on any case" (27 Nov).
- Pickers over typed ids: "I dont want to be remembering ids" (22 Nov).
- No dashed or dotted borders: "exterminate the dotted lines border please"
  (13 Nov). No coloured left-border accent (15 Sep).
- A focused field gets a thin line on rounded corners: "that sharp think
  border on the input looks bad" (30 Nov).
- A label for a group of cases names the cases: "idk what "any reason"
  means" (30 Nov).
- No explanatory captions; things "that are redundant" go (27 Nov).
- A verb used for one act is not reused for another: "it's taken" (22 Sep).
- The model is read on the composer without opening anything: "the curent
  model should be visible on the composer" (30 Nov).
- The rest of the app matches the Tendy: "The overall look and feel should
  match the existing tendy character" (26 Nov). "I dont like that warm color
  tbh" (26 Nov).
- Colocation: "There's only one way to render each thing and things are
  colocated. If a tendy is waiting to do something, you see that in context,
  not isolated" (26 Nov). A parent garden shows what is pending below it in
  its own words and never replaces the child's detail (26 Nov).
- Calm is part of control: of many moving Tendies, "is on the overwhelming
  end of the spectrum. Specially on the home" (26 Nov).
- Board over chat: "the whole philosofy is that Tendies comunicate through
  the board, not that much the chat" (28 Nov). Never show a chat line as a
  summary.
- Seen means really in view: "If the element is not in view because of
  scroll zoom, or whatever it does not count as seen" (28 Nov).
- Positions are relative: "you save relative coordinates between 0-1 that
  then get scaled to the window size" (28 Nov). The canvas never moves by
  itself; an arrow on the nearest edge points to what is unseen (28 Nov).
- A Tendy's name is one capitalized plant word: "let's capitalize all the
  tendies names" (27 Nov).
- Motion follows Emil Kowalski's skills; "you cna add motion if it's
  justified" (30 Nov). The Motion library is the one dependency he allowed
  for it.

## Permissions and Safety

- Only Safety decides permissions: "safety is there for a reaosn no other
  tool should decide on permisinos ever … Banned!" (2 Dec). No tool reads
  what Safety ruled or whether Safety is on.
- Whose thing something is stays in the tool: "I agree to keep all of those
  cases of "not you / not the holder"" (2 Dec, FD-R426).
- No reviewer set means Safety is off: "if no reviewer is set, Safety is
  disabled, meaning everything runs in yolo mode. No auto refused" (27 Nov,
  FD-R17). "no home is not a valid configuration", "no safety is" (27 Nov).
- Setting up Safety is part of Home's first run: "If the user skips, safety
  is off" (27 Nov, FD-R13).
- An option he picks on an ask is his word and Safety accepts it: "always
  allow is not a good solution, safety should allow this" (30 Nov).
- A refusal never loops into an ask that cannot pass, and never sends a
  Tendy to ask him for a way round Tend. Of a Tendy asking him to allow
  plain git after a push was refused: "this looks like a bog" (2 Dec,
  FD-R490).
- Safety is part of every role, and the reviewer is another session: "The
  responsibility moves, but the power shouldn't" (16 Nov).
- Merges and reviews are gated by code; a refusal elsewhere is never a dead
  end: "On PRs I would not put an agent to decide what gets merged or
  reviewed … But when that's not enough an agent with clear permissions
  should always be there to unblock me" (30 Sep).
- Security is a trade-off: "Dont get into a security fixes loop because you
  may never end" (31 Oct). Take a finding when it is cheap, local and closes
  a real authorization hole.

## His work and his data

- "No agent on the mac can run work stuff, the devbox is for work stuff"
  (30 Nov).
- Tend's own improvement work stays out of what his working Tendies are
  told: "that is internal for us to improve tend, home does not need to
  know" (30 Nov).
- The devbox is for reading: "you can ssh to debug, but not to fix. Update
  tend to fix" (27 Nov). Change nothing there by hand.
- The installed app and its data are out of bounds; only
  `bun run install:local` installs, and only on his word (`AGENTS.md`).

## Asking him

- Product decisions are his. Bring the situation, the options and a lean:
  "Don't make product decisions on my behalf" (23 Sep). The keeper asks him
  only product decisions (FD-R130).
- When he says to carry on, take the lean and write it down: "continue
  until you are done, let me know of all the decisions you make with a
  file" (23 Nov). That file is `backlog/decisions-2026-11-23.md`.
- A question about what he sees is a defect to fix: "You're answering to my
  questions, and I actually was raising concerns. You should fix all this"
  (2 Oct).
- Never ask what the old code answers: "it really seems like you are not
  able to read the old code to copy" (19 Nov). It is on
  `origin/backup/main-before-gardens`.
- Name a ticket by what it asks, the id in brackets at most: "I dont
  remember tickets by name" (2 Oct).
- Before an install, say what will look different and what of the design
  is still missing: "0.1.7 looks nothing like the design...is that ok?" (27
  Nov).
- A note about a conflict between two changes shows both sides and decides
  nothing: "if there are conflicts or contradictions dont suggest any
  decision was made on those comments, just visualize the conflict" (30
  Sep).
