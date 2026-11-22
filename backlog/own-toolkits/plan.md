# Your own toolkits: the build plan

Written 21 November 2026. The why is in [`spec.md`](spec.md). This file is
what gets built: ten modules, twenty-nine blocks. Built so far: NAME-1 and
NAME-2.

A block is one piece that can be built, checked and merged alone. Each says
what it proves (true after it, and not before), what it keeps (true before
and still true after), and the check that shows both. A check for new
behaviour is written first and seen to fail.

Paths are written as they are now: the folder is `toolkits/`.

Every block also runs `bun run check-types` and `bun run check-deps`. A block
that changes what the window shows carries a demo before it leaves draft.

## Words

Ruled by Brian on 20 and 21 November.

| Word | Meaning |
| --- | --- |
| Tool | One thing an agent calls: `pr.view`. The word every other harness uses for it. Today the SDK calls this an action. |
| Toolkit | What `defineTool` makes today: tools, listeners, a supervisor, settings, a store, published values. `pr` is a toolkit. |
| Role | Tools and rules, as now. A role picks tools one by one and may carry whole toolkits. |
| Carry | A role carries a toolkit when its Tendies get all of that toolkit's tools and its listeners run as them. |
| Flow | A table of "when a Tendy in my garden leaves this outcome, do that", turned into listeners. It lives in a toolkit that the garden's root carries. |
| Your folder | A folder of `toolkits/` and `roles/` that is yours, loaded beside the one inside the app. |

## What is ruled

- Your folder is named by a setting of this machine, empty until you set it.
  The installer never writes it. A linked machine receives it.
- Code in your folder runs inside the daemon like shipped code. What it
  starts is a child of the Tendy that called it and is judged by Safety.
- A flow sits on the garden's root as the root's own listeners. What it
  starts is a normal Tendy of that garden. A change of role is the one thing
  the root cannot do for another Tendy.
- The package is a toolkit. A tool is the callable.

- The review loop is not part of the stock Builder (21 November). Brian:
  "the review loop is mine, personal." He ended with "Should be part of the
  stock builder role", which I read as a question whose answer is no; the
  plan is written on that reading. The stock Builder is a stage: it builds,
  leaves `ready for review` and stops.

- The loop's code is an example only (21 November, Brian: "yes lean"). It
  lives in `tests/own/toolkits/review-loop`, loaded by tests and in no app,
  and in your folder, which your gardens carry it from. A fresh Tend shows a
  Builder's result and starts nothing. The other choice, a toolkit shipped
  in the app that no role carries, is not taken. The known cost: your copy
  is a second one, about a hundred lines, and can drift from the example.

- A tool can be declared on its own (22 November, Brian: "yes"), with
  `defineTool`, the name NAME-1 freed. It is NAME-3, with `pr` as its first
  user.

## The modules

| Module | What it owns | Where |
| --- | --- | --- |
| Names | The word toolkit, in the SDK and on disk | `packages/tend/src`, `toolkits/` |
| Loading | Finding, building and reloading role and toolkit code | `apps/daemon/src/registry`, `apps/daemon/src/loader`, `apps/daemon/src/main.ts` |
| Carrying | What a role carries in a garden | `packages/tend/src/admission.ts`, `apps/daemon/src/listeners`, `apps/daemon/src/settings`, `apps/app/src/settings` |
| Outcomes | The results a role may leave | `packages/tend/src/role.ts`, `packages/tend/src/tend.ts`, `roles/` |
| Flows | The table, and the review loop leaving the stock roles as one | `packages/tend/src`, `roles/builder`, `roles/fixer`, `tests/own` |
| Machines | Your folder on a linked machine | `apps/daemon/src/machines` |
| The `pr` toolkit | What a pull request owes, and who is woken for it | `toolkits/pr`, `toolkits/github`, `roles/fixer` |
| The board | Showing what a garden carries | `apps/daemon/src/boards`, `packages/view`, `apps/app/src/regions` |
| Examples | A folder laid out as yours, loaded by tests | `tests/own` |
| Saving | Turning a session into a toolkit | `roles/builder` |

