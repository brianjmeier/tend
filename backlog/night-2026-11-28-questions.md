# Questions for Brian from the night of 28 November (each with the lean taken)

## Q1. What stops first run from asking again (AFTER-08, lane night-home)
- New in this run. Today (0.1.10) "answered" lives in the window, so every new window asks again until a program is added.
- A new Home already writes its Safety choice ("Lets every call through") when it is started (c92d26117b, on main, deliberate), so "Safety was chosen" cannot mean "first run was answered".
- (a) Stop writing that choice at start; first run's own write marks it answered. Smallest. Costs: between Start and the answer Settings would read "Reviews each call" with no reviewer set, which is not true in effect.
- (b) Home keeps one setting "first run was answered", written by first run's last step. One more setting id; nothing else changes.
- Taken: (b). Evidence: `apps/app/src/use-set-up.ts:31`, `apps/daemon/src/compose.ts:723`, reviewer's verdicts in `night-home-VERDICTS.md`.

## Q2. Two of your toolkits with one id (PLUG-03, lane night-plug)
- On main today (PLUG-01): both are refused at load.
- Built first tonight: "the one that was there keeps serving", remembered only inside one run of the daemon, so after a restart both were refused and a toolkit that worked broke by itself; the Mac and a linked machine could disagree.
- (a) The lock file decides which one serves: same on every start and machine; hand-made copies are still both refused.
- (b) Both refused at load, always; installing a plugin refuses a clashing id before it writes anything (PLUG-06).
- (c) Keep the in-run memory: breaks on a restart.
- Taken: (b). Evidence: `apps/daemon/src/registry/index.ts:167-190`, `apps/daemon/src/loader/index.ts:214`.

## Q3. Where a toolkit says which interface number it was written for (PLUG-02)
- New in this run.
- (a) An export in each toolkit file, as first built: optional and untyped, a misspelling claims nothing.
- (b) Only a plugin says it, once, in its `plugin.json`; the lock line carries it; your own toolkits make no claim.
- (c) A required field on every toolkit: touches 279 calls and refuses your existing toolkits until edited.
- Taken: (b), plus a test that fails when the SDK's surface changes without the number going up.

## Q4. Does Keep on a proposed board region mean "lock it now" (AFTER-09, lane night-board)
- On main today: Keep is a highlight in the page that never reaches the daemon; only "Lock layout" makes a kept region one a Tendy can fill.
- (a) Leave it: two presses; the refusal now says to press "Lock layout".
- (b) Keep locks that one proposal at once: a new daemon act; "Lock layout" stays for the rest.
- Taken: (a). A lead's garden now starts with a canvas, so the two presses are only met when a Tendy proposes a second region.

## Q5. Lead gardens that already have a stored board get no canvas (FRAME-21, lane night-board)
- A garden's board is stored once it differs from the starter: a layout you locked, or a proposal still waiting. Those gardens keep their board when the starter gains a canvas.
- (A) Leave them; a Gardener there that tries to draw is told to propose a canvas and that you press "Lock layout".
- (B) A one-time migration adds the canvas to stored lead boards where its space is free: about 15 lines and a test; it changes layouts you locked.
- (C) A stored board with no proposals falls back to the starter: loses layouts locked on purpose.
- Taken: (A). Evidence: `apps/daemon/src/boards/index.ts:165`, `packages/tend/src/press.ts:125`. On your installed app "Devbox check" already has a canvas you locked.

## Q6. The program, model and effort press in the composer: one line where there is room? (FRAME-18, lane night-talk)
- On main the press is capped at 320 px wide and cut its words with an ellipsis. Tonight the words wrap instead.
- (a) Drop the cap: one line wherever the row has room, two only when it has none; the composer's foot gets wider.
- (b) Keep the compact press: it wraps at 320 px even in a wide panel.
- Taken: (a).

## Q7. Many asks above the conversation in the narrow talk panel (FRAME-19, lane night-talk)
- New finding: three ask cards in a 600 px tall window squeezed the conversation to nothing.
- (a) What sits above the conversation takes at most half the panel and scrolls in its own box.
- (b) The conversation keeps a minimum height and the whole column scrolls.
- Taken: (a): the composer stays whole and in place.

