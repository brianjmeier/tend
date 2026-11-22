# Your own toolkits: the build plan

Written 21 November 2026. The why is in [`spec.md`](spec.md). This file is
what gets built: twelve modules, forty-four blocks. Built so far: NAME-1,
NAME-2, NAME-3, LOAD-1, LOAD-2, LOAD-3 and EX-1. Rewritten on 22 November around handing, after Brian's rulings of
that day. Pressing was added the same evening, from his rulings on what a
board can do as him, and Components after it.

A block is one piece that can be built, checked and merged alone. Each says
what it proves (true after it, and not before), what it keeps (true before
and still true after), and the check that shows both. A check for new
behaviour is written first and seen to fail.

Paths are written as they are now: the folder is `toolkits/`.

Every block also runs `bun run check-types` and `bun run check-deps`. A block
that changes what the window shows carries a demo before it leaves draft.

## Words

Ruled by Brian on 20, 21 and 22 November.

| Word | Meaning |
| --- | --- |
| Tool | One thing an agent calls: `pr.view`. |
| Toolkit | What `defineToolkit` makes: tools, listeners, a supervisor, settings, a store, published values, and parts. `pr` is a toolkit. |
| Role | Tools and rules, as now. A role picks tools one by one and may carry whole toolkits. |
| Carry | A role carries a toolkit when its Tendies get all of that toolkit's tools and its listeners run as them. It is standing: every Tendy of that role in that garden. |
| Part | Tools, listeners and words a toolkit declares for one Tendy to hold: the author's part of a review, the reviewer's. |
| Hand | A toolkit's code hands a part to one Tendy, one level below the Tendy it acts as. That Tendy alone is listed the part's tools, runs its listeners and reads its words. It is per Tendy and can be taken back. |
| Open tool | A tool declared once with its words and its input and no code. A part fills it. `review.work` and `review.post` are open: a Reviewer calls them the same whoever handed it the work. |
| Your folder | A folder of `toolkits/` and `roles/` that is yours, loaded beside the one inside the app. |
| Press | A control Tend draws on a board that names a tool and an input. Pressing it calls the tool with you as the caller. An agent or a page can ask for one; only Tend draws it. |
| Component | What sits in a region of a board. Tend ships some that draw themselves: a list, a conversation, a canvas. A toolkit declares others, each a set of regions of other components bound to their data: `pr.pulls`. A role, a garden and another component pick one by name. It is the one word for a piece of a board at any size; "layout" is only how one garden's board is arranged, as in "Lock layout". |
| Value | A named piece of state a Tendy makes in its garden, with a control you set on the board. Tend gives it no meaning: the code that reads it does. |

"Flow" is not a word here. A way of working that is kept is a toolkit, and
`review-loop` is one.

## What is ruled

- Your folder is named by a setting of this machine, empty until you set it.
  The installer never writes it. A linked machine receives it.
- Code in your folder runs inside the daemon like shipped code. What it
  starts is a child of the Tendy that called it and is judged by Safety.
- The package is a toolkit. A tool is the callable.
- A tool can be declared on its own (22 November, Brian: "yes"), with
  `defineTool`, the name NAME-1 freed. It is NAME-3, with `pr` as its first
  user.
- The review loop is not part of the stock Builder (21 November). Brian:
  "the review loop is mine, personal."
- The loop's code is an example only (21 November, Brian: "yes lean"). It
  lives in `tests/own/toolkits/review-loop`, loaded by tests and in no app,
  and in your folder. A fresh Tend starts no review.

Ruled on 22 November, from Brian's question "what's the difference between
a flow and toolkit?":

- **No table of rows.** Brian: "Can't is just be a toolkit? ... Trying to
  not add an unnecessary concept here". `flow(rows)` is not built.
- **The caller is inverted.** A Tendy's own tool call sets the code off;
  nothing looks at everyone's results on a clock. Brian: "Builder finishes
  and ends with a tool call with the result, if that result is ready for
  review the code reacts and spawns the reviewer".
- **The head of the garden is not an orchestrator.** It "just decides that
  we are going to run the review loop and then can forget, the loop just
  runs".
- **A role's tool calls know nothing of the loop.** "The Reviewer does not
  message the Builder, it does not even know there's one. It just knows
  there's some work it has to review and then the code of the loop will tie
  the nods."
- **The loop provides the tools.** "A builder that will not have a reviewer
  (totally possible) should not be told to call that tool or have it."