## Order

Names goes first and alone, because it touches every toolkit. After it, each
module is a lane that can be built by its own agent. An arrow means "needs".

```text
NAME-1 → NAME-2 → NAME-3
            ├─ LOAD-1 → LOAD-2 → LOAD-3 → LOAD-4 ─┬─ MACH-1
            │                                      └─ EX-1 → EX-2, EX-3
            ├─ CARRY-1 → CARRY-2 → CARRY-3 ────────── (EX-2, EX-3 need CARRY-2)
            │                    └─ BOARD-1 → BOARD-2
            ├─ OUT-1 → OUT-2 → FLOW-1 → FLOW-2 ────── EX-4
            └─ PR-1 → PR-2,  PR-3,  PR-4,  PR-5,  PR-6
EX-5 after EX-2, EX-3, EX-4 and PR-2.   SAVE-1 last.
```

FLOW-2 also needs EX-1 and CARRY-2, since the loop lands in the example
folder and is carried by a garden's settings.

Blocks in different lanes touch different files, with one known meeting
point: `apps/daemon/src/compose.ts`, which LOAD-3, CARRY-1 and BOARD-1 each
change by a few lines.

---

## Names

### NAME-1. The SDK says toolkit

- **Changes:** `defineTool` becomes `defineToolkit`; its `actions` field
  becomes `tools`; the types follow (`Tool` to `Toolkit`, `ActionDeclaration`
  to `ToolDeclaration`). Every toolkit and test is updated. A role's `tools`
  list is unchanged: it already lists tools.
- **Keeps:** every tool an agent sees keeps its name and its words. The
  whole suite passes with no test's meaning changed.
- **Check:** `bun run test`; a test in `packages/tend/src/toolkit.test.ts`
  that `defineToolkit` refuses the old field by name.
- **Built on 22 November**, in two commits on `brian/toolkit-names`.
  - The rename went further than the SDK's surface: every name in the
    daemon, the fake garden and the tests that holds a toolkit says so
    (`ToolkitId`, `toolkitOf`, `Registry.toolkit`), and what was an action
    is a tool (`Tool`, `ToolName`, `toolOf`, `Registry.tool`). A caller that
    is a toolkit's own hand has the kind `toolkit`.
  - Stored spellings are unchanged: the listeners' state stays under
    `tools`, and the record of unfinished ended hooks keeps its `tool`
    field. A test caught the first of these moving.
  - `declare.ts` is cut by concept, on Brian's question "shouldn't toolkit
    and tool be different modules and types?": `tool.ts`, `toolkit.ts`,
    `role.ts`, with `declare.ts` holding only what the three share.
  - Renamed for what they hold: `apps/daemon/src/mcp-proxy/toolkit.ts`,
    `packages/tend/src/testing/fixture-toolkit.ts`, the scenario
    `home-toolkit-on-a-schedule`, and `tool-schema.ts`.
  - Checked: types and the three checks clean; every test, 6,112 pass, none
    fail, 9 todo, in 372 files; a real build.

### NAME-2. The folder is `toolkits/`

- **Changes:** `tools/` becomes `toolkits/` at the root. The registry reads
  `<code>/toolkits`. The build, the tree check, the test script, the type
  settings and the contract follow.
- **Keeps:** what a toolkit kept before the rename is still read after it.
  The stored part keeps its spelling, so an installed 0.1.1 loses nothing.
- **Check:** `bun run test`; `bun run build`, whose app holds
  `code/toolkits`; a registry test that a folder with `tools/` and no
  `toolkits/` is refused with words that name the new folder.
- **Built on 22 November.** `tests/acceptance/code/tools` moved with it. A
  code folder holding both `toolkits/` and a `tools/` of its own is read
  from `toolkits/`. Checked: types and the three checks clean; every test,
  6,114 pass, none fail, 9 todo, in 372 files; a real build whose app holds
  `code/toolkits`.