## Q8. Should a page a Tendy drew cross to the phone? (AFTER-10, lane night-phone)
- On 0.1.10 the phone showed a red "This is done on the Mac." where a page belongs. Tonight the place is empty and says nothing.
- (i) Keep pages withheld from the phone, as now.
- (ii) Let them cross: `boards.page` joins what a phone may call (`packages/protocol/src/phone.ts:39`; the door and the wire follow). A words page has no script. A scripted page runs with scripts allowed and no network by its policy, but WebRTC escapes that policy and the page inherits the phone page's own policy, so it needs a check in the phone's real web view; its `tend.tell` would be refused unless that call crosses too.
- (iii) Only words pages cross (no script): the safe half of (ii).
- Taken: (i) for tonight. My lean for a ticket: (iii) first.

## Q9. A phone foot whose Actions sheet would hold one press (FRAME-16, lane night-phone)
- Taken: a lone press sits in the foot in place; two or more go behind Actions.

## Q10. A garden that kept its own Safety rules in the older shape (SAFE-02, lane night-settings)
- On main a garden's own rules object replaces Home's for that garden. SAFE-02 makes Home's rules always apply and a garden's rows add to them.
- Stacking an old garden object on Home's can loosen it: Home allows `git *`, the garden's object holds only `ls`; `git push` went to the reviewer before and would be allowed.
- (a) Stack at once. (b) An old garden object keeps replacing Home's until you save that garden's rules again; then it is rows and adds.
- Taken: (b). Nothing you saved judges more loosely than before.

## Q11. How your existing rules show in Settings (SAFE-02, AFTER-06)
- First built tonight: the old object as one row titled by its JSON, not editable. Worse than the JSON box on 0.1.10.
- (a) That row. (b) The old object shows as the rows it means and the first save writes rows (the declared read AFTER-06 asked about). (c) A plain-words row "Rules kept in the older shape", still not editable.
- Taken: (b).

## Q12. Two machines on different builds (AFTER-07)
- First built tonight: the link's answer gained a field, so an older and a newer machine would hang each other's calls with the link still showing "up": about two minutes at every install, and for good with a machine updated later.
- (a) Every machine must run the same build, with words when they differ. (b) The wire stays as it is.
- Taken: (b).

## Q13. A pane too narrow for its tabs and its presses (FRAME-15, lane night-waits)
- On 0.1.10 the presses wrap onto a row above the tabs. My first lean (the tabs scroll, one row) failed when built: the three presses alone need about 400 px, so the whole strip scrolled and "Close pane" was hidden.
- (a) The presses drop to a row below the tabs: nothing cut, the strip is taller. (b) The presses fold into one "Pane" menu press: one row, a new menu. (c) Sideways scroll: one row, Close pane hidden.
- Taken: (a).

## Q14. Does a Databases row that failed count on the Details press? (FRAME-20)
- Counted now: a database waiting for room, and a listener's last failure. Taken: a failed row does not count.

## Q15. "First run" shows as a row on the settings pages (AFTER-08)
- The setting that remembers first run is an ordinary setting, so Settings lists it with a select ("Asks…" / "Answered"). It doubles as a way to run first run again. Keeping it off the page needs a new kind of setting. Taken: left as a row.

## Q16. The first save of a garden's older Safety rules changes what goes through (SAFE-02)
- A garden still on the older rules object replaces Home's. The first save turns it into rows that add to Home's, so a call Home allows and the garden did not list stops going to the reviewer.
- (a) Keep that (it is SAFE-02's end state: Home's rules always apply) and say exactly what the save does before it happens, in Settings and in an agent's write answer. (b) A saved garden can keep replacing Home's: a second mode to carry for good.
- Taken: (a).

## Q17. Which writes wait for the other machine's listing (AFTER-07)
- First built: every write that crosses machines (17 kinds: say, mail, comments, ask answers…) waited up to 10 s for the listing to catch up.
- Taken: only a settings write waits, as the ticket asks; the rest answer as on 0.1.10.

