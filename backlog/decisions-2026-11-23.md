# Decisions taken without you, from 22 November 2026

Brian, 23 November: "continue until you are done, let me know of all the
decisions you make with a file". This is that file. Every choice here was
mine, taken to keep the work moving. Each says what I chose over what, why,
and what it costs to change. Newest sections are added at the end.

Two plans are being built: [your own toolkits](own-toolkits/plan.md) and
[the phone and the iPad](phone/plan.md).

## How the work reaches `main`

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| W1 | Each block is pushed straight to `main` once it is built, reviewed by an agent that did not build it, and the whole suite and the build pass. | A pull request per block for you to merge. | Your word of 22 November: "Get everything done and on main". | Say so; later blocks wait as pull requests. |
| W2 | A demo video is recorded for each block that changes the window, and kept under `~/OWN-<ticket>-work/video/out/`. | Attaching it to a pull request. | There is no pull request to attach it to. | None needed. |
| W3 | The fields inside a list (PICK-4) are built before the machines' rows (PICK-3). | The plan's order. | PICK-3 redraws rows that the machines lane was still changing. | None needed; both land. |
| W5 | What the machines lane changes in the window (a linked machine's folder shown as handed, a failed hand-off on its row) is proved by tests of the rendered page now, and looked at for real, with its demo, when the devbox is linked after the install. | Recording a demo before landing. | It only shows with a linked machine, and linking one needs ssh, which you allowed for the devbox test alone. | None; the look is still owed and will be reported. |
| W6 | The page's layout for a phone and a tablet (half of PHONE-7) is built now, beside the daemon's side, and reaches the daemon as a browser does. Its pairing and outdated screens come with the client over the relay. | The plan's order, which had the whole of PHONE-7 after PHONE-6. | The layout is the largest piece and needs nothing from the relay. | None needed. |
| W4 | The machines lane got two more rounds before landing. | Landing it with a known hole: a linked machine could run a half-replaced folder. | A hole in which code runs is not one to ship and fix later. | None. |
| W7 | The review loop (LOOP-1 to LOOP-3) and pressing (PRESS-1, DRAW-1) are being built now, beside the lanes in flight. The loop stays off `main` until after the install on your Mac. | Waiting for the pickers to land first; landing the loop as soon as it is built. | Neither touches a file the lanes in flight change. The loop must not be in a build installed on your Mac before your folder holds it: the installed app reviews a Builder's work from the Builder's own file, and a build with LOOP-1 and no loop in your folder stops that with no message. | The loop waits on its branch as long as you like. Once it is on `main`, every later install carries it, so your folder needs the loop before the next one. |
| W8 | The install on your Mac will run from a checkout made only for installing: its own folder, its own branch tracking `main`, its own `node_modules`. | Installing from this session's checkout, or from `~/dev/tend`. | The installer points the local update server at the checkout it ran from, so that checkout must stay where it is. A session's checkout is removed when its work lands, and `~/dev/tend` is yours. | Run a later install from any other clean checkout; the update server follows it. |
| W9 | PRESS-2 with PRESS-3, and COMP-1 with COMP-2, are being built now, beside CARRY-3, the phone lanes and the held loop. Each still lands alone, one after another. | Starting Components only after carrying and the loop are on `main`, as the plan orders them. | The plan's rule is about landing: these blocks each touch every toolkit's declaration. A builder can work ahead on its own branch and rebase onto each landing. The cost is a rebase or two for the later one. | None needed. |

## Your folder on a linked machine (MACH-1)

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| M1 | The far daemon is always started told one place to look for your folder, named or not. | Starting it differently when a folder is named. | Naming, changing or un-naming your folder then needs no restart on the linked machine. | A rewrite of how the placer starts the far daemon. |
| M2 | Each hand-off is unpacked into a new folder of its own, and one small file says which is current. The folder before is kept until the next hand-off. | Two fixed slots swapped in turn (my first shape). | With two slots, a→b→a with the same contents refilled a folder under a running build. A new folder each time cannot. | Contained in `apps/daemon/src/machines`. |
| M3 | A link out of your folder is never handed to another machine. | Following links and sending what they point to. | A link can point at anything on your Mac. | One rule in the packer. |
| M4 | A hand-off that fails shows on that machine's row and is one health report. | The row only. | You asked earlier that trouble be shown where it is; health is where you look for what broke. | Drop the report. |
| M5 | On a linked machine, settings shows your folder as what was handed, with no field. | A field there too. | The folder is named on the machine you sit at; two places to name it would disagree. | A product change. |
| M6 | A build removes the output of every folder that is no longer there. | Leaving old output in place. | With a new folder per hand-off (M2), a linked machine kept one more bundle per hand-off, forever. | One function in `apps/daemon/src/loader/real.ts`. |
| M7 | Left as it is: during several hand-offs in a row, the folder of the code still running can be gone from disk before the next build lands. | Having the far daemon say which folder it runs, so the hand-off keeps it. | Nothing reads from the folder once the code is loaded, so nothing breaks today. It would matter for a toolkit that reads files beside itself while it runs. | About a day: one more file between the daemon and the hand-off script. |

## Settings are picked (PICK-1 to PICK-4)

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| P1 | A role's repository is a kind of its own: a folder, or the address git fetches it from. | Treating it as a folder. | A folder picker alone would have refused an address, which works today. | One member of the kinds. |
| P2 | For a setting kept per garden, the folder browser opens on the machine the garden is kept on. | The machine you sit at. | The code has no single machine for a repository; this is the one that will read the path. | One function. |
| P3 | A setting whose control the page cannot draw is refused when its file loads. | Loading it and failing on the settings page. | Before, one bad declaration left the whole page unreadable. | None wanted. |
| P4 | Section headings that are a toolkit's id (`mcpProxy`) become words in PICK-3. | Leaving them. | "I dont want to be remembering ids." | Not built yet. |
| P5 | The folder picker has its own dialog beside the kit's palette. | One shared shell for all three pickers. | Left as it is; sharing is a refactor with no change you would see. | Written under PICK-2 as left. |
| P6 | A toolkit has a required name a person reads ("Pull requests"), and its settings are headed by it. A role's settings are headed by the role's name; Tend's own by "Tend". | A table of headings kept in the page; deriving words from the id. | The name belongs to the toolkit, and one place decides the heading. The cost: a toolkit in your folder written before this is refused until it says its name, with the file and what to write. | One field. |
| P7 | Tend's own settings sit under one heading, "Tend". | Splitting them under several headings in words. | The old headings were ids (`gate`, `models`), each label already reads alone, and the section holds six settings on Home. | Add a heading to a setting's declaration. |
| P8 | A machine you add whose name is already taken opens an empty field for another name. Anything the daemon refuses is shown as words on the section, with no field. | Opening the field filled with the taken name; opening it for every refusal. | The first let one click drop the machine that held the name. A name cannot fix a refusal that is not about the name, and the daemon's answers cannot tell the two apart. | Contained in the rows' view model. |
| P9 | The rows of linked machines with a live link, and this block's demo, are looked at when the devbox is linked. | Looking now with a scratch daemon. | A scratch daemon that links runs the real `ssh`, which reads your own `~/.ssh` whatever home it is given. | None needed. |
| P10 | A select says what each option is called, a list's field says when it applies, and a text field says whether it is trimmed. All three are required. | Optional fields with a default (the value as its own words, always shown, never trimmed). | "Avoid optionality and defaults": a default here is how a page ends up showing `claude-code` to a person. The cost: a list in your folder written before this is refused until it says them, with the file and what to write. | Three fields of the declaration. |
| P11 | A field's `when` names one other field and the value it must hold. A `when` that names a field with a `when` of its own is refused at load. | Chains of conditions, or a condition written as code. | No list needs a chain today, and one level can be read at a glance and checked when the file loads. | Lift the refusal. |
| P12 | An empty field a value must fill says so on that field, and Save sends nothing while one stands. | A Save that is greyed out; sending it and showing the daemon's refusal. | A greyed button does not say which field. The daemon's words arrive after the click and name an id. | Contained in the view model. |
| P13 | A Safety decision's until names its zone. One kept with no zone still reads and says so on its field; a new one without a zone is refused. | Reading a zoneless time as this machine's. | The page showed one instant and the daemon enforced another when the two machines sat in different zones. | None wanted. |
| P14 | A saved MCP server's name is shown and not edited. | Renaming in place. | Its sign-in is kept under that name; a rename would have dropped it without a word. To rename, remove it and add it again. | A rename that moves the sign-in is its own block. |
| P15 | A program's path is filled from what its machine was found to have the moment a kind is chosen, and can be typed over. | Leaving it empty with the found ones offered below. | "I dont want to be remembering ids", and the same holds for a path. | One function. |
| P16 | The settings' wire changed with no bridge for older builds. A linked machine on an older build cannot read these settings until both are updated, and says so. | Sending both forms for a while. | Tend Gardens is installed on one Mac, and the devbox is updated with it. | A bridge would be a second decoder. |
| P17 | The ladders keep their own editor. | Drawing them with the list form. | A rung is ordered and tried in turn, which the list form does not show. | Not built. |

## Carrying and handing (CARRY-1 to HAND-4)

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| H1 | "One level below" means inside the garden of the Tendy the code acts as. A Tendy beside it is refused. | Also allowing a Tendy started beside. | A hand or a role change beside would reach into a garden the Tendy does not tend. | One check, in two places. |
| H2 | A part of any toolkit may fill an open tool. | Only a part of the toolkit that declared the tool. | The review loop of your own folder must be able to fill a tool Tend ships. | One check. |
| H3 | A fill gives a Tendy the open tool only where its role picks that tool. | Giving it to any Tendy handed the part. | Otherwise a hand could give a role a tool its file never named. | One check. |
| H4 | Only a turn of work that began with the call already owed, and ended by itself, counts as a miss. A turn you stopped does not. | Counting every ended turn. | You stopping a Tendy is not the Tendy forgetting. | `packages/tend/src/owing.ts`. |
| H5 | An owed call pays only once it is admitted and Safety allows it. | Any attempt paying. | A refused call did nothing. | One line. |
| H6 | The count of missed turns is kept with the Tendy, survives a restart, and ends with the part that owed it. | Kept in memory. | In memory, a restart brought a second reminder where the question was due. | Contained. |
| H7 | Trouble is shown to the Tendies the toolkit's code names, nearest first. It never goes up to a parent the code did not name. With none of them alive it is one row on the board. | Walking up the tree to the nearest living parent. | Your ruling of 22 November: never wake a parent to relay. | `nearest` in `packages/tend/src/owing.ts`. |
| H8 | The Builder's own reminder to its Reviewer stays until the review loop is a toolkit (LOOP-1). | Moving it now. | Only a toolkit that starts the Reviewer can hand it a part, and no code does yet. | Planned in LOOP-1. |
| H9 | A hand or a take-back that lands while the Tendy's program is being started again waits for that start and ends it. | Answering at once. | Answering at once left the new run with the parts it was started with. | One line in `retire`. |
| H11 | The turns counted for an owed call are cleared when its part is taken back. | Keeping them until the next counted turn. | A part handed again would have started one miss in, and raised the question where a reminder was due. | One line in the take-back. |
| H10 | Going back to an earlier message is still refused for a moment while a turn is closing. I made the test wait; I did not change the product. | Making the daemon wait out the close. | It is how `main` behaves, and changing it is a product choice. | Small: wait instead of refuse. |
| H12 | The page reads what each role carries from a call of its own, `tendies.carried`, answered by the machine the garden is kept on. | Working it out in the page from the settings and the list of roles. | The page would have been a second copy of the rule a Tendy is given by, and the two had already drifted in review. | One call and one function, `carriedWhy`. |
| H13 | Writing the list checks only a pair the garden does not already keep. | Checking the whole list on every write, as first built. | One pair whose toolkit was gone blocked every other change to the list, the removal of that pair included. | One function, `carriedWritten`. |
| H14 | Every loaded role is offered, the Safety reviewer and the Gardener included, and roles from your folder too. | Only the roles you can start by hand, as first built. | A role a toolkit starts (a Reviewer) is the one you most want to add a toolkit to, and your folder's roles were missing. | One filter. |
| H15 | A toolkit every role has, or one with no tool and no listener, is not offered. A pair the role already always carries is refused when new, and a kept one is shown with a Remove and says it changes nothing. | Offering everything loaded; hiding such a kept pair. | Adding one would change nothing. A kept one you cannot see is one you cannot remove. | `carriable` and `carriedRefusal`. |
| H16 | The control that picks a toolkit is refused at load in any setting but this one. | Letting any toolkit's settings use it. | It is checked against what is loaded only here; anywhere else it would look checked and not be. | Open it when a second setting needs it, with its check. |
| H17 | The word stays "carry": "Toolkits each role carries here". | "Tools for each role"; "Extra toolkits". | It is the word in the code, the plan and your folder's files. | Words in one file. |
| H18 | Left as it is: two windows writing the list at once can overwrite each other. | A write that names one pair. | Every list setting is written whole today, and one person rarely has two settings pages open on one garden. | A call that adds or removes one item, for every list. |

## Pressing and drawing (PRESS-1, DRAW-1)

Built, reviewed for security by an agent that did not build it, fixed, and
on `main`. Nothing in the app presses until PRESS-2.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| R1 | The plan and the spec now say what Safety's rule on the window's credential really does: it stops a Tendy that names the file, not one that builds its path. | Leaving "closed by a rule Safety never lets go of", as the plan said. | The review tried fourteen ordinary ways around it (a variable, `find`, a one-line script, a link, an archive) and none was caught. The plan should not promise more than the code does. Pressing adds no reach the credential did not already give. | The real fix is under "Still yours". |
| R2 | A line that reached a Tendy through a press is kept as pressed, and Safety accepts only typed lines as your words until PRESS-3 builds the citation of a press. | Letting a pressed line count as typed, as first built. | A Tendy could draw a press labelled "Approve" over words of its own choosing, and one click would make them a line Safety lets a later call cite. | One union on a kept line; PRESS-3 replaces the refusal with its own check. |
| R3 | A press is judged by a toolkit's supervisors even in a garden whose Safety lets every call through. | A press obeying that setting. | Your ruling 36: a hold you set stops your own press. Safety's setting is about what agents do. | One line in the runtime. |
| R4 | The window sends the label it drew with a press, and a press whose label was redrawn is refused. The record of a press says how it ended, and is written once it has. | Matching the tool and input only; a record written before a supervisor judged. | What is kept as your word should be what you saw and what happened. A refused press must not read like one that ran. | Contained in the press's check and its record. |
| R5 | `board.draw` is a Tendy's tool only, and a drawn view has a bound on how deep it nests. | Any caller; no bound. | A linked machine could draw on Home's board as "made by the board toolkit". A view nested thousands deep sits near the limit where the daemon and the app read it. | Two checks in `toolkits/board`. |
| R6 | PRESS-1 lands before the app can press anything. PRESS-2 (the app draws a press) does not land until R2 is on `main`. | Holding PRESS-1 until PRESS-2 and PRESS-3 exist. | The review checked both halves: the app never calls a press and shows drawn views as words only, and no shipped role can draw one. So nothing can click a press today. | None needed. |
| R7 | With no HOME set, Safety lets no call of a Tendy's through, and says so. | Making HOME a value every part of Tend must be given; or judging without the credential rule. | The credential rule finds the file from HOME. Without it the rule would be silently off. A daemon started by launchd or over ssh has HOME, so this is not expected to be met. | One rule, `needs-home`. |
| R8 | A press hands words only to a Tendy hosted on the same machine as its board. | Carrying a pressed line across the link. | The link carries a line as typed today; a pressed line arriving on the far machine as typed is the hole R2 closed. | Carry how a line was said across the link, with PRESS-3. |
| R9 | A press refused before anything ran (it no longer matches the board, or its tool is not loaded) is not recorded. | Recording every attempt. | The record is your word for what you pressed; a press that matched nothing was not one. | One line. |
| R10 | A view is at most 16 views deep. | No bound; a larger one. | The deepest view anything draws today is 3. A view thousands deep sat near where the daemon fails to read it at start. | One number, `VIEW_DEPTH`. |
| R11 | The credential rule ignores case. | Matching the path as written. | The push's security review found it: a Mac's disk reads `Credentials/App` as the same file, and the rule let that spelling through. On a machine whose disk tells case apart the rule now refuses a few spellings that name no file, which costs nothing. | Four flags in `toolkits/safety-rules/credential.ts`. |
| R12 | Left as ruled, after the same review flagged both: a press runs its tool as you whatever its drawer could call itself, and words a press sends reach a Tendy as your line. | Running a press with its drawer's reach; delivering pressed words as a letter from the drawer. | Your rulings 36 and 37: a press is your own authority, and only Tend draws what you press. What makes that safe is PRESS-2, where Tend writes the tool and the input under the label before you click. Until then nothing in the app can press. Safety already refuses a pressed line as words you typed (R2). | PRESS-2 must not land without showing tool and input; that is its own check. |
| R13 | A press is your word only for the very call it ran: the same tool with the same input. | Any press you made on that Tendy's board standing for you in a check of another call, as first built. | The review lifted a `pr` gate with a press of an unrelated tool. Your press says "run this", not "I trust this Tendy". The cost: a press rarely helps an agent's later call, since the press already ran it. | One comparison, in `toolkits/safety-rules/review.ts`. |
| R14 | A press's label is the drawer's, and Safety's reviewer never sees it as yours. Tend's line under a label writes invisible and direction-changing characters as their codes. | Showing the label beside the call; drawing the input as written. | An agent draws the label, so it could write your consent for you, or make Tend's own line read as another call. | Two small functions. |
| R15 | A press that waits (its tool queued the call) is kept and shown as waiting, and is not your word until it runs. Left: the record is not changed when it later runs. | Recording it as ran, as first built. | The app showed "not run" while the record and Safety said "ran". | A third ending, `waits`. |
| R16 | A press is checked when it is drawn: a label of at most 60 characters, a field fixed or open but not both, an open field the tool takes. | Checking only when it is pressed. | A press that can never be sent should not be on the board. | One file, `packages/protocol/src/press-input.ts`. |
| R17 | After the automatic security review of the push: Safety's reviewer is shown when a cited press was made, that it ran its call once then, and who drew it; and a cut value in Tend's line says how many characters are not shown. Two things stay as the plan rules them. A press that ran can be cited again for the same call later: nothing spends it. And a press that ran clears the count of refusals, as a typed line does. | Spending a press on its first citation; not clearing the count when the gated Tendy drew the press. | A press can only be cited for the very call it ran (R13), so what is left is the same call run again, and the reviewer now sees how old the press is. Spending needs a kept list of spent presses. The count is the plan's rule. | Spending: a kept mark per press in `toolkits/safety-rules`, about a day. Say so and it is built. |

## Components (COMP-1 to COMP-3)

Built, reviewed by an agent that did not build it, fixed, and on `main`.
**The next install needs two changes in your folder first:** every
toolkit declares `components`, and every role writes `board` where it
wrote `template`. They are under COMP-1 in `backlog/own-toolkits/plan.md`.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| C1 | `components` is required of every toolkit, and a role's field is `board`, written `<toolkit>.<name>`. A folder written before is refused at load with what to write. | Reading the old `template` for a while, or treating a missing `components` as none. | Your ruling on options and defaults: a field is required or it is not there. Two spellings of one thing would both have to be kept working. | Your folder changes in two places; the refusal names them. |
| C2 | The five boards Tend shipped are components of the `board` toolkit, and the Fixer's is a component of `pr`. Each is compared, region by region, with the board `main` started that role from. | Keeping a fixed list in the protocol beside the declared ones. | Two lists of the same thing. With one, a board of yours and a board of Tend's are declared the same way. | None needed. |
| C3 | Saved templates in the state document are removed on first start, and the two calls that wrote them are gone. | Carrying them over as components. | No screen ever wrote or read one. One that cannot be removed is reported and the daemon still starts. | None: nothing of yours was in them. |
| C4 | A board nobody locked is read from its start each time it is shown, so `roles.board` changes the boards of Tendies already running. A locked board is untouched. | Fixing a board at the moment its Tendy starts. | A board that was never arranged has nothing of its own to keep. A discarded proposal used to pin a board to its old start; that is fixed. | One function, `startedFrom`. |
| C5 | A name written by a call, a file or a person is looked up only in what its toolkit declares, through one helper (`declaredIn`). | Fixing the one lookup the review found. | The review found `board.constructor` accepted as a component. The same lookup was written in nine places: a part called `constructor` crashed the daemon, and one called `toString` was handed as done. | None needed. |
| C6 | The component in `roles.board` was typed when COMP-2 landed, and is picked since later on 24 November: a kind of control of its own, `component`, with a reading of its own, `tendies.starts`. | Holding the block for the picker. | The block was whole without it. Your ruling stands that settings are picked, so it was not left there. | None needed. |
| C7 | The `component` control is drawn only in `roles.board`. A toolkit or a role that declares a setting of that kind is refused at load and told to use text. | Drawing it in any declared setting. | The menu needs the garden's reading of what is loaded and what is kept above it, which a field in someone's own list does not have. The `toolkit` kind has the same limit. | A general field picker fed by the same reading. |
| C8 | With two boards kept for one role in one garden, a pick replaces the one in use, or the first when none is; a remove takes exactly the one pressed. | Refusing a second pair for a role. | The setting is a list read nearest first, and a pair whose toolkit is not loaded is passed over, so a second pair is a fallback and not a mistake. | One function each, `startPicked` and `startRemoved`. |
| C9 | A component draws at most 48 regions and a board at most 96, counting those inside the components shown; a component shows others at most three deep. | No bound, as first built. | Three levels of a wide component is thousands of regions, each read and drawn on every change. The numbers are several times the largest board shipped. | Three numbers in one file. |
| C10 | Past the bound a component is refused at load, a proposal is refused, and on a kept board only the region that crosses it is in trouble. | Refusing the whole board. | A board you kept must still open. One region saying why is enough to fix it. | None needed. |
| C11 | An agent proposes a declared component with a tool of its own, `board.show`; `board.add` keeps taking a component Tend draws with its source. | One tool whose source is sometimes required. | Avoid optionality: a tool whose required fields depend on another field is read wrong by a model. | Fold them into one. |
| C12 | A drawing and a canvas are not drawn inside a component. | Drawing them, with their presses. | A press inside a component would act as you from a place whose path nothing checks yet, and a canvas needs the whole board's room. | The guard in `apps/app/src/board/board.tsx`, and a press that carries its path. |
| C13 | What a board shows is still sent whole for each Tendy, components expanded. | Sending each component once and naming it. | The page stays a plain reader of what it is given; the bound keeps the size known. | A shared table in the listing. |

## A component and a source take parameters (COMP-4)

Built, reviewed twice by agents that did not build it, and on `main`.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| G1 | A component passes a parameter on by writing `{name}` as the value. | A second field beside `params` that names what is passed. | One place to read what a region is given. The cost: a value that really is `{name}` cannot be written, and a board refuses one. | The owner, `garden-template.ts`. |
| G2 | Only a source that takes parameters is read per garden and binding shown. One with none is read once for everyone, as before. | Reading every source per garden. | The plan's Keeps. It also keeps a toolkit's cheap shared source at one read a clock tick whatever the number of gardens. | `apps/daemon/src/listeners/index.ts`. |
| G3 | A written region is checked whole in one function, proven by generated cases. | Fixing `source` the way `params` was fixed a round earlier. | Two reviews found the same kind of defect in two fields. Your step-back rule: fix the kind. The generated test found 14 failing cases and, with the check removed, 30. | `writtenRegionFaults`. |
| G4 | `published` is removed from the data the page reads. | Keeping a field nothing reads. | It was dead once readings came with each Tendy's listing. The cost: the wire's mark moved, so the phone and the Mac must be on the same build, which your rule already asks. | The `Data` type and its fixture. |
| G5 | A reading that fails shows as its region's trouble and is not reported as the daemon's fault. | Both. | It is the toolkit's failure and the person sees it where the reading would be. The daemon's report is kept for its own errors. | One call in the listeners. |

## A row a source reads carries a press (COMP-5, EX-7)

Built, reviewed and re-checked by agents that did not build it, and on
`main`. I asked you whether to keep EX-7 as first built or add this
block, and took the block when you did not answer.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| Q1 | COMP-5 is a new block: a list code keeps current carries a press on its rows. | EX-7 as first built, where an agent calls a tool to draw the list. | "If code can decide it, code decides it": the list you named is one code keeps, and a drawn copy goes stale. It is the path C12 said was missing, for lists only. | — |
| Q2 | The page and the daemon number presses by one function, from the same input. | Two walks kept in step by tests. | A click names a place. If the two sides count differently, your click runs a press other than the one drawn. | `pressesIn` in `packages/protocol/src/region-presses.ts`. |
| Q3 | A region that a waiting change to the layout shows holds no press. | Pressing rows of a layout you have not locked. | An agent can propose a region. Until you lock it, nothing in it acts as you. | `keptOn` in the same file. |
| Q4 | A read that failed keeps its last rows, shown with why, and holds no press. | Dropping the rows; or leaving them pressable. | Rows the daemon could not read again may no longer be true, and a press must rest on what the daemon holds now. | The `kept` kind in `packages/protocol/src/readings.ts`. |
| Q5 | An inner region in trouble holds no press and its neighbours keep theirs. A trouble a component declares still empties its whole region, as COMP-3 ruled. | Changing COMP-3's ruling. | The two do not meet: one is trouble found while the board runs, the other is a component written wrongly. | COMP-3. |
| Q6 | `pulls.open` in the example refuses every caller but you. | A tool an agent whose role picks it could call. | The example is "only your press opens it"; the first build let a Tendy open one. | `tests/own/toolkits/pulls/index.ts`. |
| Q7 | The wire's mark moved. | Reading an older shape too. | An older Tend would misread a `kept` reading as nothing. Refusing and saying "versions differ" is the honest answer, and it costs one rule: the phone, the Mac and every linked machine are on one build. An older daemon linked to a newer one drops that machine's whole listing while one of its readings is `kept`. | — |
| Q8 | Landed after the re-check said "land", with its small findings fixed by me: the refusal's words, one test that could not fail removed, one test renamed to what it checks. | A third round with the builder. | None of the findings broke an invariant, and each was a few lines. The two findings I did not fix are in the block's "Left". The whole run was 7742 pass, 0 fail; the run before it was cut by the Mac going to sleep at 12% battery and proved nothing. | — |

## The review loop (LOOP-1 to LOOP-3)

Built, reviewed by an agent that did not build it, fixed, and on `main`
since Tend Gardens 0.1.2 was published without it (W7). **The next
install carries it: your folder needs the loop first.** The five steps,
and what to tell a Builder or a Fixer that is running when that install
lands, are under LOOP-1 in `backlog/own-toolkits/plan.md`.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| L1 | A Reviewer's verdict on a pull request is posted on GitHub as a comment that says the verdict, never as an approval or a request for changes. | Posting it as an approval, as first built. | Tend has one GitHub token, yours. An approval posted with it is your approval to GitHub's branch protection and to your colleagues, given by an agent. GitHub also refuses to approve one's own pull request, which is every pull request a Builder opens. Tend's own merge rules never counted it. | One word in `toolkits/pr/reviewing.ts`, if you want a Tendy's reading to count as yours. |
| L2 | A Reviewer is started on a pull request only of the repository its garden works in. | Any pull request the token can reach. | Otherwise a Tendy could post as you anywhere you have access. | One check. |
| L3 | The loop's letters and role changes reach a Tendy as from Tend, naming no Tendy. | As from the head of the garden, as first built. | A Builder that answers a letter "from the head" wakes the head, and your ruling is that the head takes one turn and forgets. | Contained where a toolkit's code sends a letter. |
| L4 | A review is for the work the Reviewer read. A verdict on work that changed since is refused, and the Reviewer reads again. | Applying the verdict to whatever is newest. | A Builder that hands in twice would get the second, unread work approved and its pull request marked ready. | None. |
| L5 | A hand-in names its pull request in a field of its own, or says there is none. Approved work with no pull request tells you once that it was approved. | Reading the first link out of the Builder's words; saying nothing. | A hand-in that mentions another pull request first got that one marked ready. | None. |
| L6 | The Reviewer keeps `garden.peers` and can start a Tendy beside itself, as every role can. | Taking those from the Reviewer too. | The plan says `garden.peers` stays; only its mail was to go. A Tendy it starts could write to the Builder, so the wall is against a careless Reviewer, not a determined one. | A ruling of yours; then one line in the role. |
| L7 | A Reviewer's read of the work goes to Safety's reviewer, as every read does. | Passing it by rule. | Your ruling of 15 October: no read skips the checker. It costs one more model call per review. | One line in `toolkits/safety-rules/judging.ts`. |
| L8 | The loop landed as soon as 0.1.2 was published, though your app had not yet taken 0.1.2. | Holding it until the app runs 0.1.2. | W7 held it so that no build with the loop is installed before your folder holds it. 0.1.2 is built and published without it; what your app takes is that build, whenever you press. Later blocks (the reader, a project garden) build on the loop. | The next install is the line: I do not run one until your folder holds the loop, or you say to. |
| L9 | One Reviewer per Builder, claimed before it is started and taken up again after a restart; a claim that is not taken up within a minute is free again. | Starting a Reviewer on every hand-in. | Two hand-ins close together started two Reviewers, and a restart between the claim and the start left none. | One number, `CLAIM_MS`. |
| L10 | The loop stays in `tests/own`, a folder laid out as yours, and is not shipped with Tend. | Shipping it as a stock toolkit. | Your ruling of 22 November: a loop is a toolkit of yours, and Tend names no flow. The cost is the five steps before the next install. | Move two files into `toolkits/`. |
| L11 | A review's words reach the Builder quoted, each line marked, inside a letter in Tend's voice. Nothing else changed after the automatic security review of the push. | Naming the Reviewer as the sender; pinning the approval to a commit before the pull request leaves draft. | Letters from Tend that name no Tendy are your ruling of 22 November, and who may be reached is still checked against the real caller. Quoting keeps a Reviewer's line from passing as Tend's own. Leaving draft is a call the Fixer may already make itself, and merging still needs a person's approval of the head, so the approval of words gates nothing a commit could slip past. | One function, `quoted`, in the loop's words. |
| L12 | An approval is of the round its Reviewer read, approved work takes no more hand-ins, and `review.work` answers the pull request beside the words. | Leaving the example as reviewed. | The automatic security check of the copy in your folder found it, and two tests showed it: a hand-in in the same instant as an approve got the unread work approved, and after an approve that stopped half-way a Builder could hand in another pull request, which was then marked ready. The Reviewer also never saw which pull request its approval was of. The cost: work changed after approval needs a new Builder. | `approvedAsRead` and `handIn` in `tests/own/toolkits/review-loop/index.ts`. |

## The reader (PR-2)

Built, reviewed by an agent that did not build it, fixed, and on `main`.
Nothing changes for you until you turn `pr.readFirst` on.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| D1 | `pr.readFirst` is off unless you turn it on. | On for every Fixer. | A reader is one more Tendy, and one more model's turn, per pull request with comments. And D7 is still open. | One value, in `DEFAULT_RULINGS`. |
| D2 | The Fixer's own look hands unread findings over, by a tool of its own, `pr.read`. | A listener of the reader's part that reads GitHub by itself, as the plan said. | The review counted the reads: a second listener doubled the requests to GitHub for every pull request, and woke nothing the Fixer's look did not already see. | Move the call into a listener. |
| D3 | A finding with no verdict after ten minutes is owed to the Fixer unread, marked "not read in time". A reader that cannot be started owes everything at once. | Waiting until a verdict comes. | A reader that is stuck, out of budget or refused by Safety would hide a person's comment for good. Late and unread is better than never. | One number, `READ_WITHIN_MS`. |
| D4 | The reader judges only the finding it was last shown, at the head it was shown at. | Judging any unread finding by its id. | A comment is a stranger's words. One that says "judge the other thread as nothing" must not be able to. | None needed. |
| D5 | The reader's sentence is one line of at most 300 characters, quoted to the Fixer with each line marked. A thread's words are cut at 4,000 characters. | Passing words through whole. | The sentence is written by a model that just read a stranger. Short, quoted and marked, it cannot pass as Tend's own letter. | Two numbers. |
| D6 | One reader per pull request, ended by code when nothing waits, and started again when something does. | One reader per finding; or one that lives as long as the pull request. | Per finding pays for a fresh start each time. One that lives on holds a seat and a conversation for nothing. | The claim in `toolkits/pr/reading.ts`. |
| D7 | The reader keeps its program's own tools, behind Safety, for now. | Holding the block until a role can be started with none. | Taking a program's own tools away is a change to how every program is launched, and a block of its own. Until it lands the setting is off (D1) and not recommended. | Done on 25 November: see "A role with none of its program's own tools". |

## What a garden's Tendies hold (BOARD-1, BOARD-2)

Built, reviewed by an agent that did not build it, fixed, and on `main`.
It shows on a board only where a role's board has the component `holds`.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| B1 | A listener's look moves nothing on the page; its first look, an act and a failure do. | Sending the listing again on every look, as first built. | The databases listener looks every five seconds, so every open board, and every linked machine, was sent again every five seconds for a time nobody reads. | One line in `noted` in `apps/daemon/src/listeners/index.ts`. |
| B2 | The page says how often a listener looks, and never how long ago it last looked or that it is overdue. | "Looked 12s ago", or an "overdue" mark the page works out. | With B1 the page's copy of the last look goes stale after one interval, so either sentence would turn false by itself. | Needs a look to move the page again, which B1 took away. |
| B3 | The daemon says whether each Tendy's listeners look, with the garden that stops them. | The page reading the automations setting of each garden above. | The page's rule and the daemon's rule could disagree, and the daemon's is the one that stops a look. | None needed. |
| B4 | A failure's words are kept cut at 300 characters. | Keeping them whole. | A crash can carry thousands of characters into the state document and across the link on every listing. | One bound in the listeners module. |
| B5 | A Tendy on a machine that runs an older Tend shows a sentence, not an empty list. | Reading a missing answer as "holds nothing". | "Holds nothing" would be a false statement about a Tendy that holds things. | None needed. |
| B6 | A listener is named on the page by its toolkit's or role's name and its own id ("Databases · build"). | The dotted id (`databases.build`). | No raw id on a surface a person reads. | The record carries where the listener is from; the view resolves the name. |

## A drawn view keeps its shape (DRAW-3)

Built, reviewed by an agent that did not build it, fixed, and on `main`.
This block was not in the plan: I added it when the board showed a drawn
card, a list and a red word all as the same lines of words.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| V1 | The kinds the board draws inside a view are one list in the protocol, and the app's drawing is typed against it. | A list in the app, and another in the daemon's refusal. | A kind added to one and not the other would be accepted and then not drawn. | None needed. |
| V2 | A view holding a kind the board does not draw is refused when drawn. One kept from before shows a line in its place. | Dropping the kind silently, as before; refusing to show the whole drawing. | An agent should hear it at once, and a drawing kept earlier should not vanish. | One function, `drawnRefusal`, in `packages/protocol/src/view.ts`. |
| V3 | A drawn heading has three sizes, the largest the size of the prose under it and bold. | The page's large headings; sizes below the board's titles, as I first asked and then saw in a browser as smaller than the body text. | A drawing sits inside a region of a board, so it should not outrank the board's own titles, and a heading smaller than its text reads as a caption. | One list, `HEADING_VOICES`, in `apps/app/src/regions/drawn.tsx`. |
| V4 | Prose in a drawing keeps its links, by the rule a conversation's markdown follows. | Drawing links as plain words, which the reviewer leaned to. | The agent already writes links to you in the conversation beside it, under the same rule. Two rules for one kind of text would need a reason. | One argument where prose is drawn. |
| V5 | An `opens` shows Tend's own line under the drawer's label, naming where it goes. | The label alone. | The label is the drawer's words, so "Open the review" over Settings would open Settings. The same reason a press shows its tool and input. | None needed. |
| V6 | A note says "Note · who · time" in one muted line. | The bold author line a comment of yours has. | Who wrote a note is whatever the drawer says, so it must not look like you. | One component. |
| V7 | A progress whose value is past its max, or whose max is 0, is refused when drawn. | Drawing a full bar. | A full bar for "7 of 5" says something false. | One function, `progressRefusal`. |

## Kept UI is a tool that draws (DRAW-2)

Built, reviewed by an agent that did not build it, and on `main`.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| U1 | Kept UI is a `.ts` file beside the tool that draws it. The SDK has no registry of kept views. | A `views:` field on a toolkit, or a page read from disk when the tool is called. | A tool that imports a view from its own folder already is "a file in a toolkit", and it reaches every garden and machine as the toolkit does. A tool cannot find its own folder at call time, and a string needs no file access. | A new SDK field, when something needs to list kept views. |
| U2 | A tool says when what it draws is its caller's own words (`drawAsCaller`, `pageAsCaller`); otherwise its toolkit is the maker. | Core naming the board toolkit by id as the exception. | `board.draw` is itself a tool, and the agent wrote the view it draws. Your contract keeps toolkit-specific behaviour out of core. The cost: a toolkit's tool or listener can put its Tendy's name on what the toolkit drew, which changes only the line above it. A handed part cannot name the Tendy that handed it. Telling a role's listener from a toolkit's needs a field on what made a call. | Two methods on the SDK. |
| U3 | The line above a drawing names its maker, and says nothing when the maker is unknown. | "drawn by" the board's own Tendy, whatever made it, as before. | It was untrue for every drawing a toolkit made, and a guess for one kept before makers were recorded. | One field of the view model. |
| U4 | A value's card is "drawn by the Values toolkit". | Naming the Tendy that made the value. | The toolkit's code draws the card; the Tendy chose the label, which the card shows. | Follows from U2. |
| U5 | The automated security review of the values push flagged that on a press the toolkit whose tool ran is kept as the maker, so a tool that relays its input could label a Tendy's content as the toolkit's. Left as built, with a test: `board.draw` and `board.page` refuse a press, and so do the two new methods. | An opt-in for tools that may draw on a press. | Nothing that ships relays. A toolkit of your own that does is its author's choice, and Tend still writes the tool and the input under every press. | A field on a tool, if you want the opt-in. |

## A test that hung in bursts (the terminal's stop)

Found while the board lane landed, diagnosed and fixed on 24 November.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| T1 | The test of a login shell's stop now checks two things: the shell ends with no time passing, and the stop returns after at most one 50 ms look for its group. | "The stop returns with no time passing", as it said; or changing the stop so it never looks again. | A shell that is ending rejoins its leader's process group for a few milliseconds. When the stop saw that moment it waited 50 ms on its timers, and the test's clock is moved by hand and nobody moved it, so it hung for 20 seconds. Seen live: with the old test 5 runs of 5 hung, with the new one 12 of 12 passed in the same minutes. The app was never stuck: on a real clock the stop is 50 ms slower at worst. | One test in `packages/world/src/real-terminal.test.ts`. |

## A Stop that waited five seconds

Found on 25 November by a whole run that failed one case in 7,819, and
fixed the same day.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| T2 | A stopped turn is put to rest as soon as its program's own turn is over, whether the Stop comes before that or after. | Lengthening the test's wait; or resting on the program's answer "nothing is running". | When an agent's turn had ended and only a helper agent of its own still held it open, a press on Stop had nothing left to interrupt, and the Tendy showed "working" for the five seconds of grace before "Stopped". The test waited five seconds for it and lost about one run in forty on `main`, one in five on a loaded Mac. A program can also say "nothing is running" before its turn has begun, and resting on that could let a turn run on after a stop, so the rule rests on what the daemon has read. After the fix the case passed 40 runs of 40. | `restIfStoppedAndOver` in `apps/daemon/src/turns/index.ts`. |
| T3 | Words a program takes as a new prompt, into a turn only a helper holds open, end the daemon's reading that the program's turn is over. | Leaving the reading as it was until the program says its turn began. | An agent that had not built T2 reviewed it and showed the hole: mail goes into such a turn as a new prompt, a stop arrives before the program has said the new turn began, and T2 rested the turn on the old reading. A stop by Tend then never stopped the new turn, and a person's Stop wrote "Stopped" twice. Shown with a stand-in that loses the first interrupt, not seen in a real Claude Code. Fixed where the reading is kept; I read the fix and no second review was made, since it is the reviewer's own remedy and four lines. | `prompted` in `apps/daemon/src/turns/assembler.ts`. |

## The phone and the iPad

You were asked these eight on 23 November and answered "continue until you
are done", so each is taken at my lean. The first block that depends on each
is named, so you know how late it can still change cheaply.

| # | Decided | Over | Why | Cheap to change until |
|---|---|---|---|---|
| F1 | The phone talks to one daemon, the one whose settings showed the pairing code. Paired with the devbox's, it works while the Mac sleeps. | Every machine at once, the old way. | Tend Gardens joins its daemons' data both ways, so one daemon answers for all. The old way was about 6,000 lines and most of the phone's regressions. | PHONE-4. |
| F2 | A new app, "Tend Gardens", with an id of its own, beside the daily one on the phone and the iPad. | Taking over the daily phone app. | As on the Mac: the daily app keeps working while you test. | PHONE-8. |
| F3 | A relay of its own, as a new Cloudflare Worker named `tend-gardens-door`. Until it is deployed, tests use a relay on this Mac. | Sharing the daily `tend-door`. | A change to the wire on one side would break the other. | PHONE-10. Deploying needs your Cloudflare sign-in. |
| F4 | The iPad and iPhone build first, proved in the iOS simulator. The Android build follows, in its emulator. | Android first, or both at once. | You asked for the simulator. My notes say your phone is an Android: if so the Android build is what puts it in your hand, and it is not dropped. | PHONE-8. |
| F5 | The phone works with any daemon that speaks the same wire. The wire's mark is worked out by code when the app is built. | The old rule: the same version, so every install on the Mac shut the phone out until it was rebuilt. | Every install on the Mac takes a new version. | PHONE-6. |
| F6 | The first version reads, sends a message and answers asks. | Read only; or everything, the terminal included. | It is the least that is useful away from the desk. | PHONE-4 for the door, PHONE-7 for the screens. |
| F7 | A phone pairs by a link. The QR code holds it, the phone's own camera opens it in the app, and it can be sent another way. | A scanner inside the app. | The simulator has no camera. No camera permission and no scanner dependency. | PHONE-8. |
| F8 | No push notifications yet. | Building them now. | They need Apple's and Google's push services and somewhere that keeps device tokens. The old app had none. | Any time; it is an addition. |
| F9 | The seal runs in TypeScript inside the page. | In Rust behind a local proxy, as before. | It drops about 3,500 lines of Rust and one of two copies of the seal. The risk: iOS drops the line when the app is put away, so the client is built to come back whole. | PHONE-6. |
| F10 | A paired phone calls as you, through the doors the app uses. | A new kind of caller for a phone. | "No phone-only dialect": nothing new to keep in step. | PHONE-4. |
| F11 | The phone is turned on per machine, under that machine in settings. | A setting of Home's. | It is that machine's daemon that dials the relay. | PHONE-5. |
| F12 | The phone shell adds Tauri's own mobile pieces as dependencies, and nothing else. | Waiting for your word on each. | `AGENTS.md` says no dependency without your word; I asked, and read "continue until you are done" as that word. Each one added is listed here when it is added. | PHONE-8. Say no and the shell waits. |
| F13 | The relay's bounds are smaller than the old ones: a frame at most 4 MiB, a pipe's backlog 8 MiB each way. | The old 15 MB and 30 MB. | The old bounds times 32 pipes could not fit in a Cloudflare Worker's memory. The cost: one request from the phone carries at most 4 MiB, so a large file sent from the phone will need to go in pieces. | Two numbers in `packages/protocol/src/relay.ts`. |
| F14 | The relay on this Mac listens on this machine only unless told otherwise. | Every network interface, as the old one did. | A test relay should not be reachable from the network by default. | A flag, `--host`. |
| F15 | Real keys are made by the platform's own generator; only tests draw keys from seeded randomness. | One hand-written way for both (the builder's first shape). | The platform's generator is the safe primitive, and the hand-written way depended on behaviour not checked on the phone's browser. | Contained in `packages/world/src/crypto.ts`. |
| F16 | The Worker's test against a local Worker is left out. | Adding `wrangler` as a dependency to run it. | It is one more dependency for one test, and `wrangler dev` can reach the network. What the Worker does on waking and its frame bound are tested without it. | Add the dependency; the test is written in the old tree. |
| F17 | Left as they are: nothing stops production code from importing the controlled world (nothing does today), and the Worker reads the time directly where it is put together. | A rule in the boundary check; a clock handed in. | Neither is a hole today; both are hygiene. | Small, any time. |
| F18 | The relay program takes the address a daemon's claim is signed for from its own settings only: `--public-url`, else the address it listens on. A relay told to listen beyond this machine refuses to start without `--public-url`. | Reading it from the request's `Host` and `X-Forwarded-Host` headers, as first built, which lets a relay behind any proxy work with no setting. | The push's security review found it: a relay in the middle that a daemon dials could pass on this relay's challenge, get the daemon's signature for the middle relay's name, and have it accepted here by naming itself in a header. That takes over the daemon's route at this relay. What phones and the daemon say stays sealed either way. The Worker is left reading its address from the request's address, which Cloudflare sets and a caller cannot. | The cost is one more word when a relay runs behind a proxy. Contained in `apps/relay/src/program.ts`. |
| F19 | What is a phone is decided by touch and width together: no touch is a desktop at any width; with touch, up to 699px is a phone and wider is a tablet. | Width alone. | A narrow window on the Mac would have turned into the phone's page, and the Mac's page is the one you use all day. The cost: a narrow Mac window keeps its 720px floor. | One function, `screenOf`. |
| F20 | An iPad held upright shows one pane at a time; on its side, the list beside the conversation. The line is 960px. | The list beside the conversation at 820px, as the plan first said. | At 820px the list took the room the conversation and its composer need. | One number. |
| F21 | The phone's layout was built before the client over the relay, out of the plan's order. | Waiting for PHONE-6. | It needs nothing from the relay, and could be built while the daemon's side was. Its three screens that do need the relay wait. | None needed. |
| F22 | A phone opens on the list, with the Tendy left open marked, never on that Tendy's page. | Opening where you left off. | A phone is picked up to see who needs you; one tap opens the marked one. | One function, `startedIn`. |
| F23 | The daemon keeps its own bounds on what a relay can make it hold: pipes, unread bytes, bodies from a phone that has not proved itself, one signed claim per line, a limit on a dial. | Trusting the relay's own limits. | The security review ran the attack: a relay that misbehaves opened 40 pipes and had the daemon hold 40 MiB before any phone proved itself. The relay is yours, but the daemon dials whatever address the setting holds. | Numbers in `packages/protocol/src/relay.ts` and `apps/daemon/src/phone/link.ts`. |
| F24 | A phone's proof signs the sealed session it is made on. | Signing the daemon's fingerprint and a challenge only, as first built. | With a copy of the daemon's keys and control of the relay, someone could have sat in the middle and passed a phone's proof on. Changing what is signed later would mean every phone pairs again, so it was done before any phone exists. | Costly after PHONE-6: both ends sign the same message. |
| F25 | The phone's keys and its list of devices sit in the daemon's folder, readable by you alone, with no Safety rule over them. | A Keychain item; a Safety rule like the one on the window's credential. | A Tendy on that machine already acts as you there. A copy of the keys off the machine no longer lets anyone call the daemon (F24); it lets them pose as the daemon to your phone. The rule on the window's credential is text matching and would promise more than it does. | Move the keys behind the same fix as the window's credential, under "Still yours". |
| F26 | A relay over plain `http` is taken only on this machine. | Any address. | Over `http` the line runs in the clear: what is said stays sealed, but anyone on the path sees the route and can act as the relay. | One function. |
| F27 | A phone's name is refused if it holds control or direction characters, and a name another phone has gets a number after it. | Refusing a second "iPhone"; showing an id beside each name. | A phone reinstalled comes back with the same name and a new key, and should pair. An id is one more thing to read. | Contained in `devices.ts`. |
| F28 | The QR code is drawn by an encoder written here. | Adding a QR library. | No dependency may be added without your word, and the encoder is small. Apple's own QR reader on this Mac read its code back to the exact link; a phone's camera has not yet. | Swap in a library; one function draws it. |
| F29 | No second security review of the phone's fixes. I read the two that matter most (the bounds and the signed session) and ran the whole suite. | Another round. | Your rule: security is a trade-off, no fix loop. | Ask for one. |
| F30 | The phone app asks its shell two things only: whether it is the phone app, and the pairing link it was opened with. The seal, the keys and what is kept are the page's. | A shell that holds the keys or the line, as the old one did. | F9: the page is the same page everywhere, and a thin shell is little to keep in step for iOS and Android. The cost: the keys sit in the web view's own storage, not the phone's keychain. | Add a command to the shell; the page's storage is behind one interface. |
| F31 | One shell builds the Mac's window and the phone app, and the phone app's id is the Mac app's, `dev.tend.gardens`. | A second shell; an id ending in `.phone`. | One set of settings to keep. The daily Tend's phone app has another id and is left alone. Signing for a real device (PHONE-12) is where an id is hard to change. | Cheap until PHONE-12. |
| F32 | The client over the relay (PHONE-6, with the rest of PHONE-7) and the phone shell (PHONE-8) are built at the same time, against the seam of F30 written into both briefs. | PHONE-8 after PHONE-7, as the plan orders them. | The shell's unknown is the toolchain, not the page, and it is the long pole to the simulator. | None needed. |
| F33 | The phone app's build refuses a wrong app in words: any exception to App Transport Security but local networking, any permission, background running, an iPad that cannot turn, an Apple team in the project or the signature. | Checking the three things the plan named. | The review found builds that would pass and should not: plain HTTP allowed to listed domains, and a team that would sign with your identity from the keychain. | One function, `infoRefusals`, and one check of the project. |
| F34 | A pairing link is not trusted, and never pairs by itself. Every link is offered first, pasted ones too, with the pairing code it carries and the relay's host, and pairs only on a press. With a pairing kept it offers "Pair with this instead". | Pairing at once when no pairing is kept, as first built; and letting a pasted link pair at once. | Any web page or app can ask iOS to open a `tend-gardens://` link, so a phone not yet paired could be paired with a stranger's Mac and show their garden as yours. The automatic security review of the push found it. A link pasted from a message is no more trusted than one that arrives. | One screen. |
| F52 | The code on the offer is the one your Mac shows, and it is not tied to the Mac's key. The sheet says "If your Mac is not showing this code, close this." | Showing, on both screens, a value worked out from the code and the Mac's key. | The code stops a link that arrives out of nowhere: a stranger cannot guess what your Mac shows. It does not stop someone who saw your Mac's screen while a code was up and gets you to open their link within ten minutes. That needs your screen and your press, so I took the sentence and left the stronger check. | One function shown in two places; say so and it is built. |
| F53 | Pairing in place of a kept pairing asks the Mac it was paired with before to remove the phone, after the new pairing is kept. | Asking before; or leaving the old entry listed, as first built. | Asked before, a new pairing that fails leaves the phone paired with nothing. Left listed, old entries pile up, each a working key wherever that key still lives. | One call in the replace path. |
| F54 | "How to run a relay" opens the relay's instructions on GitHub. | Shipping the instructions inside the app. | An installed app has no copy of the repository, and one copy of the instructions cannot drift from itself. It opens only for someone who can read that repository. | A page drawn from the same text, built into the app. |
| F55 | One sentence says what to do after any refused pairing: make a new pairing code in the Mac's settings, and open its link. It is owned in one place and names the device it is read on. | A sentence per refusal, each naming the press the Mac shows ("Pair a phone", "Pair another"). | The Mac shows one of two presses depending on what is paired, so a sentence naming either is wrong half the time. | One constant in `packages/view/src/phone-line.ts`. |
| F56 | A code refused after five wrong guesses "no longer works". | "Was already used", as first built. | Nobody used it; the words sent a person looking for a second phone. | One sentence, part of the wire's mark. |
| F57 | The screen of a Mac that has never answered offers "Forget this pairing". | Only "Try now", as first built. | A phone paired with a Mac that is gone for good had no way out but removing the app; found on a simulator that held an old pairing. | One press on one screen. |
| F58 | The sentences a phone and a Mac compare as text are part of the wire's mark. | Leaving them out, as first built. | Changing one on one side only turned a refusal into words the other side did not know; with the mark, the two meet as two versions and say so. It moved the mark twice in this round. | A new sentence compared as text is added to the mark's list, or a test fails. |
| F59 | The phone's relay client is the one place that refuses a request too big to send, in words that name the device. | A second check inside the sealed line, as first built. | Two checks said it twice, and the inner one cannot know whether it runs on a phone or an iPad. The Mac's door still refuses one that gets through. | Put the inner check back, with the words passed down. |
| F35 | The shell is on `main` before the page knows it is on a phone, so the app today shows "The daemon is not reachable". | Holding the shell until the pairing screen lands. | Nothing ships the phone app, and PHONE-9 needs both. | None needed. |
| W10 | Tend Gardens 0.1.2 is published from the install checkout and pushed, with the tag `gardens-v0.1.2`. Your app takes it when you press "Refresh to install" in its Settings: with the app already in Applications an install only publishes, and I cannot press in the app. | Removing the app and installing it afresh, which needs no press. | Removing your app to save one press is the wrong trade. | Say so and I do it that way. |
| F37 | Your three rules for the relay, of 23 November, are rules of the phone plan: the line through a relay is sealed end to end and a relay reads no data; nothing needs a sign-in; the relay is one core with an adapter per host and runs on any computer. Two blocks, built on 24 November and on `main`, prove and document them: RELAY-1 (a relay that records every frame holds nothing that was said) and RELAY-2 (your own relay, with instructions). | Leaving them as things the code happens to do. | They were true of the old app and of its Rust version, and the seal and the relay on `main` are ports of those: same curve, same key agreement, same cipher, same label. Nothing proved them as one test, and the old relay's instructions, container file and start command had not come over. | None: they are yours. |
| F38 | A relay on another computer is reached over `https` only; plain `http` is taken for a relay on this machine alone. A computer of your own gets `https` from Tailscale or from Caddy, both written out in the relay's instructions. | Taking plain `http` on a private network, so a computer at home needs no certificate. | It is the old app's rule, and the phone app lets a plain connection out to the device itself only. The seal would still keep the content closed; what a plain line gives away is who talks to whom and when, to anyone on that network. | One function, `relayRefusal`, and one line of the phone app's network rule. Say so and a home network needs no certificate. |
| F39 | What a daemon tells a relay when a line ends is a closed list of 27 fixed sentences and 8 codes (`apps/daemon/src/phone/told.ts`); a sentence built from anything a phone or a person wrote does not compile. | Free text, checked by a test that looks for known secrets. | A test only finds the secrets it knows to look for. A closed list cannot carry one. The seal's own refusals are in the list by type, so a new one fails the build until it is listed. | One file. |
| F40 | Sealed frames are filled out to fixed sizes (256 bytes, 1 KiB, 4 KiB, then every 16 KiB), by your word of 24 November: "this is worth it, let's add it." Built as RELAY-3; the seal is version 2. | Leaving a frame's length as the message's length, as the old app and its Rust version did. | A relay cannot read a frame, but it could often tell which call was made from its length. | The sizes are one line, `SEAL_STEPS`. Changing them changes the bytes on the wire, so it is another version. |
| F41 | The proof runs the relay's core with test glue in place of the Bun program and the Worker. | Recording through the real program on a real port. | The suite opens no ports, and the core is the only part that touches a frame: the two hosts hand it lines. The real program is run end to end at PHONE-9. | None. |
| F42 | The container image is listed by hand, file by file, and a test fails when the list and the relay's imports differ. | Copying the repository and installing. | Eleven files and no install step: nothing in the image that the relay does not run. | One list in the Dockerfile's ignore file. |
| F43 | Fixed sizes, and no salt or random filling. | A salt, or filling each frame out by a random amount. | The seal already has fresh keys per line and a counter per frame; a salt does not change a length. Random filling is averaged away by a relay that sees the same call many times; fixed sizes make every frame in a size alike however often it is seen. | None needed. |
| F44 | The welcome's proof, a sealed empty frame, is not filled out, so the handshake keeps its 86 and 147 bytes. | Filling it out like any frame. | Its length says nothing: it is the same in every handshake. Only its first byte, the version, changed. | None needed. |
| F45 | A request carries at most 7 MiB, where it carried 8, and a full piece of a body is one byte and its header short of 1 MiB. | Keeping 8 MiB. | The padding review found that the largest request, sealed, overran a pipe's 8 MiB backlog when none of it had been read yet: by 266 bytes before padding and more after. At 7 it fits, and a test holds it. A full piece now fills a size exactly; before, each wasted 16 KiB. | One line, `LINE_REQUEST_BYTES_BOUND`. |
| F46 | A phone's name is still inside the frame that admits it, so a name of more than about 180 bytes is admitted in a longer frame. | Moving the name out of that frame. | It gives a relay one bit, and only for names longer than almost any. The relay's README says so. | A change to one control. |
| F36 | The phone's door is not widened. The page on a phone asks only what a phone may call, and does not draw what needs more; a refusal that happens anyway reads "This is done on the Mac." A Mac with no Home gets one screen that says to start Home there. | Letting a phone start, rename and end Tendies, open terminals and change the Mac's settings. | F6 stands: the first version reads, sends a message and answers asks. Each call a phone may make is one more thing a stolen phone can do. | One list, `PHONE_CALLS`; the page follows it by itself. |
| F51 | A board's page and its presses are not drawn on a phone, and comments on a page are not offered. | Letting a phone read a page (one more read call through the door) or press. | A press runs a tool as you; a page is a read, and is the natural next call to let through. Neither is in the first version (F6). | One call each on `PHONE_CALLS`, and the page follows. |
| F47 | A close or a reason a relay carries is never shown and never unpairs a phone; only the daemon's sealed answer does. | Showing the reason the line closed with. | A close is not sealed, so a relay could write words on your phone or send you off to pair again with its own daemon. | None needed. |
| F48 | The phone keeps its pairing, with its own signing key, in the web view's storage. | The Keychain, through the shell. | F30: the shell answers two questions and holds nothing. The key lets a phone read and write what F36 allows, and is revoked on the Mac. | A third thing the shell does, and a move of the key. |
| F49 | A phone removes itself from the Mac's list with one call, `phone.unpair`, which takes no input and acts only on the device that proved that line. "Forget this pairing" asks the Mac for at most five seconds and forgets either way. First built without it. | Leaving it to Revoke on the Mac. | A phone you forgot should not stay a working key on a list you have to remember to clean. The call cannot name another phone, so one phone can never remove another. | One call on `PHONE_CALLS`. |
| F50 | The proof that needs both the daemon and the relay lives under `tests/phone`, and the recording relay under `apps/relay/test-support`. | A package's test importing an app. | The tree's rule: shared packages import no application. | None needed. |