- **The Reviewer's tools are the same in every setting**, and what they do
  depends on what handed it the work: a Builder's work in a loop, or a pull
  request. Both sides are built, "so we prove the interface is generic
  enough for both cases".
- **Each loop that runs belongs to the Tendy that started it**, and its
  code may act as that owner. Brian agreed.
- **A parent may change the role of a Tendy one level down.** Brian: "I
  agree with the first one".
- **A pull request is the Fixer's.** "It makes sense for the Fixer to own
  the PR. It does not make sense for the Gardener to do so." The loop hands
  the Fixer the part that marks its own pull request ready.
- **Roles declare no outcomes.** The verdict is a fixed choice in a tool's
  input, so there is no string to route on. Brian agreed.
- **Trouble is shown at the Tendy nearest to it, and no parent is woken to
  pass it on.** Brian: "We should never wake a parent agent just to tell me
  to go talk to its child or make the parent a messenger between me and the
  child."
- **The decoupling is held by a check**, not by care. Brian: "we should
  find a way to make it super clear on the code so is hard to miss and
  drift away".

## The modules

| Module | What it owns | Where |
| --- | --- | --- |
| Names | The words toolkit and tool, in the SDK and on disk | `packages/tend/src`, `toolkits/` |
| Loading | Finding, building and reloading role and toolkit code | `apps/daemon/src/registry`, `apps/daemon/src/loader`, `apps/daemon/src/main.ts` |
| Carrying | What a role carries in a garden | `packages/tend/src/admission.ts`, `apps/daemon/src/listeners`, `apps/daemon/src/settings`, `apps/app/src/settings` |
| Handing | What one Tendy was handed, and by whom | `packages/tend/src/toolkit.ts`, `packages/tend/src/admission.ts`, `apps/daemon/src/tendies`, `apps/daemon/src/runtime`, `apps/daemon/src/listeners` |
| Loops | The review loop, the Reviewer's open tools, and the check that keeps roles apart | `toolkits/review`, `tests/own/toolkits/review-loop`, `toolkits/pr`, `roles/`, `tooling/check-boundaries.ts` |
| Machines | Your folder on a linked machine | `apps/daemon/src/machines` |
| The `pr` toolkit | What a pull request owes, and who is woken for it | `toolkits/pr`, `toolkits/github`, `roles/fixer` |
| The board | Showing what a garden's Tendies hold | `apps/daemon/src/boards`, `packages/view`, `apps/app/src/regions` |
| Pressing | What a board does as you: a press, a value, a page that asks | `packages/protocol/src/view.ts`, `apps/daemon/src/runtime`, `apps/daemon/src/boards`, `apps/app/src/regions`, `toolkits/safety-rules` |
| Components | What a toolkit declares for a board, and how a role, a garden and another component pick it | `packages/tend/src/toolkit.ts`, `packages/protocol/src/garden-template.ts`, `apps/daemon/src/boards`, `apps/daemon/src/templates`, `apps/daemon/src/listeners`, `packages/view`, `toolkits/board` |
| Examples | A folder laid out as yours, loaded by tests | `tests/own` |
| Saving | Turning a session into a toolkit | `roles/builder` |

## Order

Names goes first. After it, each line is a lane that can be built by its
own agent. An arrow means "needs".

```text
NAME-1 → NAME-2 → NAME-3
   ├─ LOAD-1 → LOAD-2 → LOAD-3 → LOAD-4 ─┬─ MACH-1
   │                                      └─ EX-1
   ├─ CARRY-1 → CARRY-2 → HAND-1 → HAND-2 → HAND-3 → HAND-4
   │               │                                    └─ LOOP-1 → LOOP-2 → LOOP-3
   │               └─ CARRY-3,  BOARD-1 → BOARD-2 (BOARD-1 also needs HAND-1)
   └─ PR-1,  PR-3,  PR-4,  PR-5,  PR-6        (PR-2 needs PR-1 and HAND-1)
   └─ PRESS-1 → PRESS-2 ─┬─ PRESS-3
                          ├─ PRESS-4
                          ├─ PRESS-5
                          └─ PRESS-6 (also needs LOAD-3) → EX-6
   └─ COMP-1 ─┬─ COMP-2 (also needs CARRY-2)
               └─ COMP-3 → COMP-4 → EX-7 (also needs PRESS-2)
EX-2 and EX-3 need EX-1 and CARRY-2.   EX-4 needs LOOP-1.   LOOP-1 needs EX-1.
EX-5 after EX-2, EX-3, EX-4, EX-6, EX-7 and PR-2.   SAVE-1 last.
```