## Q18. Who may keep a held database from the idle take-back (SAFE-05)
- First built: any Builder could keep any database in its garden tree; one in Home's garden, every database on the machine.
- Taken: an agent keeps and stops keeping only its own; your press on a row does it for any. The Fixer gets the tool too, so a Builder turned Fixer can undo its own.

## Q19. Safety's trouble in Health: per machine or per garden, and what clears it (SAFE-01)
- First built: one trouble per machine, cleared by any judged check, so one garden's good check cleared another garden's outage that was still real; turning Safety off left it showing until a restart.
- Taken: per garden, cleared by a judged check in that garden or by turning Safety off there.

## Q20. Do kept databases count toward the most running at once (SAFE-05)
- Taken: yes, they run. A row waiting for room says how many of the running ones are kept.

## Q21. What an agent is told after it draws (BNC-08)
- First built: "The person sees this region on the board now…", false when nobody has the board open.
- (A) leave, (B) "This is drawn on the person's board: do not describe what it shows in your reply.", (C) say it only when a window has the board open (needs that fact from the link).
- Taken: (B).

## Q22. What the install sheet may promise about clashing ids (PLUG-06)
- First built: "none of your toolkits or roles has one of them", checked only against the ids the plugin's `plugin.json` lists. A plugin whose code defines another id would turn off your own toolkit of that id at the next load.
- Knowing what code defines means loading it, and no fetched code runs before your press.
- (a) Drop the promise. (b) Say what the manifest claims; after the press, check what the placed code really defines and undo the install, in words, if it brings an unlisted id or one you already have.
- Taken: (b).

## Q23. What Remove names before it deletes (PLUG-07)
- First built: only gardens whose "toolkits each role carries" setting names the plugin. A role of yours that carries it in its own tools would be refused after the removal.
- Taken: Remove names the roles whose own tools carry it, the gardens' settings that do, and the Tendies running today on a role the plugin brings.

## Q24. Which git addresses a plugin may come from (PLUG-06)
- Taken: https and ssh only. Other transports (an address like `x::…` runs a helper program found on your PATH) are refused in words.

## Q25. Does what a Tendy runs on cross between machines (UPK-498)
- What it is about: new this night. A toolkit's roster now says each Tendy's program, model and effort. First built, the field also rode in the listing the two machines exchange.
- How it works today: a daemon on main refuses a listing line with a field it does not know, so a Mac on the new build beside a devbox on the old one shows stale Tendies until both match (about 2 minutes where the Mac places the build, longer on a machine that only logs the difference). The four fields added before (troubles, components, holds, readings) went in the same way.
- Options: (a) ship the field across and accept the stale stretch at each update; (b) keep it off the link, so a toolkit sees program and model only for Tendies on its own machine; (c) first land "listing lines drop fields they do not know" on main, then add the field one install later, which makes every later field readable by an older machine and gives up exact checking of those lines.
- Taken: (b), with (c) written as a ticket. Same lean as Q12.

## Q26. A drawing's time crosses between machines (BNC-08)
- What it is about: new this night. A drawing now says who drew it and how long ago. The time rides in the listing two machines exchange, so a Tendy on the devbox shows its drawing's age on the Mac.
- How it works today: same shape as Q25. A devbox still on the older build refuses the Mac's listing from the moment the Mac is updated until the Mac replaces the devbox's build, about 2 minutes, and the devbox is being restarted in that stretch anyway. The Mac reads the older devbox's listing without trouble (a drawing without a time reads "time unknown").
- Options: (a) let the time cross; (b) keep it off the link, so every drawing by a devbox Tendy reads without an age on the Mac; (c) as Q25 (c).
- Taken: (a) for this one field, against Q25's (b). The difference: nothing reads "what a Tendy runs on" across the link yet, and you read a drawing's age yourself.
- The same goes for one more field found while joining: a database row's second press (Keep, SAFE-05) rides in a Tendy's readings, which cross the same way. Taken the same: it crosses.