- **Ticket:** OWN-16.

### NAME-3. A tool is declared on its own

- **Changes:** `defineTool({ says, input, onlyReads, call })` gives a
  `Tool`, checked where it is declared, with its input typed from its
  schema. A toolkit names it by the key it holds it under, so the name an
  agent calls is still `pr.view`. The `pr` toolkit's tools move out of its
  one object into files by what they do.
- **Proves:** a tool declared in a file of its own has a typed input and is
  refused there when its schema or its words are wrong. A toolkit holds it
  under a name and lists it exactly as it lists one written inline.
- **Keeps:** a tool written inline in a toolkit loads as now. Every `pr`
  tool keeps its name, its words and its input.
- **Check:** `packages/tend/src/tool.test.ts`; `toolkits/pr/index.test.ts`
  unchanged and passing; a test that the `pr` toolkit lists the same tools
  with the same words and inputs as before the move.
- **Ticket:** OWN-16.

## Loading

### LOAD-1. One registry from several folders

- **Changes:** `loadRegistry` takes a list of folders. Your folder may hold
  only `toolkits/`, only `roles/`, or both.
- **Proves:** a toolkit in the second folder is listed and callable. An id
  in both folders is refused, naming both files.
- **Keeps:** one folder alone loads exactly as now, the `gardener` rule
  included.
- **Check:** `apps/daemon/src/registry/index.test.ts`.

### LOAD-2. A broken folder of yours never stops the shipped code

- **Changes:** the loader builds each folder and joins what built.
- **Proves:** with your folder refused (a syntax error, a duplicate id), the
  shipped roles and toolkits are loaded and the refusal is kept in words. A
  later fix in your folder loads without a restart.
- **Keeps:** a refused change to the shipped folder leaves the last good
  code running, as now.
- **Check:** `apps/daemon/src/loader/index.test.ts`; one case on real files
  in `apps/daemon/src/loader/real.test.ts`.

### LOAD-3. The daemon is told where your folder is

- **Changes:** a setting of this machine, `code.own`, a folder path.
  `main.ts` hands it to the loader. Changing it reloads.
- **Proves:** with the setting naming a folder that holds a toolkit, a
  running daemon lists that toolkit's tools to a role that picks them.
- **Keeps:** with the setting empty, nothing is read outside the app.
- **Check:** `tests/tracer`, one test on the real daemon over a scratch
  home.

### LOAD-4. Settings shows your folder and what came from it

- **Changes:** the settings page gets the folder's path, the roles and
  toolkits loaded from it by name, and the refusal's words when it is
  refused.
- **Check:** a test beside `apps/app/src/settings/settings-page.tsx`. Demo.
- **Ticket for LOAD-1 to LOAD-4:** OWN-01.

## Machines

### MACH-1. A linked machine receives your folder

- **Changes:** the placer hands your folder to the far machine as one
  archive named by its content, and the far daemon is started with it.
- **Proves:** a Tendy on the far machine can call a tool from your folder. A
  change in the folder is handed again; an unchanged folder is not.
- **Keeps:** a link with no folder of yours is placed exactly as now.
- **Check:** `apps/daemon/src/machines/placer.test.ts`; the two-daemon
  acceptance scenario with a toolkit from `tests/own`.
- **Needs:** LOAD-3. **Ticket:** OWN-01.

## Carrying

### CARRY-1. One answer to "what does this role carry here"

- **Changes:** a role gets a `carries` list of whole toolkits beside its
  `tools`. One function gives what a role carries in a garden. Admission,
  the list shown to the agent and the listeners' units all ask it.
- **Proves:** a role that carries a toolkit is admitted to all its tools and
  runs its listeners, with no tool of it named in the role's `tools`. A
  toolkit with listeners and no tools can be carried.
- **Keeps:** a role with an empty `carries` behaves as now.
- **Check:** `packages/tend/src/admission.test.ts`; the `listeners` and
  `roles` suites of `packages/tend/src/testing/contract.ts`, which run on
  the fake and on the real daemon.