Carrying and Handing are one lane: both change what a Tendy is listed and
which listeners run as it, and the one function that answers that is
written once.

Blocks in different lanes touch different files, with one known meeting
point: `apps/daemon/src/compose.ts`, which LOAD-3, CARRY-1, HAND-1,
BOARD-1 and PRESS-1 each change by a few lines.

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
  passing, with a case for the names the toolkit holds its tools under.
- **Built on 22 November.** `toolkits/pr/index.ts` went from 244 lines to
  20; its tools are in `toolkits/pr/tools/` as `reads`, `writes`, `claims`
  and `landing`. What the toolkit lists was compared before and after the
  move: names, words and inputs are the same, byte for byte. `release`
  now sits beside `claim`, which no role's list or agent sees.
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
- **Built on 22 November.** The folders are a list in a fixed order, the
  shipped folder first. The `gardener` rule is judged over the joined set.

### LOAD-2. A broken folder of yours never stops the shipped code

- **Changes:** the loader builds each folder and joins what built.
- **Proves:** with your folder refused (a syntax error, a duplicate id), the
  shipped roles and toolkits are loaded and the refusal is kept in words. A
  later fix in your folder loads without a restart.
- **Keeps:** a refused change to the shipped folder leaves the last good
  code running, as now.
- **Check:** `apps/daemon/src/loader/index.test.ts`; one case on real files
  in `apps/daemon/src/loader/real.test.ts`.
- **Built on 22 November.** `Code.state()` is one value with a line per
  folder, each current or refused with its words. A refused folder of yours
  keeps the code that ran while the list of folders is unchanged; a first
  load or a changed list takes what joins. A folder the setting stops
  naming leaves, also while the shipped folder is refused. Each folder
  builds into a place of its own under `builds/`, named by a hash of its
  path; a place whose folder is no longer named is not swept.
- **A limit kept on purpose:** while your folder is refused, a change to the
  shipped folder is not served until yours is fixed, and the shipped
  folder's line still reads current. It shows only while developing Tend
  itself, since an update of the installed app restarts the daemon. While
  the shipped folder is refused, your folder is not judged again.

### LOAD-3. The daemon is told where your folder is

- **Changes:** a setting of this machine, `code.own`, a folder path.
  `main.ts` hands it to the loader. Changing it reloads.
- **Proves:** with the setting naming a folder that holds a toolkit, a
  running daemon lists that toolkit's tools to a role that picks them.
- **Keeps:** with the setting empty, nothing is read outside the app.
- **Check:** `tests/tracer`, one test on the real daemon over a scratch
  home.
- **Built on 22 November.** The setting is text, empty or a path from the
  root, listed under this machine and written only through the app. It is
  read from the state document on every beat (`chosenHere` in
  `apps/daemon/src/settings/index.ts`), so a change reloads without a
  restart; MACH-1 reads it the same way. "Nothing is read outside the app"
  is proved in `apps/daemon/src/loader/index.test.ts`, with files that
  record every path touched. A folder named that holds neither `toolkits/`
  nor `roles/` is refused and not walked on the beat. Not done: a path
  ending in `/` counts as another folder, and naming the shipped folder
  itself is refused as a duplicate of every id.
- **For LOAD-4:** the app has no call yet that reads `Code.state()`.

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

## Handing

### HAND-1. A toolkit hands a part to one Tendy

- **Changes:** a toolkit declares `parts`: each a name with tools,
  listeners and words. Its code hands a part to a Tendy one level below the
  Tendy it acts as, when it starts that Tendy or later, and takes it back.
  What a Tendy was handed is kept with the Tendy, with who handed it. The
  function CARRY-1 wrote answers for a Tendy: its role's file, its garden's
  setting, and what it was handed.
- **Proves:** a Tendy handed a part is listed that part's tools from its
  first turn, runs its listeners as itself, and reads its words; a Tendy of
  the same role that was handed nothing is listed none of them and is
  refused the call. A part taken back is gone from the next turn. A hand to
  a Tendy that is not one level down is refused in words. What was handed
  is still held after the daemon restarts and after the Tendy changes role,
  and ends with the Tendy.
- **Proves:** code in a handed tool can act as the Tendy that called it or
  as the Tendy that handed the part, and what it does says which.