## Q27. Home lists what waits on you beneath it (found by the look by eye)
- How it works today: a garden's "Needs you" lists its own asks and those of the Tendies it started. Home shows an ask from further down only as a line in the waiting colour on that garden's card ("Redwood asks: Go on?"); it has no "Needs you" list of its own for them.
- Options: (a) leave it: the card says it, and the sidebar marks the garden; (b) Home's "Needs you" lists every ask beneath it, however deep.
- Taken: (a).

## Q28. Safety rules while two machines run different builds (SAFE-02, AFTER-06)
- What it is about: new this night. Safety rules are now rows, and a garden's rows add to Home's. The older build reads rules only as one object.
- How it works in the stretch between the Mac updating and the devbox getting its build (about 2 minutes): a Tendy on the devbox whose rules come from the Mac has every call refused with "Safety judges nothing". Nothing is allowed that was not allowed before. The other way round (the Mac on the new build reading rules kept on a devbox on the older one) judges exactly as before.
- Options: (a) accept it: it refuses, never allows, and the devbox daemon is restarted in that stretch anyway; (b) hold the rows back until a build that reads both shapes has been on both machines for one install.
- Taken: (a), after three isolated reviews; the third said safe to ship.

## Q29. What an Update of a plugin checks after your press (PLUG-07)
- What it is about: new this night. Install checks, after your press, that the placed code defines exactly the ids its sheet listed, and undoes itself if not. Update does not: new code that defines an id one of your own toolkits or roles already has turns yours off until you press Remove.
- The Update sheet promises nothing about ids, so no sentence on it is false. The third reviewer judged this harmless for someone who installs his own plugins.
- Options: (a) leave it; (b) Update runs the same check and writes the old files back on a mismatch, about ten lines.
- Taken: (a), as a ticket.

## Q30. What an undone install may already have done (PLUG-06)
- What it is about: new this night. Between your Install press and the undo of an install that fails its check, the new code is loaded: it may already have run, a running Tendy whose role's tools changed may have been retired, and a linked machine may have been handed the folder.
- The sheet says the code runs with everything you can do. It does not mention the retired Tendy.
- Options: (a) leave it and keep the warning; (b) check the code in a second daemon process before the real one loads it: a new mechanism.
- Taken: (a).

## Q31. A link the conversation will not open (found by the reviewer of the look-by-eye fixes)
- How it works today, already so in the installed app: a markdown link whose destination Tend refuses (`javascript:`, `data:`, a bare `www.` name, a file name) is drawn looking like a link and opens nothing when pressed.
- Options: (a) leave it; (b) draw a refused destination as plain text, so nothing looks pressable that is not.
- Taken: (a) for the night, as a ticket; (b) is what the rule "a press does what it says" asks for.

## Q32. An ask's toast while its parent's garden is open (AFTER-13)
- What it is about: new this night. A toast now leaves once the asking Tendy's own garden is open. An ask from a Tendy is also drawn as a card in the garden of the Tendy that started it, and there the toast still shows, so it is said twice.
- Options: (a) leave it; (b) every garden that draws the ask's card counts as "in view" for the toast.
- Taken: (a), noted on the ticket "The ask toast sits over the composer's context line" (AFTER-13), since where the toast lives at all is yours to say.

## Q33. A question's new fields across machines and to the phone (BNC-03)
- What it is about: new this night. An ask now carries a version, what it holds up and when it goes overdue, and an answer names the version it answers.
- How it works while builds differ: a devbox on the older build refuses the Mac's listing once the Mac has one open ask from a Tendy; an answer from the newer build to an ask held on the older machine is refused on every press; a phone one build behind loses its data stream at the first ask. All three end when both machines and the phone run the same build. The other direction is sound: an ask kept by the older build reads as version 1 and can be answered.
- Options: (a) install both machines and the phone together and accept the stretch in between; (b) decoders for asks, answers and listings read past keys they do not know, about ten lines, which loosens the exact-record rule (the same change as Q25 (c)); (c) answers carry no version and a stale answer is refused by a hash of the question, a different design.
- Taken: (a). This is the fourth lane tonight to meet the same wall (Q12, Q25, Q26), so (b) is the one I would ask you to rule on first.