### CARRY-2. A garden adds to what its roles carry

- **Changes:** a setting kept per garden, `roles.carry`: pairs of a role and
  a toolkit. It is inherited down the gardens and adds up, as lists do.
- **Proves:** with "fixer carries follow-ups" set on a garden, a Fixer
  standing in that garden runs the toolkit's listener, and a Fixer in a
  garden beside it does not. A pair naming a role or toolkit that does not
  exist is refused when written.
- **Check:** `apps/daemon/src/settings/index.test.ts`; one contract case.
- **Needs:** CARRY-1.

### CARRY-3. The settings page sets it

- **Changes:** per garden, each role with the toolkits it carries there, and
  a picker of the toolkits from both folders.
- **Check:** a test beside `apps/app/src/settings/declared.tsx`. Demo.
- **Needs:** CARRY-2. **Ticket for CARRY-1 to CARRY-3:** OWN-02.

## Outcomes

### OUT-1. A role says what it may leave

- **Changes:** a role gets a `leaves` list. `tendy.leaveResult` refuses any
  other outcome and says which are allowed. The Builder declares `ready for
  review`; the Reviewer `approved` and `changes wanted`; the Fixer `fixed`
  and `nothing to change`. A role that picks `tendy.leaveResult` and
  declares nothing is refused at load.
- **Keeps:** every outcome the stock roles leave today is still accepted.
- **Check:** the `results` suite of the contract; `roles/*/index.test.ts`.

### OUT-2. A turn that ends with no result is chased for every role

- **Changes:** the Builder's "your turn ended with no result" letter moves
  into the `tendy` toolkit as a listener, for any role that declares
  outcomes.
- **Proves:** a Fixer whose turn ends with no result is told once.
- **Keeps:** the Reviewer is reminded once, as the Builder's test says now.
- **Check:** `toolkits/tendy/index.test.ts`; `roles/builder/index.test.ts`.
- **Ticket for OUT-1 and OUT-2:** OWN-03. This answers the open question
  "what a required end state looks like".

## Flows

### FLOW-1. The table

- **Changes:** `flow(rows)` in the SDK. A row is `from` a role, `leaves` an
  outcome, `then` one of: start a role, start one per item, mail it back,
  ask the person, end it. It gives a toolkit its listeners and the list of
  what it reads.
- **Proves:** carried by a garden's root, a row acts once for each result of
  a Tendy standing in that garden, and never for a Tendy in another garden
  or a helper. A started Tendy is the root's child. A row naming an outcome
  its role does not declare is refused at load, naming the row.
- **Keeps:** the daemon gains no code path: the rows are ordinary listeners.
- **Check:** `packages/tend/src/flow.test.ts` in a fake garden; one contract
  case on the real daemon.
- **Needs:** OUT-1, CARRY-1. **Ticket:** OWN-04.

### FLOW-2. The review loop leaves the stock roles

The loop is three listeners in two stock roles today:

| Where today | What it does |
| --- | --- |
| Builder, `review` (`roles/builder/index.ts:201`) | Starts a Reviewer beside a Builder that leaves `ready for review`; sends a changed Builder back to the same Reviewer; stops after three rounds |
| Builder, `review-back` (`:202`) | Chases a Reviewer that ended with no result; mails the result back; on `approved` keeps the approval and takes the Fixer's role |
| Fixer, `ready` (`roles/fixer/index.ts:191`) | Marks the pull request ready once that kept approval names it |

- **Changes:** all three move into one toolkit,
  `tests/own/toolkits/review-loop`, with their tests. It is about a hundred
  lines moving, not two rows. A garden's root carries it and routes the
  Builders standing in its garden. The Builder and the Fixer carry it too,
  by the garden's `roles.carry`, for the two things only the Tendy itself
  does: taking the Fixer's role, and marking its own pull request ready.
  The stock Builder's file keeps no listener; the stock Fixer keeps `owed`.
