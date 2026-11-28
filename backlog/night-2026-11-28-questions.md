# Questions for Brian from the night of 28 November (each with the lean taken)

## Q1. What stops first run from asking again (AFTER-08, lane night-home)
- New in this run. Today (0.1.10) "answered" lives in the window, so every new window asks again until a program is added.
- A new Home already writes its Safety choice ("Lets every call through") when it is started (c92d26117b, on main, deliberate), so "Safety was chosen" cannot mean "first run was answered".
- (a) Stop writing that choice at start; first run's own write marks it answered. Smallest. Costs: between Start and the answer Settings would read "Reviews each call" with no reviewer set, which is not true in effect.
- (b) Home keeps one setting "first run was answered", written by first run's last step. One more setting id; nothing else changes.
- Taken: (b). Evidence: `apps/app/src/use-set-up.ts:31`, `apps/daemon/src/compose.ts:723`, reviewer's verdicts in `night-home-VERDICTS.md`.
- **Ruled 28 Nov:** "Its own setting". As installed. It also shows as a row in Settings (next question).

## Q2. Two of your toolkits with one id (PLUG-03, lane night-plug)
- On main today (PLUG-01): both are refused at load.
- Built first tonight: "the one that was there keeps serving", remembered only inside one run of the daemon, so after a restart both were refused and a toolkit that worked broke by itself; the Mac and a linked machine could disagree.
- (a) The lock file decides which one serves: same on every start and machine; hand-made copies are still both refused.
- (b) Both refused at load, always; installing a plugin refuses a clashing id before it writes anything (PLUG-06).
- (c) Keep the in-run memory: breaks on a restart.
- Taken: (b). Evidence: `apps/daemon/src/registry/index.ts:167-190`, `apps/daemon/src/loader/index.ts:214`.
- **Ruled 28 Nov:** "Both refused". As installed: the same on every start and every machine.

## Q3. Where a toolkit says which interface number it was written for (PLUG-02)
- New in this run.
- (a) An export in each toolkit file, as first built: optional and untyped, a misspelling claims nothing.
- (b) Only a plugin says it, once, in its `plugin.json`; the lock line carries it; your own toolkits make no claim.
- (c) A required field on every toolkit: touches 279 calls and refuses your existing toolkits until edited.
- Taken: (b), plus a test that fails when the SDK's surface changes without the number going up.
- **Ruled 28 Nov:** "Only plugins say it". As installed.

## Q4. Does Keep on a proposed board region mean "lock it now" (AFTER-09, lane night-board)
- On main today: Keep is a highlight in the page that never reaches the daemon; only "Lock layout" makes a kept region one a Tendy can fill.
- (a) Leave it: two presses; the refusal now says to press "Lock layout".
- (b) Keep locks that one proposal at once: a new daemon act; "Lock layout" stays for the rest.
- Taken: (a). A lead's garden now starts with a canvas, so the two presses are only met when a Tendy proposes a second region.
- **Ruled 28 Nov:** "Keep locks it at once". One press: Keep in the bar makes that region real immediately; "Lock layout" stays for the rest. A new daemon act.

## Q5. Lead gardens that already have a stored board get no canvas (FRAME-21, lane night-board)
- A garden's board is stored once it differs from the starter: a layout you locked, or a proposal still waiting. Those gardens keep their board when the starter gains a canvas.
- (A) Leave them; a Gardener there that tries to draw is told to propose a canvas and that you press "Lock layout".
- (B) A one-time migration adds the canvas to stored lead boards where its space is free: about 15 lines and a test; it changes layouts you locked.
- (C) A stored board with no proposals falls back to the starter: loses layouts locked on purpose.
- Taken: (A). Evidence: `apps/daemon/src/boards/index.ts:165`, `packages/tend/src/press.ts:125`. On your installed app "Devbox check" already has a canvas you locked.
- **Ruled 28 Nov:** "Leave them". As installed. Your "Devbox check" already has a canvas you locked.

## Q6. The program, model and effort press in the composer: one line where there is room? (FRAME-18, lane night-talk)
- On main the press is capped at 320 px wide and cut its words with an ellipsis. Tonight the words wrap instead.
- (a) Drop the cap: one line wherever the row has room, two only when it has none; the composer's foot gets wider.
- (b) Keep the compact press: it wraps at 320 px even in a wide panel.
- Taken: (a).
- **Ruled 28 Nov:** "One line where it fits". As installed. The composer's foot is wider in a wide panel.

## Q7. Many asks above the conversation in the narrow talk panel (FRAME-19, lane night-talk)
- New finding: three ask cards in a 600 px tall window squeezed the conversation to nothing.
- (a) What sits above the conversation takes at most half the panel and scrolls in its own box.
- (b) The conversation keeps a minimum height and the whole column scrolls.
- Taken: (a): the composer stays whole and in place.
- **Ruled 28 Nov:** "Half the panel, own scroll". As installed.

## Q8. Should a page a Tendy drew cross to the phone? (AFTER-10, lane night-phone)
- On 0.1.10 the phone showed a red "This is done on the Mac." where a page belongs. Tonight the place is empty and says nothing.
- (i) Keep pages withheld from the phone, as now.
- (ii) Let them cross: `boards.page` joins what a phone may call (`packages/protocol/src/phone.ts:39`; the door and the wire follow). A words page has no script. A scripted page runs with scripts allowed and no network by its policy, but WebRTC escapes that policy and the page inherits the phone page's own policy, so it needs a check in the phone's real web view; its `tend.tell` would be refused unless that call crosses too.
- (iii) Only words pages cross (no script): the safe half of (ii).
- Taken: (i) for tonight. My lean for a ticket: (iii) first.
- **Ruled 28 Nov:** "All pages cross". Scripted pages too, after a check in the phone's real web view; their calls back to the Tendy would need to cross as well.

## Q9. A phone foot whose Actions sheet would hold one press (FRAME-16, lane night-phone)
- Taken: a lone press sits in the foot in place; two or more go behind Actions.
- **Ruled 28 Nov:** "Lone press in place". As installed.

## Q10. A garden that kept its own Safety rules in the older shape (SAFE-02, lane night-settings)
- On main a garden's own rules object replaces Home's for that garden. SAFE-02 makes Home's rules always apply and a garden's rows add to them.
- Stacking an old garden object on Home's can loosen it: Home allows `git *`, the garden's object holds only `ls`; `git push` went to the reviewer before and would be allowed.
- (a) Stack at once. (b) An old garden object keeps replacing Home's until you save that garden's rules again; then it is rows and adds.
- Taken: (b). Nothing you saved judges more loosely than before.
- **Ruled 28 Nov:** "Replace until saved". As installed. An old garden object never gets stacked on Home's by itself.

## Q11. How your existing rules show in Settings (SAFE-02, AFTER-06)
- First built tonight: the old object as one row titled by its JSON, not editable. Worse than the JSON box on 0.1.10.
- (a) That row. (b) The old object shows as the rows it means and the first save writes rows (the declared read AFTER-06 asked about). (c) A plain-words row "Rules kept in the older shape", still not editable.
- Taken: (b).
- **Ruled 28 Nov:** "As the rows they mean". As installed.

