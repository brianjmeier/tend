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

## The review loop (LOOP-1 to LOOP-3)

Built, reviewed by an agent that did not build it, and being fixed. It
stays off `main` until after the install (W7).

| # | Decided | Over | Why | To change it |
|---|---|---|---|---|
| L1 | A Reviewer's verdict on a pull request is posted on GitHub as a comment that says the verdict, never as an approval or a request for changes. | Posting it as an approval, as first built. | Tend has one GitHub token, yours. An approval posted with it is your approval to GitHub's branch protection and to your colleagues, given by an agent. GitHub also refuses to approve one's own pull request, which is every pull request a Builder opens. Tend's own merge rules never counted it. | One word in `toolkits/pr/reviewing.ts`, if you want a Tendy's reading to count as yours. |
| L2 | A Reviewer is started on a pull request only of the repository its garden works in. | Any pull request the token can reach. | Otherwise a Tendy could post as you anywhere you have access. | One check. |
| L3 | The loop's letters and role changes reach a Tendy as from Tend, naming no Tendy. | As from the head of the garden, as first built. | A Builder that answers a letter "from the head" wakes the head, and your ruling is that the head takes one turn and forgets. | Contained where a toolkit's code sends a letter. |
| L4 | A review is for the work the Reviewer read. A verdict on work that changed since is refused, and the Reviewer reads again. | Applying the verdict to whatever is newest. | A Builder that hands in twice would get the second, unread work approved and its pull request marked ready. | None. |
| L5 | A hand-in names its pull request in a field of its own, or says there is none. Approved work with no pull request tells you once that it was approved. | Reading the first link out of the Builder's words; saying nothing. | A hand-in that mentions another pull request first got that one marked ready. | None. |
| L6 | The Reviewer keeps `garden.peers` and can start a Tendy beside itself, as every role can. | Taking those from the Reviewer too. | The plan says `garden.peers` stays; only its mail was to go. A Tendy it starts could write to the Builder, so the wall is against a careless Reviewer, not a determined one. | A ruling of yours; then one line in the role. |
| L7 | A Reviewer's read of the work goes to Safety's reviewer, as every read does. | Passing it by rule. | Your ruling of 15 October: no read skips the checker. It costs one more model call per review. | One line in `toolkits/safety-rules/judging.ts`. |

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
| F34 | A pairing link is not trusted. With no pairing kept, a link pairs at once and the screen names the relay it paired through. With one kept, a link never replaces it by itself: the app says one arrived and offers "Pair with this instead". | Pairing with whatever link arrives. | Any web page or app can ask iOS to open a `tend-gardens://` link, so a link could swap your Mac for someone's relay and daemon. | One screen. |
| F35 | The shell is on `main` before the page knows it is on a phone, so the app today shows "The daemon is not reachable". | Holding the shell until the pairing screen lands. | Nothing ships the phone app, and PHONE-9 needs both. | None needed. |
| W10 | Tend Gardens 0.1.2 is published from the install checkout and pushed, with the tag `gardens-v0.1.2`. Your app takes it when you press "Refresh to install" in its Settings: with the app already in Applications an install only publishes, and I cannot press in the app. | Removing the app and installing it afresh, which needs no press. | Removing your app to save one press is the wrong trade. | Say so and I do it that way. |

## Still yours, and not taken

These reach outside this Mac or use your identity, so I stop and ask when
each is reached:

- Deploying the relay to Cloudflare (your sign-in).
- Signing a build with your Apple team, and putting one on a real phone or
  iPad.
- Anything on the devbox beyond what you allowed: linking it from Tend
  Gardens, starting a Tendy there, handing it your folder.
- Installing over, or touching, the daily Tend.
- **One press, waiting now:** in Tend Gardens, Settings, "Refresh to
  install", to take 0.1.2. I opened the app in the background so it would
  fetch the update.
- **How I test the installed app and link the devbox.** I cannot click in
  the app: macOS gives this session no control of other apps. Two ways,
  and it is yours to pick: let me speak to the installed daemon as the
  window does, by reading its credential under
  `~/Library/Application Support/dev.tend`, which I have kept out of
  bounds; or give the terminal Accessibility access in System Settings, so
  I can press in the window. Until then the test of the installed app and
  the devbox link wait, and everything else carries on.
- Keeping the window's credential where only the app can read it (a
  Keychain item for the signed app, or the daemon checking who connects).
  It uses the app's signing identity. Until then a Tendy set on reading it
  can, and then speak as you; Safety's rule stops only one that names the
  file. This was true before pressing and is not made worse by it.