- **Proves:** with the toolkit carried, every case of today's
  `roles/builder/index.test.ts` and the Fixer's `ready` cases pass at the
  garden's level. Without it, a Builder that leaves `ready for review`
  starts nothing and takes no role.
- **Keeps:** the eight acceptance scenarios pass; they use their own roles
  (`tests/acceptance/code/roles`), which have no listeners.
- **Check:** `tests/own/toolkits/review-loop/index.test.ts`;
  `roles/builder/index.test.ts`; `roles/fixer/index.test.ts`;
  `tests/acceptance`.
- **Not installed on your Mac before your folder carries the loop.** The
  installed 0.1.1 reviews a Builder's work from the Builder's own file. An
  install with this block and no loop in your folder stops that with no
  message.
- **Needs:** FLOW-1, EX-1, CARRY-2. **Ticket:** OWN-04.

## The `pr` toolkit

### PR-1. Findings can wait for a reading

- **Changes:** a setting, `pr.readFirst`. With it on, `owes` gives comments
  and threads as `unread`, not as debts, until a verdict is kept for them on
  the pull request's record. `needs-change` and `needs-answer` make them
  debts; `nothing` moves them aside.
- **Keeps:** with the setting off, `owes` answers exactly as now.
- **Check:** `toolkits/pr/owes.test.ts`.

### PR-2. The reader

- **Changes:** two tools, `pr.unread` (the next finding: who wrote it,
  where, their words) and `pr.judge` (a verdict and one sentence). A role,
  `reader`, that picks only those two. The Fixer starts one beside itself,
  once, when its pull request has something unread; the reader's listener
  mails the reader when there is more.
- **Proves:** a verdict reaches the Fixer that holds the pull request though
  nothing the reader was shown held a Tendy's name. `nothing` wakes no one.
  The same finding is told once per head. A verdict outside the three is
  refused with words.
- **Check:** `roles/reader/index.test.ts`, `roles/fixer/index.test.ts`.
- **Needs:** PR-1. **Ticket for PR-1 and PR-2:** OWN-07.

### PR-3. The review bot is asked again on the clock

- **Changes:** a listener calls `pr.resolveBot` when checks are green at the
  head, the head is older than a setting says, the bot's last review is not
  on this head, its last comment does not say it is working, and nobody
  asked since the push. A refusal is one letter to the holder.
- **Proves:** each of the five conditions alone stops the post; a quiet pull
  request is nudged with no event.
- **Check:** `toolkits/pr/nudge.test.ts`. **Ticket:** OWN-08.

### PR-4. A stacked pull request owes a rebase when its base moves

- **Changes:** a new fact, how far the head is behind its base. A pull
  request whose base is not the default branch, and that is behind it, owes
  a rebase, once for that base head.
- **Check:** `toolkits/github/facts.test.ts`, `toolkits/pr/owes.test.ts`.
- **Ticket:** OWN-09.

### PR-5. You are told once at the bar

- **Changes:** when every merge rule and gate holds at a head, the person is
  told once for that head, by code. The block settles how: an ask that
  needs no answer if asks can carry one, a line on the board if not.
- **Check:** `toolkits/pr/bar.test.ts`. **Ticket:** OWN-10.

### PR-6. A holder that ended, and a fuller letter

- **Changes:** when a Tendy holding an open pull request ends, one Fixer is
  started for it, once. A debt's letter carries the head, the link and a
  failing check's last lines.
- **Check:** `toolkits/pr/index.test.ts`, `roles/fixer/index.test.ts`.
- **Ticket:** OWN-11.

## The board

### BOARD-1. A source of what a garden carries