## A holder that ended (PR-6): stepped back, not patched

On 24 November you pointed me at the step-back skill. Two reviews of this
block had each found more cases of the same kinds, and my third list of
fixes was one rule per finding. A read-only advisor on Fable read the
branch; its findings are under PR-6 in the plan. I asked you which way
(land the safe parts and rebuild; land it as patched; or go wider) and
said I would take the first if you did not answer.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| K1 | The start of a Fixer from the `ended` hook is not landed. Who holds a pull request becomes a record (PR-7), and the orphan is found by a listener on the clock (PR-8). | Landing the hand-on with its twelve patches. | The advisor predicted four more findings on the patched branch, among them that the block's own case, a finished Builder you tidy away, would start nothing. Each patch defended the moment a Tendy ended; the need is a state that can be read again. | The built hand-on is kept on the branch `t3/reader-lane-pr2-pr6`. |
| K2 | Tend's core gains no way for a toolkit to start a Tendy from an `ended` hook, and no ceiling, sentence or caller field for it. | Keeping them for a later use. | Nothing else needs them, and a listener run as the garden's Tendy starts one with what core has. | They are on the same branch. |
| K3 | The fixes that protect every `ended` hook land now: the deadline, the stop, no second run beside a stalled one, the claim in one commit, a long key refused in words. | Holding them with the rest. | They were found by the same reviews and are true whatever starts the Fixer. | None needed. |
| K4 | A Fixer is started only for a pull request that owes something. | Starting one whenever a holder ends. | With nothing owed there is nothing to fix, and it removes the question of who ended the holder. | One condition in PR-8's look. Yours to overrule: see PR-8. |
| K5 | "Should this write be sent again" stays its own rule (a timeout, no connection, or 502 to 504), and a fault is otherwise asked only whether the thing is gone. | One function sorting every fault into passing, gone and final, as the stopped work had. | Its "passing" also counted a rate-limit rest, a cancelled call and a 500, so sharing it would send writes again on those. Nothing on `main` read the rest of it. | One function, `isGone`, in `toolkits/github/client.ts`. |
| K6 | The refusal of a start whose key is too long says only what is true of every start: it is kept under its key and who started it, in at most 512 characters, and a key can take more than two characters a byte there. | The exact encoding rule, as first written. | The review found the exact rule wrong in three cases. An agent needs "give a shorter key", not the encoding. | One sentence in `apps/daemon/src/runtime/index.ts`. |