- **Keeps:** a toolkit with no parts loads and runs as now.
- **Check:** `packages/tend/src/toolkit.test.ts`,
  `packages/tend/src/admission.test.ts`; a `handing` suite in
  `packages/tend/src/testing/contract.ts`, on the fake and the real daemon.
- **Needs:** CARRY-1. **Ticket:** OWN-04.

### HAND-2. A parent changes the role of a Tendy one level down

- **Changes:** the rule "a role is taken by a Tendy, for itself alone"
  gains the parent: a Tendy, its code or its agent, changes the role of a
  Tendy one level below it. The changed Tendy is told who did it, as it is
  told now when the person does.
- **Proves:** a parent changes its child's role; a peer, a Tendy two levels
  up and a helper are each refused in words. The child keeps its
  conversation, its worktree and what it was handed.
- **Keeps:** a Tendy takes a role for itself, and the person changes any,
  as now.
- **Check:** `apps/daemon/src/tendies/index.test.ts`; the `roles` suite of
  the contract.
- **Ticket:** OWN-04.

### HAND-3. An open tool is declared once and filled by a part

- **Changes:** a tool may be open: its words and input, and no code. A part
  fills an open tool with code. A role picks an open tool like any other.
- **Proves:** a Tendy that picks an open tool and was handed a part that
  fills it is listed the tool once, with the open tool's words, and the
  call runs the part's code; handed a different part that fills it, the
  same call runs that one. A Tendy handed no filling is not listed the
  tool. A role that picks an open tool is not started bare: the start is
  refused in words that name what hands it, and the role is not offered in
  the Spawn dialog. Two parts that fill one open tool for one Tendy are
  refused at the hand. A filling whose input differs from the open tool's
  does not compile and does not load.
- **Check:** `packages/tend/src/toolkit.test.ts`; the `handing` suite of the
  contract.
- **Needs:** HAND-1. **Ticket:** OWN-04.

### HAND-4. A call that is owed, and trouble shown where it is

- **Changes:** a part names the tool its Tendy owes before its work is
  done. A Tendy whose turn ends without that call is reminded once, by
  code. Trouble a toolkit cannot settle is shown to the person as a
  question of the Tendy nearest to it, raised by code: no agent is woken to
  raise it, and none above it is woken to pass it on.
- **Proves:** a turn ended with the owed call made tells nobody. Without
  it, one reminder; a second such turn raises one question on that Tendy
  and no further reminder. The parent's agent takes no turn in any of it.
  When the nearest Tendy has ended, the question is the next nearest's; a
  toolkit whose Tendies have all ended shows one row on its owner's board
  and wakes nobody.
- **Keeps:** the Builder's "your turn ended with no result" letter is this
  reminder, moved, for any part that names an owed call.
- **Check:** the `handing` suite of the contract;
  `apps/daemon/src/asks` beside its tests.
- **Needs:** HAND-1. **Ticket:** OWN-04.

## Loops

### LOOP-1. The review loop is a toolkit that hands

The loop is three listeners in two stock roles today, looking every thirty
seconds at results (`roles/builder/index.ts:201`, `:202`,
`roles/fixer/index.ts:191`), and the Reviewer's brief names the Builder.

```text
review-loop                       started by a call; belongs to the Tendy that called
├─ tools   start                  starts a Builder and hands it `author`
└─ parts
   ├─ author    handIn            the Builder's work is ready: start a Reviewer, or tell the same one it changed
   ├─ reviewer  fills review.work the work the author handed in
   │            fills review.post the verdict goes to the author; on approve the author becomes a Fixer and is handed `fixer`
   └─ fixer     ready (listener)  marks its own pull request ready once CI is green
```

- **Changes:** `toolkits/review` declares the two open tools, `work` and
  `post`; `post` takes a verdict, approve or ask for changes, as a fixed
  choice. `tests/own/toolkits/review-loop` is the toolkit above. The stock
  Reviewer picks `review.work` and `review.post` and loses
  `tendy.leaveResult` and its outcomes file. The stock Builder loses both
  review listeners, its imports from the Reviewer, and every word about
  review. The stock Fixer loses `ready` and keeps `owed`.