## Q34. An ask that names a page as its argument (BNC-04)
- What it is about: built this night, then taken out before it reached main. The card's press "The argument" opened the asker's tab, which the card's Open press already does; the page itself could not be reached, because a tab cannot open on a region yet.
- Options: (a) leave it out until a tab can open on a region; (b) ship the second press as built.
- Taken: (a); the ticket is back to todo and says what it needs first.

## Q35. A question that changes while you are typing an answer (BNC-03)
- What it is about: new this night. A Tendy can change its question in place. You may be half way through typing an answer when it does.
- First built: the card started over, wiping what you had typed; words typed in the composer went in as the answer to the new version.
- Options: (a) typed words stay, picks start over, and words typed for the older version are refused on Send in the same words as any stale answer, staying in the box for you to send again; (b) everything starts over on a change; (c) words always go to whatever the question is now.
- Taken: (a).

## Q36. Answering an ask without opening its Tendy (found by the render layer's slice 4)
- How it works today, already so in the installed app: on Home, on a lead's board and on the phone's first screen, an ask from a Tendy further down is one press that opens the asker; you answer in the asker's garden. The older garden layout, which no screen uses any more, let you answer on the list itself, and thirty-odd page tests still proved that.
- Options: (a) leave it: open, then answer; (b) the ask's card on a list takes the answer in place, as the older layout did.
- Taken: (a), and those tests are pinned to the older layout until it is deleted. For a lead with ten Builders asking, (b) saves a press per answer; it is the one I would look at during your pull-request test.
- Where the conversation is reached from: on a phone, in a narrow garden and in every Fixer's garden, the asker's conversation opens only through the foot's "Say something to …" press, so "open, then answer" is two presses there, not one.

## Q37. "Automations are off" on a garden whose setting equals its parent's (found by the same slice)
- How it works today, already so in the installed app: the line in a garden's head saying automations are off, with its Open settings press, shows only where that garden differs from the garden above it. A garden that is off like Home is shows no such line.
- Options: (a) leave it; (b) every garden whose automations are off says so.
- Taken: (a).

## Q38. A Gardener's program starts in an empty folder, not in its garden's repository (found by the second look by eye)
- How it works today, already so in the installed app: the Gardener role is declared to work in a plain folder (`roles/gardener/index.ts`, `worksIn: folder`), so its program starts in an empty folder Tend makes for it. Builders, Fixers and Reviewers start in a checkout of the repository. A garden's head shows the garden's repository, which for a Gardener is where its Builders' checkouts come from, not where it stands. In the look, a Gardener's `git status` answered "not a git repository".
- What it means for your pull-request test: a Gardener reads pull requests through its `pr` tools and starts Builders; it cannot read the code or run git from where it stands.
- Options: (a) leave it: the Gardener leads, the Builders hold the code; (b) the Gardener gets its own checkout as a Builder does, one line in the role, at the cost of a checkout per Gardener; (c) keep the folder and make the head say so in words, so the repository is not read as "works in".
- Taken: (a) for the night. If your test shows the Gardener needs the code to plan, (b) is the small change.

## Q39. A standing that has gone stale (BNC-07)
- What it is about: new this night, on its branch, not on main yet. A Tendy sets one line saying where it stands; lists show it in place of its last words, with its age.
- The case: a Tendy sets "Slice 4 is in review" and then works for three days without setting another. The list still shows that line, "3d ago", and hides everything it said since.
- Options: (a) a standing stays until the Tendy replaces it, and its age is what tells you it is stale; (b) a standing clears when the Tendy's next turn ends without a new one, so the last words show again; (c) newer last words replace a standing older than some time.
- Taken: (a), as the ticket words it ("one line that replaces the last"). The role words that tell Tendies to keep it current are the next ticket.

## Q40. Words two roles share are kept as two copies (BNC-09)
- What it is about: new this night, on its branch, not on main yet. The Builder and the Fixer are told the same thing about asking once and keeping their standing, word for word.
- How it works today: a role may not import from another role, and the check that guards this (`tooling/check-boundaries-roles.ts`) counts every folder under `roles/` as a role, so there is no place under `roles/` for words two roles share. The words that tell a Tendy how to start another Tendy are already kept as two copies for the same reason.
- Options: (a) two copies, with a test that fails when they differ; (b) the check lets a folder under `roles/` with no role in it hold shared words, which changes an architecture gate, the registry and the pack together.
- Taken: (a). (b) is worth it only when a third role needs the same words.