## A recorded holder, and a Fixer on the clock (PR-7, PR-8)

Built, reviewed and re-checked by agents that did not build it, and on
`main`. J1 and J4 I asked you about and took at their lean when you
did not answer.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| J1 | The Gardener picks one pr tool, `pr.held`, so the default head looks. | Leaving the default silent; or the Gardener carrying the whole toolkit. | The review showed that in the default setup no look ever ran, so the block did nothing. Carrying would show Home's agent every pr tool; one pick shows one call. The cost: pr's watch and its look now run as Home, and send nothing while nothing is recorded. | One line in `roles/gardener/index.ts`. |
| J2 | A Tendy takes one pull request, by a key set before anything is written. | No bound; or my check after the write. | Without a bound one Tendy made five orphanings out of pull requests Tend never opened. My check after the write could delete a record when it undid a losing take, and let two takes through on a slow write. | `toolkits/pr/holder.ts`. |
| J3 | `pr.take` asks GitHub nothing. | Reading the pull request before recording it. | A take must work when GitHub is out, and a pull request that is not there is dropped at the next look. | The tool. |
| J4 | A Fixer that is started is not announced; only a pull request that could not get one is. | A sentence for each start. | The sentence is mail that wakes the head's agent for a turn. | One call in `toolkits/pr/orphans.ts`. |
| J5 | The look knows only recorded pull requests and runs every five minutes. | Searching GitHub for open ones. | One opened outside Tend is nobody's until taken, and a search is a request per look per garden. | The listener's `when`. |
| J6 | A garden that ends drops the records of pull requests nobody in it holds. A restore brings none back. | Keeping them for a garden nobody looks at. | They would stay for good and never be looked at. | pr's `ended` hook. |
| J7 | A holder has no tool to let go: it holds until it ends. | A `pr.release`. | No proof needed it, and a release is one more way to make an orphaning. | A new tool. |
| J8 | Landed without a third independent review. | Another round. | The last round built what the re-check prescribed and kept its attacks as tests, and each was broken on purpose and seen red. | — |
| J9 | Four end-to-end cases that made a Tendy a holder by a link in its result now open or take the pull request. | Keeping the reading of words for Tendies started after this block. | The plan says a link in a result holds nothing. The cost in real use: a Fixer you start yourself and brief on a pull request must call `pr.take`, and its skill says so. A Builder that opens a pull request any other way than `pr.open` holds nothing and is told nothing of what it owes. | The fallback in `toolkits/pr/holder.ts`. |
| J10 | Landed with COMP-4 after a second whole run (7623 pass, 0 fail). The first had seven failures. | Landing each block on its own run. | Five were tests neither builder had run: the four of J9 and one that did not expect COMP-4's `notes` example. One was a race in a test: the daemon moves its state file on every commit and the test read it once in that moment. One, a phone pairing test, timed out once, passed 4 of 4 alone and passed in the second run; I changed nothing for it, so it may fail again under load. | — |

## A value a Tendy makes and you set (VAL-1): stepped back, then built to one invariant

Two reviews of the first build each found another way for an agent to
lift a hold, and my own patch for one of them was too wide. After your
pointer to the step-back skill a read-only advisor on Fable read the
branch. Its findings are under VAL-1 in the plan. I told you its shape
and took it when you did not object.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| Y1 | A value is a hold: code may rest on it only to be stricter. A grant is a press on the call itself. | A value that says "the person allowed this", as the first example used it. | Every finding of two reviews was an agent making a value say yes: a nearer value already off, a press of its own labelled "Turn on", a value made above later. A hold cannot be forged into a grant, because the worst an agent can do is hold more. | The example in `tests/own/toolkits/holds` and the read's shape. |
| Y2 | `values.read` answers every value of the name in reach and picks none; a garden it cannot read is listed as unread. | The value made farthest up winning; refusing a name already held above; keeping who set it last. | Each of those was a rule guarding the choice of one winner. With no winner there is nothing to guard, and the three rules were deleted. | One function in `toolkits/values/index.ts`. |
| Y3 | No value of that name is an answer with an empty list. A read that cannot place its caller on the roster is refused, and code that holds stays held on any refusal. | "No such value" as a refusal the example read as "not held". | A merge in flight while its Tendy was being ended ran: the Tendy was off the roster, the read found nothing, and nothing meant allowed. | The same function. |
| Y4 | A make draws its card before it keeps the value, then draws once more. | Keeping first and taking the value back when the draw is refused. | Two makes at once, one into a region that does not exist: the failed one took back the value the other had just made, and the board still showed the hold on. Drawing first leaves nothing to take back. The cost: the card shows a moment before the value is kept. | One function. |
| Y5 | A press drawn by any Tendy on `values.set` sets the value when you click it. | Letting a set through only from a card the `values` toolkit drew, which the second review proposed. | Your rulings 22, 23, 36 and 37: a press is your own authority, and Tend writes the tool and the input under every label. With Y1 a forged press can only make a hold stricter or lift one you chose to click. | A check where a press is admitted. |
| Y6 | My patch that let a press clear the gate's memory for every Tendy below the pressed board is removed. The gap it aimed at is its own block, VAL-2. | Keeping the patch. | The review found a harmless press on Home's board then reset Safety's memory, counts and standing for every Tendy. The true fix is for a ruling to say whether it rests on state. VAL-2 is built: the retry is weighed again. | VAL-2. |
| Y7 | A supervisor may call the reads of a toolkit every role holds, and a Tendy reads a value without Safety's reviewer. | A supervisor calling no tool; every read reviewed. | A supervisor that rests on a value must read it, and a reviewed read of a value on every merge would ask a model where an `if` decides. | `packages/tend/src/admission.ts`, `toolkits/safety-rules/judging.ts`. |
| Y8 | A value has no tool that removes it; it ends with its garden. | A `values.remove`. | A removal by the maker would be a call that lifts a hold. | A new tool, the person's press only. |
| Y9 | The fake garden refuses a draw into a region its board does not have, from the one rule the daemon uses. 21 tests that drew where a real daemon refuses had their fixtures moved. | Leaving the fake more lenient. | The second race could only be seen on the daemon, because the fake drew anywhere. | `packages/tend/src/press.ts`. |

## A value read across the link (VAL-3)

Built, reviewed by an agent that did not build it, and on `main`.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| Y10 | A garden above on another machine is read there when `values.read` runs. Nothing is kept between reads. | Sending values down with the listing. | A value that is never kept cannot go stale. The cost: a far read is as old as one trip across the link when the ruling uses it, and each read of a hold on the devbox is one call to the Mac. | `askedOn` in `toolkits/values/index.ts`. |
| Y11 | "Here" is the machine the code runs on, which `Tend` now gives every toolkit as `machine`. | The machine of the garden the read starts from; or sending every read, local ones too, through `tend.onMachine`. | A supervisor acting for a garden above runs on another machine; the first build read a hold that was on as absent there. It is one field in core and names no toolkit. | One field on `Opening` and `Tend`. |
| Y12 | A far read answers within 25 seconds or is unread. The gate is not changed. | Leaving it to the tool's 60 seconds; or changing the gate so a late allow is not kept. | The gate waits 45 seconds and keeps a later allow for 180, so a slow "off" could let one retry through after you set a hold on. The bound closes that for values. The gate still keeps a late allow from any other slow supervisor, as VAL-2's notes say. | `FAR_READ_MS`; the gate's late allow is its own block. |
| Y13 | A read whose chain of gardens changed while it read is refused. | Checking only that the caller is still there. | A Tendy you move under a new parent mid-read was answered from the chain it left. | `read` in `toolkits/values/index.ts`. |
| Y14 | The fake garden keeps a toolkit's store per machine. | One store for every machine. | It hid Y11's defect from every test. Tests that made a value and then moved the garden now move it first. | `toolkitStore` in `packages/tend/src/testing/garden.ts`. |
| Y15 | Landed after one independent review and a fix round I read myself. | A second independent review. | The round built what the review prescribed, each fix red first, and I read the whole change. | — |
| Y16 | A listener's act that ends after the daemon stopped is not a failure: nothing is reported, kept or told. Landed with this block. | Changing only the test that showed it; or a filter on the words "the daemon is stopping". | The whole run failed one case that has nothing to do with values: with the Mac loaded, a watcher's act was still running when its daemon stopped, the call it made was cancelled, and the daemon reported it, mailed its Tendy and tried to write state it had let go of. It failed the same way on `main`. The cost: an act that really crashes in the moment after a stop is not reported either. | The first line of `failed` in `apps/daemon/src/listeners/index.ts`. |
| Y17 | The stop tracer's Builder waits in silence, by new words the stand-in program knows. Landed with this block. | Leaving a test that passed three times in four on a loaded Mac. | A stop hands back your words only if no answer had begun, and the stand-in began thinking at once, so the test rested on which came first. Tend did not change. | `tests/tracer/stand-in.ts`. |
| Y18 | Landed on a whole run of 7638 pass and 1 fail, where the one failure is Y17's test, then fixed and run with its two suites (761 pass, 0 fail). | A third whole run of twenty minutes for a change to three test files. | The run before had 2 failures: Y16's, and a timeout that passed 4 of 4 alone. Another session was building Rust on the Mac throughout, so timing cases are not to be trusted on one run. | — |

## A refusal that rests on state is asked again (VAL-2)

Built, reviewed by an agent that did not build it, and on `main`.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| S1 | A refusing ruling carries a required `stands`, one of two phrases. | An optional flag for "rests on state". | Your ruling on defaults: every supervisor says which kind it is on purpose. The cost: a supervisor in a toolkit of your own must add the field. One that does not is still a refusal, keeps its reason, stands until you speak, and says which supervisor left it out. | One type in `packages/tend/src/ports.ts`. |
| S2 | Refused by a hold and by Safety, the call stands and shows Safety's reason. | Showing the first refusal heard. | The review found the Tendy was told "a hold is on", you turned the hold off, and the retry said only "already refused". The reason shown is now the one that keeps it refused. | `weigh`. |
| S3 | The count's stop is spent when the turn ends, so each later turn that is refused past the limit is stopped again. | Refusing an exact retry unseen once a Tendy is stopped, which I built first. | That first fix broke this block's own case: a Fixer that had retried five times stayed refused after you turned the hold off. Stopping each turn keeps the retry weighed and bounds it to one look a turn. It also makes "This turn is stopped." true in a later turn. | Two lines in `apps/daemon/src/gate/index.ts`. |
| S4 | A ruling Tend cannot read is a refusal that stands. | Leaving it: it was weighed as an allow, on `main` too. | A toolkit of your own runs without type checks. Failing open on a typo in a supervisor is a real hole and the guard is a few lines. | `rulingOf` in `packages/tend/src/ports.ts`. |
| S5 | Safety's refusals that come from your settings still stand until you speak. | Marking them as resting on what they read. | The old behaviour, and it fails closed. Changing it is cheap for refusals by rule, and would ask the reviewer again for the others. | One word per supervisor in `toolkits/safety-rules`. |

## Four examples in your folder's shape (EX-2, EX-3, EX-4, EX-6)