- **Proves:** a Builder started through `review-loop.start` hands in, a
  Reviewer is started beside it and is never told the Builder's name; a
  review asking for changes reaches the Builder in the loop's words and its
  next hand-in goes to the same Reviewer; after three rounds no fourth
  starts and one question is raised on the Builder; on approve the Builder
  is a Fixer, and its pull request is marked ready once CI is green, by the
  Fixer. Two loops in one garden never cross. A Builder started without the
  loop is listed no `handIn` and nothing reviews it.
- **Proves:** the head of the garden takes one turn, the one that starts
  the loop.
- **Keeps:** the eight acceptance scenarios pass; they use their own roles.
- **Check:** `tests/own/toolkits/review-loop/index.test.ts`, holding every
  case of today's `roles/builder/index.test.ts` and the Fixer's `ready`
  cases; `roles/*/index.test.ts`; `tests/acceptance`.
- **Not installed on your Mac before your folder holds the loop and your
  gardens start Builders through it.** The installed 0.1.1 reviews a
  Builder's work from the Builder's own file. An install with this block
  and no loop stops that with no message.
- **Needs:** HAND-4, EX-1. **Ticket:** OWN-04.

### LOOP-2. The same Reviewer on a pull request

- **Changes:** the `pr` toolkit gets a part that fills `review.work` with a
  pull request's facts and diff and `review.post` with a review posted on
  GitHub as that Reviewer, and a tool that starts a Reviewer on a pull
  request and hands it that part.
- **Proves:** the Reviewer's role file, words and tool list are the same in
  both settings: one test starts a Reviewer each way and compares what each
  is listed. A review posted in the loop writes nothing to GitHub; one
  posted on a pull request starts no Tendy and changes no role.
- **Check:** `toolkits/pr/index.test.ts`, over the fake GitHub;
  `roles/reviewer/index.test.ts`.
- **Needs:** LOOP-1. **Ticket:** OWN-04.

### LOOP-3. The check that keeps roles apart

- **Changes:** `bun run check-deps` refuses a role's file that imports
  another role's file or a toolkit's parts, and a role whose words name a
  tool it does not pick or another role. Only a toolkit's file names two
  roles together.
- **Proves:** each rule fails on a fixture that breaks it, with words
  naming the file and the line. The tree passes.
- **Check:** `tooling/check-boundaries.test.ts`.
- **Needs:** LOOP-1. **Ticket:** OWN-04.

## The `pr` toolkit

### PR-1. Findings can wait for a reading

- **Changes:** a setting, `pr.readFirst`. With it on, `owes` gives comments
  and threads as `unread`, not as debts, until a verdict is kept for them on
  the pull request's record. `needs-change` and `needs-answer` make them
  debts; `nothing` moves them aside.
- **Keeps:** with the setting off, `owes` answers exactly as now.
- **Check:** `toolkits/pr/owes.test.ts`.

### PR-2. The reader

- **Changes:** a part of the `pr` toolkit, `reader`, with two tools:
  `unread` (the next finding: who wrote it, where, their words) and `judge`
  (a verdict and one sentence). A role, `reader`, with no tools of its own.
  When a Fixer's pull request has something unread, the `pr` toolkit's
  code, as that Fixer, starts one reader and hands it the part, once; the
  part's listener mails the reader when there is more.
- **Proves:** a verdict reaches the Fixer that holds the pull request though
  nothing the reader was shown held a Tendy's name. `nothing` wakes no one.
  The same finding is told once per head. A verdict outside the three is
  refused with words.
- **Check:** `roles/reader/index.test.ts`, `roles/fixer/index.test.ts`.
- **Needs:** PR-1, HAND-1. **Ticket for PR-1 and PR-2:** OWN-07.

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

### BOARD-1. A source of what a garden's Tendies hold

- **Changes:** a board source: each Tendy in the garden with the toolkits
  it holds and why (its role's file, which garden's setting, or handed by
  which Tendy as which part), and each listener with when it last looked,
  last acted and last failed.
- **Check:** `apps/daemon/src/boards/index.test.ts`.
- **Needs:** CARRY-2, HAND-1.

### BOARD-2. The region

- **Changes:** one catalogue component that draws the source.
- **Check:** `packages/view/src/fill.test.ts`; a test beside
  `apps/app/src/regions/regions.tsx`. Demo.
- **Ticket for BOARD-1 and BOARD-2:** OWN-05.

## Components

Ruled on 22 November, quoted in the spec under "Layouts are yours too". A
role owns nothing that can be shared: it picks by name. So what a board is
made of is kept where tools are, in a toolkit, and any role, garden or other
component picks it. Brian chose the word: "I like that!"
Ticket for COMP-1 to COMP-4 and EX-7: OWN-18.