## Q12. Two machines on different builds (AFTER-07)
- First built tonight: the link's answer gained a field, so an older and a newer machine would hang each other's calls with the link still showing "up": about two minutes at every install, and for good with a machine updated later.
- (a) Every machine must run the same build, with words when they differ. (b) The wire stays as it is.
- Taken: (b).
- **Ruled 28 Nov:** "Link stays up". As installed: the wire stays as it is; a devbox updated later keeps working where the records still match.

## Q13. A pane too narrow for its tabs and its presses (FRAME-15, lane night-waits)
- On 0.1.10 the presses wrap onto a row above the tabs. My first lean (the tabs scroll, one row) failed when built: the three presses alone need about 400 px, so the whole strip scrolled and "Close pane" was hidden.
- (a) The presses drop to a row below the tabs: nothing cut, the strip is taller. (b) The presses fold into one "Pane" menu press: one row, a new menu. (c) Sideways scroll: one row, Close pane hidden.
- Taken: (a).
- **Ruled 28 Nov:** in his words: "3 + dragging a tab around should also split aand open in its own window automatically. Dragging a tab to the side, splits. Dragging a tab outside, opens a new window with it." Option 3 was: on a narrow pane the pane's presses join the head strip's ⋯ menu.

## Q14. Does a Databases row that failed count on the Details press? (FRAME-20)
- Counted now: a database waiting for room, and a listener's last failure. Taken: a failed row does not count.
- **Ruled 28 Nov:** "Does not count". As installed: a failed row is shown in Details in words but does not raise the count.

## Q15. "First run" shows as a row on the settings pages (AFTER-08)
- The setting that remembers first run is an ordinary setting, so Settings lists it with a select ("Asks…" / "Answered"). It doubles as a way to run first run again. Keeping it off the page needs a new kind of setting. Taken: left as a row.
- **Ruled 28 Nov:** "Keep the row". As installed. Hiding it needs a new kind of setting that Settings does not list.

## Q16. The first save of a garden's older Safety rules changes what goes through (SAFE-02)
- A garden still on the older rules object replaces Home's. The first save turns it into rows that add to Home's, so a call Home allows and the garden did not list stops going to the reviewer.
- (a) Keep that (it is SAFE-02's end state: Home's rules always apply) and say exactly what the save does before it happens, in Settings and in an agent's write answer. (b) A saved garden can keep replacing Home's: a second mode to carry for good.
- Taken: (a).
- **Ruled 28 Nov:** "Home's always apply". As installed: after a save, a garden's rows only add to Home's, and the save says so first.

## Q17. Which writes wait for the other machine's listing (AFTER-07)
- First built: every write that crosses machines (17 kinds: say, mail, comments, ask answers…) waited up to 10 s for the listing to catch up.
- Taken: only a settings write waits, as the ticket asks; the rest answer as on 0.1.10.
- **Ruled 28 Nov:** "Only settings wait". As installed.

## Q18. Who may keep a held database from the idle take-back (SAFE-05)
- First built: any Builder could keep any database in its garden tree; one in Home's garden, every database on the machine.
- Taken: an agent keeps and stops keeping only its own; your press on a row does it for any. The Fixer gets the tool too, so a Builder turned Fixer can undo its own.
- **Ruled 28 Nov:** "Its own only". As installed. First built, any Builder could keep any database in its garden's tree.

## Q19. Safety's trouble in Health: per machine or per garden, and what clears it (SAFE-01)
- First built: one trouble per machine, cleared by any judged check, so one garden's good check cleared another garden's outage that was still real; turning Safety off left it showing until a restart.
- Taken: per garden, cleared by a judged check in that garden or by turning Safety off there.
- **Ruled 28 Nov:** "Per garden". As installed.

## Q20. Do kept databases count toward the most running at once (SAFE-05)
- Taken: yes, they run. A row waiting for room says how many of the running ones are kept.
- **Ruled 28 Nov:** "They count". As installed: they use the same room, and the waiting row says why there is none.

## Q21. What an agent is told after it draws (BNC-08)
- First built: "The person sees this region on the board now…", false when nobody has the board open.
- (A) leave, (B) "This is drawn on the person's board: do not describe what it shows in your reply.", (C) say it only when a window has the board open (needs that fact from the link).
- Taken: (B).
- **Ruled 28 Nov:** "As installed". True whether or not anyone is looking, and it stops the Tendy repeating the drawing in the chat.

## Q22. What the install sheet may promise about clashing ids (PLUG-06)
- First built: "none of your toolkits or roles has one of them", checked only against the ids the plugin's `plugin.json` lists. A plugin whose code defines another id would turn off your own toolkit of that id at the next load.
- Knowing what code defines means loading it, and no fetched code runs before your press.
- (a) Drop the promise. (b) Say what the manifest claims; after the press, check what the placed code really defines and undo the install, in words, if it brings an unlisted id or one you already have.
- Taken: (b).
- **Ruled 28 Nov:** "Check after the press". As installed: no fetched code runs before your press; a mismatch undoes the install.

## Q23. What Remove names before it deletes (PLUG-07)
- First built: only gardens whose "toolkits each role carries" setting names the plugin. A role of yours that carries it in its own tools would be refused after the removal.
- Taken: Remove names the roles whose own tools carry it, the gardens' settings that do, and the Tendies running today on a role the plugin brings.
- **Ruled 28 Nov:** "All three". As installed.

## Q24. Which git addresses a plugin may come from (PLUG-06)
- Taken: https and ssh only. Other transports (an address like `x::…` runs a helper program found on your PATH) are refused in words.
- **Ruled 28 Nov:** "https and ssh only". As installed.

## Q25. Does what a Tendy runs on cross between machines (UPK-498)
- What it is about: new this night. A toolkit's roster now says each Tendy's program, model and effort. First built, the field also rode in the listing the two machines exchange.
- How it works today: a daemon on main refuses a listing line with a field it does not know, so a Mac on the new build beside a devbox on the old one shows stale Tendies until both match (about 2 minutes where the Mac places the build, longer on a machine that only logs the difference). The four fields added before (troubles, components, holds, readings) went in the same way.
- Options: (a) ship the field across and accept the stale stretch at each update; (b) keep it off the link, so a toolkit sees program and model only for Tendies on its own machine; (c) first land "listing lines drop fields they do not know" on main, then add the field one install later, which makes every later field readable by an older machine and gives up exact checking of those lines.
- Taken: (b), with (c) written as a ticket. Same lean as Q12.
- **Ruled 28 Nov:** "Stays on its machine". As installed. No toolkit reads it across the link yet (Upkeep would be the first).

## Q26. A drawing's time crosses between machines (BNC-08)
- What it is about: new this night. A drawing now says who drew it and how long ago. The time rides in the listing two machines exchange, so a Tendy on the devbox shows its drawing's age on the Mac.
- How it works today: same shape as Q25. A devbox still on the older build refuses the Mac's listing from the moment the Mac is updated until the Mac replaces the devbox's build, about 2 minutes, and the devbox is being restarted in that stretch anyway. The Mac reads the older devbox's listing without trouble (a drawing without a time reads "time unknown").
- Options: (a) let the time cross; (b) keep it off the link, so every drawing by a devbox Tendy reads without an age on the Mac; (c) as Q25 (c).
- Taken: (a) for this one field, against Q25's (b). The difference: nothing reads "what a Tendy runs on" across the link yet, and you read a drawing's age yourself.
- The same goes for one more field found while joining: a database row's second press (Keep, SAFE-05) rides in a Tendy's readings, which cross the same way. Taken the same: it crosses.
- **Ruled 28 Nov:** "Keep crossing". As installed and already paid for.