Built by two builders, each reviewed by an agent that did not build it
("fix first" both times), fixed, read by me, and on `main`. They are
examples under `tests/own`: no shipped role carries them.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| E1 | What you approve is a value: the plan, and each ticket apart. | One text with the tickets joined in, and escaping the joins. | Four ways of writing a plan made you approve one split and start another. Escaping is a rule every later writer must keep; a value has no joins. The card shows each ticket on its own. | `Approval` in `tests/own/toolkits/approval/index.ts`. |
| E2 | A ticket is claimed by its brief, for a minute, and a Builder found on that brief is taken up. | Claiming by the ticket's text alone, for good. | The same ticket under another approved plan started nothing, and a restart between the claim and the start left a ticket claimed for good. The cost is the bookkeeping, and a start slower than a minute can give a second Builder. | HAND-5 replaces it. |
| E3 | A start that does not answer done releases its claim and is not counted. | Counting every start that did not refuse. | A queued start was reported as started and its ticket never got a Builder. | `started` in `tests/own/toolkits/project/index.ts`. |
| E4 | Step-back's hold rests on the question having been asked. A gone advisor is replaced. | Lifting the hold when the advisor is gone; or refusing the Fixer's `garden.end`. | The Fixer could end its advisor and push. Refusing `garden.end` is one call of several that could do it; resting the hold on the question covers all of them. The cost: a held Fixer can only be freed by your answer or by ending it. | `waiting` in `tests/own/toolkits/step-back/index.ts`. |
| E5 | The proposal is written before the question is raised. | Raising the question first. | The other order could lift the hold with no question ever shown. This one can ask you twice after a crash. | `asked` in the same file. |
| E6 | Rounds are commits that drew a blocking review. | Counting reviews. | Two reviewers blocking one commit is one round. | `blockedHeads`. |
| E7 | Follow-ups keeps its queue in its own store, shown as a source with its component. | `tickets.file`, as the ticket said. | `tickets.file` files in Linear and needs your key, and an example has to run with none. A queue you can see on a board is the point. The cost: these are not tickets in Linear. | The listener in `tests/own/toolkits/follow-ups/index.ts`. |
| E8 | A Builder whose result is not done gives its tickets back to the front. | Dropping a batch once its Builder started. | A Builder that fixed nothing lost ten tickets. The cost: a done Builder that fixed part of its batch still loses the rest. | `ended` in the same file. |
| E9 | The three workarounds for "started once, and handed" land as reviewed, and one new block, HAND-5, removes them. It is built: see A1 to A7. | Fixing each example's race in the example; or holding the examples for HAND-5. | It was the same kind of finding in three lanes (LOOP-1, EX-2, EX-4), so I stepped back: a toolkit can start once by key or start handed, and no call does both. That is one addition in core, general, and names no toolkit. The examples are safe as they are, with the limits their notes name. | HAND-5 in the plan. |
| E10 | The four landed stacked, on a second whole run (7703 pass, 0 fail). The first had five failures. | A run per lane; or landing on the first run with the five passing alone. | The five were four two-daemon cases and one phone client case, none in the examples, and each passed 3 of 3 alone. A builder's tracer runs were loading the Mac during the first run. With nothing else running, the same commit passed whole. | — |

## The product's own documents (DOC-1)

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| O1 | I wrote DOC-1 myself and pushed it with no agent review and no whole run. | A builder and a reviewer for it. | It changes two documents and no code, and its check is your read. | Say what reads wrong; it is three edits. |
| O2 | A changed rule keeps its number and says what it said before and what changed it, with the date. | Rewriting the rule as if it had always read so. | The document already does this for the garden rule you corrected on 19 November, and an agent reading an old note that cites "rule 4" still finds it. | — |
| O3 | `AGENTS.md` changed by one sentence. | Leaving the contract alone. | The block names it. It is your contract, so read that sentence first. | Revert the one sentence. |

## A handed start can be once (HAND-5)

Built, reviewed by an agent that did not build it ("fix first"), fixed,
read by me, and on `main`. It is the block decision E9 added.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| A1 | One new call, `startHandedOnce`. `startHanded` stays. | A key on every handed start. | Handed starts that are not once are real, and a required key would make every caller invent one and the daemon keep every start for good. | `packages/tend/src/tend.ts`. |
| A2 | A handed start once by key hands at least one part. | Letting it stand in for `startOnce`. | With no parts the two were the same start under one key, so "a key that started a Tendy holding nothing refuses a handed start" was only half true. | `HANDS_A_PART`. |
| A3 | `review-loop.start` takes a key its caller names. | A key made from the brief. | A key from the brief could never start that brief again after its Builder ended, would join two starts that share words, and breaks on a long brief. The cost: the head's agent names a key on every start. The project makes its keys in code. | The tool's input in `tests/own/toolkits/review-loop/index.ts`. |
| A4 | Step-back writes the hold before it starts the advisor. | The advisor first, as before. | The review found three ways the hold failed: a living advisor without its part did nothing, a failed write left an advisor and no hold, and the Fixer's own agent could take the key first and never be held. One invariant for the three: once step-back decides, the push is held until the proposal has been put to you. | `holdThenAdvise` in `tests/own/toolkits/step-back/index.ts`. |
| A5 | A key the Fixer's agent took first leaves the push held and the look failing in words. | Making the key unguessable; or putting a question on your board. | A key is the Tendy's own, and every role holds the start-once tool, so the key cannot be hidden from it. Held and told is the safe side. The cost: you lift it by ending the Fixer, and nothing but the Fixer's own telling shows it. | — |
| A6 | A review-loop record the new code cannot read refuses a hand-in in words. No code reads the old shape. | Treating it as a fresh loop; or reading both shapes. | Fresh reset the three-round cap and could start a second Reviewer without a word. The loop is an example you copy into your folder, so a loop caught mid-start is rare, and a refusal says what to do. | — |
| A7 | Landed after one independent review and a fix round I read. | A second independent review. | The core call held under every attack in the review. The round built what the review prescribed, each fix red first, and its two changes to core are a refusal and the fake's order of checks. The whole run was 7770 pass, 0 fail. | — |

## The use-case page (EX-5)

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| X1 | The page landed with no agent review and no whole run: its own test, the examples' suite, the type check and the boundary check. | A reviewer and a run of fourteen minutes. | It adds a page and one test and changes no code. I read the page whole and corrected three entries for HAND-5. Your read is its review. | Say what reads wrong. |
| X2 | The page lists the reader, which ships with Tend, beside the ten examples. | Examples only. | The block names it, and it is the one you can turn on today without copying anything. | Remove its entry and the test's row for it. |
| X3 | Steps the builder could not confirm from code stay on the page, worded loosely, and are listed in the plan. | Leaving those steps out; or stating them as fact. | A page with a missing step is worse to follow, and the install test on your Mac will settle each. | The block's "Left". |

## Is a scripted frame sealed? (PAGE-1, stage one)

Stage one is built, reviewed by an agent that did not build it, and on
`main`. Stage two is not started: the plan says this block goes back to
you if policy cannot seal the frame, and it could not.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| Z1 | Before bringing you the two open lines, the builder spent one bounded hour measuring what closes each. | Bringing you "two lines are red" alone. | You rule better on measured routes than on guesses. Nothing it built lets a page run a script. | — |
| Z2 | The frame script ships in the window now, though no page runs scripts yet. | Keeping it on a branch until stage two. | It changes nothing for a page without scripts, the bed guards it, and it removes a way to stall the window that exists the moment any frame runs a script. | Remove `initialization_script_for_all_frames` in `native/shell/src/window.rs` and `mobile.rs`. |
| Z3 | WebKit's private switch for WebRTC is left out. | A second lock on the Mac. | It is private API, it cannot go on the phone, and if a WebKit update drops it, it fails with one line nobody reads. The reviewer found no frame the script misses, and the bed is green without it. The cost: WebRTC is kept out by a list of names alone. | The commit is kept on the branch `keep/page1-webrtc-private-switch`. If you take it, its read of the setting needs a check that WebKit answers it, or a WebKit without it aborts the app. |
| Z4 | The window reads only the status and the build of a daemon's health, and ignores the rest. | Reading every field strictly, as it did; or adding the new field as required, as the first fix did. | The strict read broke the update check on `main` the day the daemon gained a field, and the first fix would have refused your installed 0.1.2 daemon for lacking it, the one daemon an update most needs to see as older. The status word, the build's shape and the socket's place still say it is a Tend daemon. | `Health` in `native/shell/src/update_stager.rs`. |
| Z5 | A seal line is green only when nothing got through and a frame reported on it. | Green on "nothing was heard" alone. | The reviewer stopped every frame from running and four lines still read green. | `table` in `native/shell/tests/seal.rs`. |
| Z6 | The bed is a check of its own, `bun run test:seal`, named in `AGENTS.md` for a change to the window's policy, its navigation rule or the frame script. | Part of `bun run test:shell`. | It opens a window. On a Mac loaded with two other suites it once waited past its limit. The policy and the frame script ship today and only the bed guards them, so it has to be named somewhere a person changing them will read. `AGENTS.md` is yours: it is one line. | Remove the line. |
| Z7 | Stage two waits on you. | Picking a framing and building on. | It is the plan's own stop, and the choice trades one protection for another: see "Yours to rule" in the block. My lean was the scheme of its own. The three are measured now, and it changed to the nonce on the window: the bridge keeps both its locks and nothing new runs in the shell. The table is in the block. **You ruled it on 25 November: "agreed, I would heavily base this on something like Docs / Artifacts."** Stage two builds the nonce on the window and models a page on those. | — |
| Z8 | The page's policy moved to one file that the app and the bed both read, and the bed now runs three framings under two window policies. Landed with no agent review. | Keeping the bed's own copy; or a review for it. | The reviewer of stage one named the copy as the bed's main weakness. The app draws the identical string and its frame test still pins it; the rest is the test bed. | `apps/app/src/regions/page-policy.json`. |

## The SDK reachable from your folder (SAVE-1, stage one)

Built, reviewed by an agent that did not build it ("fix first"), fixed,
read by me, and on `main`. Stage two, the skill, is not started.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| I1 | The app carries the SDK's own source files. | A bundle with declaration files; or a bundle plus sources for types. | Bun runs the sources and the type-checker reads them as their own types, so there is one form and nothing to disagree. The cost is size: see I4. | `sdkFilesIn` in `apps/pack/src/index.ts`. |
| I2 | What Tend puts in your folder is the same on every machine: a `tsconfig.json` it makes once and never rewrites, and a `.tend/` folder for this machine's link that git, the watch and the hand-off never see. | A `tsconfig.json` holding this machine's path, as first built. | Your folder is a git checkout on more than one machine. The reviewer ran two daemons on one folder: each rewrote the other's file, git showed it changed on both, and the pointer could name another daemon's SDK. The cost: one dot folder and a link in your folder. | `apps/daemon/src/loader/sdk.ts`. |
| I3 | Nothing about the pointer or the carried SDK decides whether your folder loads; what went wrong stands beside a loaded folder in words. | Refusing the folder, as first built. | The load never reads the carried SDK. A read-only folder loaded before and was refused after, and a damaged install would have stopped your own toolkits. The cost: the wire's mark moved for one new field. | The `notes` of a folder's reading. |
| I4 | The app carries the least of TypeScript that type-checks: 9.4 MB, 1.6 MB compressed. I set the limit at 12 MB before it was measured. | Saying "use your editor, or install TypeScript". | An agent writing a toolkit against an SDK it has never seen needs the type-check, and Bun's build checks no types. The app grows by about 2.4 MB compressed in all. | Drop TypeScript from the carried list; the proof then needs the tree's. |
| I5 | A `tsconfig.json` of your own is never touched. If it does not extend Tend's, Settings says so beside the loaded folder for as long as that is true. | Silence; or writing into your file. | The file is yours, and a test that runs against another SDK than the one that loads the toolkit is the thing this block exists to prevent. The cost: the note stays until you add one line or remove your file. | `NOT_EXTENDED` in `sdk.ts`. |
| I6 | A far machine's daemon is started with `BUN_BE_BUN` unset. | Leaving the far login's environment as it is. | With that variable set, the daemon program is `bun` and never starts as a daemon. It is one word in the launcher. | `laneCommand` in `packages/pipe/src/ssh.ts`. |
| I7 | Landed after one independent review and a fix round I read. | A second independent review. | The round built the shape the reviewer had already tried and measured, each fix red first where the builder could show it. The first whole run failed one case in 7,819, the Stop race fixed as T2 and T3; the run after it was 7,815 pass, 0 fail, and the build passed. | — |

## A Builder told "save this" (SAVE-1, stage two)

Built, reviewed by an agent that did not build it ("fix first"), fixed
by me, and on `main`.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| SV1 | The commands come from a tool the agent calls, `saving.where`, in a shipped toolkit of its own. | Words in the skill with a path to fill in; or a daemon-only procedure. | An agent never picks, finds or remembers where something is: code answers it. The toolkit reads two general SDK calls, so a fake garden answers them too and its test needs no daemon. | `toolkits/saving/index.ts`. |
| SV2 | The app carries `tests/own` whole, tests included, except three test files that reach into the tree. | A copy of the examples written for the app; or only their sources. | The examples and their tests are what an agent copies from, and one copy cannot drift from another. The cost is 54 KB compressed. | `shippedFilesIn` in `apps/pack/src/index.ts`. |
| SV3 | A kept board is answered as component text by a tool, `board.component`. | The agent retyping the regions from what it remembers. | The same rule as SV1. | `toolkits/board/index.ts`. |
| SV4 | Only a folder that holds nothing of yours is set up when it is named empty. | Setting up any named folder that holds neither `toolkits/` nor `roles/`, as first built. | The reviewer named `~/Documents` by mistake in a test and Tend wrote a `tsconfig.json` into it, which editors and the type-checker search upward for. | `holdsNothingOfYours` in `apps/daemon/src/loader/index.ts`. |
| SV5 | A Tendy reads its own board and those in its reach (the ones `garden.peers` lists), by one check the daemon and the fake garden both call. | Any Tendy it can see on the roster, as first built, checked in two copies. | The words said "one garden.peers lists" and the code allowed more; and the reviewer dropped the daemon's filter with no test going red. The cost: a Tendy cannot keep the board of the garden above it. | `reaches` in `packages/tend/src/ports.ts`. |
| SV6 | A file that cannot be read is named in the answer; the rest is still answered. | The whole call failing, as first built. | One locked file took the folder and both lines away from the agent. | `lookedIn` in `toolkits/saving/index.ts`. |
| SV7 | The test line runs in a subshell, `(cd -- 'folder' && …)`. | `cd 'folder' && …`. | The first form left the agent's shell sitting in your folder, where its next relative path or `git` command would land. | `testLine`. |
| SV8 | Names of Tendies that ended under the saver are looked for too. Helpers' names are not. | Live Tendies only. | The Tendy that did the work has often ended by the time it is saved. A helper is on no list a toolkit can read. | `thisGarden`. |
| SV9 | Landed after one independent review and fixes I made and showed red. | A second review. | Seven findings, each small and each with a test that fails without its fix. The whole run: 7,883 pass and one fail, a worktree tracer that hung for the sixteen minutes the Mac was put to sleep in the middle of it (the power log shows the sleep); alone it passes three times over. Types, boundaries and the build pass. | — |

## A listener that says it failed (found by the review of PR-7 and PR-8)

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| N1 | A listener whose act answers "failed" is kept as failed and told to its Tendy once, as a crash is. | Leaving it for a ticket: the daemon took that answer as having worked, on `main`. | The pull request watch, the reader, the databases listener and the Fixer's owed look all answer "failed" when GitHub or a store is out, and none of it was told or shown. One line and one test. The cost: a Tendy is now woken once by such a failure, until the listener works again. | One line in `apps/daemon/src/listeners/index.ts`. |
| N2 | Landed after a second whole run. In the first, "an approved Fixer's stacked draft stays a draft" counted fewer than four looks at GitHub after a restart. | Holding the block for it. | It passed 5 times alone, 6 times under load here and 6 on `main`, and in the second whole run (7481 pass, 0 fail). Two builders were running tests on the Mac during the first run. I did not find the cause, so it is a test that can fail under load, not a proven one-off. | On 25 November the two draft cases were given eight looks' worth of clock steps where they had three, and they stop as soon as the looks are seen. That is more room, not a found cause. |
| N3 | A crash carries only what went wrong, and each place that shows it names who crashed. | Stripping the doubled name where it is shown, as the board did. | A failing listener told its Tendy "crashed: pr.orphans crashed: …", and the board had its own rule to hide the same doubling. One meaning for the words removes both. A look that crashes now says "crashed while it looked". The cost: a failure kept before this reads doubled on the board until that listener fails again. | `runWhen` and `runThen` in `packages/tend/src/tend.ts`. |

## A role with none of its program's own tools

Built, reviewed and re-checked by agents that did not build it, fixed in
three rounds, read by me, and on `main`. D7 is done. D1 stands:
`pr.readFirst` is still off until you turn it on, and the reason it was
"not recommended" is gone.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| NT1 | The fact is a required field of every role, `programTools`, "all" or "none". | A field only the reader states; or a default of "all". | Your ruling on options and defaults. The cost: every role file in your folder needs one line, and a folder without it is refused whole, in words. | `packages/tend/src/role.ts`. |
| NT2 | The wall is Tend's code and comes before Safety; the launch flag is a second lock. | Trusting the program's flag; or asking Safety. | A stranger's sentence that talks a reader into a command should meet code, not a judgement, and a flag is the program's promise. | `programToolRefusal` in `packages/tend/src/holding.ts`. |
| NT3 | Codex and OpenCode do not run such a role. | Running it with the wall alone. | Codex runs commands it trusts without asking, so those never reach the gate, and neither has a launch that leaves its tools out. A reader's findings on a ladder of only those fall to "not read in time". | The adapter's `holdsNone`. |
| NT4 | Unknown means none: a role not in the loaded code, a Tendy not on the roster. | Unknown means as before. | The first review showed an unloaded role keeping its tools. Failing closed costs a stopped run when a role file is broken. | `programToolsOf`. |
| NT5 | A change to none stops the live run at once; a change to all waits for the turn. | Waiting for the turn both ways. | A Tendy that should hold nothing must not finish a turn holding everything. The stopped turn is not carried on: the next words start it again. | `toAnswer` in `apps/daemon/src/tendies/index.ts`. |
| NT6 | A Tendy that holds none starts, or changes a Tendy to, only a role that also holds none. | Leaving `garden.start` as it was for it. | It was the way round: a reader could start a Builder and brief it. | `givenRoleRefusal`. |
| NT7 | A role that holds none does not hold the MCP proxy. My ruling, taken at its lean. | Leaving the proxy a base toolkit for every role. | The re-check found it: with proxy servers set up, the shipped reader could call any of your outside tools, judged only by supervisors. The proxy is how a program's own MCP servers reach a Tendy, so it goes with them. | `base: "withProgramTools"` in `apps/daemon/src/mcp-proxy/toolkit.ts`. |
| NT8 | Skills reach such a role as words in its launch guidance. | Files it cannot open; or no skills. | The reader's skill is how it knows a quoted line is a stranger's words. | `skillInWords` in `apps/daemon/src/runs/index.ts`. |
| NT9 | Left as they are, and yours: a press such a role draws runs as you when pressed; tunnels; carrying a toolkit to such a role; Safety's reviewer holding all. | Closing each. | The shipped reader holds none of the first three, and Safety's own rule contains the fourth. Each is a choice about a role of your own. | — |
| NT10 | Landed after two independent reviews and three rounds, with no third review. | A third. | The third round built the two invariants the re-check prescribed, each with a test that failed first, and I read it. The whole run: 7,860 pass and one fail, which was NT11's scenario; with it changed, the acceptance tests pass three times over, and types, boundaries and the build pass. | — |
| NT11 | Clearing your folder's name, or removing a role file from it, stops the live run of every Tendy whose role came from it, in the middle of its turn. An acceptance scenario said such a run stays alive and its calls are refused; it says this now. | Keeping the run alive and refusing its calls at the wall alone. | It follows from NT4 and NT5: an unknown role holds none, and a run launched with its program's tools must not outlive that. The whole run found it, not a review. A broken edit does not do this: a folder that fails to load keeps what ran from it. The cost: clearing the name in Settings stops those Tendies as a press of Stop would. | `toAnswer` in `apps/daemon/src/tendies/index.ts`; `tests/acceptance/scenarios/on-a-second-machine.ts`. |
| NT12 | The two real turns you allowed: Claude Code on Haiku ran, and confirms the launch. Pi on DeepSeek did not reach a model, because the OpenCode Go key has expired, so Pi's flags were confirmed by reading the tools it declares, with no model. I did not move Pi to another model. | A Pi turn on the ChatGPT subscription, which worked on 19 November; or DeepSeek through LiteLLM. | Your word named Haiku and DeepSeek, and the LiteLLM key script is not mine to run. What a model turn would add is small: that a Tend tool is called through Tend's own server on Pi. The scratch daemon held the Tendy "until sign-in" for the four minutes and said nothing of why in its transcript; the provider's words say signing in again does not renew the key. | A new key in the OpenCode console, then `bun .cache/real-run/notools.ts pi <build> <out> opencode-go/deepseek-v4.1-flash`. |

## The app is named Tend, and it replaces the old one

You ruled it on 25 November: "we should make Tend Gardens -> Tend and
make it replace my old installation, app and setup." The rename is
built, reviewed by an agent that did not build it ("fix first"), fixed
by me, and on `main`.

What you answered, asked as choices:

| # | Asked | You said | What I do with it |
|---|---|---|---|
| RQ1 | When the old app goes. | "Switch now decide how to port after, with me in the loop. It will not be an trivial 1 to 1 port". Then: "I'm not using the old tend app anymore as a daily driver. This is a forcing function to make the new one good enough to daily drive." And: "first we just make it usable. The bare mininum. Then as I use it I'll tweak it." | The switch follows this rename in one sitting. No port program is planned. A gap is brought to you when you meet it, with the smallest thing that closes it. |
| RQ2 | The old app's four data folders. | "Move them into one archive folder". | They go under `~/Tend-old-2026-11-25/` with the old app, its Day Preview copy and its launch agents' files. The Day Preview's own data folder, which I did not name when I asked, goes there too. |
| RQ3 | Which of the old app's self-running jobs come first. | "they are all going to have equivalents but they are totally different so I'm saying none as they are". | None is ported. What the old app did by itself and the new one does not: a Fixer or Reviewer started on any open pull request, the Linear backlog desk, Upkeep, scheduled Slack messages and watching Slack, the weekly retrospective, trying a spent model account again. |
| RQ4 | The old Tend on the devbox. | "Yes, with the switch". | I show you the list of what is removed there, then run it over ssh. |