### COMP-1. A toolkit declares components, and a role picks one by name

- **Changes:** `components` is a required field of a toolkit declaration, a
  record of names, each a list of regions. A role names the component its
  board starts from as `<toolkit>.<name>`. The three in the protocol's fixed
  list (`home`, `garden`, `blank`) become components of a shipped toolkit
  and the list goes. The daemon's store of saved templates and its two calls
  go with it: no screen ever used them. If the `pr` lane's board for the
  Fixer is in the fixed list by then, it becomes a component of `pr`.
- **Proves:** a role in `tests/own` starts with a component from a toolkit
  in `tests/own`, and two roles name the same one. A component that binds a
  source no loaded toolkit publishes, and a role that names a component
  nothing declares, are each refused at load, naming the file.
- **Keeps:** every shipped role starts with the board it starts with now. A
  board a garden already locked is untouched: a component is where a board
  starts, and the board's own arrangement is the garden's.
- **Check:** `packages/tend/src/toolkit.test.ts`,
  `apps/daemon/src/registry/index.test.ts`,
  `apps/daemon/src/boards/index.test.ts`.

### COMP-2. A garden says which component a role starts with

- **Changes:** a setting per garden, pairs of a role and a component,
  inherited down the gardens as what a role carries is (CARRY-2). The
  nearest pair wins, and the role's own pick is used when no garden names
  one.
- **Proves:** with the pair set on a garden, a Builder started there gets
  that component and one started elsewhere gets the role's. A pair naming a
  role or a component that is not loaded is refused when written, naming it.
- **Keeps:** with nothing set, every board starts as in COMP-1.
- **Check:** `apps/daemon/src/settings/index.test.ts`,
  `apps/daemon/src/boards/index.test.ts`.
- **Needs:** COMP-1, CARRY-2.

### COMP-3. A region shows a component a toolkit declared

- **Changes:** a region names its component, and that is either one Tend
  draws or one a toolkit declared. A declared one is drawn inside the
  region, its own regions on its own grid. It is shown by name, so a change
  to it in its toolkit reaches every board that shows it. One edit adds one
  to a live board as one region, from the person or as an agent's proposal.
- **Proves:** two components in `tests/own` show the same small one in
  different places. A component that shows itself, straight or through
  another, is refused at load.
- **Keeps:** a region of a component Tend draws reads and draws as now.
- **Check:** `packages/protocol/src/garden-template.test.ts`,
  `apps/daemon/src/boards/index.test.ts`, `packages/view/src/fill.test.ts`;
  a test beside `apps/app/src/regions/regions.tsx`. Demo.
- **Needs:** COMP-1.

### COMP-4. A component and a source take parameters

- **Changes:** a declared component says the parameters it takes, and the
  region that shows it gives them. A source a toolkit publishes says its
  parameters too, and is read for the garden whose board shows it, with what
  that region gave. Today a toolkit's source takes none and is read once for
  everyone.
- **Proves:** one component shown by two regions with different parameters
  shows different rows, and the same component on boards of two gardens
  reads each garden's own. A parameter not given, or one the component does
  not take, is refused where the region is written.
- **Keeps:** a source with no parameters is listed and read on its clock as
  now, and a source no board shows is not read.
- **Check:** `apps/daemon/src/listeners/index.test.ts`,
  `apps/daemon/src/boards/index.test.ts`.
- **Needs:** COMP-3.

## Pressing

Ruled on 22 November, quoted in the spec under "The board acts as you". One
rule holds all of it: an agent can draw anything, and only Tend draws the
thing you press. Nothing here names a use: a merge hold, a plan approval and
a code example sent back are each a toolkit in your folder using these.
Ticket for PRESS-1 to PRESS-6 and EX-6: OWN-17.

### PRESS-1. A press calls a tool as you

- **Changes:** the app's `boards.press` is answered. A press names a tool
  and an input, and the tool runs with the person as its caller, in the
  garden of that board. The `action` id a press carries today becomes the
  tool's name, and nothing else is called an action. The call is kept with
  the label pressed, the tool, the input and the Tendy that drew it.
- **Proves:** a supervisor judging the call is handed a person as the
  caller. A tool that refuses every caller but the person runs from a press
  and is refused from an agent's call. A press naming a tool that is not
  loaded is refused in words.