## Q41. A Fixer says each step twice, on the pull request and as its standing (BNC-09)
- What it is about: new this night, on its branch. A Fixer already reports each step of a fix round on the pull request (`pr.progress`). It is now also told to set where it stands after each step, which is the line every board above it shows.
- Options: (a) both: the pull request holds the round's plan, the board holds one line; (b) the Fixer's standing is set by code from its `pr.progress` step, so the agent says it once; (c) the Fixer is not told to set a standing.
- Taken: (a) for now. (b) is the one that follows "no model where an if can decide"; it is a small change in the pull-request toolkit and I would take it after your test shows what a Fixer's line reads like.

## Q42. Which parts a Tendy's own description may name (found by the review of the render layer's slice 5)
- What it is about: new this night, on its branch. Health and the archive became descriptions built from two new parts. A Tendy writes its own garden's description from the same set of parts.
- The case: a Tendy's description names the archive part. Its garden's board then shows every archived Tendy of every garden, with Restore, Delete forever and Clear all. The Tendy reads nothing new and every press is still yours, with its confirm; but a board an agent laid out now holds your destructive presses.
- Options: (a) allow it, as every part is allowed today; (b) some parts belong to Tend's own screens only, and a garden's description that names one is refused in words: two lists and one check, which Settings as a description will need for installing a plugin or keeping a key; (c) allow them in a garden but drawn read-only.
- Taken: (b), built in the slice's fix round.

