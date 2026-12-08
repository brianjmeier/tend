# Your own toolkits: the build plan

Written 21 November 2026. The why is in [`spec.md`](spec.md). This file is
what gets built: sixteen modules, fifty-seven blocks. Built so far: NAME-1,
NAME-2, NAME-3, LOAD-1, LOAD-2, LOAD-3, LOAD-4, MACH-1, PICK-1, PICK-2, PICK-3, PICK-4,
CARRY-1,
CARRY-2, CARRY-3, HAND-1, HAND-2, HAND-3, HAND-4, HAND-5, LOOP-1, LOOP-2, LOOP-3, PRESS-2, PRESS-3, COMP-1, COMP-2, COMP-3, COMP-4, COMP-5, EX-1, EX-2, EX-3, EX-4, EX-5, EX-6, EX-7, DOC-1, PR-1, PR-2, PR-3, PR-4, PR-5, the
letter of PR-6, PR-7, PR-8, PRESS-1, DRAW-1, DRAW-2, DRAW-3, BOARD-1, BOARD-2, VAL-1, VAL-2 and VAL-3. Rewritten on 22 November around handing, after Brian's rulings of
that day. Pressing was added the same evening, from his rulings on what a
board can do as him, and Components after it. On 22 November the whole
plan was checked against the code by a reviewer that had not seen it; what
it found is written into the blocks, and the two questions it left for
Brian he ruled the same day: they are under "Ruled after the review".
Picking was added that evening, from his word on typed settings.

A block is one piece that can be built, checked and merged alone. Each says
what it proves (true after it, and not before), what it keeps (true before
and still true after), and the check that shows both. A check for new
behaviour is written first and seen to fail.

Paths are written as they are now: the folder is `toolkits/`.

> Superseded in part on 6 December 2026 by [`remove-handing.md`](remove-handing.md): handing, parts, open tools
> and core owes are gone. A role picks a toolkit's tools directly, the
> toolkit's store records which Tendy holds which job, and its tools check
> that record. HAND-1, HAND-3, HAND-4 and HAND-5, and the parts in LOOP-1,
> PR-2 and EX-2, say what was built before then. HAND-2 still holds.

Every block also runs `bun run check-types` and `bun run check-deps`. A block
that changes what the window shows carries a demo before it leaves draft.

## Words

Ruled by Brian on 20, 21 and 22 November.

| Word | Meaning |
| --- | --- |
| Tool | One thing an agent calls: `pr.view`. |
| Toolkit | What `defineToolkit` makes: tools, listeners, a supervisor, settings, a store, the sources it publishes, parts and components. `pr` is a toolkit, and "Pull requests" is the name a person reads for it. |
| Role | Tools and rules, as now. A role picks tools one by one and may carry whole toolkits. |
| Carry | A role carries a toolkit when its Tendies get all of that toolkit's tools and its listeners run as them. It is standing: every Tendy of that role in that garden. |
| Part | Tools, listeners and words a toolkit declares for one Tendy to hold: the author's part of a review, the reviewer's. |
| Hand | A toolkit's code hands a part to one Tendy, one level below the Tendy it acts as. That Tendy alone is listed the part's tools, runs its listeners and reads its words. It is per Tendy and can be taken back. |
| Open tool | A tool declared once with its words and its input and no code. A part fills it. `review.work` and `review.post` are open: a Reviewer calls them the same whoever handed it the work. |
| Your folder | A folder of `toolkits/` and `roles/` that is yours, loaded beside the one inside the app. |
| Press | A control Tend draws on a board that names a tool and an input. Pressing it calls the tool with you as the caller. An agent or a page can ask for one; only Tend draws it. |
| Component | What sits in a region of a board. Tend ships some that draw themselves: a list, a conversation, a canvas. A toolkit declares others, each a set of regions of other components bound to their data: `pr.pulls`. A role, a garden and another component pick one by name. It is the one word for a piece of a board at any size; "layout" is only how one garden's board is arranged, as in "Lock layout". |
| Source | Data a toolkit publishes for a board to show: `pr.landable`. A region binds a component to a source. |
| Value | A named piece of state a Tendy makes in its garden, with a control you set on the board. Tend gives it no meaning: the code that reads it does. |

Three of these words are already used in the code for something else, and
the new types are named so the two never meet: the protocol's `Hand` is who
acts, the state document's part is a kept piece of it, and `COMPONENTS` is
the list of what Tend draws. "Template" and "starter board" are today's
names for what COMP-1 turns into components; they are not words after it.