- **Keeps:** a Tendy's own call is made and judged as now.
- **Check:** the contract suites on the fake garden and the real daemon; one
  case through the socket in `apps/daemon/src/compose.test.ts`.

### PRESS-2. The board draws a press, and says what it runs

- **Changes:** the app draws a press Tend's own way: the label its drawer
  gave it, and under it the tool's name and the input, written by Tend.
  Inputs the drawer left open are fields drawn from the tool's input schema.
  A drawn view shows its presses, where today it shows its words only, and a
  row of a list may carry one.
- **Proves:** a label that says one thing over a call that does another
  shows both. What is typed in a field is the input sent. A refused press
  shows the refusal's words in place.
- **Keeps:** a view of words draws as now.
- **Check:** a test beside `apps/app/src/regions/regions.tsx`. Demo.
- **Needs:** PRESS-1.

### PRESS-3. A press is your word

- **Changes:** Safety is handed your presses beside the lines you typed. An
  allow may rest on a press and cite it, and Tend checks that the press was
  made, on that Tendy's board or one above it, for that tool and input.
- **Proves:** an allow citing a real press stands. One citing a press never
  made, or made for another tool or input, is refused, as a quote never
  typed is today.
- **Keeps:** an allow citing a typed line is checked as now.
- **Check:** `toolkits/safety-rules`, and the gate's own test.
- **Needs:** PRESS-1.

### PRESS-4. A value a Tendy makes and you set

- **Changes:** a Tendy makes a named value in its garden, with a label and a
  control: a toggle, a choice or words. It shows on a board as a press you
  set. Any code running in that garden or below reads it: a tool, a
  listener, a supervisor, a listener an agent wrote.
- **Proves:** in `tests/own`, a toolkit's supervisor refuses a call while a
  value is on and lets it through once you set it off, and a listener a
  Tendy wrote reads the same value. The value ends with its garden.
- **Keeps:** a setting declared in code is listed, written and read as now.
- **Ruled:** who may set a value has no one answer. Brian: "it will depend
  on the context of the component". So whoever makes a value says it: you
  alone, or you and the Tendy that made it. It is stated every time and has
  no default.
- **Check:** the contract suites; a test in `tests/own`.
- **Needs:** PRESS-2.

### PRESS-5. A page with scripts asks, and only Tend's press acts

- **Changes:** an HTML page may run its own scripts, in a sealed frame with
  no network. It can do two things outside itself: ask for a press, which
  Tend draws outside the frame as in PRESS-2, and tell its own Tendy
  something, which arrives marked as from the page.
- **First:** a proof in WebKit, in the app's own window, that the frame
  reaches neither the daemon, nor the window's bridge, nor the page around
  it. If it can reach any of them this block stops and goes back to Brian.
- **Proves:** a click made by script inside the frame runs nothing. A call
  the page asked for runs only after your press on Tend's control. What a
  page tells its Tendy never reads as your words.
- **Keeps:** a page without scripts is shown as now.
- **Ruled cost:** acting as you from a page takes a second click.
- **Check:** `bun run test:shell` for the frame; a test beside
  `apps/app/src/regions/regions.tsx`. Demo.
- **Needs:** PRESS-2.

### PRESS-6. Kept UI is a tool that draws

- **Changes:** a drawing records what made it: a Tendy on the spot, or a
  toolkit's code. A tool draws a view or puts up a page from its toolkit's
  own folder, so UI kept for reuse is a file in a toolkit beside the tool it
  presses, and reaches every garden and linked machine as the toolkit does.
- **Proves:** a tool in `tests/own` draws a press; two Tendies in two
  gardens call it and show the same thing; the drawing names the toolkit
  that made it, and one written on the spot names the Tendy that wrote it.
- **Keeps:** what a Tendy draws by itself is shown as now.
- **Ruled:** the board keeps one keeping gesture, "Lock layout", which is
  this garden's. Keeping a piece of UI or a component for reuse is "save this"
  (SAVE-1), which writes into a toolkit in your folder. Brian: "yes".
- **Needs:** PRESS-2, LOAD-3.

## Examples

### EX-1. A folder laid out as yours, loaded by tests

- **Changes:** `tests/own`, with `toolkits/` and `roles/`, loaded through
  the real loader beside the shipped folder.