## Q27. Home lists what waits on you beneath it (found by the look by eye)
- How it works today: a garden's "Needs you" lists its own asks and those of the Tendies it started. Home shows an ask from further down only as a line in the waiting colour on that garden's card ("Redwood asks: Go on?"); it has no "Needs you" list of its own for them.
- Options: (a) leave it: the card says it, and the sidebar marks the garden; (b) Home's "Needs you" lists every ask beneath it, however deep.
- Taken: (a).
- **Ruled 28 Nov:** "Card line and sidebar mark". As installed.

## Q28. Safety rules while two machines run different builds (SAFE-02, AFTER-06)
- What it is about: new this night. Safety rules are now rows, and a garden's rows add to Home's. The older build reads rules only as one object.
- How it works in the stretch between the Mac updating and the devbox getting its build (about 2 minutes): a Tendy on the devbox whose rules come from the Mac has every call refused with "Safety judges nothing". Nothing is allowed that was not allowed before. The other way round (the Mac on the new build reading rules kept on a devbox on the older one) judges exactly as before.
- Options: (a) accept it: it refuses, never allows, and the devbox daemon is restarted in that stretch anyway; (b) hold the rows back until a build that reads both shapes has been on both machines for one install.
- Taken: (a), after three isolated reviews; the third said safe to ship.
- **Ruled 28 Nov:** "Accept it". As installed. It refuses, never allows, and the devbox daemon restarts in that stretch anyway.

## Q29. What an Update of a plugin checks after your press (PLUG-07)
- What it is about: new this night. Install checks, after your press, that the placed code defines exactly the ids its sheet listed, and undoes itself if not. Update does not: new code that defines an id one of your own toolkits or roles already has turns yours off until you press Remove.
- The Update sheet promises nothing about ids, so no sentence on it is false. The third reviewer judged this harmless for someone who installs his own plugins.
- Options: (a) leave it; (b) Update runs the same check and writes the old files back on a mismatch, about ten lines.
- Taken: (a), as a ticket.
- **Ruled 28 Nov:** "Update checks too". Update runs the same check and writes the old files back on a mismatch. About ten lines.

## Q30. What an undone install may already have done (PLUG-06)
- What it is about: new this night. Between your Install press and the undo of an install that fails its check, the new code is loaded: it may already have run, a running Tendy whose role's tools changed may have been retired, and a linked machine may have been handed the folder.
- The sheet says the code runs with everything you can do. It does not mention the retired Tendy.
- Options: (a) leave it and keep the warning; (b) check the code in a second daemon process before the real one loads it: a new mechanism.
- Taken: (a).
- **Ruled 28 Nov:** "Keep the warning". As installed. Checking the code in a second daemon process before the real one loads it is a new mechanism.

## Q31. A link the conversation will not open (found by the reviewer of the look-by-eye fixes)
- How it works today, already so in the installed app: a markdown link whose destination Tend refuses (`javascript:`, `data:`, a bare `www.` name, a file name) is drawn looking like a link and opens nothing when pressed.
- Options: (a) leave it; (b) draw a refused destination as plain text, so nothing looks pressable that is not.
- Taken: (a) for the night, as a ticket; (b) is what the rule "a press does what it says" asks for.
- **Ruled 28 Nov:** "Plain words". As installed: nothing looks pressable that is not.

## Q32. An ask's toast while its parent's garden is open (AFTER-13)
- What it is about: new this night. A toast now leaves once the asking Tendy's own garden is open. An ask from a Tendy is also drawn as a card in the garden of the Tendy that started it, and there the toast still shows, so it is said twice.
- Options: (a) leave it; (b) every garden that draws the ask's card counts as "in view" for the toast.
- Taken: (a), noted on the ticket "The ask toast sits over the composer's context line" (AFTER-13), since where the toast lives at all is yours to say.
- **Ruled 28 Nov:** "Leave it (as installed)". Said twice in a parent's garden, over the composer's context line.

## Q33. A question's new fields across machines and to the phone (BNC-03)
- What it is about: new this night. An ask now carries a version, what it holds up and when it goes overdue, and an answer names the version it answers.
- How it works while builds differ: a devbox on the older build refuses the Mac's listing once the Mac has one open ask from a Tendy; an answer from the newer build to an ask held on the older machine is refused on every press; a phone one build behind loses its data stream at the first ask. All three end when both machines and the phone run the same build. The other direction is sound: an ask kept by the older build reads as version 1 and can be answered.
- Options: (a) install both machines and the phone together and accept the stretch in between; (b) decoders for asks, answers and listings read past keys they do not know, about ten lines, which loosens the exact-record rule (the same change as Q25 (c)); (c) answers carry no version and a stale answer is refused by a hash of the question, a different design.
- Taken: (a). This is the fourth lane tonight to meet the same wall (Q12, Q25, Q26), so (b) is the one I would ask you to rule on first.
- **Ruled 28 Nov:** "Exact records, install together". As installed: exact checking stays; both machines and the phone are installed together and the two-minute stretch is accepted.

## Q34. An ask that names a page as its argument (BNC-04)
- What it is about: built this night, then taken out before it reached main. The card's press "The argument" opened the asker's tab, which the card's Open press already does; the page itself could not be reached, because a tab cannot open on a region yet.
- Options: (a) leave it out until a tab can open on a region; (b) ship the second press as built.
- Taken: (a); the ticket is back to todo and says what it needs first.
- **Ruled 28 Nov:** "Yes, after the canvas". Once the canvas can move to a region, an ask that names a page gets a press that opens the asker's garden with the canvas on that page.

## Q35. A question that changes while you are typing an answer (BNC-03)
- What it is about: new this night. A Tendy can change its question in place. You may be half way through typing an answer when it does.
- First built: the card started over, wiping what you had typed; words typed in the composer went in as the answer to the new version.
- Options: (a) typed words stay, picks start over, and words typed for the older version are refused on Send in the same words as any stale answer, staying in the box for you to send again; (b) everything starts over on a change; (c) words always go to whatever the question is now.
- Taken: (a).
- **Ruled 28 Nov:** "Words stay, picks reset". As installed.

## Q36. Answering an ask without opening its Tendy (found by the render layer's slice 4)
- How it works today, already so in the installed app: on Home, on a lead's board and on the phone's first screen, an ask from a Tendy further down is one press that opens the asker; you answer in the asker's garden. The older garden layout, which no screen uses any more, let you answer on the list itself, and thirty-odd page tests still proved that.
- Options: (a) leave it: open, then answer; (b) the ask's card on a list takes the answer in place, as the older layout did.
- Taken: (a), and those tests are pinned to the older layout until it is deleted. For a lead with ten Builders asking, (b) saves a press per answer; it is the one I would look at during your pull-request test.
- Where the conversation is reached from: on a phone, in a narrow garden and in every Fixer's garden, the asker's conversation opens only through the foot's "Say something to …" press, so "open, then answer" is two presses there, not one.
- **Ruled 28 Nov:** "Open, then answer". As installed. I would look at it during your pull-request test and change it if it hurts.