Part, Hand and Open tool were removed on 6 December 2026. Job and Result
take their place in the [glossary](../gardens/README.md).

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
| Loading | Finding, building and reloading role and toolkit code, and the state of each folder | `apps/daemon/src/registry`, `apps/daemon/src/loader`, `apps/daemon/src/compose.ts` (where the list is asked for), `apps/daemon/src/settings/tend.ts`; for LOAD-4 a reading in `packages/protocol` with its fixtures, `packages/client`, `packages/view`, `apps/app/src/settings` |
| Machines | Your folder on a linked machine | `apps/daemon/src/machines/placer.ts`, `machines/start.ts`, the flags a far daemon is started with in `apps/daemon/src/main.ts` |
| Picking | What a setting's value is, and the picker the page draws for it | `packages/protocol/src/settings.ts` with its fixtures; in `apps/daemon/src`: `settings`, `machines/linked.ts`, a reading of a machine's folders answered through `compose.ts`; `packages/view/src`; `apps/app/src/settings`, `apps/app/src/kit`; the declarations in `toolkits/databases`, `toolkits/tunnels` and `roles/` |
| Carrying and Handing | The one answer to "what does this Tendy hold": carries, parts, hands, open tools, a parent's role change | `packages/tend/src/{role,toolkit,tool,ports,admission,helpers,work,tend}.ts`, `packages/tend/src/testing/{garden,contract}.ts`; in `apps/daemon/src`: `registry` (`toolkitsPicked`, `listing`), `runtime`, `listeners`, `settings`, `boards` (`catalogueOf`), `tendies` (kept hands, `changerOf`, retiring a run), `runs`, `turns`, `asks`, `serve/mcp.ts`, `mcp-proxy`, `machines/listings.ts`, `compose.ts` (`toolsOf`, `roles.words`); `packages/programs`; `packages/protocol/src/tendies.ts`; `toolkits/garden`, `toolkits/tendy`; `apps/app/src/spawn`, `apps/app/src/settings` |
| Loops | The review loop, the Reviewer's open tools, and the check that keeps roles apart | `toolkits/review`, `tests/own/toolkits/review-loop`, `toolkits/pr`, `roles/`, `roles/reviewer/outcomes.ts` (removed), `tooling/check-boundaries.ts` |
| The `pr` toolkit | What a pull request owes, and who is woken for it | `toolkits/pr`, `toolkits/github`, `roles/fixer`; it meets Loops in `toolkits/pr` and `roles/fixer` (LOOP-1, LOOP-2, PR-2) |
| The board | Showing what a garden's Tendies hold | `apps/daemon/src/boards`, `apps/daemon/src/listeners` (when a listener last acted and failed is not kept today), `packages/protocol/src/garden-template.ts`, `packages/view/src/fill.ts`, `apps/daemon/src/machines/listings.ts`, `apps/app/src/regions` |
| Components | What a toolkit declares for a board, and how a role, a garden and another component pick it | `packages/tend/src/{toolkit,role,index}.ts`, `packages/tend/src/testing/garden.ts`; `packages/protocol/src/{garden-template,garden-board,garden-starter-boards,view,procedures,index}.ts` with its fixtures; in `apps/daemon/src`: `boards`, `registry`, `settings`, `listeners`, `tendies`, `templates` (removed), `machines/listings.ts`, `compose.ts`; `packages/view/src/{fill,fake}.ts`; `apps/app/src/{regions,board}`; `toolkits/board`; every role file; `tests/acceptance/{modules,wired}.ts` |
| Pressing | A press, who made it, and its record as your word | `packages/protocol/src/{view,ids,procedures}.ts` with its fixtures; in `apps/daemon/src`: `runtime`, `gate`, `draws` (a press is matched to what was drawn), `tendies` (what the person said and pressed), `machines/far.ts`, `compose.ts`; `packages/tend/src/ports.ts`; `toolkits/safety-rules`; `packages/client`, `packages/view`, `apps/app/src/regions` |
| Drawing | What made a drawing, an agent's tool to draw, and UI kept in a toolkit | `toolkits/board`, `apps/daemon/src/draws`, `apps/daemon/src/runtime`, `packages/tend/src/tend.ts` |
| Values | State a Tendy makes in its garden and you set from the board | a shipped toolkit `toolkits/values`, held by every role; `apps/daemon/src/machines` for a garden on another machine |
| Pages | A page that runs scripts, and the two things it can do outside itself | `apps/app/src/regions`, `apps/app/src/shell-bridge.ts`, `native/shell` (the window's content policy, and a way to test a page in WebKit that does not exist yet) |
| Examples | A folder laid out as yours, loaded by tests | `tests/own`, `tests/acceptance/scenarios` |
| Saving | Turning a session into a toolkit | `roles/builder`, `toolkits/board`, `apps/pack` and `apps/daemon/src/loader/real.ts` (the SDK and `tend/testing` reachable from your folder) |
| Documents | The words, where the product's own documents say them | `AGENTS.md`, `backlog/gardens/README.md`, `README.md` |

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
   ├─ PR-1,  PR-3,  PR-4,  PR-5,  PR-6, PR-7, PR-8   (PR-2 needs PR-1 and HAND-1; PR-8 needs PR-7)
   ├─ COMP-1 ─┬─ COMP-2 (also needs CARRY-2)
   │           └─ COMP-3 → COMP-4
   └─ PRESS-1 → DRAW-1 → PRESS-2 ─┬─ PRESS-3
                                   ├─ VAL-1 ─┬─ VAL-2
                                   │          └─ VAL-3
                                   ├─ PAGE-1
                                   └─ DRAW-2 (also needs LOAD-3)
PICK-1 needs LOAD-4.   PICK-2, PICK-3 and PICK-4 need PICK-1.   CARRY-3 needs PICK-1.
EX-2 needs EX-1, CARRY-2, HAND-1 and VAL-2.   EX-3 needs EX-1 and CARRY-2.
EX-4 needs LOOP-1.   LOOP-1 needs EX-1.   EX-6 needs PRESS-3 and DRAW-2.
EX-7 needs COMP-4 and PRESS-2.   DRAW-3 needs PRESS-2.
EX-5 after EX-2, EX-3, EX-4, EX-6, EX-7 and PR-2.   SAVE-1 and DOC-1 last.
```

Carrying and Handing are one lane: both change what a Tendy is listed and
which listeners run as it, and the one function that answers that is
written once.

**Where lanes meet.** Four blocks add a required field to a declaration, and
each one touches every `defineToolkit` (118 calls in 47 files) or every
`defineRole` (83 calls in 49 files), the acceptance code and `tests/own`
included: CARRY-1 (`carries` on a role), HAND-1 (`parts` on a toolkit),
HAND-3 (an open tool in `tool.ts`), COMP-1 (`components` on a toolkit, and a
role's `template` naming a component). They also all change what
`apps/daemon/src/registry` checks at load. So they land one after another,
never side by side: Components starts after Carrying and Handing is on
`main`. PRESS-1 and HAND-1 both change the one function in
`apps/daemon/src/runtime` every call goes through. `apps/daemon/src/compose.ts`
is changed by LOAD-3, CARRY-1, HAND-1, BOARD-1, COMP-1 and PRESS-1. LOOP-1,
LOOP-2 and PR-2 change `toolkits/pr` and `roles/fixer`, which the `pr` lane
changes too.

**Your folder across an update.** A folder written before a field existed
no longer loads once the app is updated: the whole folder is refused and
the shipped code runs on (LOAD-2). Each block that adds a field proves the
refusal's words say which file lacks it and what to write (`parts: {}`).
Those words are on screen only once LOAD-4 is in, so LOAD-4 lands before
any of the four.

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
  `compose.ts` asks for it on every beat and hands the list to the loader.
  Changing it reloads.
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
- **Built on 22 November.** One reading, `code.yours`, asked with a machine
  and answered by that machine's daemon
  (`apps/daemon/src/loader/yours.ts`): the folder's path, its state, the
  roles and toolkits loaded from it by name, and the refusal's words. The
  registry's result says which file each role and toolkit came from, so no
  other layer keeps paths. The page shows it beside the setting, for this
  machine and for each linked one, and asks again every second while the
  section is shown, so a folder that becomes refused shows without leaving
  the page. Each state has its own words: loading, loaded with what came
  from it, loaded with nothing in it, and refused, with the daemon's words
  whole and a count of what of Tend's own still runs. With no folder named,
  the field stands alone under a label that says what it holds.
- **Also built:** a text setting's field grows with its value. A linked
  machine's MCP servers were asked on every draw of the app, and are asked
  once. The registry kept its own list of the fields a role must have; it
  is gone, and a file written for an older Tend is refused in
  `defineRole`'s words.
- **Demo:** `~/OWN-01-work/video/out/your-folder-settings.mp4`, 44 seconds,
  on a throwaway daemon over a scratch home.
- **Not done:** the path is typed. PICK-1 and PICK-2 make it a picker.
- **Ticket for LOAD-1 to LOAD-4:** OWN-01.

## Machines

### MACH-1. A linked machine receives your folder

- **Changes:** the placer hands your folder to the far machine as one
  archive named by its content, and the far daemon is started with it.
- **Proves:** a Tendy on the far machine can call a tool from your folder. A
  change in the folder is handed again; an unchanged folder is not.
- **Keeps:** a linked machine with no folder of yours runs Tend's own code
  alone, as now.
- **Check:** `apps/daemon/src/machines/placer.test.ts`; the two-daemon
  acceptance scenario with a toolkit from `tests/own`.
- **Built on 23 November.** Where the build differs from the lines above:
  - **The far daemon is always started the same way,** told one place to
    look for a folder of yours (`--own <build>/own`), whether or not you
    have named one. So naming a folder, changing it, or un-naming it
    reaches a linked machine with no restart of anything there.
  - **Each hand-off is unpacked into a folder of its own,** and one small
    file says which folder is current and the sha256 of what it holds. It
    is swapped by one rename, so the far side never reads half a folder.
    The folder before is kept until the next hand-off, so a build that was
    reading it is not cut. A build that overlapped a hand-off is thrown
    away and built again.
  - **When it is handed:** when the link to a machine comes up, and on each
    reload of Home's code while it is up. An unchanged folder is not sent.
    With no folder named, a reload asks nothing of the machine.
  - **A link out of your folder is never handed.** A link that points
    outside the folder is left out, and the far side is told nothing of
    where it pointed.
  - **Since SAVE-1's stage one** the handed folder holds the
    `tsconfig.json` Tend made, and never `.tend`: the far daemon makes
    its own link to the SDK it carries.
  - **A hand-off that fails** is shown on that machine's row in words and
    is one health report. The row clears on the next hand-off that works.
  - **On the linked machine,** settings shows the folder as what was
    handed and from where, with no field: the folder is named on the
    machine you sit at. A write of `code.own` there is refused in those
    words.
  - **Build output is cleaned.** A build removes the output of every
    folder that is no longer there, so a linked machine does not keep one
    more bundle per hand-off.
  - **Known limit:** during several hand-offs in a row, the folder of the
    code still running can be gone from disk before the next build lands.
    Nothing reads from it once the code is loaded. A toolkit that reads
    files beside itself while it runs would need the far daemon to say
    which folder it runs.
  - **Not proved:** nothing ran on a real machine. The far side is proved
    on two daemons on one machine and on the controlled files.
- **Needs:** LOAD-3. **Ticket:** OWN-01.

## Picking

Brian, 22 November, shown your folder as a typed path and the linked
machines as a box of JSON: "I dont want to be remembering ids". Ruling 38.
A setting says what its value is, and the page draws the picker for it.
What is kept on disk does not change form: a folder is still a path and a
length of time still a number, so no kept setting is rewritten.

### PICK-1. A setting says what its value is

- **Changes:** a setting's control gains three kinds beside the ones it has
  (`packages/protocol/src/settings.ts`): a folder on the machine the
  setting is of; a number, as a count or as a length of time; one of a
  named set Tend already knows, which is a machine, an ssh host, a role or
  a toolkit. The daemon refuses a write outside the kind, in words: a
  folder that is not a path from the root, a pick that names nothing that
  exists. These settings change kind: `code.own`, `databases.folder` and
  each role's repository are folders; `databases.maxRunning` is a count;
  `databases.idleLimit` is a length of time, shown in hours and minutes;
  `tunnels.host` is an ssh host.
- **Proves:** each of those is drawn by its kind and none as a box of text
  or JSON; a count and a length of time are set with no JSON typed; a pick
  offers only what exists and shows the name people use, never an id.
- **Keeps:** a setting declared as text, a toggle, a choice, a secret or a
  list is drawn as now, and every kept value still reads.
- **Check:** `packages/protocol/src/settings.test.ts`;
  `apps/daemon/src/settings/index.test.ts`; a test beside
  `apps/app/src/settings/declared.tsx`. Demo with PICK-2.
- **Built on 22 November**, for the kinds a setting uses today: a folder,
  a repository, a count, a length of time, an ssh host. A machine, a role
  and a toolkit are each one more member of the same union, added by the
  block that first uses one (PICK-4, CARRY-3). Where the build differs from
  the lines above:
  - A role's repository is its own kind, not a folder: its value is a
    folder or the address git fetches it from, and the page says "No
    repository". A role in your folder that still declares it as text
    loads.
  - A count says its least and its most; `databases.maxRunning` is 1 to
    100.
  - An ssh host is refused by its shape only (one name, no spaces, no
    leading dash). Whether it exists is known only on the machine you sit
    at, so the picker offers only real hosts and the daemon does not check.
  - The kind owns the check. The settings' own refusals of a bad folder, a
    bad count and a bad length of time are gone. Newly refused: a folder
    that is only spaces or starts with one, and an ssh host with spaces.
    `databases.idleLimit` lost its upper bound, which nothing used.
  - A setting whose control the page could not draw (a kind that does not
    exist, a count with no most) is refused when its file loads, in words
    that name what is missing. Before, it loaded and the settings page
    could not be read at all.
  - A setting's label wraps. It was cut with no way to read the rest.
- **Needs:** LOAD-4. **Ticket for PICK-1 to PICK-4:** OWN-19.

### PICK-2. A folder is browsed, on the machine it is on

- **Changes:** one reading the app makes, answered by the daemon of the
  machine asked: the folders directly under a path, by name. The picker
  opens at the folder now set, or at home. On top it lists the folders Tend
  already knows on that machine: the ones other settings name and the ones
  its Tendies work in. Typing filters what is listed, and a typed path
  from the root goes there. A folder whose name starts with a dot is listed
  once the typed text starts with one. The machine is the setting's own:
  this machine for a setting of this machine, the garden's machine for a
  setting of a garden.
- **Proves:** your folder is named by clicks alone, on this machine and on
  a linked one, where the list is that machine's. A folder that cannot be
  read says so in the daemon's words. Only names of folders leave the
  daemon: no file's name and no file's contents. A Tendy cannot make the
  reading; it is the app's alone, as `code.yours` is.
- **Keeps:** a path can still be typed whole.
- **Check:** the daemon's test over the controlled files; the view model in
  `packages/view`; a test beside `apps/app/src/settings/declared.tsx`. Demo.
- **Built on 22 November.** The reading is `folders.list`, asked of a
  machine or of a garden (`apps/daemon/src/folders`). A Tendy's own
  credential is refused it, and a test proves that with a real one. A link
  to a folder is listed by the link's own name and its target is never
  sent. There is no limit on entries and none was needed: 22,000 entries
  read in 38 ms.
  - **Which machine, for a setting kept per garden:** the machine the
    garden is kept on. The code has no single machine for a repository,
    which is cloned wherever each Tendy starts, so a garden inside it on
    another machine inherits a path that may not be there.
  - **Known folders** are the folder and repository settings that daemon
    lists and the worktrees of its own live Tendies, with nothing new
    kept. Another machine's folders are never offered.
  - **The picker** writes the folder shown whole above the list, names
    the folder on its Choose button, and takes it with ⌘↵. A repository's
    field says an address can be pasted.
  - **Left:** the picker has its own shell beside the kit's palette and
    model picker, where one shell could serve all three.
- **Demo:** `~/OWN-19-work/video/out/settings-are-picked.mp4`, 78 seconds,
  on a throwaway daemon over a scratch home.
- **Needs:** PICK-1.

### PICK-3. Linked machines are rows

- **Changes:** `machines.linked` is drawn as a row per machine, with its
  ssh host and the state of its link. "Add a machine" lists the ssh hosts
  of `~/.ssh/config` that are not linked yet, which the first screen
  already reads (`machines.hosts`), and offers the host's own name as the
  machine's. A row is removed after a confirmation. The value kept is the
  same map of name to host.
- **Proves:** a machine is linked with nothing typed. A host whose name
  cannot be a machine's name is offered with a field for the name and the
  refusal's words. A machine removed is gone from the page and from the
  links.
- **Also changes:** a section of the settings page is headed by words.
  Today it is headed by a toolkit's id (`mcpProxy`, `code`,
  `safety-rules`), which is one more thing to decode.
- **Keeps:** the first screen sets machines up as now, from the same view
  model.
- **Check:** a test beside `packages/view/src/set-up.ts`; a test beside
  `apps/app/src/settings/settings-page.tsx`. Demo, on an invented ssh
  config, with no connection to a real machine.
- **Built on 23 November.** The rows and the first screen read one view
  model, `linkedMachinesOf`, `hostOffersOf` and `stageOf` in
  `packages/view/src/set-up.ts`. The setting is labelled "Linked
  machines", and what is kept is the same map of name to host.
  - **Adding.** "Add a machine" lists the ssh hosts not linked yet and
    links one under its own name with nothing typed. A host whose name
    already names a machine opens an empty field for a name, with the
    words why; a taken name typed there is refused in place and nothing
    is written. Anything the daemon refuses is said whole on the section.
  - **Removing** asks first, and says what stops and that Tend keeps
    running on that machine itself.
  - **On a linked machine's own section** the rows show name and host
    only, with no Add and no Remove: machines are linked from the machine
    you sit at.
  - **A kept value the rows cannot read** is said in words above the rows
    they can.
  - **Headings.** A toolkit has a required one-line `name` beside its id
    ("Pull requests", "Safety rules"), and its settings are headed by it.
    A role's settings are headed by the role's name, and Tend's own by
    "Tend". A toolkit in your folder written before `name` existed is
    refused with the file and what to write. "Your folder" lists its
    toolkits by name too.
  - **One reading of the links.** The page asks for the links' state once
    a second for the whole page, not once per row.
  - **Not seen for real yet:** rows with a link's state. A scratch daemon
    links nothing unless it is given builds to place, and then it runs
    the real `ssh`, which reads the person's own `~/.ssh`. The rows are
    proved through the rendered page, and are looked at, with the demo,
    when the devbox is linked after the install.
  - **Left:** every heading of a declared section sits 10px further in
    than its rows, as it did before this block. The rows are picked by
    the setting's id in the page.
- **Needs:** PICK-1.

### PICK-4. A list's fields say what they are

- **Changes:** the fields of a list's item are declared with the same kinds
  as a setting. A program's kind is one of the programs Tend can run, its
  machine is a machine, and its path is offered from what that machine was
  found to have. An MCP server's pinned tools are picked from the tools the
  server lists. A Safety decision's role is a role.
- **Proves:** a program is added, and a tool pinned, with no name or id
  typed from memory.
- **Keeps:** a list item kept before this block reads and is drawn.
- **Check:** tests beside `apps/app/src/settings/programs.tsx`,
  `mcp-proxy.tsx` and `list-items.tsx`. Demo.
- **Built on 23 November.** A list declares its fields, each with a kind
  from `Control`, and one form draws any list's item
  (`apps/app/src/settings/item-entry.tsx`, `kind-fields.tsx`). What each
  field shows is decided in `packages/view/src/item-fields.ts`.
  - **A program** is added by picking its kind, named in its adapter's
    own words ("Claude Code"), and its machine. Its path is filled from
    what that machine was found to have, and can be typed over. A kind
    the machine was not found to have says so and stays chosen.
  - **An MCP server's pinned tools** are picked from the tools the server
    lists, with a filter when there are many; the pinned come first, in
    the order pinned. A saved server's name is shown and not edited,
    since its sign-in is kept under that name.
  - **A Safety decision's** role is picked, and its until is a date and a
    time that names its zone, so the page shows the instant the daemon
    enforces. One kept with no zone says so on its field.
  - **A select says what each option is called** (`options: [{ value,
    words }]`), a field says when it applies (`when`: always, or when
    another field holds a value), and a text field says whether what is
    typed is trimmed (`trims`). All three are required. A list with none
    of its fields declared, or a `when` that names a field with a `when`
    of its own, is refused when its file loads, naming the file and what
    to write.
  - **An empty field a value must fill says so on that field** ("Choose a
    machine.", "Choose a date and a time."), and Save sends nothing while
    one stands.
  - **The form** opens in its first field, Enter saves, Escape closes,
    and focus goes back to what opened it. Saving one item keeps the
    others and their order.
  - **The wire changed.** A linked machine on a build from before this
    block cannot read the settings of one after it, and says so, until
    both are updated.
  - **Left:** the ladders keep their own editor.
  - **Demo:** `~/OWN-18-work/video/out/a-role-here-is-picked.mp4`, 77
    seconds, recorded on 24 November on a throwaway daemon: a toolkit is
    added to a role, a board is chosen for a role, and a program's
    machine and kind are picked in a list.
- **Needs:** PICK-1.

**Still typed after this module, on purpose.** Words that are yours: a
name, the comment that asks the review bot, your user on a remote machine.
A repository's address, pasted into its picker.
The name of a program on the path (`databases.cli`, `tunnels.script`). Two
documents kept as JSON, each of which needs an editor of its own and is
not a block yet: how a checkout is pointed at its database
(`databases.checkout`) and Safety's rules (`safety-rules.rules`).

## Carrying

### CARRY-1. One answer to "what does this role carry here"

- **Changes:** a role gets a `carries` list of whole toolkits beside its
  `tools`. One function gives what a role carries in a garden. Admission,
  the list shown to the agent and the listeners' units all ask it.
- **Proves:** a role that carries a toolkit is admitted to all its tools and
  runs its listeners, with no tool of it named in the role's `tools`. A
  toolkit with listeners and no tools can be carried.
- **Every reader asks the one function.** A role's `tools` are read in about
  ten places today, and each must ask it: admission
  (`packages/tend/src/admission.ts`), `toolkitsPicked` and `listing` in the
  registry (which feed the listeners, the board's catalogue, the ended hooks
  and what an agent is listed), `toolsOf` and `roles.words` in `compose.ts`,
  `roleBookOf` in the runtime, the settings (a toolkit that is only carried
  must still have its settings declared), the brief check in `work.ts`, the
  fake garden and the bench. A toolkit every role holds (`base: true`, as
  `garden` is) goes through the same function.
- **Also changes:** `defineToolkit` refuses a toolkit with no tools today;
  it now refuses one that holds nothing at all.
- **Keeps:** a role with an empty `carries` behaves as now.
- **Check:** `packages/tend/src/admission.test.ts`; the `listeners` and
  `roles` suites of `packages/tend/src/testing/contract.ts`, which run on
  the fake and on the real daemon.
- **Built on 23 November.** The one function is `holding`
  (`packages/tend/src/holding.ts`). Asked about a Tendy it answers the
  toolkits, the tools, the listeners and the owed calls, from three
  sources joined: the role's file, the garden's setting, what was handed.
  Asked about a start that has not happened yet it answers the same, so a
  start is refused before anything is made. `toolkitsInUse` and
  `roleBookOf` are gone: nothing else reads a role's `tools`.
  - A role in your folder written before `carries` existed is refused in
    words that say to write `carries: []`.

### CARRY-2. A garden adds to what its roles carry

- **Changes:** a setting kept per garden, `roles.carry`: pairs of a role and
  a toolkit. It is inherited down the gardens and adds up, as lists do.
- **Proves:** with "fixer carries follow-ups" set on a garden, a Fixer
  standing in that garden runs the toolkit's listener, and a Fixer in a
  garden beside it does not. A pair naming a role or toolkit that does not
  exist is refused when written.
- **Check:** `apps/daemon/src/settings/index.test.ts`; one contract case.
- **Built on 23 November.** Until CARRY-3 the setting is written as a
  list of pairs in the settings page's box of JSON.
- **Needs:** CARRY-1.

### CARRY-3. The settings page sets it

- **Changes:** per garden, each role with the toolkits it carries there, and
  a picker of the toolkits from both folders. The role and the toolkit are
  picks of PICK-1.
- **Check:** a test beside `apps/app/src/settings/declared.tsx`. Demo.
- **Built on 23 November.** A garden's settings hold "Toolkits each role
  carries here". Each role that carries something there is a row, and
  under it each toolkit with where it comes from: the role always carries
  it, it was added in a garden above (removed there), or it was added
  here, with a Remove. "Add a toolkit to a role" picks the role, then the
  toolkit, from menus; nothing is typed.
  - **One answer.** What the page shows and what a Tendy is given come
    from one function, `carriedWhy` in `packages/tend/src/holding.ts`. A
    pair in trouble gives the Tendy nothing and says why on its line: the
    role or the toolkit is no longer loaded, every role has it already,
    or the role always carries it.
  - **The page reads** `tendies.carried`, a call of the app's alone,
    answered by the machine the garden is kept on: every role loaded
    there, every toolkit that can be carried (not one every role has, and
    not one with no tool and no listener), and each pair with where it is
    kept. A toolkit from your folder says so, by its id; two with one
    name each show their id.
  - **Writing** checks only a pair the garden does not already keep, so a
    pair gone stale never blocks the rest of the list. A pair the role
    always carries, or one every role has, is refused in words.
  - **A file that declares the toolkit control anywhere but `roles.carry`
    is refused at load:** the control is drawn only there for now.
  - **Left:** two windows writing the list at once can overwrite each
    other, as with every list setting. The demo is PICK-4's.
- **Needs:** CARRY-2, PICK-1. **Ticket for CARRY-1 to CARRY-3:** OWN-02.

## Handing

> Superseded on 6 December 2026 by [`remove-handing.md`](remove-handing.md), except HAND-2.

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
- **A hand reaches the agent by retiring its run.** No program learns of a
  changed tool list in the middle of a session today: the daemon's own door
  says the list never changes (`apps/daemon/src/serve/mcp.ts`), and what an
  agent is told is written once, at launch (`apps/daemon/src/runs`). A role
  change works because it ends the run and starts the next turn fresh, and a
  hand or a take-back does the same.
- **Keeps:** a toolkit with no parts loads and runs as now.
- **Check:** `packages/tend/src/toolkit.test.ts`,
  `packages/tend/src/admission.test.ts`; a `handing` suite in
  `packages/tend/src/testing/contract.ts`, on the fake and the real daemon.
- **Built on 23 November.** Code calls `tend.hand(tendy, part)` and
  `tend.takeBack(tendy, part)`, and `tend.startHanded(role, brief, parts)`
  starts a Tendy already holding them. A toolkit hands only its own parts.
  - **"One level below" is inside only.** The Tendy handed to stands in
    the garden of the Tendy the code acts as. A Tendy beside it is refused.
  - **A hand in the middle of a session** ends the Tendy's resting run at
    once, as a role change does. A hand to a Tendy in a turn takes hold at
    its next turn. The hand does not wait for the next launch: it did, and
    that waited on the hand itself. A hand that lands while the Tendy's
    program is being launched again waits for that launch and ends it.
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
- **Check:** `apps/daemon/src/tendies/index.test.ts`; in the contract,
  beside "a Tendy takes a role for itself" and "a Tendy tends its own
  garden, one level down".
- **Built on 23 November,** as `tend.changeRole(tendy, role)`. One level
  below is inside only, as for a hand.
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
- **Where the call runs:** an open tool's call runs the code of the part
  that fills it, over that part's toolkit's store, not the store of the
  toolkit that declared the tool open. Safety's rules for the tool are
  found by the open tool's name.
- **Check:** `packages/tend/src/toolkit.test.ts`; the `handing` suite of the
  contract; the Spawn dialog reads `pickable` from the registry.
- **Built on 23 November.** Where the build differs from the lines above:
  - **A part of any toolkit fills an open tool,** not only a part of the
    toolkit that declared it. A fill is keyed by the open tool's call name
    and written `fill(openTool, code)`, which is what makes a different
    input fail to compile.
  - **A fill counts only where the role picks the open tool.** Handed to a
    Tendy whose role does not pick it, the part's other tools are held and
    the fill gives nothing.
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
- **Also changes:** an ask is refused today unless a Tendy raises it
  (`apps/daemon/src/asks`); code raises this one as that Tendy's own. A
  turn's end is read from `apps/daemon/src/turns`.
- **Keeps:** the Builder's listener that mails a Reviewer whose turn ended
  with no result stays as it is. It is this reminder, and LOOP-1 removes
  it: only a toolkit that starts the Reviewer can hand it a part, and until
  the loop is one, no code can.
- **Check:** the `handing` suite of the contract;
  `apps/daemon/src/asks` beside its tests.
- **Built on 23 November.** A part says `owes: "<call>"`. What the lines
  above left open, and how it was built:
  - **Which turns count.** Only a turn of work that began with the call
    already owed and ended by itself. A turn you stopped does not count,
    nor one in whose middle the part was handed, nor a turn that is not
    work.
  - **What pays.** The call, once it is admitted and Safety allows it. A
    call that was refused pays nothing.
  - **The count is kept with the Tendy** and survives a restart: reminded
    before a restart, the next such turn raises the question, not a second
    reminder. It ends with the Tendy, and with the part that owed the
    call: a part taken back and handed again starts from nothing.
  - **Trouble names who is asked.** `tend.trouble(tendies, trouble)` takes
    the Tendies to show it to, nearest first, and at least one. It is
    shown as a question of the first of them still alive, which must be
    the Tendy the code acts as or one holding a part that Tendy handed;
    any other is refused in words. It never goes up to a parent the code
    did not name. With none of them alive it is one row on the board of
    the Tendy the code acts as.
- **Needs:** HAND-1. **Ticket:** OWN-04.

### HAND-5. A handed start can be once

- **Changes:** a toolkit can start a Tendy once by key and hand it a
  part in the one call. A second such start answers with the Tendy the
  first one started, and hands nothing twice. Today a toolkit can start
  once by key (`startOnce`) or start handed (`startHanded`), and no call
  does both; underneath, the daemon drops a key that comes with a hand,
  and the fake garden keeps it.
- **Why:** three toolkits built around it, each its own way: LOOP-1
  claims a Reviewer and lets the claim run out, EX-2 starts once and
  hands in a second step, EX-4 keeps claims by brief and takes up
  Builders it finds. Each has a moment where a second Tendy can start.
- **Proves:** on both benches, two starts with one key and one hand
  give one Tendy holding the part once; the second answers with the
  first's Tendy; a restart between them changes nothing. Then LOOP-1,
  EX-2 and EX-4 are rewritten on it and their own proofs still hold.
- **Check:** the `handing` suite of the contract.
- **Built on 25 November,** reviewed by an agent that did not build it.
  - **The call is `tend.startHandedOnce(key, role, brief, parts)`.**
    `startHanded` stays for a start that is not once. A key on every
    handed start would make each caller invent keys, and the daemon
    would keep a record of every start for good.
  - **What is kept** is the Tendy, its role, brief and place, and the
    parts as `toolkit.part`. A second start with the same answers that
    Tendy and hands nothing. Another role, brief, place or parts is
    refused in words. The key is the calling Tendy's, as `startOnce`'s
    is, and because the toolkit is in the part's name, another toolkit
    using the same key as the same Tendy is refused, not answered.
  - **One commit writes the Tendy, its parts and the record,** so there
    is never one without the other. The daemon runs starts under one key
    one after another. Two sent together, and a restart between two,
    give one Tendy.
  - **It hands at least one part.** With none it is refused in words:
    that would be `startOnce`.
  - **A key whose Tendy has ended answers that Tendy again,** as
    `startOnce` does. A toolkit that wants a new one uses a new key, as
    the loop and step-back do ("after" the one that ended).
  - **The fake garden checks a start's brief and parts before its key,**
    in the daemon's order. The review found the two answered differently
    once a part was declared no more.
  - **A break of a store in the fake garden names its toolkit.** A test
    that broke "the second write" rested on how many writes another
    toolkit made first.
  - **The three toolkits on it:** see LOOP-1, EX-2 and EX-4.
  - **Left:** starts under one key are run one after another within one
    daemon process, and a start that never answers blocks later ones
    under that key until a restart, as before. A record of a start made
    before this block reads as holding no part.
- **Needs:** HAND-1.

## Loops

> Superseded in part on 6 December 2026 by [`remove-handing.md`](remove-handing.md): the loop's Builder is a
> `loop-builder` started from its brief, and its Reviewer is the stock one,
> started through `pr.startReviewer`.

### LOOP-1. The review loop is a toolkit that hands

The loop is three listeners in two stock roles today: the Builder's two look
every thirty seconds at results and the Fixer's `ready` every two minutes
(`roles/builder/index.ts`, `roles/fixer/index.ts`), and the Reviewer's brief
names the Builder.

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
- **Two loops never cross by their keys.** A toolkit's store is one for the
  whole daemon, so everything the loop keeps is kept under the Tendy that
  started it.
- **The Reviewer cannot write to the Builder.** The check in LOOP-3 reads
  files, and a Reviewer can still see the Tendy beside it (`garden.peers` is
  every role's) and holds `messages.mail`. The stock Reviewer loses
  `messages.mail`.
- **The reminder moves here.** The `reviewer` part names `review.post` as
  the call its Tendy owes (HAND-4). That replaces the Builder's listener
  that mailed a Reviewer whose turn ended with no result.
- **Tendies in flight.** A Builder in the middle of a review, and a Fixer
  waiting for green, on a build from before this block are reviewed and
  readied by nothing after it. The install note below covers new work; for
  work in flight, the block says in its hand-back what each such Tendy needs
  to be told, and nothing is installed until Brian has read it.
- **Keeps:** the eight acceptance scenarios pass; they use their own roles.
- **Check:** `tests/own/toolkits/review-loop/index.test.ts`, holding every
  case of today's `roles/builder/index.test.ts` and the Fixer's `ready`
  cases; `roles/*/index.test.ts`; `tests/acceptance`.
- **Not installed on your Mac before your folder holds the loop and your
  gardens start Builders through it.** The installed 0.1.1 reviews a
  Builder's work from the Builder's own file. An install with this block
  and no loop stops that with no message.
- **Built on 23 November,** and on `main` after Tend Gardens 0.1.2 was
  published without it. 0.1.2 still reviews a Builder's work from the
  Builder's own file. **The next install carries this block, and from
  then nothing reviews a Builder that was not started through the loop.**
  - **Before the next install, your folder needs the loop.** Five steps:
    1. Copy `tests/own/toolkits/review-loop/index.ts` and `words.ts`
       into `<your folder>/toolkits/review-loop/`.
    2. Point Tend at your folder: Settings, This machine, "Your folder of
       toolkits/ and roles/".
    3. In the garden's settings, "Toolkits each role carries here": add
       "Review loop" to the role that heads the garden.
    4. That head starts a Builder with `review-loop.start`, giving it the
       brief and a key. The same key and brief answer the Builder
       already started; a new key starts another. A Builder started any
       other way is reviewed by nothing.
    5. For reviews of pull requests, choose the repository under the
       Reviewer's settings.
  - **Tendies running when that install lands:**
    - A Builder waiting on a review: its old Reviewer is ended, and the
      Builder is started again through the loop with its brief.
    - A Fixer waiting for green checks: nothing marks its pull request
      ready any more. Tell it to call `pr.ready` once the checks pass.
  - **What a Builder does:** it calls `review-loop.handIn` with its words
    and its pull request's link, or says there is none. The loop starts
    one Reviewer beside it, or tells the same one the work changed. The
    Reviewer reads with `review.work` and answers with `review.post`:
    approve, or ask for changes.
  - **A verdict is for the work the Reviewer read.** One on work that
    changed since is refused and the Reviewer reads again.
  - **After three rounds** no fourth starts; one question is raised on
    the Builder.
  - **On approve** the Builder becomes a Fixer, and its pull request is
    marked ready once its checks are green. Approved work with no pull
    request tells you once.
  - **Letters and role changes come from Tend,** naming no Tendy, so a
    Builder that answers one wakes nobody. The head takes one turn. A
    review's words are quoted in the letter, each line marked, so none
    of them reads as Tend's own.
  - **One Reviewer per Builder,** started once by a key of its Builder
    and the Reviewer it follows (HAND-5). After a restart the key
    answers it, and it is told the work changed. A Reviewer ends with
    the work it reviewed. Before HAND-5 it was claimed before it
    started, and the claim ran out after a minute.
  - **A record the loop cannot read refuses a hand-in in words,** and
    is kept until its head or its Builder ends. A loop caught mid-start
    when HAND-5 lands in your folder is such a record: end that Builder
    and start its work again.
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
- **Built on 23 November.** The tool is `pr.startReviewer`. The verdict
  was first posted on GitHub as a comment that said it. Since 3 December
  (FD-R543) it is an approval or a request for changes, pinned to the
  commit the Reviewer read; on a pull request your own account opened it
  stays a comment, since GitHub takes no verdict there. A Reviewer is
  started only on a pull request of the repository its garden works in.
- **Needs:** LOOP-1. **Ticket:** OWN-04.

### LOOP-3. The check that keeps roles apart

- **Changes:** `bun run check-deps` refuses a role's file that imports
  another role's file or a toolkit's parts, and a role whose words name a
  tool it does not pick or another role. Only a toolkit's file names two
  roles together.
- **Proves:** each rule fails on a fixture that breaks it, with words
  naming the file and the line. The tree passes.
- **Check:** `tooling/check-boundaries.test.ts`.
- **Built on 23 November.** A role's words are read through the files it
  imports, so words kept in a file beside the role are checked too.
- **Needs:** LOOP-1. **Ticket:** OWN-04.

## The `pr` toolkit

### PR-1. Findings can wait for a reading

- **Changes:** a setting, `pr.readFirst`. With it on, `owes` gives comments
  and threads as `unread`, not as debts, until a verdict is kept for them on
  the pull request's record. `needs-change` and `needs-answer` make them
  debts; `nothing` moves them aside.
- **Keeps:** with the setting off, `owes` answers exactly as now.
- **Check:** `toolkits/pr/owes.test.ts`.
- **Built on 22 November**, without the setting. `owes` holds the ruling and
  the record keeps verdicts, but `pr.readFirst` is not declared: with it on
  and no reader to keep a verdict, every comment stayed unread for good and
  the holder was never told. PR-2 declares it with the reader.

### PR-2. The reader

> Superseded in part on 6 December 2026 by [`remove-handing.md`](remove-handing.md): the Reader is no part. Its
> role picks `pr.unread` and `pr.judge`, which find its pull request in pr's
> own `reading:` record.

- **Changes:** a part of the `pr` toolkit, `reader`, with two tools:
  `unread` (the next finding: who wrote it, where, their words) and `judge`
  (a verdict and one sentence). A role, `reader`, that picks those two
  and nothing else; only the part fills them.
  When a Fixer's pull request has something unread, the `pr` toolkit's
  code, as that Fixer, starts one reader inside the Fixer's own garden and
  hands it the part, once; the part's listener mails the reader when there
  is more. Inside, not beside: a Tendy started beside the Fixer is a child
  of the garden the Fixer stands in, so the Fixer could not hand to it.
- **Proves:** a verdict reaches the Fixer that holds the pull request though
  nothing the reader was shown held a Tendy's name. `nothing` wakes no one.
  The same finding is told once per head. A verdict outside the three is
  refused with words.
- **Check:** `roles/reader/index.test.ts`, `roles/fixer/index.test.ts`.
- **Built on 24 November,** reviewed by an agent that did not build it,
  and fixed. The setting `pr.readFirst` is declared with it, and is off
  unless you turn it on.
  - **How a finding reaches the reader.** The Fixer's own look at its
    pull request, on the clock, already reads GitHub. With something
    unread it calls a tool of its own, `pr.read`, with the head and the
    findings. That tool starts the reader, or mails it "N more findings
    wait" when one is alive, once per finding per head. No listener of
    the toolkit or of the reader's part reads GitHub: the only reads are
    the Fixer's look and the reader's own two tools.
  - **One reader per pull request,** inside the Fixer's garden, claimed
    before it is started and taken up again after a restart. It reads a
    batch in one conversation, so the second finding costs less than the
    first.
  - **The reader judges only what it was shown.** `pr.judge` takes the
    finding `pr.unread` last showed, at the head it was shown at, and
    refuses any other in words. A comment that names another finding
    and tells the reader what to say about it moves nothing but itself.
  - **A finding does not wait for good.** One that has no verdict ten
    minutes after it was handed over is owed to the Fixer as it would be
    with the setting off, marked "not read in time". When the reader
    cannot be started at all, everything handed over is owed at once and
    the Fixer is told why.
  - **A verdict reaches the Fixer as a debt** with the reader's sentence
    quoted under it, each line marked: at most 300 characters, one line,
    with characters you cannot see written as codes. The Fixer's skill
    says a quoted line is someone else's words. `nothing` wakes no one;
    the Fixer's next letter counts what was read as needing nothing, and
    `pr.owes` lists it with the sentence.
  - **A thread's words** are read with its file and line, and cut at
    4,000 characters; the reader is told when they were cut.
  - **The reader lives only while something waits.** It is ended by the
    toolkit's code after its last verdict, when nothing waits at the
    head, when the setting is turned off, and when its Fixer no longer
    holds the pull request.
  - **Not offered when you start a Tendy:** the Reader, like the
    Reviewer, is started only by the toolkit that hands it the work.
  - **Left:** replies under a thread are not shown to the reader, only
    its opening words; and a Fixer with a live reader is not ended
    until the reader is.
  - **A role with none of its program's own tools, built on 25
    November.** The reader was left with its program's own tools
    (reading files, a shell), each behind Safety. It holds none now.
    Built, reviewed twice by agents that did not build it, fixed in
    three rounds to five invariants, read by me.
    - **A role says it:** `programTools: "all"` or `"none"`, required of
      every role. A role file without it is refused at load, in words
      that name the field and both spellings. The reader says none;
      every other shipped role says all. **Every role file in your
      folder needs the line `programTools: "all",`.**
    - **The wall is in code, before Safety.** A call of a program's own
      tool by a Tendy whose role says none is refused before any
      supervisor is asked, in words that say its role holds none. A
      role that is not in the loaded code counts as none. The role is
      read again when the gate allows a call that waited.
    - **The launch hides them too:** Claude Code is started with
      `--tools ""`, Pi with `--no-builtin-tools --no-extensions` and
      only Tend's add-on and Pi's own MCP extension. Codex and OpenCode
      cannot run such a role, since not every one of their own tools
      waits on Tend's gate: a ladder skips their rungs for it, a route
      picked on one is refused, and with no rung that can run it the
      start is refused in words.
    - **A live run never outlives its role's answer.** A Tendy changed
      to a role that holds none, a role file edited to none, and a role
      that is unloaded each stop the live run at once; the next words
      start it again without its program's tools. The other way, none
      to all, waits for the turn to end. So clearing your folder's name
      in Settings, or removing a role file from it, stops the Tendies
      whose role came from it; named again, each rests until its next
      words. A folder that fails to load does not do this: what ran
      from it is kept.
    - **No way round through another Tendy.** A Tendy that holds none
      starts, or changes a Tendy to, only a role that also holds none.
    - **It holds no MCP proxy.** The proxy is how your outside tools
      reach a Tendy, so a role that holds none is not offered it and a
      call is refused. A toolkit's `base` can now say
      `"withProgramTools"` for this.
    - **It still gets its skills:** each handed skill's whole text
      arrives in its launch guidance, since it cannot open a file.
    - **What the shipped reader holds now:** `pr.unread` and `pr.judge`;
      the base tools of `garden` and `values`; nothing of the proxy;
      none of its program's own tools.
    - **Checked on the real programs, 25 November.** Claude Code
      2.1.322, one turn on Haiku under a scratch home, as a role that
      holds none: it was started with `--tools ""`, it could not run
      `touch x` and no file was made, its call of `values.read` ran,
      and the tools it named were Tend's twelve and nothing else. Pi
      1.0.0 had no model turn: the OpenCode Go key Pi holds for
      DeepSeek has expired, and the provider says a new key has to be
      made in its console. Its flags were checked without a model, by
      reading the tools Pi declares: under Tend's flags it declares no
      tool of its own and none of your extensions' (25 without the
      flags), a server registered the way Tend's add-on registers
      Tend's is connected and its tool declared, and without
      `--extension builtin:mcp` that server is not connected.
    - **Left:** one Pi turn with a model, once it has a working key,
      to see a Tend tool called through Tend's own server. The ladder does
      not skip a rung on another machine: the far daemon refuses the
      start and does not fall to that machine's next rung. A linked
      machine on an older build starts a reader with all its tools
      until it is replaced. Guidance has no size limit, and one
      argument over 128 KiB on Linux fails as "did not start". On Pi
      your own MCP servers are still offered, and refused at the gate.
      These refusals are not in the gate's journal or its counts.
      Safety can still start its own reviewer, which holds all, with a
      reader's call in its brief; Safety's rule that its reviewer runs
      nothing is what contains that. A role of your own that holds
      none could still pick a press it draws, which runs as you when
      you press it, or tunnels.
- **Needs:** PR-1, HAND-1. **Ticket for PR-1 and PR-2:** OWN-07.

### PR-3. The review bot is asked again on the clock

- **Changes:** a listener calls `pr.resolveBot` when checks are green at the
  head, the head is older than a setting says, the bot's last review is not
  on this head, its last comment does not say it is working, and nobody
  asked since the push. A refusal is one letter to the holder.
- **Proves:** each of the five conditions alone stops the post; a quiet pull
  request is nudged with no event.
- **Check:** `toolkits/pr/nudge.test.ts`. **Ticket:** OWN-08.
- **Built on 22 November.** The listener, `watch`, runs as every Tendy whose
  own result names a pull request, every 15 minutes, and the age a head must
  reach is the setting `pr.botNudgeAfter`. The post is that Tendy's own call
  of `pr.resolveBot`, through admission and Safety: a role that does not
  pick the tool posts nothing. The Fixer picks it; the Builder and the
  Reviewer do not. With `pr.botNudge` empty nothing is posted.
- **Left as it is:** two daemons that each hold a Tendy on one pull request
  can both post if they look in the same moment; the tool reads GitHub
  before it posts and stops when the comment is already there. A bot's work
  is known by phrases in its last comment. A refused post is not tried again
  at that head by the clock: the Tendy is told once and may call the tool.

### PR-4. A stacked pull request owes a rebase when its base moves

- **Changes:** a new fact, how far the head is behind its base. A pull
  request whose base is not the default branch, and that is behind it, owes
  a rebase, once for that base head.
- **Check:** `toolkits/github/facts.test.ts`, `toolkits/pr/owes.test.ts`.
- **Ticket:** OWN-09.
- **Built on 22 November.** The fact is one more request to GitHub on each
  read of a stacked pull request. A read that fails leaves it unknown, and
  unknown owes nothing.

### PR-5. You are told once at the bar

- **Changes:** when every merge rule and gate holds at a head, the person is
  told once for that head, by code. The block settles how: an ask that
  needs no answer if asks can carry one, a line on the board if not.
- **Check:** `toolkits/pr/bar.test.ts`. **Ticket:** OWN-10.
- **Built on 22 November** as a line on the board: an ask cannot carry one
  that needs no answer. The `pr` toolkit publishes the source `pr.landable`,
  and a starter board `pull-request`, the Fixer's, shows it under "May
  merge". A Fixer whose board was kept sees no change. The list is every
  pull request at its bar that a live Tendy's result names, the same on
  every Fixer's board. COMP-1 moves that board into the `pr` toolkit as a
  component.

### PR-6. A holder that ended, and a fuller letter

- **Changes:** when a Tendy holding an open pull request ends, one Fixer is
  started for it, once. A debt's letter carries the head, the link and a
  failing check's last lines.
- **Check:** `toolkits/pr/index.test.ts`, `roles/fixer/index.test.ts`.
- **Ticket:** OWN-11.
- **The letter is built (22 November):** at most 20 of the lines `pr.logs`
  gives, up to the last error, and where the whole log is. The start of a
  Fixer for a holder that ended is the other half, still to build.
- **The start was built, reviewed twice, and not landed (24 November).**
  It ran from the toolkit's `ended` hook: read the ended Tendy's result
  for a pull request link, ask GitHub whether it is open, start one Fixer
  once by a key. Two reviews each found more cases of the same two kinds:
  a failure retried for good, and a hand-on decided from words an agent
  wrote. A read-only advisor was asked why, on Brian's pointer to the
  step-back skill. Its answer:
  - **The hook acts on an edge where the need is a state.** "A Tendy
    ended" happens once, so it needs a delivery guarantee, a key that
    never clears and guesses at intent: who ended it, who started it,
    whose pull request. "An open pull request owes something and no
    live Tendy holds it" can be read again at any time.
  - **Holding is read from words.** The same toolkit binds a Reviewer
    and a reader to a pull request by a record, and `pr.open` knows the
    caller and the number and keeps nothing.
  - **What a third review would have found** after the patches then on
    their way: the trigger nearly dead (nobody ends itself, and a Tendy
    you end was to be skipped), once meaning once ever, a hand-on lost
    if the daemon died in between, and no Fixer for any ended Builder,
    since a Builder's repository is another setting.
  So the start is PR-7 and PR-8 below. Tend's core gains no toolkit
  that starts a Tendy from an `ended` hook.
- **What landed from that work:** an `ended` hook runs under the tool
  deadline; stopping the daemon does not wait on one that never returns;
  one cut at the deadline is not run again beside itself; a claim under
  a key is kept in the one commit that keeps the Tendy it started; a key
  too long to keep is refused in words; the pr tools refuse a missing
  pull request or repository as gone, from the answer GitHub really
  sends; the fake garden reads automations per garden for its
  listeners, as the daemon does. Reviewed by an agent that did not build
  it: nothing to fix before it landed.
  - **Left:** the fake garden accepts a start's key of any length where
    the daemon refuses a long one. On the fake and on the daemon's test
    bench, asking to listen in a garden whose automations are off
    answers "listening", where the daemon answers that it is kept and
    its looks are off. A toolkit's store still throws on a key too long
    to keep.

### PR-7. A pull request has a recorded holder

- **Changes:** the `pr` toolkit keeps, for each pull request it knows in
  a garden, which Tendy holds it. `pr.open` records the caller. A new
  `pr.take` records a Tendy you briefed on a pull request it did not
  open. Code records a Fixer it starts for one. When a holder ends, its
  `ended` hook clears the record: a write to the toolkit's store, with no
  read of GitHub and no start. The watch, the reader, the bar and the
  Fixer's owed look read the record. A result's words go back to being a
  report.
- **Proves:** a Tendy that opens a pull request holds it with no result
  left; one that only mentions a link in its result holds nothing; a
  second take of a held pull request is refused, naming the holder; an
  ended holder's pull request reads as held by nobody.
- **Keeps:** a Tendy that holds a pull request by the words of its result
  today is still watched until it ends. Say how in the block: read the
  words only where no record exists, for Tendies started before this
  block, and delete that reading in the block after.
- **Check:** `toolkits/pr/holder.test.ts`; the contract suites;
  `roles/fixer/index.test.ts`.
- **Built on 24 November,** with PR-8, after a review and a re-check by
  agents that did not build it.
  - **One owner,** `toolkits/pr/holder.ts`, answers who holds a pull
    request and which ones a Tendy holds, and is the only writer of
    the record's `holding` (the pull request, its garden, its holder,
    and the holder before). The watch, the reader, the bar and the
    Fixer's owed look ask it.
  - **Two new tools:** `pr.take`, which asks GitHub nothing, and
    `pr.held`, which reads the record.
  - **Whether a holder lives is asked of the roster at each read,** so
    a lost `ended` hook cannot leave a dead holder. The hook clears
    the holder, and a garden that ends lets go of the pull requests
    nobody in it holds.
  - **A Tendy takes one pull request.** The take is a key pr keeps per
    Tendy, set before the holding is written, so a take that loses
    writes nothing. It is freed only when that very call set it and
    the pull request went to another Tendy. A Tendy's end does not
    free it, so a restored Tendy's take stays spent. Pull requests a
    Tendy opens are not takes. The refusal names what the take was
    spent on.
  - **Why the bound:** the first review had one Tendy take five pull
    requests Tend never opened, end, and get five Fixers started. My
    own first guard for takes sent together was wrong: the re-check
    showed it could delete a pull request's record. The key is the
    re-check's design.
  - **The words of a result are read in one place,** for a Tendy that
    was alive when pr first kept holders and has no record. A take
    asks that reading too. It is the one thing a later block deletes.
  - **Left:** a take key stays for every Tendy that ever took. Holding
    by words and a take by another are not one step, so the two can
    cross in the moment between a read and a write.
- **Needs:** PR-1.

### PR-8. An open pull request nobody holds gets a Fixer, on the clock

- **Changes:** a listener of the `pr` toolkit, run as the garden's own
  Tendy, looks for recorded open pull requests with no live holder that
  owe something (PR-1's debts), and starts one Fixer inside the garden
  for each, recorded as its holder, once per orphaning: the key holds the
  holder that ended. A Tendy may already start one once by a key, so core
  does not change. A read of GitHub that fails is the listener's failure:
  told once, looked at again on its schedule.
- **Proves, as one table of sequences** over open, take, end by you, end
  by a parent, restore, a GitHub fault, a restart and a look, on the fake
  garden and on the daemon: after a look with GitHub reachable, every
  recorded open pull request that owes something has exactly one live
  holder, or the garden's conversation says once why not; and starts
  never exceed orphanings.
- **Costs:** up to one look of delay. A garden whose head picks no `pr`
  tool has nobody to look, and nothing says so: "What runs here" lists
  Tendies and their listeners, not pull requests, and is on no board by
  default. A pull request opened outside `pr.open` is held by nobody
  until taken.
- **For Brian:** a Fixer starts only when something is owed, so who
  ended the holder does not matter. Say if a holder you end yourself
  should leave its pull request alone even when it owes something.
- **Check:** `toolkits/pr/orphans.test.ts`; the contract suites.
- **Built on 24 November,** with PR-7. Tend's core did not change.
  - **The look is the listener `pr.orphans`,** every five minutes, run
    as each Tendy that holds pr, over its own garden only. It starts
    one Fixer per orphaning, by a start-once key of the pull request
    and the holder that ended, and records the Fixer as holder. A pull
    request GitHub says is gone, merged or closed is dropped in the
    same look.
  - **The default head looks.** The first review found that in the
    default setup nobody did: the Gardener held no pr tool. The
    Gardener now picks one, `pr.held`, which makes pr's listeners run
    as Home. Home's agent is shown that one call. With nothing recorded
    Home's looks send no request and say nothing.
  - **What is said:** only "No Fixer was started for …", once per
    orphaning, as mail from the head to itself. A start says nothing:
    the new Fixer in the garden shows it, and a message would wake the
    head's agent for no reason.
  - **Proof:** the table of sequences, twenty rows on the fake garden
    and on the daemon's bench, and
    `apps/daemon/src/runtime/pr-look.test.ts` with the real Gardener,
    Builder and Fixer: a Builder in Home opens a pull request, you end
    the Builder, it owes something, and one look as Home starts one
    Fixer that holds it.
  - **Left:** a Fixer just started could take another pull request in
    the one write before the look records it, and the look would then
    report a fault on each look. A take that lands between the look's
    read and its start is proven on the fake garden only. When GitHub
    is out, Home is told once per failing stretch. Its words said
    "crashed" twice until 25 November. The fake garden refuses the person
    ending a Tendy someone else started, and the daemon allows it.
- **Needs:** PR-7.

## The board

### BOARD-1. A source of what a garden's Tendies hold

- **Changes:** a board source: each Tendy in the garden with the toolkits
  it holds and why (its role's file, which garden's setting, or handed by
  which Tendy as which part), and each listener with when it last looked,
  last acted and last failed.
- **Also changes:** only a listener's last look is kept today; when it last
  acted and last failed are kept from this block on. A garden on another
  machine is answered by the daemon that hosts it, through the listing.
- **Check:** `apps/daemon/src/boards/index.test.ts`,
  `apps/daemon/src/listeners/index.test.ts`.
- **Built on 24 November,** reviewed by an agent that did not build it,
  and fixed.
  - **The source is `garden.holds`.** Each Tendy's line carries what it
    holds: every toolkit with why (every role holds it, its role holds
    it, a garden's setting adds it, or a Tendy handed it a part), and
    every listener with how often it looks, when it last acted and its
    last failure.
  - **A listener's record is kept per Tendy** under `listeners/ran`:
    looked, acted, and the last failure with its time, what failed and
    why, cut at 300 characters. A record ends with its listener: a late
    answer does not bring one back.
  - **A look moves nothing on the page.** A listener that looks every
    five seconds would otherwise send every board again every five
    seconds. Only its first look, an act and a failure do. So the page
    says how often a listener looks and never how long ago it looked.
  - **A look skipped because the last one still runs is not a look.**
  - **The daemon says whether a Tendy's listeners look,** by the same
    function that stops them when automations are off in its garden or
    one above it; the page does not work it out.
  - **Another machine:** the daemon that hosts a garden answers what its
    Tendies hold, through the listing. One that runs an older Tend
    answers nothing for it, and the page says so.
- **Needs:** CARRY-2, HAND-1.

### BOARD-2. The region

- **Changes:** one catalogue component that draws the source.
- **Check:** `packages/view/src/fill.test.ts`; a test beside
  `apps/app/src/regions/regions.tsx`. Demo.
- **Built on 24 November.** The component is `holds`.
  - **Each Tendy is a heading and its lines:** what it holds beyond its
    role, each with why ("the setting of Shelf adds it to the Builders
    inside it", "Home handed it the reviewer part"), or "Holds only
    what every Builder holds."
  - **Each listener is named by its toolkit or role, never by an id,**
    and says "looks every 5s and last acted 3m ago", "has not acted
    yet" or "has not looked yet". Its last failure sits under it in the
    words that were kept.
  - **Automations off is said once per Tendy with listeners:**
    "Automations are off in Shelf, so Builder's listeners do not look."
  - **A garden with no listener** says "No Tendy here has a listener."
  - **To see it with nothing real:** the board `greeting.desk` in
    `tests/own` has the region "Held here". Seen on a scratch daemon
    with four Tendies and three listeners, wide, narrow and dark; a
    failure line and another machine's Tendies by tests only.
  - **Fixed on 25 November:** a failure's kept words named the
    listener by its dotted id under a row that names it in words. A
    crash now carries only what went wrong, and each place that shows it
    names who crashed: the row reads "5m ago it crashed: …".
  - **Left:** a failure kept before that fix reads "it crashed:
    follow-ups.due crashed: …" until that listener fails again; a
    role's plural adds an "s". **Demo owed.**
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
  list (`home`, `garden`, `blank`) and the daemon's two more (`agent`,
  `code-tendy`) become components of a shipped toolkit and both lists go.
  The daemon's store of saved templates and its two calls go with it: no
  screen ever used them. The board the `pr` lane gave the Fixer becomes a
  component of `pr`. The wire already has a view that places a component by
  id and one that shows a board, both unused: this block uses them or
  removes them.
- **Kept by an installed build:** a board a garden locked reads as it did,
  whatever its regions name. A region whose component is no longer loaded,
  because its toolkit went or your folder is refused, is shown as that one
  region in trouble; today one such region makes the whole board fall back
  to its start and refuse every change. Saved templates left in the state
  document are removed on first start.
- **Proves:** a role in `tests/own` starts with a component from a toolkit
  in `tests/own`, and two roles name the same one. A component that binds a
  source no loaded toolkit publishes, and a role that names a component
  nothing declares, are each refused at load, naming the file.
- **Keeps:** every shipped role starts with the board it starts with now. A
  board a garden already locked is untouched: a component is where a board
  starts, and the board's own arrangement is the garden's.
- **Check:** `packages/tend/src/toolkit.test.ts`,
  `apps/daemon/src/registry/index.test.ts`,
  `apps/daemon/src/boards/index.test.ts`, with a case on a board kept in
  the shape `main` has today; `tests/acceptance`.
- **Built on 24 November,** reviewed by an agent that did not build it,
  and fixed.
  - **Before the next install, your folder changes in two places.**
    1. Every toolkit declares `components`. One with none writes
       `components: {}`.
    2. Every role writes `board: "<toolkit>.<name>"` where it wrote
       `template: "<name>"`. The five that shipped are `board.home`,
       `board.garden`, `board.blank`, `board.agent` and
       `board.code-tendy`; the Fixer's is `pr.pull-request`.
    A folder that has not changed is refused at load, and the refusal
    says what to write: `template "garden"` is told `board.garden`.
  - **What an installed build keeps:** a board a garden locked reads as
    it did. Saved templates in the state document are removed on first
    start; no screen ever used them. One that cannot be removed is
    reported and the daemon still starts.
  - **One region in trouble is one region in trouble.** A region whose
    component is not loaded says so in words, and the rest of the board
    draws and changes.
  - **A board from an older daemon on a linked machine** reads as one in
    no trouble, so its Tendies stay listed.
  - **A name is found only where its toolkit declares it.** A tool, an
    open tool, a part, a component, a source or a padding called
    `constructor` or `toString` was found on every JavaScript object: a
    part called `constructor` crashed the daemon and one called
    `toString` was handed as done. All are refused as unknown now,
    through one helper.
  - **Removed:** the two unused views, `board` and `placed`, and the
    daemon's two calls for saved templates.
- **Needs:** HAND-4 on `main`, since both change the toolkit declaration.

### COMP-2. A garden says which component a role starts with

- **Changes:** a setting per garden, pairs of a role and a component,
  inherited down the gardens as what a role carries is (CARRY-2). The
  nearest pair wins, and the role's own pick is used when no garden names
  one.
- **Whose boards change:** a board nobody locked is not kept; it is read
  from its start each time it is shown. So the pair changes the board of
  every Tendy of that role in that garden whose board was never locked, the
  ones already running included, and a locked board is untouched.
- **Proves:** with the pair set on a garden, a Builder there shows that
  component and one elsewhere shows the role's. A pair naming a
  role or a component that is not loaded is refused when written, naming it.
- **Keeps:** with nothing set, every board starts as in COMP-1.
- **Check:** `apps/daemon/src/settings/index.test.ts`,
  `apps/daemon/src/boards/index.test.ts`.
- **Built on 24 November,** reviewed by an agent that did not build it,
  and fixed.
  - **The setting is `roles.board`,** "The board each role starts from
    here", in a garden's settings. The nearest pair whose component is
    loaded wins; a pair whose component is not loaded is passed over,
    and the page says so under it, with why.
  - **A board left as it started keeps nothing,** so it follows the
    setting again. A proposal that was discarded used to pin it.
  - **Picked, not typed,** since 24 November. "Choose a board for a
    role" lists the loaded roles; a role's own menu lists every
    component a loaded toolkit declares, by toolkit, with the one in
    use ticked. A role with one board shows it on its own row, with
    where it was chosen ("Chosen here", or "Chosen in Home: change it
    there") and Remove. After a pick or a remove, focus is back on the
    row's menu.
  - **A pick or a remove changes one pair kept in this garden.** A pair
    chosen in a garden above is never copied down or changed from here.
    A role or a component that is no longer loaded stays listed and
    says so.
  - **Left:** when a folder that holds only toolkits is reloaded while
    the page is open, the menus keep the old components until the next
    change or until the page is opened again. A toolkit or a role that
    declares a setting of its own cannot use this kind of control yet;
    it is told to name a component as text.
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
- **Built on 24 November,** reviewed by an agent that did not build it,
  and fixed.
  - **A region shows a declared component by name,** written
    `<toolkit>.<name>` with no source of its own. Its regions are drawn
    inside the region's cell, on the component's own grid, with no
    frame of their own. A component with one region shows one title:
    the outer one, or its region's own when the outer has none.
  - **Narrow, it becomes a column.** A component lays itself out by its
    own width, not the window's: under about 50rem its regions stack.
    On a phone they are part of the list.
  - **Bounds, one owner.** A component shows others at most three deep
    and draws at most 48 regions, counting those inside what it shows;
    past either it is refused when its folder loads, shipped toolkits
    included. A board draws at most 96: a proposal past that is refused
    in words, and on a kept board the region that crosses it says so
    and the rest draw. One walk beside `COMPONENT_DEPTH` in
    `packages/protocol/src/garden-template.ts` counts all of it.
  - **A component that shows itself,** straight or through another, is
    refused at load, naming the chain.
  - **Trouble stays where it is.** One inner region in trouble is that
    one region in trouble, with its path said ("Region "desk":
    pr.desk's region "left": …"); the regions beside it draw. A
    component whose toolkit is gone says so in its region.
  - **An inner source must be one the garden has.** A component whose
    inner region reads a source that is not in the catalogue is in
    trouble with the sources named.
  - **Two tools for an agent.** `board.add` proposes a region of a
    component Tend draws, with its source; `board.show` proposes one a
    toolkit declared, by name. The Gardener and the Builder pick both.
    A name nobody declares is refused with the closest declared names.
  - **A drawing or a canvas is not shown inside a component.** They
    show on a board's own regions; inside, the region says so.
  - **Proved** in `tests/own`: the greeting toolkit's two components
    show the same small one in different places. And my look at the
    page at 1440, 1024 and 600 wide and on a phone.
  - **The wire's mark moved,** since a Tendy is now listed with the
    components its board shows. A phone app built before this says the
    Mac is newer and what to install.
  - **Left:** a board's troubles and listing are worked out again on
    each reading, for every board, with nothing kept between. It is
    bounded by the 96, and a cache needs its own owner. Demo owed.
- **Needs:** COMP-1.

### COMP-4. A component and a source take parameters

- **Changes:** a declared component says the parameters it takes, and the
  region that shows it gives them. A source a toolkit publishes says its
  parameters too, and is read for the garden whose board shows it, with what
  that region gave. Today a source of Tend's own can take parameters
  (`garden.drawing` does) and a toolkit's cannot, and a toolkit's source is
  read once for everyone, on its clock, whether or not a board shows it.
- **Another machine:** a toolkit's sources do not cross the link today, so a
  garden on another machine shows this machine's reading. From this block
  the daemon that hosts a garden reads its sources, and the listing carries
  them.
- **Proves:** one component shown by two regions with different parameters
  shows different rows, and the same component on boards of two gardens
  reads each garden's own. A parameter not given, or one the component does
  not take, is refused where the region is written.
- **Keeps:** a source with no parameters is listed and read on its clock as
  now.
- **Check:** `apps/daemon/src/listeners/index.test.ts`,
  `apps/daemon/src/boards/index.test.ts`,
  `apps/daemon/src/machines/listings.test.ts`.
- **Built on 24 November,** after two reviews by agents that did not
  build it and a last round to the second one's list.
  - **A source says the parameters it takes:** `params: ["kind"]` and
    `read: async (tend, params) => …`. A component says its own as
    `{ params, regions }`, and a region inside passes one on by writing
    `{name}` as the value. On a board a value written `{name}` is
    refused: only a component passes a parameter on.
  - **The rules have one owner,** `packages/protocol/src/garden-template.ts`:
    at most 8 parameters a source, 256 characters a value, a parameter
    not given or not taken refused where the region is written.
  - **Who reads:** the daemon that hosts a garden reads a source that
    takes parameters, once for each garden and binding a board shows:
    at once when a board first shows it, then on the source's clock,
    under a tool's deadline. A binding no board shows is not read and
    its reading goes. A source with no parameters is read once for
    everyone on its clock, as before.
  - **Each Tendy's listing carries its readings.** A machine on an older
    Tend lists none, and the page says so: "<machine> runs an older
    Tend, so it does not read X for this board: update Tend there."
  - **A reading that fails is that region's trouble,** in the toolkit's
    words cut at 300 characters. It is no longer reported as a fault of
    the daemon.
  - **A written region is checked whole, once,** where the component is
    written (`writtenRegionFaults`). Both reviews found a region
    written wrongly refused in a thrown error's words naming no file:
    first its `params`, then its `source`. So the kind was fixed, not
    the field: every field the board reads, in one family of words,
    proven by 294 generated cases through the real build (14 fields, 7
    odd values, 3 depths).
  - **The fake garden reads as the daemon does:** the same deadline and
    cut, a first read when a board newly shows a binding, and a late
    read dropped. The contract runs these rows on both.
  - **The data the page reads lost `published`,** which no region read
    any more, so the wire's mark moved. A page left open across a
    daemon update shows a lost connection until it is reloaded, as
    after every earlier change of the data's shape. The phone says
    plainly that the two speak different wires.
  - **Left:** no two-daemon test checks a devbox's reading as seen
    through Home. What boards show is rebuilt on every change, unmeasured
    with many Tendies. A board kept with a `{name}` value before this
    block is not checked again. The Mac page does not say "versions
    differ" when it meets a daemon a build apart. **Demo owed.**
- **Needs:** COMP-3.

### COMP-5. A row a source reads carries a press

- **Why:** added on 25 November, from EX-7. The list Brian named needs a
  press on each row of a list that code keeps current. Without this an
  agent had to draw a snapshot of the list to put presses on it, and
  code can decide that.
- **Changes:** a row of a list a toolkit's source reads may carry a
  press: a label, a tool, the input the source fixed and the fields left
  open, a press's shape as it is. The board draws it in Tend's own frame.
  `boards.press` on such a row runs only if the daemon's own current
  reading of that source, for that garden, holds that press at that
  place. Its maker is the toolkit that publishes the source. A region
  inside a component may hold such a list, found by its place in the
  board's region through the components it shows.
- **Proves:** on both benches: a row's press runs its tool as you, made
  by the publishing toolkit; the same press after the rows changed is
  refused and nothing runs; another tool, another input, or a place no
  row holds is refused; rows inside a component; a region in trouble
  beside one that is not; a read that failed; a change to the layout
  that waits on you; another garden's rows. Through the socket on the
  daemon's own wiring. The page and the daemon number presses alike.
- **Keeps:** `boards.press` as it is. PRESS-3: a press is your word only
  for the call it ran. C12: a drawing or a canvas inside a component
  holds no press.
- **Check:** the contract suites;
  `packages/protocol/src/region-presses.test.ts`;
  `packages/view/src/fill.test.ts`; `apps/app/src/regions/listed.test.tsx`;
  the case "a row's press over the socket" in
  `apps/daemon/src/compose.test.ts`.
- **Built on 25 November,** reviewed and re-checked by agents that did
  not build it.
  - **One function numbers a region's presses,** `pressesIn` in the
    protocol, and the page and the daemon both call it with the same
    input: what the daemon sends the page. The first build walked the
    board twice, once on each side.
  - **What holds a press:** a region the board keeps, not one a waiting
    change to the layout shows (its rows are drawn without presses and
    say so); a reading whose last read worked; an inner region not in
    trouble, while its neighbours keep theirs; and for drawn presses,
    only a region bound to a drawing or a canvas.
  - **A read that failed keeps its last rows and holds no press.** It is
    a new kind of reading, `kept`: the last value and why the read
    failed, shown above the rows.
  - **A reading that is not a list is its region's trouble,** in the
    words of what could not be read.
  - **`board.show` gives a component its parameters,** so an agent can
    place one that takes them. That was a hole in COMP-4.
  - **The wire changed:** a row may carry `press`, a reading may be
    `kept`, and `listed` and `reading` are shapes of the wire now. An
    older phone is told the versions differ. An older daemon linked to a
    newer one refuses the newer machine's whole listing while any of its
    readings is `kept`, and goes on showing the last one it could read.
    Nothing is misread and nothing runs, but it is wide: every machine
    you link must be on one build, as the phone and the Mac must.
  - **A region that holds no press now says so.** The re-check found it
    answered "it was drawn again since" when its read had failed.
  - **Left:** which tool a row's press names, and whether a parameter is
    echoed into its input, are the toolkit author's to get right: the
    frame shows what runs. A press that writes is proven on the daemon's
    bench, and through the socket only a press that reads. When a
    toolkit's code is replaced while a read is in flight, the rows the
    old code read stay pressable until the new code's first read. The
    fake garden reads a source that is read once for everyone from
    Home's machine alone, where the daemon reads each machine's own; no
    test presses such a row on another machine yet. A role's `board` and
    the `roles.board` setting cannot give parameters, which is why EX-7
    has two starting components that differ in one word. **Demo owed.**
- **Needs:** COMP-4, PRESS-2.

## Pressing

Ruled on 22 November, quoted in the spec under "The board acts as you". One
rule holds all of it: an agent can draw anything, and only Tend draws the
thing you press. Nothing here names a use: a merge hold, a plan approval and
a code example sent back are each a toolkit in your folder using these.
Ticket for PRESS-1 to PRESS-3, DRAW-1 to DRAW-3, VAL-1, PAGE-1 and EX-6:
OWN-17.

### PRESS-1. A press calls a tool as you, and only your click makes one

- **Changes:** the app's `boards.press` is answered. A press names the
  region it was drawn in, and the daemon runs it only if that region holds
  that press now: the tool, and the input its drawer fixed. The tool runs
  with the person as its caller, in the garden of that board. The `action`
  id a press carries today becomes the tool's name; a kept drawing that
  says `action` still reads. The call is kept with the label pressed, the
  tool, the input and the Tendy that drew it, on the machine that hosts
  that board's Tendy.
- **What exists:** the runtime can already make a call as the person, and
  only tests reach it. A person's call skips the gate in four places today:
  the runtime runs it straight, the checker allows every caller that is not
  a Tendy, the gate does not queue it, and Safety refuses to review a check
  that is not a Tendy's. Supervisors are found by Tendy.
- **Proves:** a tool that refuses every caller but the person runs from a
  press and is refused from an agent's call. A press that names a region
  holding no such press, a tool that is not loaded, or an input other than
  the one drawn, is refused in words. A press sent by another machine is
  believed only as the relay of a window's call. A press on a tool that
  hands words to a Tendy reaches it as from the person.
- **Keeps:** a Tendy's own call is made and judged as now, and every
  contract case that calls as the person answers as now.
- **Who judges it (ruled):** a toolkit's supervisors that cover that
  garden are handed the press with the person as its caller, and one that
  refuses stops it, in its own words. Safety's reviewer is not asked: it
  reviews what agents do.
- **Proves:** a supervisor that refuses merges while a hold is set refuses
  the person's own merge press, and the press shows its words. A press no
  supervisor refuses runs with no reviewer started and nothing queued.
- **The credential (ruled):** Safety's rules refuse a Tendy's read of the
  file the window proves itself with, by a rule no words of the person
  loosen, in the shell and in every tool that reads a path.
- **Proves:** a Tendy's command that reads, copies or links that file is
  refused, and an allow citing the person's words does not let it through.
- **Check:** the contract suites on the fake garden and the real daemon; one
  case through the socket in `apps/daemon/src/compose.test.ts`;
  `apps/daemon/src/machines/far.test.ts`.
- **Built on 23 November.** Nothing in the app presses yet: PRESS-2 draws
  the press.
  - **What the window sends:** `boards.press` with `{ board, region, at,
    label, tool, input }`. `at` is the press's place among that region's
    presses, in order. The daemon runs it only if the region holds, now,
    a press at that place with that label, that tool and that input; one
    owner answers it, `heldPress` in `packages/tend/src/press.ts`. A
    press that does not match is refused in words that say to press it
    again from the board, and nothing runs.
  - **The record** is kept on the Tendy that hosts the board, in its
    part `pressed/<tendy>`, the last 200: `{ pressed: { label, tool,
    input, region, drawnBy, at }, ended }`, where `ended` is `ran` or
    `refused` with the tool's words. It is written once the call has
    settled. A press refused before anything ran is not recorded.
  - **A line a press sent is kept as pressed, not typed.** Every line
    the person said carries how it was said, through the transcript, the
    words held while a Tendy is stopped, and what Safety is shown. Lines
    kept before this read as typed. Safety accepts only typed lines as
    the person's words; PRESS-3 builds the citation of a press. A Tendy
    a press starts is briefed with the press named too.
  - **A press hands words only to a Tendy hosted on the board's own
    machine.** One elsewhere is refused in words and nothing is said.
  - **Supervisors are found by garden for a person's call**
    (`supervisorsOver`), and judge a press even where Safety lets every
    call through. `judgedAs` in `packages/tend/src/ports.ts` is what a
    supervisor is handed: the person as caller, and that it was pressed.
  - **A press from another machine** is believed only as the relay of a
    window's call; a linked daemon's own press as the person is refused.
  - **The credential rule** is `toolkits/safety-rules/credential.ts`. It
    refuses a Tendy's call that names the file the window proves itself
    with: plain spellings, globs, `cd` chains, `bash -c`, `osascript`,
    `..`, `//`, `./` and `[d]`, in any case of letters. It does not catch a path built from a
    variable, `find -exec`, a one-line script in another language,
    base64, a link made first, an archive or copy of a folder above it,
    or a brace expansion; those reach the rest of Safety's rules. With
    no HOME set, Safety cannot tell where that file is and lets no call
    through until it is. See "Known gaps".
  - **Left:** the depth of a press's `input` is not bounded apart from
    the view's; a pathologically deep one fails the call and is not kept.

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
- **Check:** `packages/view/src/fill.test.ts`; a test beside
  `apps/app/src/regions/regions.tsx`. Demo.
- **Built on 24 November.** One component draws every press: in a drawn
  view, beside a grid's column, in a row, in a row's menu.
  - **A press sits in a frame only Tend draws:** the drawer's label on
    the button, and under it Tend's own line, "Runs `<tool>` with
    `<input>`". Characters you cannot see, and ones that change the
    direction of text, are written as their codes in Tend's line. A long
    input names every field and cuts only values; "Show the whole input"
    opens it.
  - **Open fields.** A press names the top-level fields its drawer left
    open (`open`, required on the wire; a press kept before reads as none
    open). The app asks the daemon that hosts the board what those fields
    take (`boards.fields`) and draws a field for each: a choice is picked,
    a toggle is ticked, a number or text is typed. What is typed is the
    input sent, and the record keeps what was sent.
  - **Checked when drawn,** in words: a label is at most 60 characters; a
    field is fixed or left open, never both; an open field is one the
    tool takes.
  - **In place:** a refusal's words stay under the press, a press that
    ran says "Ran" for a moment, and one that waits says what it waits
    for, in amber. They stay until the next press or the next drawing.
  - **On a phone** a press is a finger's height and wraps whole.
  - **To see it with nothing real:** the toolkit "Presses" in
    `tests/own/toolkits/presses` draws one of each kind. The demo is
    recorded, 50 seconds.
  - **Left:** a press that waits is kept as waiting for good; the record
    is not changed when the call later runs. The wrapping label rewrites
    the kit's button classes; a test fails if the kit changes them.
- **Needs:** PRESS-1, DRAW-1.

### PRESS-3. A press is your word

- **Changes:** Safety is handed your presses beside the lines you typed. An
  allow may rest on a press and cite it, and Tend checks that the press was
  made, on that Tendy's board or one above it, for that tool and input. A
  press clears the count of refusals as a typed line does.
- **Proves:** an allow citing a real press stands. One citing a press never
  made, or made for another tool or input, is refused, as a quote never
  typed is today.
- **Keeps:** an allow citing a typed line is checked as now.
- **Check:** `toolkits/safety-rules`, and the gate's own test.
- **Built on 24 November,** narrower than first written, after a review
  showed any press could lift a gate of another call.
  - **A press is your word only for the call it ran:** that tool with
    that input. Safety keeps a mark of the call it judges, shows its
    reviewer only presses of that very call, and refuses an allow that
    cites any other. A check of a command, or of a program's own call,
    takes no press: only a line you typed.
  - **A label is never your word.** The reviewer sees the tool and the
    input that ran, not what the drawer called it.
  - **Only a press that ran counts.** One that was refused, failed or
    still waits is shown as that, and clears no count of refusals.
  - **A verdict always says which presses it rests on,** none included.
  - **Reading what a Tendy was told** (`tendies.told`, `reach.told`) now
    includes the presses made on its board.
- **Needs:** PRESS-1.

## Drawing

### DRAW-1. An agent draws a view, and a drawing says what made it

- **Changes:** the `board` toolkit gets a tool that draws a view into a
  region of the caller's own board; today an agent can put up a page and
  propose regions, and no tool of its draws a view. A toolkit's own code may
  draw too, which the runtime refuses today. What is kept for a drawing
  gains what made it: a Tendy on the spot, or a toolkit's code. The words of
  the tools that draw and propose say the rule Brian gave: what you draw is
  this garden's; look for a kept component or a tool that draws before
  making a new one; keeping one is the person's to ask for.
- **Proves:** a Tendy draws a view holding a press into its region and the
  board shows it; the drawing names that Tendy. A drawing kept before this
  block reads, with its maker unknown.
- **Keeps:** a page put up with `board.page` is kept and shown as now.
- **Check:** `toolkits/board/index.test.ts`,
  `apps/daemon/src/draws/index.test.ts`; one contract case.
- **Built on 23 November.** The tool is `board.draw`: a region and a
  view written as JSON. Only a Tendy calls it, and it draws on that
  Tendy's own board; a toolkit's own code draws with `tend.draw`. What
  is kept for a drawing says what made it: a Tendy, a toolkit, or
  unknown for one kept before. A view is at most 16 views deep: a deeper
  one is refused when drawn, and one kept deeper reads as a view the
  board does not read, so the daemon still starts.
- **Needs:** PRESS-1.

### DRAW-2. Kept UI is a tool that draws

- **Changes:** a tool draws a view or puts up a page from its toolkit's own
  folder, so UI kept for reuse is a file in a toolkit beside the tool it
  presses, and reaches every garden and linked machine as the toolkit does.
- **Proves:** a tool in `tests/own` draws a press; two Tendies in two
  gardens call it and show the same thing; the drawing names the toolkit
  that made it.
- **Keeps:** what a Tendy draws by itself is shown as now.
- **Ruled:** the board keeps one keeping gesture, "Lock layout", which is
  this garden's. Keeping a piece of UI or a component for reuse is "save
  this" (SAVE-1), which writes into a toolkit in your folder. Brian: "yes".
- **With [a board, not a chat](../board-not-chat/plan.md):** once its
  STATUS-2 is built, a drawing's answer tells the agent the person sees it
  and not to describe it. This block's proof then also checks that a tool
  that draws passes that answer on to the agent that called it.
- **Check:** a test in `tests/own`; `apps/daemon/src/draws/index.test.ts`.
- **Built on 24 November,** reviewed by an agent that did not build it.
  - **Kept UI is a file beside the tool.** A tool imports a view, or a
    page's markdown, from a file in its toolkit's folder and draws it
    with `tend.draw` or `tend.page`. The SDK gained no registry and no
    `views:` field. The region comes from the tool's input, so one kept
    card goes wherever the caller's board leaves room.
  - **Whose board:** a tool a Tendy calls draws on that Tendy's own
    board. A toolkit's own code draws on its garden's board, as before.
  - **Who made it has one owner,** `drawerOf` in
    `packages/tend/src/press.ts`, used by the daemon and the fake
    garden. A toolkit's code that draws is named as that toolkit. What
    a Tendy wrote itself is named as the Tendy: `board.draw` and
    `board.page` say so with two new SDK methods, `tend.drawAsCaller`
    and `tend.pageAsCaller`, so core never singles out the board
    toolkit by id.
  - **On your press** only the toolkit whose tool the press ran draws,
    and only a view. The two new methods refuse a press, so a press
    never draws a Tendy's content in anyone's name.
  - **A handed part never names the Tendy that handed it:** the two new
    methods are refused to a call made with a handed part, which draws
    as its toolkit. The review asked for more: that a toolkit's listener
    be refused too. I built that, and the whole suite showed it refused
    a role's listener that puts up a page through `board.page`. What
    made a call does not say whether a role or a toolkit declared the
    listener, so the rule keeps to what it can tell.
  - **Two smaller review points, fixed:** a page's frame and its "words
    have not arrived" line name what put the page up, and a pressed
    tool that puts up a page is proven refused on both benches.
  - **The line above a drawing says who made it:** "drawn by {name}"
    for a Tendy, "drawn by the Presses toolkit" for a toolkit, and no
    line when the maker is unknown. A value's card reads "drawn by the
    Values toolkit".
  - **To see it with nothing real:** `tests/own/toolkits/presses/kept.ts`
    keeps a card and a page beside the tools `presses.card` and
    `presses.handoff`.
  - **Another machine:** proved on two real daemons that a drawing a
    devbox Tendy's tool makes reaches Home naming that tool's toolkit.
    A devbox running an older Tend lists no holds, so the line there
    shows the toolkit's id where its name is not known.
  - **Left:** telling the agent that the person sees what it drew
    waits for STATUS-2 of [a board, not a chat](../board-not-chat/plan.md).
    A toolkit's tool a Tendy calls, and a toolkit's listener, may put
    that Tendy's name on what the toolkit drew by calling
    `drawAsCaller`; only the line above is affected. A handed part's own `tend.draw` lands on the board of the
    Tendy that handed it, as the toolkit, which nothing uses yet. A press
    on a toolkit's drawing on a devbox board, pressed through Home, is
    not tested. **Demo owed.**
- **Needs:** PRESS-2, LOAD-3.

### DRAW-3. A drawn view keeps its shape

Added on 24 November. PRESS-2 drew a view's presses and flattened the
rest to lines of words: a card, a row, a list, a red word and a progress
bar all read the same.

- **Changes:** the board draws each kind a view holds as itself, nested
  as it was drawn. The kinds the board draws inside a view are one list
  in the protocol, beside the view's own type.
- **Proves:** a Tendy draws a card holding a heading, markdown, a row of
  a chip and three words in three tones, a marked list with a note, a
  progress, a time left and a card inside it with a press that opens
  Settings, and the board shows each as that. A view holding a kind the
  board does not draw inside a view is refused when drawn, in words that
  name the kind and list the kinds it does draw.
- **Keeps:** where a press sits in a view, which is how a click finds
  it, is unchanged. Nothing on the wire changed.
- **Check:** `packages/protocol/src/view.test.ts`,
  `packages/view/src/press.test.ts`, `apps/app/src/regions/drawn.test.tsx`,
  `toolkits/board/index.test.ts`; one contract case; a test in `tests/own`.
- **Built on 24 November,** reviewed by an agent that did not build it,
  and fixed.
  - **Fourteen kinds are drawn:** stack, row, card, heading, prose,
    list, word, note, chip, progress, time left, opens, press and grid.
  - **A grid's cells are drawn as pieces,** so a red word in a cell
    reads red, and the views beside a column and a row are drawn.
  - **Nothing is dropped without words.** A kind drawn today is refused
    when drawn. One kept from before shows a line in its place: "This
    drawing holds a face, which the board does not draw." The rest of
    the drawing still shows.
  - **A progress past its end is refused when drawn.** One kept from
    before says its numbers and never fills past its end.
  - **A tone is never colour alone:** an amber or red word carries a
    mark and is said in words to a screen reader.
  - **An `opens` shows its drawer's label on the press, and under it
    Tend's own line "Opens {where}".** A label over another place then
    shows both.
  - **A note's first line is "Note · {who} · {time}"** in one muted
    voice, so it does not look like a comment of yours.
  - **To see it with nothing real:** the Presses toolkit in `tests/own`
    draws the card "Every kind a drawing holds". Seen on a scratch
    daemon wide, in a column about 450 px wide, and dark. The phone's
    layout was checked by tests only.
  - **Left:** a grid's column labels and its rows' cells do not line up
    in columns, as before this block. A press beside a grid's column
    takes a whole press frame. **Demo owed.**
- **Needs:** PRESS-2.

## Values

### VAL-1. A value a Tendy makes and you set

- **Changes:** a shipped toolkit, `values`, that every role holds, with
  three tools: make a named value in the caller's garden with a label, a
  control (a toggle, a choice or words) and who may set it; set it; read it.
  It needs nothing new in Tend's core: the value is kept in the toolkit's
  store under its garden, it shows on a board as a press on `values.set`
  drawn with its control, and any code reads it by calling `values.read`: a
  tool, a listener, a supervisor, a listener an agent wrote. A garden reads
  the values of the gardens above it.
- **Proves:** in `tests/own`, a toolkit's supervisor refuses a call while
  any value of that name in reach is on, and lets the same call through
  once you set it off (VAL-2); no call a Tendy makes lets it through. A listener a
  Tendy wrote reads the same value. Set by a caller its maker did not
  name, it is refused. The value ends with its garden.
- **Keeps:** a setting declared in code is listed, written and read as now.
- **Ruled:** who may set a value has no one answer. Brian: "it will depend
  on the context of the component". So whoever makes a value says it: you
  alone, or you and the Tendy that made it. It is stated every time and has
  no default.
- **Another machine:** a value is kept by the daemon that hosts its garden.
  A garden above on another machine is read there when the read runs
  (VAL-3, built), and comes back as unread, with why, when it cannot be.
- **Check:** `toolkits/values/index.test.ts`; the contract suites; a test in
  `tests/own`.
- **Built on 24 November,** on one machine, after two reviews, a step
  back, and two more reviews against one invariant. The last found
  nothing that breaks it.
  - **A value is a hold, never a grant.** The first build's example
    asked a value to say "the person allowed this", and each review
    found another way an agent could make it say so. The step back (a
    read-only advisor, on Brian's pointer to the step-back skill) found
    the cause: a name was resolved to one winner by walking gardens,
    and the winner was trusted. A grant is a press on the call itself
    (PRESS-3). Code may rest on a value only to be stricter.
  - **The invariant:** nothing a Tendy can call moves a supervisor that
    rests on a value from refuse to allow. Only a set of that value, in
    the garden that holds it, by whoever its maker said may set it,
    does.
  - **`values.read` answers every value of the name in reach,** nearest
    first, each with its garden, maker, label, control, options, setting
    and who sets it; and, as unread, each garden above hosted on another
    machine. It picks none. No value of the name is an answer too, with
    the closest names. A read that cannot place its caller on the roster
    is refused, and a refusal is never a setting.
  - **`values.make`** makes or remakes a value in the caller's own
    garden and draws its card in a region of the maker's board; that
    region is given to the garden's values. It draws before it keeps,
    so a make that cannot be drawn changes nothing. A remake keeps the
    setting.
  - **`values.set`** sets only a value of the setter's own garden. The
    person sets by pressing the card; its maker may too if it said so
    at make, and the card then says "{Maker} may set this too".
  - **The proof is one contract case on the fake garden and the
    daemon:** nine arrangements of a hold (absent, off or on, in the
    lead's garden and the fixer's below it), every call a Tendy can
    make, a merge in flight while its Tendy is ended, and two makes at
    once. An independent reviewer broke the read and the set on purpose
    and saw it go red on both.
  - **Three changes in Tend's core:** a toolkit's own tool, run by your
    press, draws on the pressed board as its toolkit; a supervisor may
    call the reads of a toolkit every role holds; a Tendy reads a value
    without Safety's reviewer.
  - **The fake garden refuses a region its board does not have,** in
    the daemon's words, from one rule both use.
  - **To see it with nothing real:** `tests/own/toolkits/holds`.
  - **Left:** Home's own board has no region a Tendy can fill, so Home
    cannot make a value; a garden one level down can. A Tendy that
    draws over its values' region hides its card until its next make
    or set. The card is drawn a moment before the value is kept. On
    the daemon a merge in flight while its Tendy is ended stayed refused
    even with the read broken on purpose, since an end there waits for
    the run before the Tendy leaves the roster; so that fix is proven on
    the fake garden only. **Demo owed.**
- **Needs:** PRESS-2.

### VAL-2. A refusal that rests on state is asked again

Added on 24 November, found while VAL-1 was built.

- **Changes:** Safety's gate remembers an exact call it refused and
  refuses it again unseen until the person speaks ("This exact call was
  already refused since the person last spoke."). That is right for the
  reviewer's refusals. It is wrong for a supervisor that refused because
  of state: after you turn a hold off on the lead's board, the Fixer
  below that retries the very merge the hold refused is still refused,
  and a press counted only for the pressed board's own Tendy. From this
  block a supervisor's ruling says which kind its refusal is: it stands
  until the person speaks, or it rests on state. The gate asks a
  supervisor again on an exact retry of the second kind.
- **Proves:** a merge refused by a hold, the hold set off by your press
  on the board of the garden above, and the same merge runs. A call
  Safety's reviewer refused is still refused unseen until you speak. A
  Tendy that retries a held call in a loop is still stopped by the count
  of refusals.
- **Keeps:** every refusal that does not say it rests on state is
  remembered as now.
- **Not this way:** a press that ran clearing the gate's memory for every
  Tendy below the pressed board. It was built and reviewed: a harmless
  press on Home's board then reset Safety's memory, counts and standing
  for every Tendy on the roster.
- **Check:** `apps/daemon/src/gate/index.test.ts`; the contract suites.
- **Built on 24 November,** reviewed by an agent that did not build it.
  It found nothing that lets a call through and two ordinary defects,
  both fixed before landing.
  - **A refusing ruling says how it stands,** in a required field with
    no default: `stands: "until the person speaks"` or
    `stands: "while what it read is so"`.
  - **When several refuse,** the call's refusal rests on what it read
    only when every refusal does (`standsOf`, beside `weigh` in
    `packages/tend/src/ports.ts`). When one stands, its reason is the
    one shown.
  - **The gate** remembers, and refuses unseen, only a refusal that
    stands. One that rests on what it read is weighed again on every
    exact retry. Every supervisor is heard on that retry, so Safety's
    reviewer is asked again where its rules leave the call to judgment.
  - **Safety's own supervisors all stand.** The `holds` example rests
    on what it read.
  - **The count of refusals is unchanged,** and a held call retried in
    a loop is stopped by it. The stop is now spent when the turn ends:
    a Tendy woken again and still refused is stopped again, so a held
    call retried turn after turn costs one look a turn. Before, a later
    turn ran on while it was told "This turn is stopped."
  - **A ruling Tend cannot read is a refusal that stands.** A toolkit of
    your own runs without type checks, so a supervisor can return
    anything. One that is neither an allow nor a refusal was weighed as
    an allow before this block. A refusal that does not say how it
    stands keeps its reason and says which supervisor left it out.
  - **Proof:** the gate's tests, and the contract's values case: the
    very merge the hold refused runs after your press on the lead's
    board. The fake garden has no memory of refused calls, so that row
    proves the change on the daemon's bench only.
  - **Left:** an allow that arrives late is kept for 180 seconds, as
    before: a hold set on inside that window does not stop that one
    call. Safety's refusals that come from your settings stand until
    you speak, though they read settings.
- **Needs:** VAL-1.

### VAL-3. A value is read across the link

- **Changes:** a garden hosted on another machine reads the values of the
  gardens above it across the link, by the one interface that crosses it.
  Until this block those gardens come back as unread and anything that
  holds on a value stays held there.
- **Proves:** a hold set on in a garden on this Mac refuses a merge in a
  garden below it on a linked machine, and lets it through once set off;
  with the link down the read says unread and the merge stays held.
- **Check:** `toolkits/values/index.test.ts`; the `holds` example in
  `tests/own`; the two cases named "devbox reads a value of a garden
  above it" in `apps/daemon/src/compose.test.ts`. Nothing crosses in the
  listing, so `listings.test.ts` has no part in it.
- **Built on 25 November,** reviewed by an agent that did not build it.
  It found two ways a hold that is on could read as absent, both fixed
  before landing.
  - **The far daemon asks when `values.read` runs.** It calls a new tool,
    `values.readHere`, on the machine that hosts a garden above, by
    `tend.onMachine`, the path tunnels use. Nothing is kept between
    reads and nothing is sent ahead, so a value cannot go stale on the
    far side.
  - **`values.readHere` answers only Tend's own hand.** A Tendy, a
    supervisor and your press are refused in words. It answers the
    gardens named that its own machine hosts, and says why for each it
    does not.
  - **"Here" is the machine the code runs on,** which `Tend` now gives
    every toolkit as `tend.machine`. The first build took it from the
    garden the read starts at. A supervisor that covers a garden above
    runs on the machine of the call it judges, so it read the other
    machine's gardens from its own empty store and saw no hold.
  - **A far read answers within 25 seconds,** or the gardens of that
    machine are unread: 10 for Home to catch up with the asking
    machine's listing and 15 for a link that is reconnecting. The gate
    waits 45 and keeps an allow that comes later, so a read of 60 could
    have let one retry through after you set a hold on.
  - **A read whose chain of gardens changed while it read is refused,**
    by garden and machine, and says to read again.
  - **Every failure is unread, with its reason:** no link from here, no
    answer, an older Tend on that machine, an answer in a shape this
    Tend does not read, a garden the answer says nothing of.
  - **The fake garden keeps a toolkit's store per machine.** Before, one
    store served every machine, which is why no test could see the
    defect above.
  - **Proof:** on two real daemons, a hold set on at Home refuses a
    merge on devbox below it, your press at Home lets that very merge
    run, set on again it refuses at once, and with the link cut the
    read says unread and the merge stays held. Broken three ways on
    purpose (an unread garden answered as no value, a stale value kept,
    a set not reaching the far read), each went red.
  - **Left:** a far read is as old as one trip across the link when the
    ruling uses it. "An older Tend" and "no link" are told apart by the
    names a refusal lists, so the words can be wrong; the garden is
    unread either way. A supervisor that covers a garden above is proven
    on the fake garden only, not on two daemons. An answer that comes
    after the 25 seconds is ignored, and its call runs on to the tool's
    own deadline. Nothing ran on a real machine.
- **Needs:** VAL-1.

## Pages

### PAGE-1. A page with scripts asks, and only Tend's press acts

- **Changes:** an HTML page may run its own scripts, in a sealed frame with
  no network. It can do two things outside itself: ask for a press, which
  Tend draws outside the frame as in PRESS-2, and tell its own Tendy
  something, which arrives marked as from the page.
- **Sealed means all of these:** the frame is allowed scripts and nothing
  else (not its parent's origin, popups, forms or moving the window); Tend's
  policy for the page comes before anything the page wrote; the window's own
  policy stops a frame from loading the app's page inside itself, which it
  allows today; every message is checked against the frame it came from,
  since all such frames share one origin; and nothing in a frame reaches the
  bridge that carries your credential (`apps/app/src/shell-bridge.ts`).
- **First:** a way to load a page in the app's own WebKit window under test,
  which the tree does not have (`bun run test:shell` runs Rust tests and
  loads no page), and with it a proof of each line above. If the frame can
  reach any of them this block stops and goes back to Brian.
- **Proves:** a click made by script inside the frame runs nothing. A call
  the page asked for runs only after your press on Tend's control. What a
  page tells its Tendy never reads as your words.
- **Keeps:** a page without scripts is shown as now.
- **Ruled cost:** acting as you from a page takes a second click. The
  sealed frame is how the plan builds Brian's "auth layer"; the shape is the
  plan's, not his.
- **Check:** the new WebKit test; a test beside
  `apps/app/src/regions/regions.tsx`. Demo.
- **Stage one, built on 25 November: is a scripted frame sealed?**
  Reviewed by an agent that did not build it. Nothing lets a page run
  scripts yet, and stage two is not started: it waits on your ruling
  below.
  - **The test bed** is `bun run test:seal` (`native/shell/tests/seal.rs`).
    It opens the shell's own window, hidden, under a scratch home, frames
    pages that attack each line of "Sealed means", and hears what gets
    out on a stand-in daemon, a localhost listener and a UDP socket. It
    takes about seventy seconds and needs no person. A line is green only
    when nothing got through and a frame reported on it. It is not part
    of `test:shell`: on a loaded Mac the window can take longer than the
    bed waits.
  - **Window policy alone did not seal it.** Four lines held. Two did
    not: WebRTC sent UDP packets out past every policy, and a frame
    could call WebKit's message handler for Tauri's bridge. Tauri
    refused each such call twice over (no key, and a frame's address is
    not the window's), but a frame flooding it for a tenth of a second
    stalled the window for over two minutes.
  - **What closes both:** a script the window runs first in every frame
    (`native/shell/src/frames.js`). In frames only, it removes WebRTC,
    WebTransport and WebKit's message handler objects. All six lines are
    green with it, on the Mac.
  - **Two defects of today's window, found by the bed and fixed:**
    framed pages were blank in the window and on the phone, because the
    window's navigation rule refused every framed document; and a frame
    could load the app's own page inside itself. The window's policy now
    ends with `frame-src 'none'` on the Mac and on the phone.
  - **A third, in the update check:** since 23 November a window built
    from `main` could not read its own daemon's health, because the
    daemon gained a field and the window refused any field it did not
    know. Staging an update failed on it. The installed 0.1.2 predates
    the field and is not affected. The window now reads the two fields
    it uses, status and build.
  - **Why stage two cannot start as the block was written:**
    - A scripted page cannot be a plain `srcdoc` frame. Such a frame
      takes on the window's own script policy, which allows only the
      app's files. The bed gets round it by adding the hash of each of
      its own scripts to its top page's policy, which a page written
      while Tend runs cannot have. So the seal is proven on a framing
      that cannot ship.
    - The bed tested its own copy of the page policy, not the app's,
      and only the Mac's window policy. Both are mended: the page policy
      is one file the app and the bed read
      (`apps/app/src/regions/page-policy.json`), and the bed runs each
      framing under the Mac's and the phone's window policy. Nothing ran
      in iOS's own WebKit: the phone's policy was tried in the Mac's.
    - The removal of WebRTC is a list of names. A network API a later
      WebKit adds stays open until it is on the list.
  - **Ruled on 25 November: the nonce on the window.** Brian, on the
    lean below: "agreed, I would heavily base this on something like
    Docs / Artifacts." Stage two builds the nonce, and takes its shape
    for what a page is and may do from how Claude's Artifacts and
    document pages work: one sealed page of HTML, a written contract of
    what it may load and call, and anything beyond drawing reached
    through a capability the host grants, never the network. That
    reading of his sentence is mine; stage two starts by writing the
    contract down for him to read.
  - **How a page's own script is allowed to run.** The
    three ways were measured on the bed, each framing a page written
    while Tend runs, with the app's own page policy, under the Mac's
    and the phone's window policy. All six lines are green for each of
    the three below. They differ in what they cost.

    | Way | A page author can no longer write | The app's own page loses | Tend has to build |
    |---|---|---|---|
    | **A nonce on the window.** Tend makes one per load of the app's page, names it in the window's script policy, and writes it on each script of a page. | Inline handlers (`onclick`), `javascript:` links. `addEventListener` replaces them. | One nonce that every page can read. A page cannot touch the app's page, so it can use it only on scripts of its own. | The nonce, through Tauri's hook for the window's policy; the app writes it on a page's scripts. |
    | **Inline scripts allowed on the whole window.** | Nothing. | Everything inline: a script, a handler or a `javascript:` link that reaches the app's own page runs. | A policy change, and turning off Tauri's own edits of the script policy, without which WebKit ignores the allowance. |
    | **A document the shell serves under a scheme of its own,** with a policy the shell writes. | Nothing. | Nothing measured. | A page server in the shell that holds each page's words under an address nobody can guess. Tauri counts the scheme as local, so the bridge's second lock goes: with the frame script off, a call with a leaked key ran. The frame script becomes the only lock there. |

    A fourth was tried and is not safe: a nonce named in the page's own
    policy lets a script with that nonce load from any address, and it
    reached the network.

    My lean changed with the measurements, from the scheme to **the
    nonce on the window**: the bridge keeps both locks, the app's page
    gives up least, and nothing new runs in the shell. Its cost is that
    an agent writing a page has to be told, in the words of the tool
    that draws, that inline handlers do not run. Whichever you choose
    has to be green in iOS's own WebKit before a page runs a script on
    the phone, and that run needs a small phone app built round the
    bed's pages: about a day, with no signing.
  - **Left:** a frame can still reach the clipboard, share, credentials,
    geolocation, notifications and speech recognition objects; none is a
    quiet way out, and each needs a look before scripts ship. A handler
    of a page's message must check which frame sent it, never its
    origin: every frame's origin is `null`. In-page `#anchor` links in a
    page may be refused by the navigation rule now; not verified.
- **Needs:** PRESS-2.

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

> Superseded in part on 6 December 2026 by [`remove-handing.md`](remove-handing.md): the advisor holds no part.
> It leaves its proposal as its result, which wakes the Fixer that started it.

- **Changes:** `tests/own/toolkits/step-back` and `tests/own/roles/advisor`.
  As the Fixer, a listener counts the commits that drew a blocking review.
  At the setting's number it keeps the hold, then starts one advisor
  inside its own garden (inside, so the hand is one level down) holding
  the part whose one tool takes its proposal. A supervisor
  refuses that Fixer's pushes with words until the proposal is in and has
  been put to the person. The Fixer's next look puts it to the person,
  once, as the Fixer's question: here, later, or wider.
- **Proves:** nothing at two commits; commits counted, not reviews; one
  advisor at three; the setting; a push refused, then allowed after the
  question; one ask for two proposals; an empty proposal refused; an
  advisor ended by the Fixer or by you is replaced and the push stays
  held; the hold survives a restart, a raised setting and a role change;
  a hold that fails to be kept starts no advisor; an advisor whose name
  fails to be written in leaves the push held and is written in at the
  next look; an advisor alive without its part is handed it again; the
  Fixer taking the advisor's key first leaves the push held; a garden
  that does not carry it is never refused; it works carried by the
  stock Fixer, which you add it to in the garden's settings (the role
  itself carries nothing).
- **Check:** `tests/own/toolkits/step-back/index.test.ts`; the contract
  row "a refusal that rests on what it read is weighed again on the very
  same call".
- **Built on 25 November,** reviewed by an agent that did not build it.
  - **The hold rests on the question having been asked,** not on the
    advisor being alive. The first build lifted it when the advisor was
    gone, and the Fixer may end its own advisor. Now nothing the Fixer
    can call lifts it, and an advisor gone with no proposal is replaced
    at the next look.
  - **The way out is yours:** answer the question, or end the Fixer. A
    supervisor hears every Tendy of its garden, so taking the toolkit
    off the garden does not lift a hold already kept.
  - **Each step fails closed.** The hold is written before the advisor
    starts, and the advisor is written into it after (HAND-5 made the
    start and the hand one call, so the order could turn round). The
    proposal is written before the question is raised, so a crash
    between the two leaves the push held and the next look asks.
  - **If the Fixer's own agent takes the advisor's key,** with the
    start-once tool every role holds, the push stays held and each look
    fails in words that name the key. Tend tells the Fixer once, and
    you lift it by ending the Fixer. Before, that left the push free
    for good.
  - **It costs four GitHub reads an hour** for each pull request a Fixer
    holds, about an eighth more than the stock Fixer makes.
  - **Left:** a crash between raising the question and marking it asked
    asks you twice. A held Fixer whose role is changed stops looking, so
    a gone advisor is then never replaced and the hold stays until you
    end the Fixer. A hold that could not be written leaves the push
    free until the next look, which decides again. Between a start and
    a failed write of the advisor's name, the advisor's proposal is
    refused until the next look, up to fifteen minutes. An advisor
    restored from the archive without its part is proven on the fake
    garden through a part taken back, not through a restore on the
    daemon.
- **Needs:** EX-1, CARRY-2, HAND-1, VAL-2 (its "a push refused, then
  allowed" is the same call asked again, so its supervisor says its
  refusal rests on what it read). **Ticket:** OWN-12.

### EX-3. Follow-ups

- **Changes:** `tests/own/toolkits/follow-ups`. As the Fixer, a listener
  files each follow-up `pr.owes` reports, once for the garden's life, into
  one queue per garden. The queue is the list source `follow-ups.open`,
  shown by the component `follow-ups.queue`. At ten open, or after a day
  with no new one, it starts one Builder beside the Fixer on up to thirty.
  A Builder that ends with its result not done gives its tickets back to
  the front of the queue; one that leaves done drops them.
- **Proves:** the cases of the old `follow-up-queue.test.ts`, read from
  `backup/main-before-gardens`: three filed once; the tenth starts a build;
  quiet at 23 hours and at 24; the cap. And: tickets given back when you
  end the Builder and when its result is not done; a done Builder drops
  its batch; two Fixers of one garden start one Builder on all ten; it
  works carried by the stock Fixer, which you add it to in the garden's
  settings.
- **Check:** `tests/own/toolkits/follow-ups/index.test.ts`.
- **Built on 25 November,** reviewed by an agent that did not build it.
  - **The queue is the toolkit's own store,** not `tickets.file`, which
    files in Linear and needs your key. The example has to run with
    none.
  - **A started batch is kept with its Builder.** The first build forgot
    a batch the moment its Builder started, so a Builder that fixed
    nothing lost ten tickets.
  - **Left:** a done Builder that fixed only part of its batch loses the
    rest. The giving back runs when the Builder ends, and the daemon
    runs that only for toolkits in use: if no Fixer carrying follow-ups
    is alive then, the batch stays with nobody. Two Fixers writing the
    queue at one moment are proven one after another only. A queue is
    kept per machine since VAL-3, so Fixers of one garden on two
    machines would keep two.
- **Needs:** EX-1, CARRY-2. **Ticket:** OWN-13.

### EX-4. A project garden

Dropped 5 Dec (OWN-14, wontfix): the Gardener plans and forks itself into one Builder per ticket with `review-loop.start`. The toolkit, the planner role and the ninth scenario were removed.

- **Changes:** `tests/own/roles/planner` and
  `tests/own/toolkits/project`. Its `start` starts a planner and hands it
  the part whose tool takes the plan with its tickets. A plan you have
  not approved is put up for your press (EX-6). An approved one starts
  one Builder per ticket through `review-loop.start`, unchanged, so each
  is reviewed.
- **Proves:** a plan of three tickets gives three Builders, once each,
  though the planner hands the same plan in twice. Each Builder's review
  runs apart from the others'. The head of the garden takes one turn.
  And: a plan with no ticket, or one ticket twice, is refused in words; a
  ticket whose Builder did not start is started on the next hand-in; the
  planner is told how many started and which did not, and why.
- **Check:** `tests/own/toolkits/project/index.test.ts`; a ninth scenario
  in `tests/acceptance`.
- **Built on 25 November,** with EX-6, reviewed by an agent that did not
  build it.
  - **Each ticket's Builder is started once, by a key** of its planner
    and a digest of its brief (the plan and the ticket together), through
    `review-loop.start`, which is once by key since HAND-5. Before that
    the project kept claims by brief that ran out after a minute and
    took up Builders it found.
  - **A start that does not answer done is not counted,** and the next
    hand-in starts it. The first build told the planner "3 Builders
    started" when one had only been queued, and that ticket never got
    one.
  - **The planner is told only what is true of each ticket:** how many
    started, how many had their Builder, how many a start begun earlier
    has now, and which did not start and why.
  - **An approval is not spent:** the same approved plan handed in again
    starts what is still missing.
  - **Left:** a ticket whose Builder ended is never started again: its
    key answers the Builder that ended. A ticket told as "resumed" may
    have been started by that very hand-in, when the earlier start never
    reached the daemon. A planner's record from before HAND-5 is refused
    in words until that planner ends. A planner's role must pick
    `approval.ask`, or its plan is refused in words.
- **Needs:** EX-1, LOOP-1. **Ticket:** OWN-14.

### EX-6. Only you approve

- **Changes:** in `tests/own`, a toolkit with a tool that refuses every
  caller but the person, and a tool that draws its press. It is the plan
  approval Brian named, kept as an example and in no shipped code.
- **Proves:** an agent that calls the first tool is refused and told to put
  up the press; your press runs it; Safety rests an allow on that press.
  And: a press a supervisor refused, a press still waiting, and a press of
  another tool with the same input each approve nothing.
- **Check:** `tests/own/toolkits/approval/index.test.ts`.
- **Built on 25 November,** with EX-4.
  - **What you approve is a value, not a text:** the plan, and each
    ticket apart. The card shows the plan and each ticket on its own
    card ("1 of 3"). The first build joined them into one text, and four
    ways of writing a plan made you approve one split and start another.
  - **`approvedOn` is the one question code asks:** was there a press of
    `approval.approve`, that ran, with this very value.
  - **Left:** it reads the last 200 presses on the asker's board and
    says no past them. A Safety verdict that cites a press is proven on
    the fake garden, not through the real gate (PRESS-3's gap).
- **Needs:** EX-1, PRESS-3, DRAW-2.

### EX-7. One list of pull requests, shown by two roles

- **Changes:** in `tests/own`, a component that is a list of pull requests,
  taking which ones as a parameter, with a press on each row; and two roles
  whose starting components each show it, one for those waiting on a review
  and one for those that owe a fix. It is the list Brian named: "can also
  replace things like the Reviewers list of prs ... The same component maybe
  is also used by Fixers."
- **Proves:** both boards draw the one component with their own rows, and a
  row's press runs its tool as the person, with no agent step. An agent's
  own call of that tool is refused.
- **Check:** `tests/own/toolkits/pulls/index.test.ts`.
- **Built on 25 November,** with COMP-5, which it found the need for.
  The first build had an agent call a tool to draw the list with its
  presses. Now the source's rows carry them, and neither role picks a
  tool that draws. **Demo owed.**
- **Needs:** EX-1, COMP-4, COMP-5, PRESS-2.

### EX-5. The use-case page

- **Changes:** `tests/own/README.md`: for each example and for the reader,
  the situation, what code decides, what an agent still does, and how to put
  it on a role of a garden. `README.md` links it.
- **Proves:** every path the page names is a file a test loads.
- **Check:** `tests/own/readme.test.ts`.
- **Written on 25 November.** No agent reviewed it and no whole run was
  made for it: it is a page and one test, and its check is your read.
  - **Eleven entries:** the ten examples and the reader, which ships
    with Tend. Each ends with "Know before you rely on it": the limits
    this plan's "Left" notes hold, in the words of someone using it.
  - **The test checks three things.** Every path on the page with a
    slash in it is a file or folder that exists. Every toolkit and role
    path on it is one the real loader loads. Every toolkit folder and
    role file in `tests/own` is named on the page, so an example added
    later without an entry goes red.
  - **Written before HAND-5 landed and corrected after:** the loop's
    start takes a key, the project starts each ticket once by a key,
    and step-back keeps its hold before its advisor starts.
  - **Left:** four steps could not be confirmed from code and are
    worded loosely on the page: whose board the presses example's card
    lands on, where the Fixer's question shows, whether the picker for
    a new Tendy lists roles from your folder, and how you add a
    component to a board that is already live (no gesture for it was
    found in the page's code). The install test on your Mac settles
    them. The test does not check that a sentence is true, only that
    its paths are real.
- **Ticket:** OWN-15.

## Saving

### SAVE-1. "Save this" gives a toolkit with a test

- **Changes:** a skill on the Builder: from a session, write a toolkit in
  your folder and a test that replays the situation in a fake garden. It
  says what stays prose and what becomes a listener, a supervisor, a tool or
  a part handed to a Tendy,
  with the examples as its worked cases. `tend/testing` and the SDK's types
  become reachable from your folder: today `tend` resolves only inside the
  daemon's own build, so the packed app ships them and the real build finds
  them. A press or a page that proved itself is
  kept the same way, as a tool that draws it (DRAW-2), and a board you
  locked as a component of a toolkit (COMP-1); a tool answers a garden's
  board as the text of a component so the Builder does not retype it.
- **Saving generalises first.** Brian: "there's probably a generalization
  step and guidelines that has to be considered when saving something, we
  should not save hardcoded things." The skill has that step: every name,
  repository, pull request, path, person and number that belongs to the one
  garden it came from becomes a tool's input, a setting or a value (a value
  made on the spot is saved as a setting its toolkit declares), and what
  cannot be turned into one is named to the person and not saved. The test
  the skill writes runs the saved thing in a second garden with other
  values.
- **Agents that draw know the rule** from DRAW-1 on, in the words of the
  tools that draw; this skill says how keeping is done.
- **Check:** a test that a toolkit in a scratch folder outside the tree
  type-checks and runs its own test against `tend/testing`:
  `tests/tracer/your-folder-sdk.test.ts`.
- **Stage one, built on 25 November: the SDK reachable from your
  folder.** Reviewed by an agent that did not build it ("fix first"),
  fixed to two invariants, read by me. The skill and the rest of this
  block are stage two, below.
  - **The app carries the SDK as its own source files,** inside its code
    folder on the Mac and in the Linux archive: `packages/tend`,
    `packages/protocol` and `packages/world`, the root `tsconfig.json`,
    the type packages for Bun and Node, and the least of TypeScript that
    type-checks (its compiler and its `lib` files, with its licence).
    355 files, 13.7 MB, 2.4 MB compressed. Nothing is generated, so
    what a test runs against cannot differ from what was built. A
    digest of those files is compiled into each daemon.
  - **What Tend puts in your folder is the same on every machine:**
    `tsconfig.json`, three lines that extend `./.tend/sdk/tsconfig.json`,
    made only when there is none and never written again. It is safe to
    commit. This machine's part is `.tend/`: a link `.tend/sdk` to the
    SDK this daemon holds, and a `.gitignore` that hides the folder from
    git. Tend does not watch `.tend` or hand it to a linked machine;
    each machine makes its own. The first build wrote this machine's
    path into `tsconfig.json`, and two machines sharing the folder each
    rewrote the other's.
  - **Nothing about that decides whether your folder loads.** A
    read-only folder, a carried SDK that is not the daemon's, or a
    `tsconfig.json` of your own that does not extend Tend's each leave
    the folder loaded with words beside it in Settings ("Loaded, but
    …"). The first build refused the folder in the first two cases.
    When the carried SDK is not the daemon's, the link is removed, so a
    test fails to find `tend` rather than pass against another SDK, and
    the words say to install Tend again.
  - **A test runs with nothing installed:**
    `BUN_BE_BUN=1 <app>/Contents/MacOS/tend-daemon test`, from the
    folder. The daemon program is Bun, and with that variable set it
    acts as `bun`. **Type-checking too:**
    `BUN_BE_BUN=1 <app>/Contents/MacOS/tend-daemon .tend/sdk/node_modules/typescript/lib/tsc.js -p .`
    Your editor type-checks as soon as the link is there.
  - **`tend/testing` is refused at load, in words,** when a toolkit or a
    role imports it: it is for their tests.
  - **The proof** compiles the real daemon with the digest in a scratch
    folder, names a folder outside the tree, and with only `/usr/bin`
    and `/bin` on the path sees the folder load, the type-check pass
    and the test pass. Then it breaks each: a type error, a wrong
    expectation, one carried type file dropped, and one byte of the
    carried SDK changed.
  - **The wire changed:** a loaded folder's reading carries its notes.
    An older page or phone is told the versions differ.
  - **Left:** two daemons on one machine that name the same folder take
    the link from each other; it costs no rebuild. Each build of your
    folder hashes the carried SDK again. Nothing ran on a real linked
    machine. Nothing yet hands an agent the daemon program's path, and
    the examples in `tests/own` are not carried by the app: both are
    stage two's. If your folder already holds a `.tend` folder of your
    own, Tend writes its `.gitignore` over one that is there.
- **Stage two, built on 25 November: a Builder told "save this".**
  Reviewed by an agent that did not build it ("fix first"), fixed by
  me, each fix shown to fail without it.
  - **The Builder has a fourth skill, "saving",** and two more tools.
    Told to save something that worked, it asks Tend where, reads the
    examples, decides what each part becomes (a tool, a listener, a
    supervisor, a part, a tool only you may call, a source and a
    component, a kept press or page, a kept board, or words in a skill),
    writes the toolkit and its test in your folder, runs the two lines
    it was given until both pass, and only then tells you what it saved
    and what it left out.
  - **`saving.where`** answers, for this machine: your folder; what
    Settings says of it; the exact line that type-checks it and the
    exact line that runs its tests, with the daemon's own program and
    the SDK it carries, quoted for any folder name; the folder of
    examples the app carries, with the same two lines; each file under
    `toolkits/` and `roles/` that still names a Tendy it can see, one
    that ended under it, your folder, the SDK or your home folder; and
    each file it could not read. An agent never has to know the
    machine.
  - **`board.component`** answers a board as it shows now as the text
    of a component, so a board you locked is kept without retyping it.
    A Tendy reads its own board and those `garden.peers` lists, not the
    garden above it.
  - **The app carries the examples:** `tests/own`, its toolkits, roles,
    their tests and the README, under the SDK's digest. 388 files and
    13.9 MB in all, 2.5 MB compressed. They type-check and their 115
    tests pass where the app keeps them.
  - **A folder you name while it is empty is set up at once,** so the
    first saved toolkit can be type-checked. A folder that holds
    anything else of yours, and one that is not there, are left as
    they are: the review showed the first build writing a
    `tsconfig.json` into any folder named by mistake.
  - **On a linked machine saving is refused in words:** what is written
    there is replaced by the next hand-off, so the Tendy is told to
    tell you to ask one on the machine you sit at.
  - **The proof** (`tests/tracer/saving.test.ts`) compiles the real
    daemon, lets a stand-in program play the agent, and runs every line
    through `/bin/sh` with only `/usr/bin` and `/bin` on the path: the
    lines pass on a saved toolkit and fail on a type error and on a
    wrong expectation; a file naming the saver's Tendy is listed; the
    carried examples pass; a locked board comes back as text that
    loads as a component and reads the same.
  - **Left:** a helper's name, a repository, a pull request number or a
    person written in plain words are not found by code: that rests on
    the skill's "generalise first". A Tendy you renamed to an everyday
    word is listed in every file that uses the word, and the skill says
    to name it to you. An unknown component name in a kept board passes
    the type-check and is refused at load. A board kept on another
    machine is not read. Nothing ran with a real program: no Builder
    has been told "save this" for real yet.
- **Needs:** EX-5. **Ticket:** OWN-06.

## Documents

### DOC-1. The product's own documents say the words

- **Changes:** `backlog/gardens/README.md` gains toolkit, tool, part, hand,
  carry, press, component, source and value in its words, and its rules for
  how work moves say what was ruled since: a parent changes the role of a
  Tendy one level down (it says "never another Tendy's"), and a way of
  working ships as a toolkit that hands (it says "as a role's code").
  `AGENTS.md` says what a toolkit holds. If
  [a board, not a chat](../board-not-chat/plan.md) is built, it also gains
  that plan's words: an ask's key, changing an ask, what it holds up, and
  where a Tendy stands.
- **Check:** read by Brian.
- **Written on 25 November,** and waiting for that read. The nine words
  are in the gardens document's table, in the plan's own wording. Its
  rules for how work moves keep their numbers: rule 4 says what it said
  and what widened it, rule 6 the same. `AGENTS.md` says what a toolkit
  holds in one sentence. The words of "a board, not a chat" are not in
  it: that plan is not built.
- **Needs:** the blocks it describes.

## Ruled after the review

Brian, 22 November, on both: "agree with both leans". They are rulings 36
and 37 in the spec, and PRESS-1 builds them.

- **Who judges a press.** A person's call was judged by nobody. A toolkit's
  supervisors are handed a press with the person as its caller and may
  refuse it, so a hold you set stops your own merge press too. Safety's
  reviewer is not asked about a press, since it reviews what agents do.
- **How strong a press is.** The window proves it is you with a credential
  kept in a file under the app's data folder, which any program of your
  user can read, a Tendy's shell included. PRESS-1 makes a press match what
  was drawn and stops another machine from speaking as you. What was left,
  an agent reading that file to press what an agent drew, is narrowed by a
  rule Safety never lets go of, and not closed: the rule reads the text of
  a call, so it stops a Tendy that names the file and not one that builds
  its path (a variable, an interpreter, `find`, a link made first, an
  archive of a folder above it). Closing it means keeping the credential
  where only the app can read it, which is under "Known gaps". With Safety
  off, a press is as strong as everything else the app does for you, and
  no stronger.

## Known gaps that are not blocks yet

- An update of the app that ships a toolkit or role under an id your folder
  already uses refuses your whole folder.
- The window's credential is a file any program of your user can read, a
  Tendy's shell included. Safety's rule stops a Tendy that names it, not
  one set on reading it. The fix that needs no sandbox: keep it in a
  Keychain item only the signed app may read, or have the daemon check
  the signature of whoever connects as the window. Both use the app's
  signing identity, so it is Brian's to start.
- A Tendy restored from the archive comes back without what it was handed,
  and its open tools are unfilled.
- A garden's setting, or a hand, that names a toolkit or component later
  removed is checked only when it is written.
- A component, toolkit or part removed while live gardens use it: COMP-1
  covers a region; nothing covers a handed part.
- A setting declared in code cannot be shown on a board as a control you
  press: the `setting` kind of a view is not drawn, and writing a setting
  is the app's own procedure, not a tool a press can call. A value
  (VAL-1) is what a board shows and you press.
- Home's own board has no region a Tendy can fill, so Home's Tendy cannot
  draw there or make a value there.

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