- **Proves:** the tree's own tests load it the way a daemon would.
- **Needs:** LOAD-2.
- **Built on 22 November.** It holds one small toolkit, `greeting`, and one
  role, `greeter`; `tests/own/index.test.ts` loads it, and
  `tests/tracer/own-folder.test.ts` loads it in a compiled daemon.

### EX-2. Step back

- **Changes:** `tests/own/toolkits/step-back` and `tests/own/roles/advisor`.
  As the Fixer, a listener counts the heads that drew a blocking review; at
  the setting's number it starts an advisor beside it, once, and hands it
  the part whose one tool takes its proposal. A supervisor refuses that
  Fixer's pushes with words until the proposal is in. The proposal is put
  to the person as the Fixer's question: here, later, or wider.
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

- **Changes:** `tests/own/roles/planner` and
  `tests/own/toolkits/project`. Its `start` starts a planner and hands it
  the part whose tool takes the approved plan with its tickets. That call
  starts one Builder per ticket through `review-loop.start`, unchanged, so
  each is reviewed.
- **Proves:** a plan of three tickets gives three Builders, once each,
  though the planner hands the same plan in twice. Each Builder's review
  runs apart from the others'. The head of the garden takes one turn.
- **Check:** `tests/own/toolkits/project/index.test.ts`; a ninth scenario
  in `tests/acceptance`.
- **Needs:** EX-1, LOOP-1. **Ticket:** OWN-14.

### EX-6. Only you approve

- **Changes:** in `tests/own`, a toolkit with a tool that refuses every
  caller but the person, and a tool that draws its press. It is the plan
  approval Brian named, kept as an example and in no shipped code.
- **Proves:** an agent that calls the first tool is refused and told to put
  up the press; your press runs it; Safety rests an allow on that press.
- **Needs:** EX-1, PRESS-3, PRESS-6.

### EX-7. One list of pull requests, shown by two roles

- **Changes:** in `tests/own`, a component that is a list of pull requests,
  taking which ones as a parameter, with a press on each row; and two roles
  whose starting components each show it, one for those waiting on a review
  and one for those that owe a fix. It is the list Brian named: "can also
  replace things like the Reviewers list of prs ... The same component maybe
  is also used by Fixers."
- **Proves:** both boards draw the one component with their own rows, and a
  row's press runs its tool as the person.
- **Needs:** EX-1, COMP-4, PRESS-2.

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
  says what stays prose and what becomes a listener, a supervisor, a tool or
  a part handed to a Tendy,
  with the examples as its worked cases. `tend/testing` and the SDK's types
  are reachable from your folder. A press or a page that proved itself is
  kept the same way, as a tool that draws it (PRESS-6), and a board you
  locked as a component of a toolkit (COMP-1); a tool answers a garden's
  board as the text of a component so the Builder does not retype it.
- **Saving generalises first.** Brian: "there's probably a generalization
  step and guidelines that has to be considered when saving something, we
  should not save hardcoded things." The skill has that step: every name,
  repository, pull request, path, person and number that belongs to the one
  garden it came from becomes a tool's input, a setting or a value, and what
  cannot be turned into one is named to the person and not saved. The test
  the skill writes runs the saved thing in a second garden with other
  values.
- **Agents that draw know the rule.** The words of the `board` toolkit's
  tools and the skill say: what you draw or propose is this garden's; look
  for a kept component or a tool that draws before making a new one; "save
  this" is how one is kept, and it is the person's to ask for.
- **Check:** a test that a toolkit in a scratch folder outside the tree
  type-checks and runs its own test against `tend/testing`.
- **Needs:** EX-5. **Ticket:** OWN-06.

## What the plan changed in the tickets

- OWN-16: the rename, NAME-1 and NAME-2, and `defineTool`, NAME-3.
- OWN-02 gains `carries` on a role, since a toolkit may have listeners and
  no tools to pick.
- OWN-03 is not built (22 November): roles declare no outcomes. Its
  reminder for a turn that ended with nothing lives on in HAND-4.
- OWN-04 is rewritten (22 November): no table. It is handing, HAND-1 to
  HAND-4, and the loops, LOOP-1 to LOOP-3.
- OWN-05 shows what each Tendy holds and why. The line for an outcome
  nothing reads is gone with the outcomes.
- OWN-07: the `pr` toolkit starts the reader and hands it its two tools;
  nothing stores who holds a pull request.
- OWN-09 needs one new fact from GitHub.
- OWN-14: the project garden is a toolkit that hands the planner its part
  and starts each Builder through the review loop.