## Q37. "Automations are off" on a garden whose setting equals its parent's (found by the same slice)
- How it works today, already so in the installed app: the line in a garden's head saying automations are off, with its Open settings press, shows only where that garden differs from the garden above it. A garden that is off like Home is shows no such line.
- Options: (a) leave it; (b) every garden whose automations are off says so.
- Taken: (a).
- **Ruled 28 Nov:** "Only where it differs". As installed. With automations off everywhere for you, no garden repeats it.

## Q38. A Gardener's program starts in an empty folder, not in its garden's repository (found by the second look by eye)
- How it works today, already so in the installed app: the Gardener role is declared to work in a plain folder (`roles/gardener/index.ts`, `worksIn: folder`), so its program starts in an empty folder Tend makes for it. Builders, Fixers and Reviewers start in a checkout of the repository. A garden's head shows the garden's repository, which for a Gardener is where its Builders' checkouts come from, not where it stands. In the look, a Gardener's `git status` answered "not a git repository".
- What it means for your pull-request test: a Gardener reads pull requests through its `pr` tools and starts Builders; it cannot read the code or run git from where it stands.
- Options: (a) leave it: the Gardener leads, the Builders hold the code; (b) the Gardener gets its own checkout as a Builder does, one line in the role, at the cost of a checkout per Gardener; (c) keep the folder and make the head say so in words, so the repository is not read as "works in".
- Taken: (a) for the night. If your test shows the Gardener needs the code to plan, (b) is the small change.
- **Ruled 28 Nov:** in his words: "How does the fork pattern to plan -> fork into builders work. The planner is not the Gardener in that case? That is weird, I would prefer it to be...leaning to 2 but I want to discuss becuase as the gardener should not edit the code, maybe is a special case we can work around with a better solution." Not settled: he leans to the Gardener's own checkout and wants to talk it through, with the plan-then-fork-into-builders pattern, first.

## Q39. A standing that has gone stale (BNC-07)
- What it is about: new this night, on its branch, not on main yet. A Tendy sets one line saying where it stands; lists show it in place of its last words, with its age.
- The case: a Tendy sets "Slice 4 is in review" and then works for three days without setting another. The list still shows that line, "3d ago", and hides everything it said since.
- Options: (a) a standing stays until the Tendy replaces it, and its age is what tells you it is stale; (b) a standing clears when the Tendy's next turn ends without a new one, so the last words show again; (c) newer last words replace a standing older than some time.
- Taken: (a), as the ticket words it ("one line that replaces the last"). The role words that tell Tendies to keep it current are the next ticket.
- **Ruled 28 Nov:** "Stays until replaced". Its age is what tells you it is stale. The role words tell Tendies to keep it current.

## Q40. Words two roles share are kept as two copies (BNC-09)
- What it is about: new this night, on its branch, not on main yet. The Builder and the Fixer are told the same thing about asking once and keeping their standing, word for word.
- How it works today: a role may not import from another role, and the check that guards this (`tooling/check-boundaries-roles.ts`) counts every folder under `roles/` as a role, so there is no place under `roles/` for words two roles share. The words that tell a Tendy how to start another Tendy are already kept as two copies for the same reason.
- Options: (a) two copies, with a test that fails when they differ; (b) the check lets a folder under `roles/` with no role in it hold shared words, which changes an architecture gate, the registry and the pack together.
- Taken: (a). (b) is worth it only when a third role needs the same words.
- **Ruled 28 Nov:** "Two copies with a test". As installed. Worth changing only when a third role needs the same words.

## Q41. A Fixer says each step twice, on the pull request and as its standing (BNC-09)
- What it is about: new this night, on its branch. A Fixer already reports each step of a fix round on the pull request (`pr.progress`). It is now also told to set where it stands after each step, which is the line every board above it shows.
- Options: (a) both: the pull request holds the round's plan, the board holds one line; (b) the Fixer's standing is set by code from its `pr.progress` step, so the agent says it once; (c) the Fixer is not told to set a standing.
- Taken: (a) for now. (b) is the one that follows "no model where an if can decide"; it is a small change in the pull-request toolkit and I would take it after your test shows what a Fixer's line reads like.
- **Ruled 28 Nov:** "Code sets it from pr.progress". The pull-request toolkit sets the standing from the step the Fixer reports, so the agent says it once. Follows "no model where an if can decide". A small change in the toolkit.

## Q42. Which parts a Tendy's own description may name (found by the review of the render layer's slice 5)
- What it is about: new this night, on its branch. Health and the archive became descriptions built from two new parts. A Tendy writes its own garden's description from the same set of parts.
- The case: a Tendy's description names the archive part. Its garden's board then shows every archived Tendy of every garden, with Restore, Delete forever and Clear all. The Tendy reads nothing new and every press is still yours, with its confirm; but a board an agent laid out now holds your destructive presses.
- Options: (a) allow it, as every part is allowed today; (b) some parts belong to Tend's own screens only, and a garden's description that names one is refused in words: two lists and one check, which Settings as a description will need for installing a plugin or keeping a key; (c) allow them in a garden but drawn read-only.
- Taken: (b), built in the slice's fix round.
- **Ruled 28 Nov:** "Refuse them". As installed: the archive, Health and Settings parts belong to Tend's own screens; a garden's page naming one is refused with a sentence.