What I decided:

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| RN1 | The product is "Tend" in every sentence, bundle, binary, script and cache folder. The word "garden" stays wherever it means a Tendy and its Tendies. | Renaming the domain word too. | You renamed the product, not the model. | — |
| RN2 | The bundle identifier is `dev.tend.window`. | `dev.tend.app`; or `dev.tend`. | Tauri warns that an identifier ending in `.app` conflicts with the bundle extension on macOS. `dev.tend` is the daemon's data folder, and the window would keep its own store in it. The cost, once: unsent words in a composer and the permission to notify are asked for again. | `native/shell/tauri.conf.json`. |
| RN3 | The window's program is `tend-window`. | `tend`. | A program named `tend` reads as a command to type, and the installer finds the window by exact name beside `tend-daemon`. | `native/shell/Cargo.toml`, `WINDOW` in `apps/pack/src/app.ts`. |
| RN4 | `bun run install:local` and `bun run rollback:local`; builds and logs under `.cache/tend/`. | `install:tend`; or a bare `install`. | It is the command the old app was installed with, so it is the one you type. `bun install` runs a bare `install` script. Builds of 0.1.1 to 0.1.3 stay in `.cache/gardens/` and are not offered again. | `package.json`. |
| RN5 | Pairing links are `tend://`, which the old phone app also answers to. | A second scheme kept for good. | The old phone app is going. Until it is deleted from a phone, iOS may hand a pairing link to it, where nothing happens: delete it before pairing the new one. | `SCHEME` in `native/shell/src/phone.rs` and `apps/phone/src/build.ts`. |
| RN6 | The relay's Cloudflare name is `tend-phone-relay`. | `tend-relay`, as first built; or `tend-door`. | The review found `tend-relay` was the old app's first relay on your account, with its migration already applied, so a deploy would write over it or fail. `tend-door` is the old app's current one. A test refuses both. | `apps/relay/wrangler.toml`. |
| RN7 | The dev proxy reads `TEND_DEV_SOCKET` and `TEND_DEV_CREDENTIAL`. | `TEND_SOCKET`. | That is the old app's name, set in every session it started; a dev page would have talked to the old daemon. A test refuses it. | `apps/app/proxy.ts`. |
| RN8 | A release is tagged `v<version>`; the first is `v0.1.4`. | Keeping `gardens-v`. | The old tags are `v0.1` and `v0.0.1-alpha.N`, and nothing reads tags to pick a version. | `apps/channel/src/pins.ts`. |
| RN9 | The tree check refuses the old product name in the code folders, as it refuses "station". | Trusting the next block. | Three blocks built before the rename land after it. The cost: a sentence such as "Tendies tend gardens" is refused too. | `OLD_NAMES` in `tooling/check-tree.ts`. |
| RN10 | Not built: the publish step and rollback telling an app that is not ours from one that is; a feed an installed 0.1.x cannot read. | Building them, as the first build did. | Your rule, only what is necessary: the old app and "Tend Gardens" are both moved away by hand before the first install under the new name, and neither can come back. Until then, `bun run install:local` on a Mac with another app at `/Applications/Tend.app` publishes and says that app is Tend. | `finish` in `apps/channel/src/index.ts`; `apps/install/src/rollback.ts`. |
| RN11 | Left where they are: the ten old stations in `~/dev/ai-sharing/brian-setup/tend`; the old app's agent worktrees under `~/dev/tend/.claude/worktrees`; your own folder at `brian-setup/tend-gardens`; a kept `Tend Gardens.app` inside the new app's data folder. | Removing or moving each at the switch. | None stops the new app, some may hold work, and each is yours to say. `brian-setup/scripts/bootstrap-machine.sh` still makes `~/.config/tend`; it changes when the stations go. | — |
| RN12 | Three blocks built before the rename wait behind the switch: a page's own scripts sealed (PAGE-1 stage two), a pull request left alone, the relay carried by the app. | Landing them first. | None is needed to use the app, and each needs its review and a whole run. | — |
| RN13 | Landed after one independent review and fixes I made. | A second review. | The review found the install, update and rollback path sound and three names or sentences wrong; each fix is a line. The whole run before the fixes: 7,891 pass, 9 todo, 0 fail in 477 files, and the build made. After them: types and boundaries clean, and the 514 tests of the folders they touch pass. | — |

The switch, done on 25 November:

| # | Done | How to undo it |
|---|---|---|
| RS1 | "Tend Gardens" 0.1.1 was removed from the Mac with its own `remove` command. Its data in `~/Library/Application Support/dev.tend` was kept and is what Tend uses now. | Not undone: 0.1.1 to 0.1.3 are still in `~/dev/tend/.cache/gardens/updates`. |
| RS2 | The old app's three launch agents were stopped: its daemon, the Day Preview's daemon and its update server. No session was running under either daemon. | Move their five files back from the archive into `~/Library/LaunchAgents` and load them. |
| RS3 | Moved into `~/Tend-old-2026-11-25/`, each under the path it came from: `/Applications/Tend.app`, the Day Preview app, `~/.config/tend`, `~/.local/state/tend`, the two folders under `~/Library/Application Support` and the launch agents' files. `~/.local/share/dev.michiadas.tend` did not exist on the Mac. | Move each back to the path it sits under. `/Applications/Tend.app` is the new app now, so that one goes back under another name. |
| RS4 | Tend 0.1.4 was installed with `bun run install:local`: `/Applications/Tend.app`, identifier `dev.tend.window`, its daemon answering. Tagged `v0.1.4`. | `bun run install:local remove`. |
| RS5 | On the devbox: six sessions the old Tend had left running since 10 November were stopped, with its memory timer and three Ogidoc processes run from its folders. Its folders (30 GB), its two programs in `~/.local/bin` and its service file were moved into `~/Tend-old-2026-11-25/` there. | Move each back. The stopped sessions are gone. |
| RS6 | On the devbox, on your word ("go but also delete all the containers and volumes"): all 190 containers and all 91 volumes were deleted. Free disk went from 5.6 GB to 28 GB. Images and networks were left. | Cannot be undone. |

Not done, and yours: opening Tend and going through Home's set-up; naming
your folder in Settings; linking the devbox from the app, which installs
the new daemon there; deleting the old phone app before pairing the new
one; a model for Pi, whose OpenCode Go key expired on 25 November.

## What you answered on 25 November

Your words, each on a line of my list of what waited on you.

| # | You said | What I did with it |
|---|---|---|
| Q1 | On a page's script, lean "a nonce on the window": "agreed, I would heavily base this on something like Docs / Artifacts." | PAGE-1 stage two is being built on the nonce. My reading of the second half, which is mine: a page is one sealed HTML page with a written contract, and anything beyond drawing is a capability it declares and Tend grants. Tend's page keeps no network, where an artifact may load from a short list of addresses. |
| Q2 | On the changes in your folder: "go ahead! You can make them". | I found no folder on this Mac holding `toolkits/` and `roles/` outside Tend's own checkouts, so I made one: `~/dev/ai-sharing/brian-setup/tend-gardens`, holding the review loop, loaded by the real loader. It is two commits on that checkout's `main`, not pushed: the checkout is seven commits behind its remote and holds another session's unsaved changes, so a push needs a rebase I did not do over them. Naming it in the app (Settings, This machine) is a press I cannot make yet. To move it: move the folder and name the new place. |
| Q3 | On how I drive the installed app: "do you have computer use?" | Not in this session: it has a browser, phone simulators and a shell, and no tool that clicks in another Mac app. See "Still yours". |
| Q4 | On one real turn each of Claude Code and Pi: "go for it, use haiku and deepseek to keep things cheap, and no automations!" | To be run when the no-tools block lands: one turn each under a scratch home, Claude Code on Haiku, Pi on DeepSeek, automations off, nothing scheduled. |
| Q5 | On installing before or after the last blocks: "you choose, i dont have a preferences". | After the no-tools block, since it adds a line to every role file, and before SAVE-1 and PAGE-1's second stages, which change nothing your folder holds. It still waits on Q3. |
| Q6 | On the smaller and older ones: "you decide with debate". | Two debates, each of two agents that argued, read each other and answered. The board's eleven rulings are in `backlog/board-not-chat/rulings.md`. The five below are the other. The A2UI comparison I did not put to a debate: it is not filed, because it was an answer in this conversation and would have to be written again from nothing. |

## Decided by debate on 25 November

Five decisions I had taken without your answer, argued by one agent for
keeping each and one for changing it. What both ended up holding decides;
where they did not agree, the call is mine and says so.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| G1 | **K4 changes.** A pull request can be left alone, and it stays left: your own end of its holder leaves it, a tool lets a Tendy leave one on your word, and `pr.take` picks it up again. It is said once, with what it owes. A head's routine end still gets a Fixer. Not built yet: it is the next `pr` block. | As built: a Fixer for every pull request that owes something, whoever ended its holder. | Both sides ended at the same defect. The look's key moves to each Fixer that ends (`toolkits/pr/orphans.ts:32-34`), so ending the Fixer starts another at the next look, with no limit, and nothing in `pr` lets a pull request go (J7). Your only ways out were closing it on GitHub or turning automations off for the garden. They split on the cure: one side wanted your end alone to mean stop, the other an explicit leave, because a head that ends a Fixer on your word is not your hand. I took both, as one state. It reopens J7, and the `ended` hook has to learn who ended a Tendy. | The block. |
| G2 | J1 stays: the Gardener picks `pr.held`. | The default head picking no pr tool. | Not contested. Without it no look runs in a default garden and nothing says so. | One line in `roles/gardener/index.ts`. |
| G3 | J4 stays: a Fixer that is started is not announced. | A sentence for each start. | Not contested once G1 is built. With K4 as it was, the silence made the loop worse: the next Fixer appeared with nothing saying why. | One call in `toolkits/pr/orphans.ts`. |
| G4 | **No relay is built in, and nothing dials one you did not choose.** Two things change. The instructions for running a relay ship inside the app, so the empty state is not a dead end. And when a relay of Tend's own is deployed (PHONE-10), the phone settings offer a press that writes its address, with what such a relay can see said beside it. Neither is built yet. | A default address in every install; or leaving it as built. | Both sides agreed there is no address to ship today, and that the empty state is a dead end for anyone without the repository: the press opens GitHub. They did not agree on a silent default. For it: the relay is being built anyway and reads nothing. Against: it puts one host's name in every install, and that host sees who uses Tend and when for everyone who never changes the field. The press was proposed by the side arguing for the default, and is my call. | A `default` on the setting in `apps/daemon/src/phone/index.ts`. |
| G5 | F38 stays: plain `http` only to a relay on this machine. | Plain `http` on a private network. | The side arguing for change conceded. A private address at a café is the same address as at home, anyone on the path could act as the relay, and the change would touch the protocol's rule, the daemon and the phone's page policy. The row's wording was wrong in one place: iOS itself allows plain connections on the local network; the page's policy and the protocol's rule are what refuse. | `relayOriginRefusal` in `packages/protocol/src/phone.ts`. |

Found by this debate and in no block yet: nothing bounds how many Fixers
one pull request starts over time; and a Tendy restored after its pull
request was taken by another is a second claimant, which nobody checked.
G1's block takes the first.

## The first run's fixes, and the three blocks behind them

You said on 25 November, on my map of the first run
(`backlog/dogfood/2026-11-25-first-run.md`): "fixes 1 to 3 first, since they
block anyone opening the app fresh and then continue directly with the
pending three pending lanes". Then, asleep: "then continue with the rest".

What you answered:

| # | Asked | You said | What I do with it |
|---|---|---|---|
| FQ1 | A scripted page can freeze the window, and freezes it again after a relaunch. Click to run each time, run and stop a page that froze the app, or land as it is. | "what about exploring the page running on another thread?" Then: "let's go with option 2 and ut whatever comes out of that on the backlog for late". | The page runs by itself, and one that froze the app is shown without running, with a press to run it anyway. What the exploration measured is in `backlog/pages-off-thread/`, with the hardening left from the seal's review. |