- **Changes:** a board source: each role in the garden, the toolkits it
  carries there and why (its file, or which garden's setting), each
  listener with when it last looked, last acted and last failed, and each
  outcome a role may leave that no flow in the garden reads.
- **Check:** `apps/daemon/src/boards/index.test.ts`.
- **Needs:** CARRY-2.

### BOARD-2. The region

- **Changes:** one catalogue component that draws the source.
- **Check:** `packages/view/src/fill.test.ts`; a test beside
  `apps/app/src/regions/regions.tsx`. Demo.
- **Ticket for BOARD-1 and BOARD-2:** OWN-05.

## Examples

### EX-1. A folder laid out as yours, loaded by tests

- **Changes:** `tests/own`, with `toolkits/` and `roles/`, loaded through
  the real loader beside the shipped folder.
- **Proves:** the tree's own tests load it the way a daemon would.
- **Needs:** LOAD-2.

### EX-2. Step back

- **Changes:** `tests/own/toolkits/step-back` and `tests/own/roles/advisor`.
  As the Fixer, a listener counts the heads that drew a blocking review; at
  the setting's number it starts an advisor beside it, once. A supervisor
  refuses that Tendy's pushes with words until the advisor leaves a result.
  A tool takes the proposal and asks the person: here, later, or wider.
- **Proves:** nothing at two rounds; one advisor at three; a push refused,
  then allowed; one ask; a Tendy that does not carry it is never refused.
- **Check:** `tests/own/toolkits/step-back/index.test.ts`.
- **Needs:** EX-1, CARRY-2. **Ticket:** OWN-12.

### EX-3. Follow-ups

- **Changes:** `tests/own/toolkits/follow-ups`. As the Fixer, a listener
  files each follow-up `pr.owes` reports as a ticket, once. At ten open, or
  after a day with no new one, it starts one Builder on up to thirty.
- **Proves:** the cases of the old `follow-up-queue.test.ts`, read from
  `backup/main-before-gardens`: three filed once; the tenth starts a build;
  quiet at 23 hours and at 24; the cap.
- **Check:** `tests/own/toolkits/follow-ups/index.test.ts`.
- **Needs:** EX-1, CARRY-2. **Ticket:** OWN-13.

### EX-4. A project garden

- **Changes:** `tests/own/roles/project-lead`, `tests/own/roles/planner` and
  `tests/own/toolkits/project-flow`. The lead carries the flow: a planner
  that leaves `plan approved` gets one Builder per ticket. The lead carries
  `review-loop` beside it, unchanged, for the review of each Builder.
- **Proves:** three tickets give three Builders, once each, however often
  the listener looks. A Builder under the lead is routed by the lead's flow
  and not by Home's.
- **Check:** `tests/own/toolkits/project-flow/index.test.ts`; a ninth
  scenario in `tests/acceptance`.
- **Needs:** EX-1, FLOW-2. **Ticket:** OWN-14.

### EX-5. The use-case page

- **Changes:** `tests/own/README.md`: for each example and for the reader,
  the situation, what code decides, what an agent still does, and how to put
  it on a role of a garden. `README.md` links it.
- **Proves:** every path the page names is a file a test loads.
- **Check:** a test that reads the page's paths and finds each.
- **Ticket:** OWN-15.

## Saving

### SAVE-1. "Save this" gives a toolkit with a test

- **Changes:** a skill on the Builder: from a session, write a toolkit in
  your folder and a test that replays the situation in a fake garden. It
  says what stays prose and what becomes a listener, a supervisor or a tool,
  with the examples as its worked cases. `tend/testing` and the SDK's types
  are reachable from your folder.
- **Check:** a test that a toolkit in a scratch folder outside the tree
  type-checks and runs its own test against `tend/testing`.
- **Needs:** EX-5. **Ticket:** OWN-06.

## What the plan changed in the tickets

- OWN-16 is new: the rename, NAME-1 and NAME-2.
- OWN-02 gains `carries` on a role, since a flow toolkit has listeners and
  no tools to pick.
- OWN-04: a declared outcome that nothing reads is shown on the board
  (BOARD-1), not refused at load. Whether an outcome is read depends on the
  garden, which the loader does not know.
- OWN-04 and OWN-14, 21 November: the review loop is out of the stock
  Builder and Fixer (FLOW-2), and the project garden carries it as it is.
- OWN-07: the Fixer starts the reader; nothing stores who holds a pull
  request.
- OWN-09 needs one new fact from GitHub.