## Q43. How a form's press leaves a description (RENDER-05, Start a Tendy)
- What it is about: Start a Tendy is a dialog with six fields and one Start press. As a description, its fields would keep their values in the renderer and the press would hand all of them over at once. Today a press in a description can only run one named act; nothing carries a form's fields out.
- Options: (a) a new required way out for forms at every place a description is drawn (four places); (b) one more kind of act, "submit this form", through the one press route that exists, offered only where Tend's own screens allow it, with secret fields refused by the check; (c) one typed question to the host per form.
- Taken: nothing built. Start a Tendy stays as it is and moves to the slice that owns dialogs (RENDER-08, after your rulings' "8 to 11 after main"). My lean for then is (b): one press route. The slice's builder and its reviewer both stopped at this question on their own.
- **Ruled 28 Nov:** "One "submit this form" act". One more kind of act through the one press route that exists, offered only on Tend's own screens, with secret fields refused by the check.

## Q44. How deep Settings goes as a description, and how its writes leave it (RENDER-05, planned, not built)
- What it is about: Settings is the last screen of the render layer's slice 5: about 5,500 lines, seven tabs, some 35 different calls to the daemon. A plan was written this night (`/Users/brianmeier/dev/tend-worktrees/night-settings-desc-PLAN.md`); nothing is built.
- How it works today: one React page holds the tabs and the state they share (the garden picked, Home's settings read once, the machines' links polled from opening). Its rows are declared by the daemon at run time, so a fixed description cannot list them.
- How deep: (a) one part for the whole screen, as Health and the archive each are one part: one new part, nothing a person sees changes; (b) a part per tab under the kit's tabs: nine parts, a new rule for a part that only works inside another, and a change to tabs in every garden; (c) field by field: cannot be built, because the rows are not known until the daemon answers.
- How a write leaves it: (a) the Settings screen alone is handed the daemon's call, and the part belongs to Tend's own screens only (Q42), so no garden can reach it; (b) one typed question per call through the one route parts already use: about 33 new ones that only pass through.
- Taken for the plan: one part for the screen, and the call handed to that screen alone. Four small slices: page tests first, then the mechanical change, then the part, then the move. It starts after the small tickets land, because two of them change Settings.
- **Ruled 28 Nov:** "One part, as installed". Health, the archive and Settings are each one part. Going deeper waits until something needs it.

## Q45. Home's head and foot both offer to say something to its Tendy (found by the third look by eye)
- What it is about: new this night, on main after 0.1.13. "Say…" was added to every Tendy's card and, for the board's own Tendy, to the board's head. Home's foot already has "Say something to Tendy", which opens the conversation on a desktop and is a field on a phone.
- How it reads: on Home, two places a few hundred pixels apart offer to say something to the same Tendy. They do different things: the head's sends one line and opens nothing; the foot's opens the conversation.
- Options: (a) leave both; (b) the head's "Say…" is not drawn where the foot already offers a field or press for the same Tendy, so only cards of other Tendies carry it; (c) the foot's press becomes the one-line field everywhere, and the conversation opens from the Tendy's name.
- Taken: (a) for the night, and it breaks your rule that nothing is said twice. (b) is a few lines; (c) changes the foot your ruling of 27 November placed.
- **Ruled 28 Nov:** "Cards keep Say…". Only the press that repeats the garden's own composer goes. You can still send a line to a Builder from Home's card without opening it.

## Q46. What a Tendy's card shows when it has set no standing (found by the review of the third look's fixes)
- What it is about: new this night, on its branch. A card on Home or on a lead's board now shows the Tendy's standing with its age. The first fix also showed the Tendy's last words when it had no standing.
- The case: a Builder with no standing ends a turn with a 30-line reply and a code block. Its card on Home would hold all of it: about 2,000 characters, newlines collapsed, markdown marks raw. Nothing is cut, and the card has no limit to its height.
- Options: (a) a card shows the standing when there is one, and what it showed before (the state words: "Idle · 12m · Home's machine") when there is none; (b) the first line of the last words with a press to read the rest, which cuts and must say so; (c) the whole last message, drawn as text with its line breaks, and cards of any height.
- Taken: (a). It is what the ticket says ("falls back to today's line"), a standing is at most 80 characters so a card stays bounded, and it is the thesis of a board in a chat's place. The side panel's row already showed the last words before this night and is left as it was.
- **Ruled 28 Nov:** "Yes: standing or state". As installed. A card never shows a reply.

## Q47. Details shows the standing while the conversation sits beside it (same review)
- How it works on main: Details blanks its line whenever the conversation is shown beside it, because the conversation already shows the last words. Since a garden opens on its board with the conversation beside, that is nearly always, so a standing never showed there.
- Options: (a) with the conversation beside, hide only the last words and keep the standing; (b) leave Details without a line there.
- Taken: (a). A Tendy is told not to repeat its standing in a reply, so the conversation does not show it.
- **Ruled 28 Nov:** settled by the head strip: Details draws nothing now, and he answered "Remove it now" for the shipped templates that still name it.

## Q48. ⌘B "Hide or show the gardens" does nothing in any garden you see (RENDER-06, planned)
- How it works on main: the key hides the Gardens list of the old garden layout. Every garden a person sees is drawn from a description, where nothing reads that state, so the key does nothing and the list of keys still offers it. This was already so before this night.
- What changes now: the old layout is being deleted (your ruling: "That's ok, can be deleted"), so the key loses its last reader.
- Options: (a) ⌘B turns the frame's sidebar away and back, through the state the narrow layout already uses: about ten lines and a page test, and the key does what it says again; (b) the key and its state go, with two lines of the navigation tests; (c) leave it offered and dead.
- Taken: (a), as its own small step after the deletion, because your ruling for the render layer was to keep navigation whole and the sidebar is where the gardens are listed now. To overturn: (b) is a deletion.
- **Ruled 28 Nov:** "Fold the sidebar". ⌘B turns the frame's sidebar away and back, through the state the narrow layout already uses. About ten lines and a page test.

## Q49. What a garden shows when its Tendy has no description at all (RENDER-06, building)
- When it happens: a role whose board names no toolkit, the board toolkit not loaded, or a Tendy on a linked machine with an older build. Every shipped role and Home get a description, so in practice you only meet it on a devbox that is behind the Mac.
- Today: the old layout, with regions in a grid and the seated Tendy with its tray.
- After: one fixed description Tend ships: the head with the Tendy's name and its strips, then the talk holding its asks, its layout proposals and every region of its board, stacked. The seated Tendy, its tray, "Talk to X" on a phone's list and the grid go with the old layout; on a phone the talk opens from the foot.
- Where it lives: in the app, because only the app sees the older-build case (that daemon sends no descriptions), and so that what a Tendy's first own description builds on does not change.
- Taken: as above. A look by eye at phone width follows the slice, and what it finds is fixed or written here.
- **Ruled 28 Nov:** "Yes, the fixed page". As on main, looked at by eye at desktop and phone width.

## Q50. Two windows on one Tendy share its unsent lines (AFTER-26, on main, in no install)
- What it is about: new, on main since 28 November, in no install. A line that has not reached the daemon is now kept by the page, so a reload or an update no longer drops it without a word. It is kept per Tendy.
- The case: you open a Tendy in a second window while the first window is still sending a line. The second window finds the line among the kept ones and shows it as "Not delivered · The page closed before Tend answered", which is false for a few seconds, until the line's row arrives and clears it. Delete pressed there in that moment does nothing, because the first window still delivers the line.
- Options: (a) one place per Tendy, each window adding and removing only its own lines, and the false words for those seconds accepted; (b) one place per window: a line of a window that never reopens then stays until something sweeps it; (c) each line marked with its page, shown only once that page is gone: the page has no way to know which pages are open today, so it needs a new mechanism.
- Taken: (a). No line is lost and none is sent twice (the daemon drops a second send with the same id); what is left is a wrong sentence for a few seconds in a case that needs two windows on one Tendy in the same moment.
- **Ruled 28 Nov:** "Accept it". One kept place per Tendy; each window adds and removes only its own lines. No line is lost or sent twice; a wrong sentence shows for seconds in a rare case.

## Q51. What the program press says when the program could not be read (AFTER-26, on main, in no install)
- What it is about: new. Before, the press said "Choose a program" whenever the page had no good read of a Tendy's program, which was false after a daemon restart or while a devbox reconnected.
- Now: "Reading the program…" until the first answer. If the first read fails, the press says "Unknown program" and a line under it says "The program could not be read: why." If a later read fails, the press keeps the last program and the line says "The program was not read again: why."
- Options for the failed first read: (a) "Unknown program" on the press and the reason under it; (b) "The program could not be read" on the press and no line, which loses the reason on a phone; (c) both, which says it twice.
- Taken: (a). The words are yours to change.
- **Ruled 28 Nov:** "Keep both lines". "Unknown program" on the press, the reason on a line under it. The reason shows on a phone too, and nothing is said twice.

## Q52. "Say…" on another Tendy's card stays; only the one under a garden's own name goes (FRAME-26, building)
- Your ruling: "Say… goes; S focuses the composer", because "Say is even redundant if it does the same as just typing in the chat."
- The case: Home's cards and a lead's board each carry "Say…" for a Tendy whose conversation is not on screen (FD-R70). That one does not repeat a composer you can see.
- Options: (a) only the press under a garden's own name goes; (b) every "Say…" goes, and speaking to a Tendy means opening it.
- Taken: (a). (b) is a deletion if you meant all of them.
- **Ruled 28 Nov:** "Cards keep Say…". Only the press that repeats the garden's own composer goes. You can still send a line to a Builder from Home's card without opening it.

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

**Ruled 28 Nov**, one by one (the lines above were the leans; where they differ, these win):
- Home canvas: "Home stays a column". Home keeps its scrolling column of cards and its conversation behind the foot. Only gardens whose page holds the conversation part become a canvas.
- Tabs, island: "Zoom and Fit only". A corner with −, the percentage (press to return to 100 %), + and Fit. No board tabs and no tool island until there is something for them to hold.
- Phone: "Canvas, talk from foot". The same canvas at every width: one finger pans, two pinch, and it opens at fit-width when a drawing is wider than the screen. The conversation opens from the foot as today.
- Camera kept: "Kept across reloads". Stored per garden and restored after a reload or an update.
- Fold kept: in his words: "Per garden and kept"
- Page size: "Tend's script measures it". The sealed frame allows scripts but only Tend's own measuring script runs, never the Tendy's. Always fits, asks nothing of a Tendy, but changes the security promise that a words page runs no script.
- While closed: in his words: "Outline what changed since. And "looking" is not just opening the garden but the new element being on view for real. If the element is not in view because of scroll zoom, or whatever it does not count as seen. This should be integrated (maybe on another ticket) with the Tend CTA."
- Tend + unseen: "Outline only for now". Regions stay outlined until seen; nothing else points at them yet. Decide the rest after using it.
- Turn's card: "Words and a glyph". "Drew sketch on the board" with the region's name. Hovering it outlines the region; pressing it moves the canvas to it. No second copy of the drawing.
- Spot by keys: "Pointer only for spots". Keyboard reaches every region and comments on the whole page or a markdown block. Choosing a spot needs a pointer.
- Proposal bar: "Comment, Keep and Drop". Nothing you can do today is lost: Drop stays beside Keep.
- Keep locks: "Keep locks it at once". One press: Keep in the bar makes that region real immediately; "Lock layout" stays for the rest. A new daemon act.
- No title: "The page's own name". The name the Tendy gave the page it drew there, e.g. "sketch". It is the Tendy's own word for it.
- Word "new": "Outline only". The accent outline alone marks an unseen region. No word that repeats it.
- Comment on: in his words: "Any region, we already had this on old comments. Can't we reuse?"
- Asks: "On the canvas, first". They are the first cards on the canvas, where it opens. They pan and zoom with everything else, so they can be panned out of view.
- Send: "One Send for the batch". As today: place several pins, then one Send. The Tendy gets one letter naming each region and spot. Built and tested already.
- Old mark: "Delete it with the spot". One wire change instead of two if done before the spot ships: the field goes with a migration for stored threads, in the same install as the spot.

## Asked on 28 Nov beside Q1 to Q53

### The head strip (FRAME-25, FRAME-26)
- Back press. FRAME-25, the garden's head as one strip: the back press is built as "‹ Out" with its word. That makes the strip 30 px tall, so the board starts 42 px under the tabs; your ticket says within 40 px and your prototype draws ‹ alone. Which back press?
  - **Ruled 28 Nov:** "‹ alone". Glyph only, as the prototype draws it. Its hover title and screen-reader name say "Out (Esc)". The strip is 28 px and the board starts within 40 px.
- Machine. FRAME-25: in the strip, after the role chip, the machine is built as "on dev-brian". Your prototype shows the bare name "dev-brian". Which reads right?
  - **Ruled 28 Nov:** "Bare name". "dev-brian", as in the prototype. Shorter strip.
- Repo chip. FRAME-26, the repository chip at the strip's end: it is built showing only the repository's last name ("shelf"), with the full path and "from Home" (when the garden inherits it) only in a hover title, which a phone does not have. What should the chip show?
  - **Ruled 28 Nov:** "Name only". As built: "shelf". Shortest strip; where it comes from and the path are only on hover, so not on a phone.
- First line. FRAME-25, the first line of the conversation: it is built as the standing with its own age ("Checking 0.1.14 on the devbox · 3m"). While a standing is set, the state words ("Idle · 17h", and for a linked machine when it was last heard) show nowhere. Your prototype shows the standing followed by "· idle 17h". What should that line hold?
  - **Ruled 28 Nov:** "Standing, age, then state". The standing with its age, then the state words after it in a quieter tone. Nothing is lost; the line can wrap to two on a narrow panel.
- Last line. FRAME-25: before this change, where the conversation was not on screen (a phone, a narrow or split pane) and the Tendy had set no standing, the head showed the Tendy's last-said line ("Slice 3 is up; the rounding cap waits on you."). As built now, only state words ("Idle · 12m") show there. What should happen to the last-said line?
  - **Ruled 28 Nov:** in his words: "I dont think we ever need the last line. Is not useful and the whole philosofy is that Tendies comunicate through the board, not that much the chat. I would remove this completely."
- Split panes. FRAME-25 in split panes: you ruled that with the conversation collapsed the standing shows in the foot. The foot follows the pane in focus, so with two 640 px panes side by side the pane without focus shows where its Tendy stands nowhere on its own pane (it is still in the sidebar and on cards). Before, each pane's head showed it. What do you want?
  - **Ruled 28 Nov:** in his words: "I think the foot is too big, we need to think about this and maybe remove it and move the actions somewhere else, probably inside the board, just like we are doing with the chat."
- Dead Details. FRAME-26 moved Details into the ⋯ menu, so the Details part in a garden's page now draws nothing. Every shipped page template still names it (state = Details("State")), and so does every page a Tendy already stored. Remove it from the shipped templates now?
  - **Ruled 28 Nov:** "Remove it now". New gardens start from a template without it. Stored pages still name it and still draw. It rewrites the kept template a contract test compares against.

### The foot
- The foot. You said the foot is too big and its actions (Tend, Start a Tendy, Stop, the Tendy's picture, and where the conversation folds to) may move inside the board, like the chat. That is a new design question that FRAME-23's floating conversation leans on. How do you want to settle it?
  - **Ruled 28 Nov:** "Prototype of options first". A page of three or four drawn options (like the garden-layout prototype), which you pick from. The canvas is built meanwhile folding the conversation into today's foot, and is changed after your pick.

### The install
- Install. Installed is 0.1.15. Main now also holds: the lost-line fix (the program press says "Reading the program…", an unanswered send ends as "Not delivered" with Retry, unlanded lines survive a reload), the fix for a sent line coming back as a draft, and the deletion of the old garden layout (invisible). None of your five picks is on main yet; the head strip is in its fix round. When do you want the next install?
  - **Ruled 28 Nov:** "After the head strip". One install once FRAME-25 and FRAME-26 are fixed, looked at by eye and on main, probably this evening. You then see the new strip and the cluster, plus the fixes.

### Upkeep (U1 to U4)
- U1 Upkeep. U1, setting up Upkeep (nothing is set up yet): you ruled that your flows are toolkits of your set-up, and Tend gains something only where a toolkit meets a missing primitive. Upkeep as a toolkit in your folder can already reach the Mac from the devbox, keep one store, list it on a board and start Tendies. It cannot yet read a Tendy's last calls or Health. Where does Upkeep live?
  - **Ruled 28 Nov:** "All in your folder". An upkeep toolkit and an upkeep role in your set-up. Tend gains only general reads (the build, program and model, last calls, Health), nothing named for Upkeep.
- U2 rulings. U2: do your 21 October rulings for the old Upkeep carry over to Gardens? They were: one keeper owns the backlog; it folds duplicates, asks the reporting agent for facts and asks you only product decisions; a ticket with no product decision is built and lands without your go-ahead; installs stay yours; three builders at once.
  - **Ruled 28 Nov:** "Rule them again". We go through them one by one for Gardens before anything is set up.
- U3 Automations. U3, Automations for Upkeep: Automations lets a garden's listeners look by themselves and revives a Tendy cut off by a restart. It is off for you everywhere. Off does not stop mail or tool calls, so reports still reach Upkeep. What should Upkeep's garden have?
  - **Ruled 28 Nov:** "Off everywhere first". Upkeep acts only when a report or your words arrive; it does not start its next Builder by itself, and after a restart it waits for words. Turn it on in its garden once the ticket is proved.
- U4 Watcher. U4, what "like before" must keep: the old Upkeep filed and folded reports from any machine, and a watcher read the daemons' logs and filed what it found. Filing and folding work from your folder today. No toolkit can read logs or Health's troubles yet; Health on the Mac already shows you both machines' troubles. What does the new Upkeep need?
  - **Ruled 28 Nov:** "Also a Health watcher now". Build the read of Health's troubles for toolkits first, with Automations on in Upkeep's garden, so Upkeep files what Health sees.

## Asked on 28 Nov, evening: everything still waiting on him

### What a Gardener stands in, the fork and Start over
- Gardener. What should a Gardener (the lead Tendy of a project's garden) stand in? Today its program starts in an empty folder, so it cannot read the code it plans over; only its Builders get a checkout. You said you lean to its own checkout but that it should not edit code. Research found: a fork into Builders only pays off if the planner has read the code, and the planner is the Gardener itself.
  - **Ruled 28 Nov:** "Reading checkout". It stands in a checkout of its garden's repository, refreshed before each turn, and its edit calls are refused in code with the reason. A shell can still write there, but nothing leaves: no branch, no push, wiped on refresh. Built in two steps, about 250 to 400 lines.
- Fork. Plan-then-fork (the Tendy you plan with forks its own session into one Builder per ticket, so each Builder starts with the whole planning conversation) does not exist on main: starting a Tendy always begins a fresh session. Pi and Claude Code can both fork a session, and Tend uses that today only to go back to an earlier message. When should starting a Tendy as a fork of its starter be built?
  - **Ruled 28 Nov:** "After the Gardener's checkout". Right after the Gardener can read the code, before your pull-request test, so the test runs with the pattern you described.
- Fork check. Before building the fork, one thing is unknown: whether Pi and Claude Code can fork a session into a different folder (a Builder's worktree) than the one it started in. Checking needs one real turn per program, on a scratch daemon, on your subscriptions (never an API key). May I run that check?
  - **Ruled 28 Nov:** "Yes, one turn on each". One short real session on Pi and one on Claude Code, each forked once into another folder. A few cents of subscription use. Nothing touches your installed app.
- Start over. In the new head strip, the ⋯ menu holds Details, Rename, Start over and Archive. Archive acts at once and leaves a notice with Restore. Start over also acts at once (it clears the Tendy's conversation and begins again) and leaves nothing to undo it. It behaved the same before, but it now sits one row under Rename. What should Start over do?
  - **Ruled 28 Nov:** "A notice with a way back". Like Archive: it acts at once and a notice offers to bring the conversation back for a while. The daemon must keep what was started over until then.

### The head strip and the pull-request test
- Long chip. Head strip, the repository chip at its end. You ruled it shows the repository's name only. A long name (the look used a 55-character one) made the chip 350 px wide and pushed the strip to four rows on a phone. Your rule is that nothing is cut, but this is a name, not an action. What should a long repository name do on the chip?
  - **Ruled 28 Nov:** "End in … at about 24 characters". The chip stays short and the strip stays one row. The whole name and path are one press away, in the picker the chip opens. The fixer is building this now.
- Use default. Head strip: a garden that overrides the repository of the garden above it showed a press "Use the default" at the strip's end, before the repository chip. Pressing it dropped the garden's repository at once, without saying what "the default" is. Your prototype has only the chip, the terminal glyph and ⋯ there. Where should it go?
  - **Ruled 28 Nov:** "A row in the repository picker". The chip opens the picker; its first row reads in whole words what it does, such as "Use Home's repository: shelf". The fixer is building this now.
- Automations. Home's strip shows "Automations off · Open settings" before the repository chip. Automations lets a garden's listeners act by themselves and revives a Tendy cut off by a restart; it is off for you everywhere. Your prototype does not show these words in the strip. Where should Home say that Automations are off?
  - **Ruled 28 Nov:** "Stay in Home's strip". As built: the words and the press to Settings, before the chip. You see at a glance that nothing acts by itself.
- PR test. Your acceptance test (your real Theo pull requests loaded into Tendies) is yours to set up, and I tell you when the app is ready. Installed is 0.1.15. Coming in order: the head strip (hours), then the Gardener's reading checkout and the fork, then the canvas (the largest piece, several slices). From which point do you want me to call it ready?
  - **Ruled 28 Nov:** "After the canvas too". Latest. Everything you ruled on 28 November is in before you test.

### The canvas
- Measuring. Canvas, a drawing at its own size: you ruled that a words-only page (html a Tendy drew, no script) gets its size because "Tend's script measures it". Planning found a catch: to run Tend's script inside the page's sealed frame, the frame must allow scripts, and Tend must then strip every script a Tendy could smuggle in, which is easy to get wrong. There is a second way to the same result: the frame still runs no script at all, and Tend measures it from outside. For that the frame stops being a separate origin, which is safe only because nothing in it can run. Which way?
  - **Ruled 28 Nov:** "Measure from outside, no script inside". The page still runs no script, not even Tend's, so the promise stays as strong as today. A few lines. Proved first on the real WebKit bed: nothing in the frame runs and the app's bridge is not reachable from it. If the bed shows a problem, I come back to you.
- Page links. Canvas: to let you pan by dragging anywhere, a words-only page on the canvas gives the pointer to the canvas. The cost: links inside such a page stop opening (today they open). What should links in a drawn page do on the canvas?
  - **Ruled 28 Nov:** "Open once the card is selected". First click selects the card (outline and bar); inside a selected card, links work and dragging scrolls the page. Dragging an unselected card or the ground pans.
- Seen kept. Canvas: you ruled that a drawing changed while you were away stays outlined until it has really been in view. Where should "seen" be kept? In the app, it is per device: seeing a drawing on the Mac does not clear its outline on the phone. In the daemon, it follows you across devices.
  - **Ruled 28 Nov:** in his words: "in the daemon, but remember that the demon should expose a generic storage, no need to couple it to this."
- In view. Canvas: what counts as "really in view" for a changed drawing, so its outline goes? My numbers, which a test can check with a clock and a viewport passed in:
  - **Ruled 28 Nov:** "Half the card, 50% zoom, one second". At least half of the card inside the visible part of the canvas, at a zoom of 50% or more, for one second, with the window shown. The window does not need focus.
- First open. Canvas: "changed since you last saw it" needs a starting point. The first time a garden opens on the build that brings the canvas, nothing has been recorded as seen. What should that first opening show?
  - **Ruled 28 Nov:** "Everything counts as seen". The install does not outline every drawing in every garden. Only what changes after that is outlined.
- Arrival. Canvas: you ruled that a new or changed drawing "arrives where you are looking". When a Tendy draws while you have its garden open and you are panned somewhere else on the canvas, what should happen?
  - **Ruled 28 Nov:** in his words: "Never move the canvas. An arrow appears on the closes edge pointing to where the unseen elements are, like a compass, so the user is encoranged to pan there. Clicking the arrow moves the canvas to it."
- Comment on. Comment by pointing: you ruled that any region takes a comment. On the canvas there are also cards that are not board regions: the asks, a Tendy's proposals for the layout, and lists the page itself draws (such as "Working here"). Should those take a comment too?
  - **Ruled 28 Nov:** "Every card on the canvas". Regions, drawn pages, lists, asks and proposals alike: select it, press Comment. One rule, nothing to learn. The Tendy reads "On Working here: …".

### The real phone
- Real phone. A build for a real phone needs your Apple identity to sign it, so I have never made one; the simulator's app is built at 0.1.14. Two things now wait on a real phone: your rule that the phone matches the Mac's version, and the check that a scripted page a Tendy drew cannot reach the network in the phone's real web view (needed before scripted pages cross to the phone, which you ruled). When do you want the real-phone build?
  - **Ruled 28 Nov:** "Not yet". Simulator only. Scripted pages do not cross to the phone until a real one has been checked.

### Upkeep: the 21 October rulings, ruled again
- One keeper. Upkeep (your flow that takes reports about Tend, files them as tickets and gets them built) is about to be set up in the new app, as the Gardener of the tend-repo garden on this Mac. You chose to rule your 21 October rulings again. First one: "One keeper owns the backlog": a single Tendy files, folds and orders every ticket; nobody else writes the backlog. Does it carry over?
  - **Ruled 28 Nov:** "Yes, one keeper". Upkeep's Gardener is the only one that writes tickets and their order. Other Tendies and other machines send it reports.
- What it asks. Upkeep, second ruling of 21 October: "The keeper folds duplicate reports into one ticket, asks the reporting agent for missing facts, and asks you only product decisions" (what Tend should do, never how). Does it carry over?
  - **Ruled 28 Nov:** "Yes, as it was". Facts come from the agent that reported; only choices about what the product does reach you, through the ask tool.
- Lands alone. Upkeep, third ruling of 21 October: "A ticket with no product decision in it is built and lands on main without your go-ahead" (after an independent review and the whole test suite). Does it carry over?
  - **Ruled 28 Nov:** "Yes, it lands". Bugs and chores go from report to main by themselves; you read what landed. Needs Automations on in Upkeep's garden, which starts off: until you turn it on, it acts only when a report or your words arrive.
- Installs, pace. Upkeep, fourth and fifth rulings of 21 October: "Installs stay yours" (it never installs a build on your Mac or the devbox) and "three Builders at once". Tonight you allowed me seven agents and to install when useful. For Upkeep:
  - **Ruled 28 Nov:** "Installs yours, three Builders". As 21 October: it never installs, and runs at most three Builders at a time so your own Tendies stay fast.

### Storage, installs, Upkeep's set-up and other tabs
- Camera, fold. You said "seen" belongs in the daemon, through a generic storage the daemon exposes, not something coupled to this. The same build also keeps, per garden, where you were on the canvas (pan and zoom) and whether the conversation is folded. Should those two also go into that generic storage?
  - **Ruled 28 Nov:** in his words: "Fold in the deamon, camera per device so different devices can see different things at the same time, but you save relative coordinates between 0-1 that then get scaled to the window size. Absolute coordinates don't even work if I resize the window on teh mac or move it across monitors. All those cases should be considered.."
- Installs. You asked for the test on your pull requests only after the canvas. Three pieces land before that: the head strip (hours away), the Gardener's reading checkout with the fork, and the canvas in several slices. Each install replaces the running app on the Mac and dev-brian for a minute. How often do you want installs on the way?
  - **Ruled 28 Nov:** "One per piece". Head strip tonight, then the Gardener and fork, then the canvas when whole. Before each I tell you what will look different and what is still missing. You see and correct each piece early.
- Upkeep when. Upkeep's set-up needs two things built first: toolkits reading Health's troubles (ready to build) and Automations on in its garden once proved. You have now ruled all five of its rules. When should Upkeep be set up in your installed app, as the Gardener of the tend-repo garden?
  - **Ruled 28 Nov:** "As soon as its parts are on main". Set up with the next install that holds them, before your test. I ask you before the real step.
- Other tabs. You ruled that on a narrow pane the pane's three presses (Split right, Open in its own window, Close pane) move into the head strip's ⋯ menu. Tabs that are not a garden (Settings, a terminal, Health, the archive) have no head strip and so no ⋯. On a narrow pane, where do the three presses go for those tabs?
  - **Ruled 28 Nov:** "A ⋯ at the tab row's end". Every tab gets the same small ⋯ at the end of the tab row on a narrow pane; in a garden the head strip's ⋯ holds them instead. One row of tabs everywhere.

### The foot, after the options were drawn
- The foot (FRAME-28): which of the four drawn options?
  - **Ruled 28 Nov:** in his words: "Abis Let's make A show just the Tendy sprite with actions like a bubble, like me talking to Tendy. Try that."
- Where Tend lives.
  - **Ruled 28 Nov:** "With the garden's presses".
- A bis, drawn two ways: which one?
  - **Ruled 28 Nov:** in his words: "let's explore a bit 2 further, and combine the bubble to make it the full composer. It is "talking to tend" after all. I also want more resizing on the chat, not only collapse and expand."
- Should the resting Tendy show its standing?
  - Not answered ("-"). Drawn as only the Tendy.
- A ter, drawn with two toggles and six sizes: where the words go, which corner, how it resizes, what the folded Tendy shows.
  - **Ruled 28 Nov:** "One bubble", "Bottom-right", "Free drag, plus the step press", "Only the Tendy".
- The composer's row as one row of glyphs (attach, the program and model, Tend, Start a Tendy, Stop, Send).
  - **Ruled 28 Nov:** "that works! Make sure to icnlude tooltips on the icons and the tooltips should include the keybind. Careful with keybinds and typing conflicts!" (FD-R137).

### Still to ask him

- Tend (T) and Start a Tendy (C) are letter keys, so they act only when the caret is not in a field. Should they also get a chord that acts while he types in the bubble? ⌥ with a letter types a character on a Mac, so those are out; ⌘T and ⌘N are free in Tend's window. Not blocking: the bubble is built with the keys as they are.
- Attach and the program press have no key today. Do they get one?