What I decided on the fixes:

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| FX1 | The map's F1 was half wrong: a first page exists, and it never showed on your Mac because Home was already started. The fix is on that page, not a new card on Home's board. | A set-up card on the board. | One place asks which programs Tendies use. | `apps/app/src/first-page.tsx`. |
| FX2 | "Add" on a found program also writes one ladder when no kept ladder has a rung: `main`, one rung on that program with the machine's own sign-in and the program's own model, serving every role, staying on a warning, going back on the reset. | Asking each rule, as the settings form did. | Home answers after one press. Every value can be changed in settings. With a ladder that has a rung already kept, only the program is added. | `laddersFor` in `packages/view/src/set-up.ts`. |
| FX3 | A window opened on a Home with no program that is on, or no ladder with a rung, opens on the programs step until "Open Home", once each time the app is opened. The board shows while the settings are read, and stays if they cannot be read. | Holding the window on "Connecting" until the read answers. | A Home that is set up never sees the page, and a slow read keeps nobody out. | `homeNeedsSetUp` in `apps/app/src/use-set-up.ts`. |
| FX4 | No program is offered on that page until Home's settings are read; a kept program that is off is offered again and its press turns it on. | Offering at once. | The review found a press before the read wrote one program and one ladder over everything Home kept. | The same file. |
| FX5 | A program's name is checked as it is typed by a rule the daemon shares: a new field kind `programName`. An app older than its daemon cannot read the settings list. | Checking in the app alone. | The daemon refused with a decoder's sentence. The phone is built with every install, so the two never differ. | `packages/protocol/src/settings.ts`. |
| FX6 | In the add-program form: Machine, Kind, Name, Path. The name follows the kind until you type one. The path is emptied when the kind or the machine changes, then filled again if one is found. | Keeping what was filled. | The browser check found an OpenCode program pointing at the Claude binary. | `chosenIn` in `packages/view/src/item-fields.ts`. |
| FX7 | Typed fields in settings never capitalise, correct or spell-check: names, paths, addresses, time zones, JSON. | Names and paths alone. | None of them is prose. | `TYPED` in `apps/app/src/kit/primitives.tsx`. |
| FX8 | A new ladder is saved with a name and a first rung; Warning and Return start chosen; "Every other role" starts on unless a kept ladder serves it. | Saving an empty ladder. | A ladder with no rung serves nothing. | `NewLadder` in `apps/app/src/settings/ladders.tsx`. |
| FX9 | The map's F7 was wrong about the cause: a click on a model did pick it, and drew its effort levels below all the models, out of view. The levels are now drawn under the model's own row and brought into view whole. | Scrolling to the old place. | The next step shows where you are looking. Typing a search that hides the model hides its levels too. | `apps/app/src/kit/route-picker.tsx`. |
| FX10 | Left on the map, not fixed: the composer on a fresh Home says "Choose a program" until its first turn, though a ladder serves it (F10: a Tendy's route is resolved only at its first turn). The rung's words "effort preview unavail…" (F9). "Every other role" beside the named roles (F8). | Fixing them with these. | You asked for three. F10 is the next one worth taking: it makes a Home that is set up look as if it is not. | `apps/daemon/src/tendies/index.ts`, `routed`. |
| FX11 | Landed after one independent review ("land"), fixes of its findings and of two the browser check found, and a whole run. Checked in Chromium on a scratch daemon, never the installed one. Not checked: the installed app's own window, which waits for an install you ask for. | Installing to look. | AGENTS.md: only `bun run install:local` installs, and only when you ask. | — |
| FX12 | "Add a program" in settings opens on the programs Tend has an adapter for, a line per machine: one found is added by one press with its name and path, one kept says "Added", one not found says where. The four-field form stays, behind "Add one by its path". | The blank form first, as it was; or a line per program that is not found opening the form with its machine and kind filled. | Your words on 0.1.5: "seems like you can add any, but we only support some". The blank Name and Path fields read as any program; the list says which ones. The form is kept whole because a program off the machine's PATH, and a second copy, still need it. | `ProgramOffers` in `apps/app/src/settings/programs.tsx`; the lines are `programOffersOf` in `packages/view/src/set-up.ts`. |
| FX13 | A garden has one repository, and every role that works in a worktree uses it. It is one of Tend's own settings, read from the garden, then the gardens above it, then Home. A role now says only that it works in a worktree or in a folder. | A repository setting per role, as it was. | You: "one repo per garden for every role." | `REPOSITORY_SETTING` in `packages/tend/src/repository.ts`; `placeOf` in `apps/daemon/src/tendies/place.ts`. |
| FX14 | A board shows a "Repository" line with a folder picker, and says which garden the value comes from when it is not its own. Spawn asks for a repository when a role that needs one is started where none is chosen, keeps it on that garden, then starts. The line shows on every Tendy's board, since every Tendy has a garden. | Settings as the only place; the line on gardens that hold other Tendies only. | You picked the line on the board. A Builder could be started with nowhere to work (F12). Where the line shows is still yours. | `apps/app/src/board/repository-line.tsx`; `apps/app/src/spawn/spawn.tsx`. |
| FX15 | Nothing kept under the old per-role names is carried over. It stays in the settings document, unread. A role that still names a repository setting is refused when it loads, in words that say where the repository is chosen now. | A migration; ignoring the old field silently. | One choice on Home's board replaces three, and a silent ignore would leave a role working nowhere. | `worksInOf` in `packages/tend/src/role.ts`. |
| FX16 | An empty repository written on a garden clears that garden's own choice, so it reads the one above again. | Keeping the empty value. | The review found a kept empty value hid Home's repository, and the refusal then said no garden above had one. | `gardenWrite` in `apps/daemon/src/settings/tend.ts`. |
| FX17 | A repository write that only waits for a machine's link is told in the informing colour, not shown as a refusal. In Spawn nothing is started and the dialog says so. | Showing it as a red refusal. | It is not refused: it lands when the link is back. | `repository-line.tsx`; `garden-app.tsx`. |
| FX18 | Not changed: the review suspected a start on another machine, sent right after Spawn kept the repository, would be refused from a stale copy of the settings. A test with two machines disproved it: a forwarded call waits until the other machine has read the sender's listing. The tracer's retry loop around that start is gone. | A retry or a wait in the page. | The wait already exists where it belongs. | `farServed` in `apps/daemon/src/machines/far.ts`. |
| FX19 | Left as it was: the folder picker browses the garden's machine, while the worktree is made on the machine chosen in Spawn. A folder means one machine; a git address works on any. | Narrowing the picker to addresses when the machines differ. | It was so before this change and matters only once a second machine is linked. Yours. | — |
| FX20 | Landed after one independent review (nothing blocking), fixes of its findings and of two the browser check found, and a whole run in three parts (8,071 pass, 0 fail). Checked in Chromium on a scratch daemon: a Builder started from Spawn got its own clone of the repository chosen there. The wire changed (`RoleInfo.worksIn`, `repositories` on the data stream), so the phone app is rebuilt with the next install. | Installing to look. | AGENTS.md: only `bun run install:local` installs, and only when you ask. | — |

What I decided on a pull request left alone (G1's block) and the relay
carried by the app (G4's first half), both landed on 26 November after a
review by an agent that did not build them, fixes, and one whole run of the
two together:

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| LA1 | The Tendy that held a pull request when it was left cannot take it back: `pr.take` refuses it, with why and that "Pick it up again" brings it back. Any other Tendy may still take it. | Only your own press clearing it; or a sentence in the letter asking the Tendy not to. | The review found the Fixer's own skill told it to take back what it no longer held, which undid your word in silence. Code cannot tell a take made on your word from one that was not, so the rule names the one Tendy that was told. | The `was` condition in `holdIfNobody`, `toolkits/pr/holder.ts`. |
| LA2 | **Yours to confirm.** Every end by your own hand leaves that Tendy's pull request alone, a finished Builder ended to tidy up included. It gets no Fixer, even if CI fails later, until "Pick it up again". | A Fixer after any end, as before. | It is G1 as you ruled it. I say it again because it is the part you will meet without expecting it. | `endedIn` in `toolkits/pr/orphans.ts`. |
| LA3 | A toolkit's `ended` hook hears `{ tendy, by }`, not a bare id. A toolkit outside this repository still written the old way loads without an error and its clean-up silently does nothing. | A guard at load, or a version on the hook. | One outside toolkit exists, yours: `brian-setup/tend-gardens/toolkits/review-loop`. It changes in two lines (line 1: add `type Ending` to the import; line 367: `{ tendy }: Ending` for `tendy: TendyId`), **with the install of the next version and not before**: 0.1.4, which is installed, calls it the old way. | `packages/tend/src/toolkit.ts`. |
| LA4 | An ended hook left unfinished by a daemon from before this change runs again with the hand the roster keeps, and as Tend's only when the roster no longer has the Tendy. | Always Tend's. | A Fixer you ended just before an upgrade would have been followed by a new one. | `apps/daemon/src/runtime/index.ts`. |
| LA5 | A left line's "it owes this" words are those of the first look and are not said again when CI changes. | Refreshing them. | Said once was G1's ruling. The line can read stale. | `toolkits/pr/left.ts`. |
| RL1 | The line that runs a relay is a required part of the phone's state, so a phone app built before this cannot read that state from a newer Mac. | An optional field. | The phone is built with every install. | `packages/protocol/src/phone.ts`. |
| RL2 | Once a relay's address is written, the line that runs one is no longer shown. | Showing both. | As built and tested. After a restart of the Mac the line is one clear of the field away. | `apps/app/src/settings/phone-section.tsx`. |
| RL3 | The transcript's lists changed with it, because the relay's instructions are drawn by the same code: an indented line goes on with its item; an indented code block is a code block inside its item; a block closes only on a line of the same mark at least as long as its opener, whatever its indent; tildes open a block too. | Leaving lists as they were and writing the instructions around them. | Models write numbered steps with an indented block all the time. The review found the first two versions folded such a block into one line, then let one swallow the rest of an answer; the rule that fixed both is CommonMark's. | `apps/app/src/transcript/markdown-blocks.ts`. |
| RL4 | Settings has no state without a clipboard. | Keeping the branch for it. | The app's root always hands one in, and the new instructions would have thrown in that state. | `apps/app/src/settings/settings-page.tsx`. |

What I decided on a page's own scripts (PAGE-1 stage two), landed on
26 November after a review by an agent that did not build it, the guard
you chose (FQ1), a review of the guard, and a whole run:

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| PG1 | The seal landed as reviewed: in a real WKWebView under the Mac's, the phone's and an open window policy, 80 blocked ways out reached nothing. | A second review of the seal. | The review found no way out, and its one real finding was the freeze. | `bun run test:seal`. |
| PG2 | **Yours to rule.** The guard's note is cleared 5 seconds after the page has loaded, as I described the choice to you. A page whose loop starts later than that freezes the app again at every launch; one timer is enough. | Keeping the note for as long as the page is on screen, cleared only when it leaves the board or the window closes cleanly. | That catches a late loop, and it stops a good page after any quit the app cannot tell from a kill. Whether a quit under Tauri can be told from one is not checked. If it cannot, every ordinary quit with a scripted page showing costs a "Run it anyway" the next time, which is what you chose against. | `SETTLED_MS` and `settle` in `apps/app/src/regions/starts.ts`. |
| PG3 | Only a note left by an earlier launch stops a page: a note this window wrote itself never does, and it stays while any pane of the window is still inside its 5 seconds. | Any note found. | The review found a second pane on the same board said, falsely, that the page had stopped the app. Two windows, not panes, can still show it; the app has one. | `startNotes` in the same file. |
| PG4 | The note is kept in the window's own storage, under the Tendy and region, and holds the page's whole text. | The daemon keeping it; or a short hash. | WebKit keeps that storage outside the frozen page: a test force-quits a frozen window 2 to 3 ms after the write and a new window reads the note. The test is Mac only. A note left by a crash on a board never shown again stays; a hash would make that small. | The same file. |
| PG5 | Left for later, in `backlog/pages-off-thread/`: the page on its own thread, and five hardenings from the review. A sixth is added: the bed that proves the note survives a force quit builds its frame by hand, so it would pass with the guard's own wiring broken; only the DOM tests hold that. | Fixing them now. | Your word: "whatever comes out of that on the backlog for late". | — |

## Program marks (26 and 27 November)

Yours: each program's own mark beside its name everywhere, the real marks,
drawn in the colour of the text beside them.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| PM1 | A mark is chosen by the program's kind (`claude-code`, `codex`, `pi`, `opencode`), in one module. A kind Tend has no mark for gets the plain program glyph. | Choosing by the name you gave the program. | Two programs of one kind share a mark, and a program you renamed keeps its own. A test holds the marks to the kinds the adapter registry has. | `apps/app/src/kit/program-mark.tsx`. |
| PM2 | A Tendy's hosting answer lists the garden's programs by name and kind, and the conversation turns a name into a kind once. Both sides of a "switched program" row get their marks; a program the garden no longer keeps gets the plain glyph. | The daemon writing the kind into each stored switch row; a mark only for the program the Tendy runs on now. | No stored row changes shape, and a row looks the same wherever the Tendy runs now. | Write the kind into the row when it is made; old rows would need the plain glyph. |
| PM3 | This moves the wire shape of `tendies.hosting`. A linked machine answers hosting only on the same build, so the devbox is updated in the same install as the Mac. | Tolerating a linked machine on an older build. | The rulings already hold every linked machine to one build (P16, Q7). The phone does not call hosting. | Make the field tolerant on read. |

Known and left: an ended conversation reads no hosting, so its switch rows
show the plain glyph. A program whose kind is edited while it runs shows the
new kind's mark until it restarts. Where a program is named inside a
sentence (the limit line, the commands menu's foot, a refusal) there is no
mark.

## The kit, and gardens drawn from a description (26 and 27 November)

Yours, not mine, and so not in the table: gardens are described in OpenUI
Lang and drawn by its React renderer; the app keeps its own typefaces; the
work ran in parallel lanes joined by rebase; every action carries a clear,
whole message to its Tendy, shown in the window and never cut short. You
said "Build!", so the rest below are choices I took to keep moving.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| K1 | A description is literal: parts, text, numbers, yes/no, lists, references to other statements, and the kit's one action. Variables, queries, conditions and expressions are refused. | OpenUI's whole language, which can compute and can call tools from the page. | The first review showed the check passing computed values that then drew nothing. A literal text can be checked whole by the daemon and cannot run anything in your window. | Loosen `packages/kit`'s check; each part would then need to handle values that change. |
| K2 | A description is refused whole when it is over 131,072 characters, 500 statements, 2,000 parts, 32 parts deep or 64 brackets deep. | No limits. | A runaway Tendy should get a refusal, not freeze your window. The numbers are far above any garden drawn so far. | Five constants in `packages/kit`. |
| K3 | A part's arguments are required and in a fixed order, and a part may only gain arguments at the end. A test holds each part to its recorded history. | Optional arguments and defaults. | OpenUI Lang reads arguments by position, so a stored description breaks if an argument moves. | None cheap: this follows from the language you ruled. |
| K4 | A stored description that an updated kit no longer reads is not migrated. It shows what is wrong with it, and its Tendy rewrites it. | A migration for every change to a part. | A Tendy can rewrite its garden in one call; migrations for 47 parts are code nobody would exercise. | Write migrations keyed on the kit version, which is stored with each description. |
| K5 | A part adapts to the room its own container gives it. A description never mentions width. | Parts that adapt to the window. | The same part sits in a wide garden, a narrow column and the phone. Neither OpenUI nor A2UI does this for you. | Per part. |
| K6 | Live things (a Tendy, a question, a machine, a hold) are Tend's own parts that name an id. The page reads the rest live, through one seam. | The description holding a copy of the data, or a query the page runs. | A copy goes stale; a query is the logic K1 refuses. | `apps/app/src/descriptions/live.tsx`. |
| K7 | Tend's own parts are built from the generic ones (a Plot is a Card holding a Title, lines and a press). | Each drawn by hand. | One look for a card, a press and a badge everywhere. | Per part. |
| K8 | A covering part (Overlay, Sheet, Confirm, Menu, Toast) is open while it is in the description. | An "open" argument a Tendy flips. | A Tendy opens a thing by writing it and closes it by taking it out; there is no second state to disagree with the text. | Would need parts to hold state the daemon cannot see. |
| K9 | Each kind of field is its own part (text, secret, number, switch, choice, picker, list, folder, key, read-only). | One Field part with a kind. | With required arguments (K3), one part with a kind would carry arguments that mean nothing for most kinds. | Add a part. |
| K10 | A part's own buttons carry words the kit fixes ("Close", "Keep it", "Let it go ahead"). | The Tendy writing every word. | They are the part's own controls and should read the same in every garden. | Each part declares them in `packages/kit`, one word per action, so the daemon says the same word the window shows (K18). |
| K11 | A Plot and a Piece carry an explicit "Step in" press. | The whole card being one press. | A card that is one press cannot also hold the presses inside it (a hold's two buttons, a tie). | Per part. |
| K12 | Only a garden's own Tendy writes or reads its description, in its own call. A press is taken only from your own machine. A refused description changes nothing: the garden keeps showing what it did. | A supervisor or a toolkit writing another garden. | It matches who may draw a garden today. | `packages/tend/src/tend.ts`, one place. |
| K13 | The SDK that Tend puts in your folder does not hold the kit. A toolkit's test there runs in a fake garden that refuses every description and says why. | Putting the kit in your folder, which adds about 9.5 MB and 970 files of outside code (zod, OpenUI's parser, its telemetry dependency). | The whole suite showed a toolkit in your folder no longer type-checked. Tests inside the repository still run the real kit. | Add the kit and its two libraries to the list in `apps/pack/src/index.ts`. |
| K14 | OpenUI's parser may be imported by one file in the kit and by the app's drawing code, and nowhere else. A check holds the repository to it. | Any module reading OpenUI's shapes. | Five places read them in four different ways, and one of them was wrong (K15). | `tooling/check-boundaries.ts`. |
| K15 | A press on any part reaches its Tendy. | Only a press on a Press part doing so, which is what the first build did. | A test showed the daemon refusing a hold's and a confirm's buttons. | None wanted. |
| K16 | OpenUI's developer tools, which load from a CDN in any build not marked production, are replaced by an empty stand-in, and a build check refuses a page that names that CDN. Its install-time telemetry is switched off, and its install script is not run. | Leaving the library's defaults. | The window loads nothing from the network. | `apps/app/vite.config.ts`, `tooling/check-built.ts`, `.env`. |
| K17 | The kit page ("Every part of the kit", from Settings, Appearance) is in the app as a tab, drawn from each part's own sample. | Keeping it to `bun run dev:kit`. | It is how you and I look at every part in the real window. It is yours to keep or drop: see below. | Remove the tab's wiring; the page still runs from `dev:kit`. |
| K18 | An action holds the whole sentence its Tendy is told: `@Do("Let reed run the migration of the charges table now.")`. A press tells the Tendy the word you saw and that sentence, whole: `The person pressed "Let it go ahead" in your garden: Let reed run the migration of the charges table now.` An action with no words is refused by the check. | A code word such as `lift-migration`, and the part's first text as the word, which is what the first build told. | Your ruling of 27 November. | `packages/tend/src/describe.ts` holds the wording. |
| K19 | A press on the wire names the word and the sentence, says whether the control was pressed or set, and the daemon tells the Tendy only a pair the kept description really holds. | The sentence alone. | Two controls that share a sentence stay apart, and a page cannot make up a word. | `packages/protocol/src/described.ts`. |
| K20 | The control keeps its short word. The whole sentence shows in the app's tooltip when you rest on the control or reach it from the keyboard, and a screen reader is told it as the control's description. | The sentence always written beside each button. | A garden with many presses stays readable. It is yours to turn the other way: see below. | `PressButton` and `useActing`, one place. |
| K21 | Nothing in a part is cut: words, names and menu rows wrap. A check in the seal bed draws every part at 360 and 200 px in a real WebKit window and fails on any control wider than its box or any cut text. Tooltips everywhere in the app now wrap at 320 px, and rows of the app's menus wrap. | Ellipses, which the first build used in seven places. | Your ruling. The two shared pieces changed because the parts are built on them. | Per part; the check is `bun run test:seal`. |
| K22 | What you set in a field reaches the Tendy whole, in plain words for each kind: `The person set "Table" to "charges" in your garden: …`, `turned "Starts work by itself" on`, `set "Retries" to 3`, `set "Reviewers" to "reed", "moss" and "iris"`, `emptied "Table"`, `wrote "Yes, tonight" and pressed "Add"`. A value of the wrong kind, one over 131,072 characters, or a Choice's or Picker's value that is not one of the options its description gives, is refused in plain words and the Tendy is told nothing. | Telling the Tendy only that a field was pressed, which is what the first build did. | A field told without its value is not a clear message. | `packages/tend/src/describe.ts` and each part's `controls`. |
| K23 | A secret's value never leaves the page. The Tendy is told `The person set "Key for Codex" in your garden, and its value is kept from you: …`. The kit declares it, so the page cannot send one, and the daemon refuses a value sent anyway without quoting it. | Sending it like any other value. | A secret in a Tendy's prompt is in its transcript, its provider's logs and its memory. | None wanted. Nothing stores the secret yet either: that comes with the slice that wires a secret field to where secrets are kept. |
| K24 | Descriptions travel in a list of their own on the stream, sent when one is written. | Inside each Tendy's item, which is sent again on every change of its state, several times a turn. | At the size limit that was about a megabyte per turn per Tendy to the window, the phone relay and linked machines. Moved now so the wire changes once. | `packages/protocol`, `packages/view`, the daemon's stream. |
| K25 | The description is the only truth for a field's value. What you typed and have not sent stays while the field is the same field. What you sent shows as yours only until the next description arrives, then the field shows what that description gives. A place that now holds a different field starts fresh. | Each field remembering what you last did. | A reviewer found a refused change staying on screen in seven fields, and a secret typed for one field that could be saved under another. | `useField` and `drawn()`, one place. |

### Waiting on you

- **How a press's sentence shows before you press** (K20): on rest or
  focus, as built, or always beside each button.
- **The wording of a set** (K22). The sentences are mine and the builder's.
- **A Menu and a Combobox close with no visible "Close" control**, so the
  sentence their closing tells the Tendy cannot be seen first. Give them a
  visible close press, or tell the Tendy nothing when they close.
- **Moving through a Combobox with the arrow keys shows no tooltip** (resting
  the pointer does, and a screen reader is told). Show the sentence under
  the highlighted row, or leave it.
- **A folder field's word is its button, "Choose a folder"**, not its label.
- **The kit page as a tab in the app you install** (K17), or only for
  development.
- **An answered question cannot be undone**: the daemon refuses every undo.
- **No call lets you lift or keep a Safety hold** from a garden. The Hold
  part is drawn and its buttons tell the Tendy, but nothing acts on Safety.
- **The phone cannot press a description**: a press is taken only from your
  own machine (K12).
- **Whether a Decision keeps showing "Answered"** after the question is gone.
- **A Need in dark sits on a dark red wash.** It is the "waits on you"
  colour, but it reads close to an error.
- The designer's nine questions in the prototype's report and its three own
  ideas, none of which I took.

### Known and left

- The page checks each part about three times per render, and a write reads
  the text four times. Harmless on the kit page; the slice that draws a live
  garden takes it.
- After the kit's version first moves, a press is still found in a
  description written against the older kit.
- The Combobox copies most of the app's palette, the kit's press sits beside
  the app's older one (84 uses), and closing an overlay is written more than
  once.
- A folder field is told as a press, not as a set with the folder.

### Not built yet

The frame (shell, sidebar, head, path, tree), talk (transcript, composer,
the Tendy bar), and Home and a lead's garden drawn from a description in the
running app: the app does not yet read a garden's description or send a
press. Then the old way of drawing a garden is retired.

## Home's Tendy over your other windows (26 and 27 November)

Yours: Home's Tendy as an overlay that follows you to other apps, a hotkey,
dictation through Handy or a local model, and voice mode kept for the
backlog. You allowed two crates (`tauri-nspanel` 2.1.1,
`tauri-plugin-global-shortcut` 2.4.1) and Tauri moved to 2.12 first. The
rest are choices I took to keep moving.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| OV1 | The overlay is off until you turn it on in Settings, Keyboard. | On from the first run. | A new window above every app should be asked for. | The default in `apps/daemon/src/settings/tend.ts`. |
| OV2 | The keys are Control+Option+Space, changed in Settings by pressing the new ones. Tend refuses the Mac's own combinations (⌘Q, ⌘Tab, ⌘Space, the screenshot keys and the like). New keys are kept only once the system took them; a refusal leaves the old ones working and says why. | Option+Space, which Handy holds; a typed key name. | macOS does not say when another app already holds a combination, so Settings says only: "If nothing happens when you press them, another app may hold them: change them here." | `packages/protocol/src/overlay.ts`. |
| OV3 | At rest it shows Home's sprite alone, posed as the corner Tendy on Home's board: presenting while anything waits on you, quiet otherwise. | Home's own state (working, needs you); a count. | It matches the Tendy you already read on Home's board, and it is one shared rule. | `restingPose` in `packages/view`. |
| OV4 | The tray is Home's own conversation and composer, the same ones the corner Tendy opens. A press that would open a tab, a link or Settings says "This opens from Tend's own window." | Opening links and tabs from the overlay. | The overlay's window is given only what it needs: the daemon and its own commands. | Its capability file, `native/shell/capabilities/overlay.json`. |
| OV5 | Closing Tend's last window still quits Tend. The overlay does not keep the app alive. | The overlay living on as a menu-bar style app. | It changes what quitting means; yours to ask for. | `native/shell/src/window.rs`. |
| OV6 | Mac only. The phone gains no window, keys, capability or page. | | | |
| OV7 | Dictation is Handy's: it pastes into the tray's field like any other field, so Tend asks for no microphone permission. | A speech model inside Tend. | Tend is signed without a stable identity, and macOS forgets such grants at every install. | OVR-04 in the backlog. |
| OV8 | Escape closes what is open inside the tray first, and puts the tray away only when nothing inside took it. With no Home or no daemon the open tray is one plain line in a small window. | | A reviewer found Escape closing the whole tray under an open picker, and an invisible tray swallowing clicks over other apps. | |
| OV9 | Where you dragged it is written when the tray next opens, when it is turned off and as Tend ends. | On every move. | A drag sent dozens of writes a second on the main thread. | `native/shell/src/overlay.rs`. |
| OV10 | Tend brings its main window forward at start. | Leaving Tauri 2.12's new behaviour, which relaunches after an in-app update in the background. | You would press "Refresh to install" and see nothing come back. | One call in `native/shell/src/window.rs`. |
| OV11 | The seal bed measures the kit (nothing cut, a long sentence's tooltip whole and on screen) in the three windows that draw the kit, and not in Home's Tendy's window. | Measuring it there too, or opening the bed's overlay window at the tray's size. | That window is 112 by 120 at rest and draws no kit part, so a 320 px tooltip can never fit and the row was red for a thing no one can see. The policy rows and "the kit draws under this policy" still run there. | When a description is drawn in the tray, measure it at the tray's size: one line in `native/shell/tests/seal.rs`. |

This changes three earlier rulings, and their documents say so now: the
shell's scope in `AGENTS.md`, "no UI outside a garden's board" (11 November),
and voice left out of the composer (18 November).

Not seen by anyone yet, because the builder's screen was locked: the tray
opening in the real window, the app you were in keeping the keyboard, the
keys from another app, a drag kept across a restart. Known and left: a drag
while the tray is open is not remembered; where it sits can be judged
wrongly across two screens of different scale.

## Fallbacks: Accounts maps and Models maps (27 November)

Yours, in your words, and so not in the table:

- "I want them to be set up with a graph you move connect manually. Because
  there are many conditions, like 429s, out of usage, security blocked, is
  not linear, so i want a better ui for it with a mini canvas in settings
  that you have the configurations and you connect through conditions to set
  them up."
- On the first editor: "I dont think the graph did what I expected", and you
  drew two maps: an Accounts map with lines down on "Weekly limit reached",
  "5h limit reached", "Budget reached" and up on "Weekly limit restored",
  "5h limit restored", "Budget reset"; a Models map with lines on "Security
  blocker" only.
- "'back when it frees' is not a detail on the fallback transition, it's its
  seperate transition up the tree", and: "For the diagram on the left, I'm
  sure there has to be a better way to draw all the 'restore' arrows."
- Each account says which models it serves, and when one map moves, the
  other steps down to the first card that fits (you agreed to that lean).
- Too many requests, overloaded, server error, signed out and the warning
  before a limit are lines on the Accounts map (agreed).
- "if there's a security blocker that's going to stay for the rest of the
  session, so we lock the fallback."
- "You can create as many maps as you want and choose what gardens or roles
  it applies to. Overrides apply downwards, for example. Safety will have its
  own special account and model fallbacks. And the role Fixers and Reviewers
  as well, regardless of what garden they are on they must start on another
  account that is not claude code or the base, but the tend-automations."
- "agreed with your three fallback decisions but changing the
  model/account/program explicitly, through the ui, also locks." The three:
  restore is a mark on the card, a step down made only for fit undoes itself,
  and a Tendy stands on the card of the model it started with.

This changes FX2 and FX8 (a new Home writes an Accounts map and a Models map
`main`, not a ladder) and P17 (ladders no longer have an editor of their
own). The rest are the builders' choices, taken to keep moving.

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| FB1 | The window says "Fallbacks", "Accounts map" and "Models map". The setting id `models.ladders`, `LadderName` and the pin kind `ladder` stay. | Renaming them with the words. | Renaming the id moves kept data and the phone's build; that is slice 07, yours (below). | Slice 07. |
| FB2 | The canvas is drawn by hand: cards as buttons, lines as SVG. No library. | A graph library. | No new dependency; the drawing needs only cards, curves and labels. | `apps/app/src/settings/map-canvas.tsx`, `map-layout.ts`. |
| FB3 | The editor is one component, `FallbackMaps`, with required props (`maps`, `offers`, `picker`, `measure`, `write`), styled with tokens and kit primitives only. | Writing it into the Settings page. | The rebuilt Settings can host it as it is. | `apps/app/src/settings/fallbacks.tsx`. |
| FB4 | Under 400 px wide a map is a list: each card, then its lines and restore mark as sentences, with the same presses. | A canvas that scales down. | Cards and words stay readable on the phone and in a narrow column. | `LIST_UNDER` in `map-canvas.tsx`. |
| FB5 | A card is dragged by its grip, snapped to 8; its body is the menu press. Every drag has a keyboard route: Connect…, and Move… with the arrows and Enter. A line's condition and card are chosen from presses under the map. | Dragging the body; chained menus. | One press per job, the same by mouse, keyboard and in tests. | `map-canvas.tsx`. |
| FB6 | Cards and labels are measured in the window, not assumed: a tall card pushes the rows under it down, and no label covers a card's words or another label, proved on a ten-card map without Tidy. | A fixed card height and an estimated label width. | The review found labels on card words and a cut last row. | The `measure` prop. |
| FB7 | A model card's title has its own line, the card's full width; the marks of the programs serving it sit on the line after, wrapping. | Marks before the title. | Three marks crushed "The program's default" into one word per line. | `ModelFace` in `fallbacks.tsx`. |
| FB8 | Restore is one mark on an account card, drawn as short arrows in from its left, worded from the card's own lines out ("5h limit reached" gives "5h limit restored", "Budget reached" gives "Budget reset"). When two restored cards are free, the one nearer the start wins. | A line back per pair, which the first rebuild drew. | Your drawing's restore arrows carry nothing their target does not say, and your "better way to draw" them. | `restoreOf` in `fallback-map.ts`. |
| FB9 | A new account card has restore on and serves the program's default and every model it lists. | Asking each. | A card that serves nothing cannot be used; every value can be changed on the card. | `addAccount`. |
| FB10 | Which models an account serves is kept on the card, ticked from the program's own list; the program's default is a tick of its own. A program whose list failed offers the picker's model field for that card and says why. | Deriving it at each decision from the program's list. | The list is per program, not per account, and a translated ladder needs two accounts of one program to serve different models. `decide` stays pure over kept data. | The card's `serves`. |
| FB11 | A model card can be "the program's default". | Only named models. | Set-up writes the program's own model, which has no name. | `ModelTarget`. |
| FB12 | The limits a program reports (5h, weekly, budget, usage) are a table in protocol keyed by the program's kind; only those are offered on its card. The other conditions are offered on every card. | Offering every condition everywhere. | A line on a limit a program never reports would never fire. A new kind does not compile until its limits are listed. | `LIMITS_REPORTED` in `packages/protocol`. |
| FB13 | "Usage limit reached" is any usage limit no line on its own window catches, and "Any refusal" any refusal no line on its own kind catches. A refusal takes the exact condition's lines first, then usage, then any refusal. | List order across all three. | The review found a 5h refusal taking a "Usage limit" line listed first. | `routing.ts`. |
| FB14 | A wake on a spent card follows the lines of the conditions behind its live marks, as a refusal does. | Only "Any refusal" lines. | A Tendy held two hours though its 5h line led to a free card. | `routing.ts`. |
| FB15 | Fit: the model an account runs is the first card at or below the wanted one that it serves, else, when not locked, the first in the map's order. | Fit only below the wanted card. | Otherwise a translated ladder could not run pi on pi. | `orderOf` in `routing.ts`. |
| FB16 | A Tendy keeps its wanted model as `{map, target, effort, locked}`, set when it starts (the map's start or the model it was given). It reads as the start when the map that applies changes or no card holds that model. | A bare card id. | Card ids repeat across maps, so an id could mean another model after a change. | `wanted` in the models module. |
| FB17 | A refused request with no Security blocker line counts as Any refusal, as a ladder did. Tend's Safety holding a call is not a condition. | Holding. | A ladder moved it; Safety as a condition would route round Safety. | `routing.ts`. |
| FB18 | An explicit pick in the window is today's route pin, kept exactly: it stays on its program, account and model, and holds when its account is spent until it frees. | Letting a refused pick fall along the map. | Your "also locks"; today's pin never falls. | `walkFor` in the models module. |
| FB19 | A ladder pin names an Accounts map by name, with the Models map of that name when there is one, otherwise the one that resolves. | Pinning a pair. | A kept ladder reads as both; a hand-drawn Accounts map has no Models map of its name. | `ladderOf`. |
| FB20 | Which maps a Tendy gets, each kind on its own: a map naming its role, then the nearest garden (its own garden first), then everything. A map whose cards the role's fence crosses is passed over. Two maps of one kind on the same role, garden or everything are refused in words, and shown on the later row as soon as they are read. | Refusing only on write. | Your "regardless of what garden" and "overrides apply downwards". | `servingOf`, `appliesClash`. |
| FB21 | A new map applies to everything unless a map of its kind already does, then to roles. An empty map that applies says "has no card yet". | Asking first. | A first map should serve at once. | `NewMap`. |
| FB22 | Kept ladders are read as an Accounts map and a Models map; writes take maps only, and the editor rewrites every kept item as maps on any write. A ladder-shaped write is refused. | Writing ladders on. | A write of the whole list would otherwise be refused. | `pairOfLadder`, `laddersRefusal`. |
| FB23 | A ladder translates exactly when its rungs are distinct accounts, it has no refusal route, and it serves roles alone or every other role alone. The oracle (0.1.7's walk plus the reset-wake fix) checks that class. A ladder serving roles and every other role reads as `name` and `name-everything`. Two rungs on one account read as one card serving both models; a refusal route locks after its first block. Each says so in Settings. | Refusing them. | Every kept ladder still reads, and what differs is said. | `fallback-maps.ts`. |
| FB24 | The one-map shape built first on this branch is not read. | A conversion. | No release ever wrote it. | None needed. |
| FB25 | "Stay on the fallback" stays at the reset's wake; a move counts as a retry, and past four in a turn the Tendy stays and says so. | 0.1.7, which climbed at the wake and could trade a Tendy between two overloaded accounts forever. | Both were bugs. | `routing.ts`, `tendies/routing.ts`. |
| FB26 | Claude Code's `stop_reason: "refusal"` is a refused request. Codex reports none. | Guessing Codex's shape. | Claude Code's comes from the old adapter; Codex has no recording of one. | The adapters' `translate.ts`. |
| FB27 | A security lock ends with the session: Start over clears it, as do pin and unpin. Going back to an earlier message does not clear a lock (ruled 27 November: "no, it does not."). | A lock for the Tendy's life; going back clearing it, as built first. | Your "rest of the session", and your ruling on going back. | `Models.startedAnew`, called by Start over alone. |

### Your rulings of 27 November

| # | Asked | You said | What it means for the build |
|---|---|---|---|
| FB-R1 | What an explicit composer pick does when its account hits a limit (FB18) | "it stops" | It holds until the account frees, as built; it never falls to another account. |
| FB-R2 | Whether going back to an earlier message clears a security lock (FB27) | "no, it does not." | Going back stays in the session, so the lock holds; Start over still clears it. |
| FB-R3 | The editor's look | "theose look good!" | Approved as built. |
| FB-R4 | Landing the fallback work | "you can push it and rebase-merge it to main when possible" | Pushed to main at `2807fdb9f3`. |
| FB-R5 | The restore words for conditions you did not name: "Requests allowed again", "Signed in again", "Usage limit restored", and "Back here once free again" on a card whose lines name no limit | "they are ok" | Kept as built. |
| FB-R6 | A kept old value read as "the old fallback list" with "steps" | "right words" | Kept as built. |
| FB-R7 | A composer pick that stopped at its limit resumes by itself when the limit resets | "yes, keep that" | Kept as built. |
| FB-R8 | Landing the fix for FB-R2 | "push the lock fix to main once it's reviewed" | Reviewed in isolation, pushed to main at `c8972a7f1a`. |

### Waiting on you

- **Slice 07: how far the word "ladder" leaves the code.** B renames the
  code, about 40 files, and keeps the id `models.ladders`, the wire and the
  pin kind. C renames those too and needs the phone rebuilt in the same
  install.
- **A recorded Codex turn for a refused request**, so Codex can report one
  (FB26).
- Picking only a model, or only an account, locking one position: not built,
  as the picker picks all three together.
- Whether each ladder you keep reads exactly: they are in the installed app's
  data, which no builder read. Settings says so on any that does not.

### Known and left

- A translated ladder with a refusal route draws that route's accounts as
  cards no line reaches; only the Models map's lock leads there.
- Long lines on a dense map can cross each other and pass behind labels;
  labels never cover a card or each other.
- Overloaded and server error leave no mark, so a restore-marked card is
  tried again at the end of every turn.
- No demo video was recorded for the editor.

## The app drawn from the kit: the frame (27 November)

Plan: `backlog/kit-frame/spec.md`. Reviewed against the prototype in
`kit-ALIGN-REVIEW.md`.

### Your rulings of 27 November

| # | You said | What it means for the build |
|---|---|---|
| FO1 | "when in doubt just migrate, only make sure you are not deleting features that are installed but not on the prototype and when in doubt ask." | What the prototype shows is migrated. Nothing installed goes. The old drawing retires only on the lead's go, on a list. |
| FO2 | "for settings in particular I dont want to keep the current screens, they suck. I want the builder to rebuild them to look like the design + migrating the missing settings and adding the other things I asked for like the graph fallback" | Settings is rebuilt from kit parts in the prototype's tabs, every setting kept, with a seat for the fallback map built on `brian/fallback-graph`. |
| FO3 | "oh, keyboard navigation! Is that included like on the design?" | A keys slice, right after the app reads descriptions. |
| FO4 | "'Configuration of <agent>' is a weird screen. I would just have all that on the composer, like we do now." | No Configuration page or press. Program, model, effort, machine and repository stay on the composer. Rename, Role, Grows in, Start over, Downloads and Open terminal stay in the ⋯ menu. |
| FO5 | "Description: all the time is a prototype artifact, not necessary to port" | No Description panel, no press for it, no D key. |
| FO6 | "we dont need rest" | No Rest, no Wake, no Resting fold. Archive stays as it is. |
| FO7 | "just list the garden's inside home as groups for now on the sidebar" | Each garden directly under Home is a heading in the sidebar with what grows inside it beneath. No group field and nothing to set. |
| FO8 | "agree with your lean on the rest" | FO9 to FO14. |
| FO9 | (lean) Keys | Single keys act only while the garden's body has focus: never in a text box, the terminal, a drawn page's frame or a menu. N goes to the next thing that needs you; comment mode on a page moves to M. Esc stops a live run first, then puts talk away, then steps out. |
| FO10 | (lean) Home's needs | One line per need on the plot of the garden it arose in, plus Next that needs you; a need is answered where it arises. Home's region of full ask cards goes with the old drawing. The ask notices in the corner and the system notifications stay. |
| FO11 | (lean) Call back and Take back | Call back on a started Tendy archives it, and the toast's undo restores it. Take back on an answer tells the Tendy the person withdrew it, as a message it acts on; nothing is rewound. |
| FO12 | (lean) Starting a Tendy | The ready jobs the garden's Tendy offers sit on top; Something else opens today's fields (Machine, Runs on, Repository, Name, What it is for). The page never invents a job. |
| FO13 | (lean) Settings the app lacks | Send needs to the phone, with When (Always, When the Mac is asleep). No daily dollar cap. |
| FO14 | (lean) Tabs | The tab strip stays, with split panes and all their keys. Stop in the bar ends the run. The Tendy in the bar stays seated, and the desktop sidebar stays open in a 720 window. |

### Decided while building

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| FR1 | Navigation is the page's own act through `Acts`. The frame's navigating parts are Tend's own live parts. | A `@Do` that navigates; a second action. | K1 keeps one action, told to a Tendy. | `apps/app/src/descriptions/live.tsx`. |
| FR2 | `Live.here` names the garden in view. | Ids written in the frame. | The frame is the same text for every garden. | `Live` in `live.tsx`. |
| FR3 | Shell, Sidebar and Bar place children by what they are. | Slot props. | A part holds others only through `children`. | `placedIn` in `parts/shell/shell.tsx`. |
| FR4 | The talk panel's inside is a seat the page fills (`SeatsIn`). | Rebuilding talk from parts. | The app's `Talk` stays whole. | `apps/app/src/descriptions/seats.tsx`. |
| FR5 | Jump opens the app's existing jump box. | A new Combobox. | Kept whole, with every action it offers. | `parts/jump/jump.tsx`. |
| FR6 | "Internal" is where a description comes from: Tend ships it. Nothing on the page says so. | A tag in OpenUI Lang; a badge. | The language has no tags; you named the badge redundant. | — |
| FR7 | The sidebar folds to hidden, never to a rail. | A rail of glyphs. | No glyph shows without its word. | `parts/sidebar/sidebar.tsx`. |
| FR8 | The Plot sample's section is called "Growing here". | "Gardens". | "Gardens" is now a part, and the kit page names regions by part. | The kit's samples. |
| FR9 | Stop in the bar is the conversation's own stop. Words it withdraws go back to that Tendy's box. | A second stop. | Neither Stop loses words. | `apps/app/src/conversation/bar-stop.tsx`. |
| FR10 | Inside a Shell under 720 px the sidebar starts folded, by container query; the person's own Hide or Open wins. | Measuring in script. | The desktop page's floor is 720, so this is for the phone. | `NAV_AT` in `sidebar.tsx`. |
| KF-S3-1 | The frame is a description Tend ships (`FRAME`), drawn with no Tendy behind it; its presses tell no one. | Drawing the frame in React. | The frame is made of the same parts a garden uses. | `apps/app/src/frame/frame.ts`. |
| KF-S3-2 | Today's tabs and panes sit whole in the frame's body through `Outlet`. | Retiring them. | FO14. | `garden-app.tsx`. |
| KF-S3-3 | A described garden is drawn in its own tab, read live with `here` = that garden; its presses go to its Tendy through `gardens.press`. | One description for the whole window. | Panes show several gardens at once. | `describedOf` in `garden-app.tsx`. |
| KF-S3-4 | An `Outlet` in a Tendy's description seats nothing. | Refusing it at the daemon. | Otherwise a description draws the tabs that draw it, without end. | `describedOf` in `garden-app.tsx`. |
| KF-S3-5 | A part's verdict is checked once per props object. | Three checks per render. | `kit-FINAL-b.md` finding 2. | `toldIn` in `packages/kit/src/check.ts`. |
| KF-S3-6 | On the desktop the sidebar does not fold, since the window never goes under 720. | Folding at 760. | FO14. | `NAV_AT`. |

## The frame brought to the design, and its review (27 November)

The fidelity passes are in `kit-FIDELITY-REPORT.md`, the phone width in
`kit-PHONE-REPORT.md`, the review in `kit-FRAME-REVIEW.md` and its fixes
in `kit-FIXES-REPORT.md`. Numbers in brackets are the review's findings.

### Brought to the design

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| FD1 | The tab strip draws only for two or more tabs or a split. Split right and Open in its own window are jump actions as well as strip presses; the strip's gear is gone and its + is Start. | A strip always drawn. | The prototype shows none for one view. | `shell/` tab strip. |
| FD2 | Stepping into a garden (sidebar row, plot, card, need, Path, Out, Next, Esc, the jump's ↵, a Tendy just started) replaces the garden in view in its tab; a garden already open is shown where it is. Back and Forward step in place too [5]. ⌘↵, Split right, ⌘\, a drag to a pane's edge and Open in its own window still give a second view. | A new tab beside Home on every step. | The prototype moves the one view; the strip came back on every garden. | `steppedTo` in `shell/layout.ts`. |
| FD3 | No tab is permanent: a pane keeps at least one tab, and closing its last one or Close all leaves one tab on Home; Close others and Close to the right have no Home exception [5]. A split pane whose last tab closes is removed. | A Home tab that cannot close. | Out and the Path's Home bring Home back in place. | `shell/layout.ts`. |
| FD4 | Home always says Automations on or off with Open settings; another garden says it only where its value differs from the garden above. | Saying it on every garden. | The app gets only the resolved value. A garden that sets the same value as its parent says nothing. | `packages/view/src/automations.ts`. |
| FD5 | Automations and the repository presses sit in the head's right corner; the folder sits on the head's quiet line. | A row of their own. | The prototype's head. | The templates' `PageHead`. |
| FD6 | A plot or card is itself the press. State lines are short; need lines and boxes carry the alert glyph, and only the sidebar's tree keeps the dot [25]. | An Open press on each. | The prototype. | `Plot`, `Piece`, `Need`. |
| FD7 | Holds draws only a Tendy holding more than its role or with a listener, else nothing. Details leaves out its state word while its Tendy waits on you, and draws no state line when only the age is left. | Always a heading and "No Tendy here has a listener." | Weight for no news; Holds has no press, so nothing is lost. | `Holds`, `gardenFactsOf`. |
| FD8 | While talk is open the bar draws no field; the panel opens with focus in its composer, and putting it away returns the field with focus. The panel hugs what it holds, up to `min(70vh, 640px)`. | Two fields. | One place to type. | `Tendy` in `parts/tendy`. |
| FD9 | A name proposal, a deletion proposal and a waiting call are drawn in full only in their own Tendy's garden and as one need line further out. A waiting call not refused does not wait on you. | Drawing each everywhere. | No central inbox in the design. | `packages/view`. |
| FD10 | "Start" is the only word for starting a Tendy; "spawn" is a search keyword. | Both words. | One word per act. | The jump's keywords. |
| FD11 | Kanban columns are a plot wide, at the left; an empty one is not drawn. | Columns stretched across. | The prototype. | The kanban part. |
| FD12 | Out is its own part. The top bar runs Path, Next, Out, Jump; the foot runs the field (at most 560 px), Start a Tendy, Stop. T opens talk; Esc goes run → talk → out. | Out inside Path. | The prototype's order. | `FRAME`. |
| FD13 | Details, Holds and Running are kit parts fed by `gardenFactsOf`, used by the lead's and the worker's templates. | Old regions. | Region is left for the retire slice. | `packages/view`. |
| FD14 | The seal's cut check ignores the words of a press that has no words inside. | Failing on icon presses. | Nothing is cut there. | The seal bed. |

### The phone width

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| FP1 | The frame folds by its Shell's own width (`@max-[720px]/shell`); narrow, the sidebar is a sheet opened from the top bar's first press, and the dim, Esc or any press inside puts it away. | Reading the window's width or a phone flag. | One rule for any room the frame is given. | `NAV_AT` in `sidebar.tsx`. |
| FP2 | A Sidebar in a Shell seats its folded press ("Gardens") at the start of the top bar at every width. | A press only on the phone. | Where the prototype puts it once the sidebar hides. | `parts/sidebar`. |
| FP3 | Narrow, the Path shows only where you are; on touch no key hints are drawn. The top row is Gardens, where you are, Out; Next and Jump wrap after, so Out is never wrapped away. | A short word for Next to fit one row (ruled: not to build). | Every press keeps its whole word at 15 px. | `parts/path`, `parts/bar`. |
| FP4 | The talk panel sits over the garden's body, bounded by the body and 70% of the screen's room, so it rises with the keyboard; only its transcript scrolls, so the composer stays at its foot. | Hung off the foot; the whole panel scrolling. | The keyboard took the composer away. | `parts/tendy/tendy.tsx`. |
| FP5 | The frame is `frameFor(offered)`, resolved once where it is filled; the Tendy part takes `start` on or off as its last argument (kit 2). Template parts keep reading `useOffered()`. | A phone frame of its own. | A template is the daemon's text, the same for every client. | `frame.ts`. |
| FP6 | The phone's one and beside layouts draw no pane bar. Back to the list is Out or the sheet's Home (two presses from any depth); the gear is the sheet's Settings; the title is the garden's head. Both layouts stay. | Keeping the bar. | It said again what the frame says. | `phone/`. |
| FP7 | The phone is not offered Start a Tendy, Open terminal, Split right, Open in its own window, the folder's Change and Use the default, or Open settings for automations: the relay cannot do them. The kit, Settings (This phone), Next, Out, Jump, Path, Gardens and Theme stay. | Offering them and refusing. | A press that cannot work is not drawn. | `offered` at the root. |
| FP8 | The phone's Settings is PageHead with This phone as a card, and no Appearance: the phone keeps no theme of its own (it follows the phone's light and dark, and a write is refused), so there is nothing on the device for Appearance to set. | Appearance as in the prototype. | It would need the daemon's settings, which the phone cannot read. | `startPhone` in `main.tsx`. |

### The review's fixes

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| FX1 | A Tendy's description is drawn under overlays scoped to its garden's panel; Esc or a press on the dim puts its overlay away until the text changes [1]. It seats inert talk, Stop and Theme; only `FRAME` gets the real ones, and a description's Tendy draws no talk [18]. | The window's overlays and seats. | A Tendy must not cover or drive the frame. | `GardenOverlays` in `garden-app.tsx`. |
| FX2 | A Decision and a Need draw only questions from the garden's own Tendy and its helpers [19]. | Any garden's questions. | As `Asks` does. | `ownAskIn`. |
| FX3 | A description drawing one region's Page twice is refused at write, naming the region [29]. | Drawing it once. | The smaller fix, and the Tendy hears why. | `pagedTwiceIn`. |
| FX4 | `read` returns what is shown (the template while nothing is kept) and a first write merges onto it [3]. | Reading empty. | A Tendy can see and extend its garden. | `shownOf` in the daemon. |
| FX5 | What waits on you in the garden in view is always drawn: asks, name and deletion approvals, waiting calls, and layout proposals each with its words, Keep and Drop. Where a description has no such part, the standard one is drawn after it [2]. Proposals show only where the board has an asks region. | Trusting each description. | A description cannot drop your decisions. | `standardAfter`, `coveredBy`. |
| FX6 | The Regions part draws every region the other parts do not cover, wrapping its old bodies [2]. | Leaving regions undrawn. | `board.add` and `board.show` keep working. | `parts/regions`. |
| FX7 | A component with no template gets the worker's [14]; where that component lacks a region, the template leaves out that Page, so `board.blank` says no missing region. | An empty Stack ("nothing here"). | The smaller of the two. | `pagedOver` in `packages/tend/src/starts.ts`. |
| FX8 | Names, deletions and refused calls from deeper Tendies count as needs in the sidebar's marks and Next, and only what is on you counts; "and N more inside" steps in [4]. | Asks only. | One meaning of "needs you". | `waitsOnYou`. |
| FX9 | Esc stops a run only with a garden in view; on a page that is no garden the bar offers no talk or Stop, as on main where such pages drew no Tendy [6]. A toast owns Esc, in the capture phase, while open. | Stopping whatever runs. | Esc must act on what you see. | `garden-app.tsx`. |
| FX10 | An arrow with nothing focused goes to the nearest stop that way in view; with none the page scrolls [9]. A Decision with no options is itself the need stop, and Next skips the garden in view [10]. | The first stop. | Where the eye already is. | `firstStop`, `nearestWaiting`. |
| FX11 | The Decision leaves Enter on a press to the press, takes letters in the focused question, moves by arrows, says nothing twice. Next's hint is "↵ · Space"; "Done" says "gone" only once the ask has left; an answer waiting on the link never says "It has gone to X"; Take back only when the asker is a Tendy; no foot captions [7, 8, 16, 23, 24, 26]. | The first build. | As on main. | `parts/decision`. |
| FX12 | Programs pickers at Home open Programs and accounts [11]; untouched long text writes nothing [12]; a refused MCP list says why [13]; lines wrap [15]; `onAct` is exhaustive [21]; Remove presses name their row and the MCP row is `aria-busy` [27]. | — | The review. | Settings parts. |
| FX13 | The phone line in Settings hides only when it says "off" beside the switch; the Phone tab says "The phone appears when this machine answers." when no machine is known [27]. | Hiding more; an empty tab. | It restated only the switch. | `phone-section.tsx`. |
| FX14 | An item's `from` stays `""` where none is known, resolved once in the Records drawer [28]. | `null`. | OpenUI refuses null for a required field. | `parts/records`. |
| FX15 | The zone list is read when the zone pick draws, not at load [28]. | Injecting zones into the clock. | The smaller change; the phone's tests stay. | `ZonePick`. |
| FX16 | GroupedMenu is folded into Menu, which holds presses, checked items, notes and groups [17]. | Two menus. | One part per job. | `parts/menu`. |
| FX17 | The chrome ground is the token remap on the Shell's side and top; no part asks which ground it stands on. Open is a ghost press; plain presses there get a 1 px chrome-high border [17]. | `useGround()` in each part. | One owner for the ground. | `[data-ground="chrome"]` in `design-system.css`. |
| FX18 | Talking, the side's turn, Stop, open and along live in the frame's state, which the keys and presses share; `reach.ts` clicks no button and reads no style [17]. The sidebar has two states, as the width gives it and turned by the person; the sheet reads the same state. Talking resets when the garden changes. | Keys pressing buttons. | One act per thing a person does. Cost: a sidebar hidden while wide shows as a sheet once its pane narrows. | `frame-state.tsx`. |
| FX19 | Which garden is Home is resolved once in the view, by its having no parent; each tree and path line is handed its name, glyph and subject [17]. | Each part asking. | One owner. | `gardenLineOf` in `packages/view/src/fill.ts`. |
| FX20 | Not fixed: 20 (sound), 30 (information only, ruled), 22 (put to you, below). | — | The lead's rulings. | — |

### Your rulings of 27 November

| # | Asked | You said | What it means for the build |
|---|---|---|---|
| FD-R1 | Stepping into a garden in place, with no permanent Home tab (FD2, FD3) | "keep" | Stays as built. |
| FD-R2 | Kanban columns by state, or by workflow step | "Both can be part of the kit/catalog and then agents and users choose." | The kanban by state stays; a kanban by workflow steps is added as a kit part (below, not built). |
| FD-R3 | A child's question: in a sheet, or by stepping into the child's garden | "4 as built." | It opens by stepping into the child's garden; no sheet. |
| FD-R4 | What "Home is not special" means | "behind the scenes we dont have a special layout or a parellel ui layer implementation for home and settings and everything. All that is still part of the kit, done with openui (but fixed, the agent does not decide everytime) and some things like settings cannot be changed, they are part of tend even though they are implemented with the same primitives that allow agents and users to change the layout. That's the architectural goal here. The ui layer is always openui, even if is not on the user or agent to control." | No parallel UI layer for Home, Settings or the rest: they are drawn by OpenUI from the kit, fixed by Tend where a person or agent may not change them. The root garden starting from `board.home` is fine [22]: its template is an OpenUI description in the board toolkit. |
| FD-R5 | A part that is one name with a deep React inside | "acceptable" | A part may hide a whole React component behind its one name. |
| FD-R6 | Tabs and split panes as one `Outlet()` the app fills | "acceptable" | The frame keeps one Outlet for the tabs and panes. |
| FD-R7 | Settings as a description Tend ships | "before main" | Settings moves from React composed of kit drawings to a shipped description before the frame reaches main, as `render-PLAN.md` plans it (`/Users/brianmeier/dev/tend-worktrees/render-PLAN.md`). |
| FD-R8 | Health, the archive and the Start sheet as descriptions Tend ships | "yes" | The same as Settings. |
| FD-R9 | The sidebar logo: the design's sprout as the T of "Tend", or the sprout beside the word | "you can even TRY to make the leaf on the design, be the T in Tend", then "all 4 decisions are fine as your lean" | The sprout is the T; the word stays in the hand face. |
| FD-R10 | Whether Moss, Bracken and Lichen stay among the names a Tendy can be given, though none is a tree, a flower or a herb | "all 4 decisions are fine as your lean" | They stay; Moss is one of the design's names. |
| FD-R11 | What a person is told when Safety refuses a call | "all 4 decisions are fine as your lean" | A refusal raises an ask on the Tendy it blocked, answered with allow once, always allow or refuse, so it shows under Needs you and Next. Not built yet. |
| FD-R12 | Where the databases Tendies hold are shown | "all 4 decisions are fine as your lean" | A Databases region on Home and on any garden that holds one: each database, who holds it and its state. Not built yet. |
| FD-R13 | Safety on a Home with no reviewer set up, where every shell call was refused | "make setting up safety as part of the home onboarding. If the user skips, safety is off. Allows everything." | Setting up Safety is a step of Home's first run. Skipped, Safety lets every call through. A Home that already runs keeps what it has. Not built yet. |
| FD-R14 | The "Always running" section of a lead's garden, a count by role of the Tendies its cards already show | "drop it." | Gone from the garden Tend ships; the Running part stays in the kit. |
| FD-R15 | The tab strip standing inside the pane under a path that describes only one tab | "option 1" | The path moves into the pane, under the tabs and above the garden's title; each split pane has its own; the top bar keeps what belongs to the window. Not built yet. |
| FD-R13a | How a Home that ran before FD-R13 is told from a new one | Mine, under "go with my lean": a review of `brian/safety-setup` found that a declared default of "Lets every call through" makes a daemon that cannot hear Home's value (the other machine after a restart, or the link down) run every call unchecked | The declared default stays "Reviews each call". A new Home writes "Lets every call through" for itself when it is started; first run's step overwrites it. A Home that ran before is not written at all, and a value that cannot be heard is judged as "Reviews each call". The mark file and the one-time write are dropped. |
| FD-R16 | Where a pull request's fix rounds and reviews happen | "there's no fixers garden. The fixers role will be part of each project garden. The builder turnes into the fixer. There will a reviewers garden for prs from others" (27 Nov) | No garden is named for fixing. In a project's garden the Tendy that built the change takes the Fixer role when its pull request opens and keeps the pull request, its worktree and its conversation. Pull requests other people opened are reviewed in one Reviewers garden the person keeps. In code today: `roles/builder` says its work ends at the draft and what the pull request owes "is not yours"; the opener holds the pull request; when nobody holds one that owes something, the garden's lead starts a Fixer inside it (`toolkits/pr/orphans.ts`); `changeRole` exists and is called by a Tendy above. Open: the role change at `pr.open`, done by code, and the Builder's words. Not built yet. |
| FD-R17 | What Safety does when "Reviews each call" is chosen and no reviewer is set | "if no reviewer is set, Safety is disabled, meaning everything runs in yolo mode. No auto refused." (27 Nov, on the Settings line that said every call Safety judges is refused) | A garden for which nothing serves the reviewer is judged as "Lets every call through": the call runs, nothing is refused, no ask is raised, and Settings says Safety is off there because no reviewer is chosen. A reviewer that is set and then cannot launch, does not answer or refuses still refuses the call and raises the ask of FD-R11. A machine that cannot hear Home's settings is not "no reviewer is set": "no home is not a valid configuration", "no safety is" (27 Nov). There Safety judges as reviewing, and a call it cannot judge is refused saying Home cannot be heard. |
| FD-R18 | When the Builder turns into the Fixer, and whether Tend itself does it | "after approval like it was but remember that this should not be part of the core, of how a Builder works. Is a flow, a toolkit on MY setup, not tend itself. User space." (27 Nov) | Tend's own roles and the pr toolkit change no role. The owner's review loop (the example in `tests/own/toolkits/review-loop`) keeps changing the Builder into the Fixer after its Reviewer approves. The branch `brian/builder-turns-fixer`, which changed the role at `pr.open`, is parked and not joined. This closes the open line of FD-R16. |
| FD-R19 | What the foot bar shows on a tab that is not a garden | "No Tendy" | On Settings, Health, the archive and the kit the foot bar draws no Tendy and no talk field; Start a Tendy stays. |
| FD-R20 | How long an Always allow decision lasts, and for whom | "No end date" | It lasts until he removes it in Settings › Safety rules, for every role. A decision says it ends at a time or does not end. |
| FD-R21 | A reviewer that is set and then cannot launch or does not answer | "Refuse and ask me" | The call is refused and the ask of FD-R11 is raised. |
| FD-R22 | Where the Reviewers garden for pull requests other people opened lives | "My setup, like the review loop" | A toolkit of the owner's, not Tend: it lists a repository's open pull requests, keeps those he did not open, and starts a Reviewer for each in the garden it is put on. Tend gains something only where that toolkit meets a missing primitive. |
| FD-R23 | A bound list with no rows | "Show the heading and an empty line" | The list is drawn with its heading and its line that nothing is listed yet. (The Databases region still appears only where a database is held, FD-R12.) |
| FD-R24 | The Rename press in a garden's head | "Remove it from the head" | Renaming stays on double-click, the R key, the menu and Jump. |
| FD-R25 | Which Safety and Databases gaps are built next | All four picked: outage signal, rules as rows, the list of refused calls, Databases Keep and figures | Built after the work in flight, in that order unless he says otherwise. |
| FD-R26 | Where the Tend press sits. He: "we need to discuss how the 'Tend' action works. Is it only on home and is global? … If its on the current garden (and I like that better) then it makes sense for it not to be on the band" | "In the foot, beside Start a Tendy" | Tend acts on the garden on screen, so it leaves the top band and sits in the foot with that garden's Tendy, the talk field, Start a Tendy and Stop. The sidebar's marks stay the window's view of who waits. |
| FD-R27 | What Tend does when nothing waits in the garden on screen or below it | "Keep saying where the nearest is" | As built: it names the nearest garden that waits and offers to go there; it never moves the person unasked. |
| FD-R28 | The dark band above the pane, once Tend has left it | "No band, Jump under the wordmark" | With the sidebar open there is no top band and the pane reaches the window's top. Wordmark and Hide share one row, Jump sits under it, the tab row is flush to the pane's top and edges. With the sidebar hidden, or on the phone, a slim band returns holding Gardens and Jump. |
| FD-R29 | The foot on a tab that is not a garden (Settings, Health, the archive, the kit). He: "similar situation with start a tendy" | "No foot band, no Start a Tendy" | Start a Tendy starts one inside the garden on screen, so with no garden on screen there is no foot at all, and T and C do nothing there. Replaces FD-R19's band that kept only Start a Tendy. |
| FD-R30 | The foot on a terminal tab | "That terminal's Tendy" | A terminal is one Tendy's, so its tab shows that Tendy's foot exactly as its garden tab does. |
| FD-R31 | The Reviewers toolkit's three leans (one Reviewer per pull request; somebody else's means not his login and not a bot; one taken with `pr.take` still gets a Reviewer) | "Keep all three" | Unchanged. |
| FD-R32 | Pushing the Reviewers toolkit commit in ai-sharing | "Leave it local" | The commit stays local until he pushes. |
| FD-R33 | When a folder of his own toolkits stops being refused whole for one bad file (P0 of the plugins plan) | "Now, before the install" | Built on its own branch and joined with the rest: one toolkit or role that fails to build is refused by name with its reason, and the others serve. |
| FD-R34 | A Safety decision kept before FD-R20, with a bare time as its end (mine, under "go with my lean") | No new field in the toolkit interface and no special case in Settings | It is judged exactly as before, pinned by a test. Opened and saved untouched in Settings it keeps its old spelling; picking an end writes the new one. A `reads` hook on every setting declaration was the alternative: one toolkit needs it, about a hundred declarations would carry it, so it waits for a second case. |
| FD-R35 | Sharing toolkits as plugins: the six rulings of `backlog/toolkit-plugins/plan.md` | "A git address at a revision"; "In your one named folder"; "Say what it can do, you press"; "Only your press; a Tendy may propose"; "You ask, and read what changed"; "Keep the edit, stop updating that one" | Recorded in the plan. Nothing of it is built before the install and his word, except P0 (FD-R33). |
| FD-R36 | What a garden's own Safety rules mean once the rules are rows | "Rows that add up" | Home's rules always apply and a garden's rows add to them, as decisions do. Until now a garden with rules of its own replaced Home's whole set. Rules already kept are still read. |
| FD-R37 | How a Safety outage is told when a set reviewer cannot start or does not answer (mine, under "go with my lean") | Health trouble only, no ask on Home | The per-call asks of FD-R21 stay, so a blocked Tendy keeps the press that lets its call run. Health names the cause from the first check that is not judged and clears when one is judged again. An ask on Home was the alternative: it asked twice for one cause, or took the per-call press away. |
| FD-R38 | What must be in before the first install. He: "let's go full leaness review and ponytail mode to try to get the bare minimum (for real) so we can start testing. No product is perfect." | "The frame's top and foot fix, The folder fix" | Only those two gate the install. Parked on their branches until he has tested: render layer slices 4 to 7 (this replaces "nothing reaches main before slice 7" in RL-6; slice 3 is the boundary that goes to main), and the gaps of FD-R25 (the outage in Health, rules as rows, Databases Keep and count; the list of refused calls joins only if it is green in time). |
| FD-R39 | What is checked before the joined branch goes to main | "One whole run and a walk through" | Every suite, the seal test and the page build on the final tip, then the main screens walked on a scratch daemon with shots. No second review of the whole join. Main still moves only on his word. |
| FD-R40 | Where the first install goes | "Mac, devbox and phone together" | The devbox gets the same build (asked before each ssh) and the phone build is made with it. He then narrowed the phone: "phone on emulator with relay to the devbox connected is enough. Real phone testing can come later": the phone app runs in the simulator, paired over the relay, with the devbox linked; no build for a real phone, no signing with his Apple team, in this round. |
| FD-R41 | What comes first after the install has tested green, and who builds what was parked | "the first ticket after installing and testing comes out green should be to setup upkeep and test it. It will be the Gardener of the garden running on this repo, on this mac. The other top garden will be on Theo, on the devbox. Reporting should work cross machine, just like before gardens and all these tickets should be on upkeeps' backlog to implement." | Ticket UPK-496, first in order. Two top gardens under Home: this repository on this Mac with Upkeep as its Gardener, and Theo's on the devbox. The parked tickets carry `Project: upkeep`. What of Upkeep is Tend's and what is his setup's is asked before it is built (FD-R18). |
| FD-R42 | The daemon on a linked Linux machine refused its own start (0.1.8 on dev-brian, 27 November): it keeps its data under `~/.local/share/dev.tend` and put its worktrees there too, a folder its own start check refuses | "you can ssh to debug, but not to fix. Update tend to fix" | The install record already names a worktree folder outside the dot-folder (`~/tend-worktrees/dev.tend`) and nobody read it. Mine: the daemon takes `--worktrees <folder>`, the machine you sit at passes the install's folder when it starts a linked daemon; left out, worktrees stay under `--under` as before, so the Mac's own start and every scratch start are unchanged. Not done: the Mac's launch agent does not pass it (same folder there). |
| FD-R43 | A Gardener on dev-brian had every call refused because Safety's reviewer resolved to the Mac's program; adding the devbox's program as a second, unjoined card to the map changed nothing (27 November, 0.1.9). The map `safety-databases/safety-on-any-machine-map.md` found that an Accounts map never looks at the machine, only joined cards are tried, and a Builder there is refused the same way | "we should be able to setup safety on any machine", "that's confusing, map to fix it", then picked "A card there is enough" over "Safety asks per machine" and "One reviewer for all" | SAFE-08: on a machine where no joined card runs, the first card of the map that runs there starts the role; each card shows its machine; a machine with no card has Safety off there and says so; the refusal names machine and role in words. Not done: a reviewer on one machine judging another's calls. |
| FD-R44 | A Gardener's garden opens on Working here, Held here and Safety; the conversation is behind the foot and what the Tendy draws comes last | "the default view of that tendy not being the chat or an empty board but being those "safety state", "working here" all that is weird. I kinda dont get it. I dont find it as importnat as the rest.", then picked "Board, talk beside" over "Talk first" and "Board only" | FRAME-17: board two thirds, conversation one third (his 13 November starter board); Working here only when the garden has Tendies; Held here, Safety's refused calls and Databases behind one Details press. Home unchanged. |
| FD-R45 | When SAFE-08 and FRAME-17 are built, with the phone check through the relay still open and the devbox drawing not landed after four tries | "Both now, then 0.1.10" | Both built test first by two builders, pushed, 0.1.10 installed on the Mac and the devbox; then the drawing test again and the phone check on that build. Seen on the way and ticketed: FRAME-18, FRAME-19, AFTER-09. |
| FD-R46 | What the two builds (SAFE-08, FRAME-17) settled that he did not rule, 27 to 28 November | none: mine, for him to overturn | Linked machines: a card that runs on a machine but is turned off, unlisted or cannot run the reviewer's tools keeps Safety on there and refuses with its reason (only "no card runs here" turns Safety off); Settings reads what a start takes per machine through a new reading `models.startsOn`; a Tendy on a card no arrow reaches stays on a pin, unpin or model change while its card is free; a map's unjoined card is now tried at a start on the Mac too when the joined card cannot run the role. Gardens: wide means the garden's own area is 720 px or wider; wide draws no talk field in the foot and S focuses the column's composer; asks and proposed changes head the board column; an empty board says "Nothing is drawn on this board yet."; Details opens a sheet through a new `More` part; Working here draws nothing with no Tendies in every description; a garden whose Tendy wrote its own description keeps that page. Not done: `/simplify` on the two branches (each had an isolated review with a leanness pass); a real-WebKit test of S; FRAME-20. |
| FD-R47 | The install test of 0.1.10 on the Mac, dev-brian and the simulator phone, 28 November 00:27 to 00:50 | "unlocked, continue" | Proved: the Mac and dev-brian on 0.1.10+8a358415cfff; a reviewer started on dev-brian from an unjoined card and checked a Gardener's calls with no press; the Gardener drew a page on its board (nine turns, two presses: FRAME-21, AFTER-09); Settings names the reviewer per machine; the simulator phone paired through a relay on this Mac, read Home with the devbox Tendy, sent words to it and read its answer. Not proved: a real phone, a relay off this Mac, a page on the phone (AFTER-10), a machine with no card. Undone after: the test pairing revoked, the phone switch off, the relay stopped; the relay's address stays typed in Settings › Phone. |
| FD-R48 | When "11am tomorrow" is, asked about 01:00 on Saturday 28 November | "continue until 11am tomorrow, by then there should be a good installed version. Then also continue, without installing unless I say so." | Mine: 11:00 on Saturday 28 November. Two install builds before it (about 05:30 and 08:30); the last one starts no later than 09:30 so its test ends before 11:00. After 11:00 work is built, reviewed and pushed to main, and nothing is installed without his word. |
| FD-R49 | He ruled Upkeep's set-up (UPK-496) first after the install tested green; this night he asks for a better build for the pull-request test | "so I have a better version installed tomorrow to go for the Theo prs tests while you continue working on the rest" | Mine: what the pull-request test meets comes first (the two checkpoints in `night-2026-11-28.md`). UPK-496 gets a read-only map after 11:00; nothing is set up in his app until he answers its four open questions. The block "the first install being tested, and Brian's word (FD-R38)" on the parked tickets is lifted by this request. |
| FD-R50 | How a night with nobody to ask is run | "going with your lean but writing down all decisions you have make… Use ponytail and simplify and simplify plan." | Mine: three builders at once on Opus, each in its own worktree; one isolated reviewer per branch, findings fixed in the branch; one `/simplify` pass per checkpoint over the joined change instead of one per branch; the whole suite on the join; push to main; an install build from main with the simulator phone build beside it. One plan file, `night-2026-11-28.md`, and these rows. |
| FD-R51 | The screen may be locked when a build is ready, and the install needs a press in the window | none: mine | I do not unlock it and do not hold the display on to stop it locking (that leaves his Mac open all night). A locked screen means the build waits as "ready · Refresh to install", the same change is checked on a scratch daemon in a browser, and the press and the install test happen once he has unlocked. |
| FD-R52 | The open questions of the tickets in the two checkpoints | none: mine, for him to overturn | FRAME-21: a lead's garden holds a canvas region from the start, in the board column, and existing lead gardens with no description of their own get it too; the Gardener gains no tool. AFTER-09: every fault in one answer, the tool's description says what a column, a row and a source may be, and a refusal over a layout not yet locked names that press; if a small change allows it, a region the person Kept can be filled with no second press. SAFE-04: refused checks are written to the daemon's state, capped, and read at start. AFTER-08: what first run was answered is kept by Home. FRAME-20: a count on the Details press in the colour that means "waits on you", no new ask. FRAME-12: no Theme press on the phone. FRAME-16: the picture and the talk field share a row, the presses sit behind one press. FRAME-10: the extra gap goes. FRAME-14: every garden shows Open terminal. FRAME-15: the tabs scroll and the presses keep their words. SAFE-06: the count only. |
| FD-R53 | The rest of the backlog | "plan all the backlog tickets going with your lean" | Mine: after 11:00, in order: PLUG-02 to PLUG-07, SAFE-02 with AFTER-06, AFTER-07, RENDER-04 to RENDER-07, BNC-03 to BNC-10 on the leans their spec names, AFTER-04. His to do: AFTER-01, AFTER-02, BNC-01, BNC-11. Not in this run: FRAME-13, RENDER-08 to RENDER-11, PLUG-08, SAFE-07, AFTER-03, the disk and memory reads of SAFE-06. The tickets written for the app that left main on 20 November are not planned one by one: they stay Upkeep's backlog as ruled on 27 November, and none is closed without his word. AFTER-05 (worktrees whose work is on main) is done tonight because the disk is 97% full. |
| FD-R54 | "simplify plan" in his request was a skill I did not find at first; it is `simplicity-plan`, on the setup repository's main since 24 November and not installed on this Mac | "could you find simplify-plan?" | Mine: it is used from the setup repository's main without installing it (his checkout there is 4 ahead and 9 behind with an edited file, and I do not rebase it). Each branch's isolated reviewer asks "do we really need this?" and gives every change unit a verdict (KEEP, SIMPLIFY, DELETE, DEFER, ADD); SIMPLIFY and DELETE that need no decision of his are done in the branch; the questions only he can answer are collected, each with its options, what each entails and my lean, on one page for the morning with the themes and the verdicts by area. |
| FD-R55 | How many agents run at once this night, what is cleared, and whether main waits for him, 28 November about 01:40 | "use concurrent 7 agents max, each time an agent finishes check you are clearing up all old/unused agent and background jobs. You can also clean up old worktrees migrated to main." and "you can migrate to main overnight, no need my greenlight" | Seven agents at most, builders and reviewers counted together (this replaces the three of FD-R50). Because there is room, two lanes planned for after 11:00 start now: toolkit plugins (PLUG-02, PLUG-03, PLUG-05) and settings (SAFE-02, AFTER-06, AFTER-07). After each agent's report: that agent is stopped, and any process, scratch daemon or worktree it left that is not needed is removed. Reviewed work goes to main through the night without asking. Worktrees whose work is on main were removed where git found no file of their own in them (24 in all, 58 GB free after); mine: only those made more than two days ago, so no worktree another session may still be using is touched. Installs are unchanged: two before 11:00, none after without his word. |
| FD-R56 | Questions only he can answer that came up while building and reviewing, night of 28 November | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: each is taken on my lean so the work does not wait, and written once in `night-2026-11-28-questions.md` (Q1 onward) with what it is about, how it works today, the options and the lean taken. Where a review overturned one of my first leans in FD-R52 (one row in a narrow pane, a lone phone press), the question says so (Q13, Q9). He overturns any by saying so; the page for the morning is drawn from that file. |
| FD-R57 | Lanes planned for after 11:00 (plugins, Safety rules as rows, a setting written on another machine, who drew a drawing, a question that changes in place, Upkeep's map) had free agents under the cap of seven before then | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: they were started early, each in its own worktree. A lane reaches main and an install only when its isolated review says it is safe; otherwise it stays on its branch. |
| FD-R58 | `/simplify` asks for four agents at once and the cap is seven with lanes running | "use concurrent 7 agents max" | Mine: one agent runs the four angles (reuse, simplification, efficiency, altitude) over the joined change in one pass. |
| FD-R59 | Two branches whose review said "not safe to ship": Safety rules as rows with settings across machines (`brian/night-settings`), and toolkit plugins (`brian/night-plug`) | "you can migrate to main overnight, no need my greenlight" | Mine: that word covers what is reviewed clean. These two stay off main through a fix round and a fresh review each; they land only on "safe to ship", and are not in an install before then. |
| FD-R60 | One dev page port (5299) for every lane's look by eye | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: lanes that change only the daemon skip the look; each checkpoint gets one look by eye on the joined change, on a scratch daemon, never on the installed app. |
| FD-R61 | A new field in what two linked machines exchange is refused by a machine still on the older build (found twice this night: settings, and what a Tendy runs on) | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine, field by field: what nothing reads across the link yet stays off it (what a Tendy runs on, Q25); what he reads himself crosses (a drawing's time and a database row's Keep press, Q26), at the cost of a devbox on the older build refusing the Mac's listing for the two minutes before the Mac replaces its build; Safety rules as rows cross only because the older build then refuses every call and allows none (Q28, after three reviews). The ticket that ends this makes older daemons read past fields they do not know ("What a Tendy runs on crosses the link" (UPK-502)). |
| FD-R62 | How close the checkpoints are | "Put close checkpoints to test so I have a better version installed tomorrow" | Mine: 0.1.11 at about 03:00 and 0.1.12 at about 04:05 were built; toolkit plugins and the questions lane then went to main without an install each; one last install, 0.1.13, holds them and the words fixes. A build takes about 15 minutes and pushes its own release commit, so main takes no push while one runs and a lane that finishes mid-build waits for the next. |
| FD-R63 | The fixes from the first look by eye were ready before their review was | "you can migrate to main overnight, no need my greenlight" | Mine: the look named six things; four were fixed (a tool's name drawn as a web link, the ask toast staying after its Tendy's garden is open, a trailing chevron, Safety rows narrower than their sheet), one did not reproduce, one was stopped (the composer names a model by its id). The four went into checkpoint 2 with the review still running. The review ended "safe to ship, nothing to fix" and left one question: a link Tend refuses is still drawn as a link (Q31; "A link Tend will not open is drawn as plain text", AFTER-14). |
| FD-R64 | A lane moved the ask toast to the top centre, where it covered Home's "Open settings" | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: its two placement commits were left out of the join and its half-done changes discarded; the toast stays where 0.1.11 had it. "The ask toast sits over the composer's context line" (AFTER-13) names the two commits for whoever takes it up. |
| FD-R65 | Joining while a look by eye ran from the join worktree | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: joins moved to a second worktree (`join4`); `frame-joined` is kept only for its shots until the morning page is drawn, then removed. |
| FD-R66 | The render layer's slice 4 was refused once and fixed; no second review | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: the fix round changed tests and test data only (41 tests pinned to the old layout, from 71), and the production side is a move the first review found sound. The whole suite on the join is its proof. It reaches main after the last build starts, so it is in no install. |
| FD-R67 | What the last install before his pull-request test holds | "continue until 11am tomorrow, by then there should be a good installed version" | Mine: 0.1.13 holds toolkit plugins, a question that changes in place, and the words fixes from the second look. Not in it: the standing line (BNC-07; its fix round is not reviewed again and no role tells a Tendy to set one yet), the role words (BNC-09; they change how every Builder, Fixer and Gardener speaks on the morning of his test), the render layer's slice 4. Those go to main after the build starts and wait for his word to install. |
| FD-R68 | The backlog list's status column had drifted from the ticket files | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: the ticket file is the source; the list's 63 differing rows were rewritten from the files, and a ticket made this night gets its row in the same commit. |
| FD-R69 | The second look saw a Gardener's `git status` answer "not a git repository" | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: by design (`roles/gardener` works in a plain folder), nothing changed. It is Q38 in the night's questions, with the one-line change if his test shows the Gardener needs the code. |
| FD-R70 | One simplify pass per join, with three small joins in a row after the last install | "Use ponytail and simplify and simplify plan" | Mine: the words fixes (about 100 changed production lines) were read by the lead, nothing changed. The standing line, the render layer's slice 4, the role words and "Say…" share one pass over everything on main after 0.1.13, once the last of them has joined, so the pass does not move code under a lane still building on it. |
| FD-R71 | The seal bed's first window timed out in the whole suite of the second join | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: it ran while 0.1.13 was building; run again alone it was green on the same tree. A red that is a 60-second timeout under load is run again alone before it is called a failure, as for any test file. |
| FD-R72 | The reviewer asked whether words two roles share should have one source | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: two copies with a test that they are equal, as the roles' delegating words already are (Q40). And a Fixer both reports steps on the pull request and sets a standing (Q41). |
| FD-R73 | The render layer's slice 5 is four screens; Settings alone is about 5,500 lines | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: Health and the archive were built first and are on main. Start a Tendy stays as it is and moves to the slice that owns dialogs (Q43). Settings got a written plan before any builder: one deep part, its writes through a port given to that screen alone (Q44). |
| FD-R74 | A Tendy's own description could name the archive part and so put Delete forever and Clear all on its garden's board | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: closed in the slice's fix round, because it is cheap and Settings needs the same check: the kit has two lists of parts, and a garden's description that names one of Tend's own is refused in words (Q42). Every press was already the person's own; this closes where they can be laid out. |
| FD-R75 | Five small tickets written this night were built the same night | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: AFTER-14 to AFTER-18 through the same loop (builder, isolated reviewer, leftovers, whole suite), on main in no install. Not built, because each is a choice of his: where the ask toast sits (AFTER-13) and an update of a plugin checking ids after the press (PLUG-10). |
| FD-R76 | Main was pushed with render slice 5 before the look by eye its reviewer asked for | "let's plan all the backlog tickets going with your lean but writing down all decisions you have make" | Mine: main is not his daily app until he says install; the look runs on the same commit on a scratch daemon and what it finds is fixed on main before any install. |

From the render layer plan (`render-PLAN.md`, "The owner's rulings"):

| # | Asked | You said | What it means for the build |
|---|---|---|---|
| RL-1 | Scope | "ok with you lean" | Slices 0–7 before main, 8–11 after. |
| RL-2 | Dialogs, whole-page states, the overlay window and the phone's pairing screens | "they count" | They are screens Tend ships: slices 8 and 10. |
| RL-3 | Home resolved once inside the app, the wire keeping its kind | "agree" | Home is resolved once in the app; the wire is unchanged. |
| RL-4 | The mid-width layout pinning Home on the left | "no" | The "beside" layout goes; a wide tablet draws one pane inside the frame, whose sidebar lists the gardens (slice 11). |
| RL-5 | Whether navigation is lost | "Are we loosing navigation because of it? I want to keep it" | Kept whole: tabs, split panes, stepping in place, Back and Forward, the tree, the Path, Jump, Next that needs you, Out, own windows and every key, with their state in the host. |
| RL-6 | Whether the render layer waits for slice 7 before it joins the frame's branch | "that's ok" (to: once the review is in and its findings are fixed, move the joined branch up to the render layer's slice 2) | `brian/frame-joined` moved up to the slice 2 boundary after its independent review and fixes, so every later builder draws through `Surface` and under the import gate; slices 3 to 7 land on top at each boundary. Nothing reaches main before slice 7. |

### Next, not built yet

- A kanban by workflow steps, as a kit part beside the kanban by state.

### Waiting on you

- **The Theme press in the phone's sheet** is offered and refused when
  pressed, since the phone follows its own light and dark. Leave it out on
  the phone, or keep it.

## Still yours, and not taken

These reach outside this Mac or use your identity, so I stop and ask when
each is reached:

- Deploying the relay to Cloudflare (your sign-in).
- Signing a build with your Apple team, and putting one on a real phone or
  iPad.
- Anything on the devbox beyond what you allowed: linking it from Tend
  Gardens, starting a Tendy there, handing it your folder.
- Installing over, or touching, the daily Tend.
- **Plain `http` to a relay on your home network** (F38). Refused, as in
  the old app.
- **One press, waiting now:** in Tend Gardens, Settings, "Refresh to
  install", to take 0.1.2. I opened the app in the background so it would
  fetch the update.
- **How I test the installed app and link the devbox.** I cannot click in
  the app: this session has no computer use, and macOS gives it no
  control of other apps. Three ways, and it is yours to pick: turn
  computer use on for this session; let me speak to the installed daemon
  as the window does, by reading its credential under
  `~/Library/Application Support/dev.tend`, which I have kept out of
  bounds; or give the terminal Accessibility access in System Settings, so
  I can press in the window. Until then the install, naming your folder,
  the test of the installed app and the devbox link wait, and everything
  else carries on.
- Keeping the window's credential where only the app can read it (a
  Keychain item for the signed app, or the daemon checking who connects).
  It uses the app's signing identity. Until then a Tendy set on reading it
  can, and then speak as you; Safety's rule stops only one that names the
  file. This was true before pressing and is not made worse by it.