## Q43. How a form's press leaves a description (RENDER-05, Start a Tendy)
- What it is about: Start a Tendy is a dialog with six fields and one Start press. As a description, its fields would keep their values in the renderer and the press would hand all of them over at once. Today a press in a description can only run one named act; nothing carries a form's fields out.
- Options: (a) a new required way out for forms at every place a description is drawn (four places); (b) one more kind of act, "submit this form", through the one press route that exists, offered only where Tend's own screens allow it, with secret fields refused by the check; (c) one typed question to the host per form.
- Taken: nothing built. Start a Tendy stays as it is and moves to the slice that owns dialogs (RENDER-08, after your rulings' "8 to 11 after main"). My lean for then is (b): one press route. The slice's builder and its reviewer both stopped at this question on their own.

## Q44. How deep Settings goes as a description, and how its writes leave it (RENDER-05, planned, not built)
- What it is about: Settings is the last screen of the render layer's slice 5: about 5,500 lines, seven tabs, some 35 different calls to the daemon. A plan was written this night (`/Users/brianmeier/dev/tend-worktrees/night-settings-desc-PLAN.md`); nothing is built.
- How it works today: one React page holds the tabs and the state they share (the garden picked, Home's settings read once, the machines' links polled from opening). Its rows are declared by the daemon at run time, so a fixed description cannot list them.
- How deep: (a) one part for the whole screen, as Health and the archive each are one part: one new part, nothing a person sees changes; (b) a part per tab under the kit's tabs: nine parts, a new rule for a part that only works inside another, and a change to tabs in every garden; (c) field by field: cannot be built, because the rows are not known until the daemon answers.
- How a write leaves it: (a) the Settings screen alone is handed the daemon's call, and the part belongs to Tend's own screens only (Q42), so no garden can reach it; (b) one typed question per call through the one route parts already use: about 33 new ones that only pass through.
- Taken for the plan: one part for the screen, and the call handed to that screen alone. Four small slices: page tests first, then the mechanical change, then the part, then the move. It starts after the small tickets land, because two of them change Settings.

## Q45. Home's head and foot both offer to say something to its Tendy (found by the third look by eye)
- What it is about: new this night, on main after 0.1.13. "Say…" was added to every Tendy's card and, for the board's own Tendy, to the board's head. Home's foot already has "Say something to Tendy", which opens the conversation on a desktop and is a field on a phone.
- How it reads: on Home, two places a few hundred pixels apart offer to say something to the same Tendy. They do different things: the head's sends one line and opens nothing; the foot's opens the conversation.
- Options: (a) leave both; (b) the head's "Say…" is not drawn where the foot already offers a field or press for the same Tendy, so only cards of other Tendies carry it; (c) the foot's press becomes the one-line field everywhere, and the conversation opens from the Tendy's name.
- Taken: (a) for the night, and it breaks your rule that nothing is said twice. (b) is a few lines; (c) changes the foot your ruling of 27 November placed.

## Q46. What a Tendy's card shows when it has set no standing (found by the review of the third look's fixes)
- What it is about: new this night, on its branch. A card on Home or on a lead's board now shows the Tendy's standing with its age. The first fix also showed the Tendy's last words when it had no standing.
- The case: a Builder with no standing ends a turn with a 30-line reply and a code block. Its card on Home would hold all of it: about 2,000 characters, newlines collapsed, markdown marks raw. Nothing is cut, and the card has no limit to its height.
- Options: (a) a card shows the standing when there is one, and what it showed before (the state words: "Idle · 12m · Home's machine") when there is none; (b) the first line of the last words with a press to read the rest, which cuts and must say so; (c) the whole last message, drawn as text with its line breaks, and cards of any height.
- Taken: (a). It is what the ticket says ("falls back to today's line"), a standing is at most 80 characters so a card stays bounded, and it is the thesis of a board in a chat's place. The side panel's row already showed the last words before this night and is left as it was.

## Q47. Details shows the standing while the conversation sits beside it (same review)
- How it works on main: Details blanks its line whenever the conversation is shown beside it, because the conversation already shows the last words. Since a garden opens on its board with the conversation beside, that is nearly always, so a standing never showed there.
- Options: (a) with the conversation beside, hide only the last words and keep the standing; (b) leave Details without a line there.
- Taken: (a). A Tendy is told not to repeat its standing in a reply, so the conversation does not show it.


## Q48. ⌘B "Hide or show the gardens" does nothing in any garden you see (RENDER-06, planned)
- How it works on main: the key hides the Gardens list of the old garden layout. Every garden a person sees is drawn from a description, where nothing reads that state, so the key does nothing and the list of keys still offers it. This was already so before this night.
- What changes now: the old layout is being deleted (your ruling: "That's ok, can be deleted"), so the key loses its last reader.
- Options: (a) ⌘B turns the frame's sidebar away and back, through the state the narrow layout already uses: about ten lines and a page test, and the key does what it says again; (b) the key and its state go, with two lines of the navigation tests; (c) leave it offered and dead.
- Taken: (a), as its own small step after the deletion, because your ruling for the render layer was to keep navigation whole and the sidebar is where the gardens are listed now. To overturn: (b) is a deletion.

## Q49. What a garden shows when its Tendy has no description at all (RENDER-06, building)
- When it happens: a role whose board names no toolkit, the board toolkit not loaded, or a Tendy on a linked machine with an older build. Every shipped role and Home get a description, so in practice you only meet it on a devbox that is behind the Mac.
- Today: the old layout, with regions in a grid and the seated Tendy with its tray.
- After: one fixed description Tend ships: the head with the Tendy's name and its strips, then the talk holding its asks, its layout proposals and every region of its board, stacked. The seated Tendy, its tray, "Talk to X" on a phone's list and the grid go with the old layout; on a phone the talk opens from the foot.
- Where it lives: in the app, because only the app sees the older-build case (that daemon sends no descriptions), and so that what a Tendy's first own description builds on does not change.
- Taken: as above. A look by eye at phone width follows the slice, and what it finds is fixed or written here.

## Q50. Two windows on one Tendy share its unsent lines (AFTER-26, on main, in no install)
- What it is about: new, on main since 28 November, in no install. A line that has not reached the daemon is now kept by the page, so a reload or an update no longer drops it without a word. It is kept per Tendy.
- The case: you open a Tendy in a second window while the first window is still sending a line. The second window finds the line among the kept ones and shows it as "Not delivered · The page closed before Tend answered", which is false for a few seconds, until the line's row arrives and clears it. Delete pressed there in that moment does nothing, because the first window still delivers the line.
- Options: (a) one place per Tendy, each window adding and removing only its own lines, and the false words for those seconds accepted; (b) one place per window: a line of a window that never reopens then stays until something sweeps it; (c) each line marked with its page, shown only once that page is gone: the page has no way to know which pages are open today, so it needs a new mechanism.
- Taken: (a). No line is lost and none is sent twice (the daemon drops a second send with the same id); what is left is a wrong sentence for a few seconds in a case that needs two windows on one Tendy in the same moment.

## Q51. What the program press says when the program could not be read (AFTER-26, on main, in no install)
- What it is about: new. Before, the press said "Choose a program" whenever the page had no good read of a Tendy's program, which was false after a daemon restart or while a devbox reconnected.
- Now: "Reading the program…" until the first answer. If the first read fails, the press says "Unknown program" and a line under it says "The program could not be read: why." If a later read fails, the press keeps the last program and the line says "The program was not read again: why."
- Options for the failed first read: (a) "Unknown program" on the press and the reason under it; (b) "The program could not be read" on the press and no line, which loses the reason on a phone; (c) both, which says it twice.
- Taken: (a). The words are yours to change.

## Q52. "Say…" on another Tendy's card stays; only the one under a garden's own name goes (FRAME-26, building)
- Your ruling: "Say… goes; S focuses the composer", because "Say is even redundant if it does the same as just typing in the chat."
- The case: Home's cards and a lead's board each carry "Say…" for a Tendy whose conversation is not on screen (FD-R70). That one does not repeat a composer you can see.
- Options: (a) only the press under a garden's own name goes; (b) every "Say…" goes, and speaking to a Tendy means opening it.
- Taken: (a). (b) is a deletion if you meant all of them.

## Q53. The canvas, the drawings and the comments: fifteen choices the five rulings left open (FRAME-23, FRAME-24, FRAME-27, planned)
The plan is `/Users/brianmeier/dev/tend-worktrees/night-framebody-PLAN.md`. Each line: the choice, what was taken, and the other way.
- Home's body: stays a column of cards, because its page holds lists and plots, not drawings, and FD-R44 left Home unchanged. Other way: Home on a canvas with its talk floating too.
- Board tabs and the tool island of the old desk: neither is built. A garden has one board, and the island held the person's own drawing tools, which no longer exist. Fit and zoom are the corner that has work. Other way: an island with nothing in it.
- A phone and a narrow pane: the canvas at every width; below 720 px the talk opens from the foot as today; one finger pans, two pinch. Other way: a plain column on a phone.
- Where you were on the canvas is not kept: it opens at the drawing's own size, top left, each time. Other way: kept per garden.
- The talk folded into the foot: one setting for the whole window, open at start, not kept across a reload. Other way: per garden, or kept.
- How a page of words and pictures (no script) gets its own size: read from the size its drawing declares (an `svg`'s width and height); a page that declares none takes the column's width. Other way: let Tend's own measuring script run inside such a page, which changes the promise that a words page runs no script at all. That is a security line, so it is yours.
- A drawing that changed while the garden was closed gets no outline on opening. Other way: the daemon keeps what you last saw.
- The turn's card of what it drew: words and a glyph ("Drew sketch on the board"), which lights and finds its region. The prototype shows a small picture; that needs a second sealed copy of every drawing. Other way: the picture.
- A spot cannot be chosen by keyboard; the keyboard comments on the page as a whole or on a block of a markdown page. Other way: arrow keys walking a crosshair.
- A proposed region's bar holds Keep and Drop, not Keep alone, so nothing you can do today is lost.
- A region with no title is named by the page's name as the Tendy wrote it ("sketch"). Other way: the word "Drawing".
- The word "new" beside an arriving drawing is left out: the outline says it.
- Comment only on regions that show a page. A list or "Working here" takes no comment in this round. Other way: a new kind of comment on a region, with a wire and daemon change.
- Asks and proposals sit on the canvas, first, where it opens. Other way: pinned over it, where they would cover drawings.
- Comments are still sent as one batch with one Send, so a review is one turn for the Tendy. Other way: each comment sent from its bubble.
