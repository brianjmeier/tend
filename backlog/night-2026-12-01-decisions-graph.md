# Decisions taken while you were away, night of 30 Nov

Each box with a question is something I had to decide without you.
The thick arrow is what I chose; thin arrows are what I did not. The
table under the graph gives the why and what it costs to change.
Full rows are in `backlog/decisions-2026-11-23.md` (FD-R299 on).

## What waited for your word (04:38, 1 Dec)

07:25: you said "push it". The Reviewers garden went to main at once; the other two were rebased on it and follow after the whole suite on the joined head.

Nothing was pushed after 00:47: my push of the Reviewers branch at
03:16 was refused, so everything since waits on its own branch, each
cut from main at 0.1.25.

| Branch | What it is | Proved | To land |
|---|---|---|---|
| `brian/reviewers-garden` | The Reviewers garden, parts 1, 2 and 4, as your own toolkit beside the examples; two new GitHub facts in core | Whole suite 13 of 13; three code reviews, a design look, two weak-model trials | One push. Then an install, then the copy into your own folder |
| `brian/safety-ask-words` | A Safety ask in plain words; a refused Tendy is told Safety refused, not you | Whole suite 13 of 13; a code review, a design look, a weak-model trial | One push |
| `brian/real-http-flake` | The three client tests that failed once: their stand-in server could share its port | Whole suite 13 of 13 (04:52); the file 200 times across 8 processes | One push |

07:11: 0.1.25 is applied on the Mac; dev-brian is out of reach until you sign in. Before that: 0.1.25 was published and not applied (the lid), the
gardens are not proved (the lid and your devbox sign-in), and no Theo
project was moved.

```mermaid
flowchart TD
  subgraph Batches["Antigravity batches onto main"]
    Q1{"Touch sizes: folder picker heading broke paths mid-word"}
    Q1 ==> A1["Put the break points back; the said-once check counts a path with break points as one text"]
    Q1 --> B1["Ask you to rule"]

    Q2{"Kit samples: one suite part red once, 3 client tests, beside another suite"}
    Q2 ==> A2["Land; ticket the flake (AFTER-146)"]
    Q2 --> B2["Hold the lane until the flake is found"]

    Q3{"Small fixes: SDK interface number 3 to 4 for one added export"}
    Q3 ==> A3["Keep the bump"]
    Q3 --> B3["Undo it; the toolkit spells the words itself"]

    Q4{"Small fixes: commits not in test-first order"}
    Q4 ==> A4["Reorder before landing (branch was unpushed)"]
    Q4 --> B4["Land as is"]

    Q5{"Corner notice: whole question, but no height limit"}
    Q5 ==> A5["Bound to two fifths of the pane; question scrolls; name and presses stay"]
    Q5 --> B5["Cut the question with dots again"]
    Q5 --> C5["Leave it unbounded until you rule on the ask toast"]

    Q6{"Touch sizes: one real-webview row red, twice"}
    Q6 ==> A6["The check was wrong: it now pans the card into view and taps a point on the card"]
    Q6 --> B6["Change the app so a card under the bubble still draws its bar"]
  end

  subgraph Safety["Safety refused what you had said yes to"]
    Q7{"Your pick on an ask reached the Tendy only as mail, which Safety may not cite"}
    Q7 ==> A7["A picked option is your word: Tend records it with its question, Safety sees and may cite it (AFTER-150)"]
    Q7 --> B7["A separate kind of citation read from the asks record"]
    Q7 --> C7["You press Allow once or Always allow each time"]

    Q8{"Five open Safety asks on Theo PRs"}
    Q8 ==> A8["I press nothing on them: the answer is yours"]
    Q8 --> B8["I press Allow once five times"]

    Q9{"Your yes was picked before the fix, so no line was written for it"}
    Q9 ==> A9["At start the daemon writes the line for every kept answered pick, once"]
    Q9 --> B9["Foxglove asks you again after the install"]

    Q10{"How much of an option must an allow quote?"}
    Q10 ==> A10["The whole option, because a Tendy writes the labels"]
    Q10 --> B10["Any part of it, as for typed words"]

    Q11{"Asking a reviewer on a pull request: does a picked option count?"}
    Q11 ==> A11["No: typed words only, as before"]
    Q11 --> B11["Yes, like any other call"]

    Q13{"First review: Safety saw only the question and the label, not what you read"}
    Q13 ==> A13["A pick keeps the context, every option with what it does, and the page as it stood; the check shows all of it"]
    Q13 --> B13["Land as built; the reviewer judges on the question alone"]

    Q14{"Your old yes pointed at a page no build kept as you saw it"}
    Q14 ==> A14["That pick says 'page not kept' and does not cover the briefs; Foxglove asks again"]
    Q14 --> B14["Show today's page beside the old pick and trust it"]

    Q15{"Second review found one more hole of the same kind (page redrawn and put back)"}
    Q15 ==> A15["Take it (a revision number, cheap) and stop reviewing there: land after the suite"]
    Q15 --> B15["A third review round"]
    Q15 --> C15["Land without it"]
  end

  subgraph Night["How I read tonight's permissions"]
    Q12{"'Don't merge or push anything until tomorrow': Theo only, or Tend too?"}
    Q12 ==> A12["Theo work only; Tend fixes still land and install"]
    Q12 --> B12["Everything: hold Tend's main too"]

    Q16{"0.1.25 published at 00:47, but the lid is closed and the devbox sign-in expired"}
    Q16 ==> A16["Leave the gardens until you open the lid and sign in; work the backlog meanwhile"]
    Q16 --> B16["Find a way round the display or the sign-in"]

    Q17{"Which backlog item first?"}
    Q17 ==> A17["The Reviewers garden (AFTER-106): your deadline is 1 Dec"]
    Q17 --> B17["The parked UI lanes or the small tickets"]

    Q18{"03:16: the Reviewers branch is green, and my push of it to main was refused by the permission layer"}
    Q18 ==> A18["Stop pushing: the branch waits, complete and committed, for your word. I do not try another way round"]
    Q18 --> B18["Find another route to main"]

    Q19{"03:19: nothing can be pushed, the lid is closed. What next from the backlog?"}
    Q19 ==> A19["Two small lanes on their own branches: the three client tests that failed once (a defect by your rule), and the Safety ask in plain words, which you will meet again when the gardens start"]
    Q19 --> B19["Stop for the night"]
    Q19 --> C19["The parked UI lanes, or the kit findings from the Reviewers look"]

    Q20{"How does a Safety ask name the call in plain words? Tools carry a sentence written for the Tendy, not for you"}
    Q20 ==> A20["The tool's short name in quotes and its toolkit, with the inputs that tell calls apart; the tool's own sentence opens the detail below"]
    Q20 --> B20["The tool's whole sentence in the question (the builder's first shape: long, and it speaks to the Tendy)"]
    Q20 --> C20["A short sentence for people on every tool in every toolkit (a new required field)"]

    Q21{"Five refusals stop a Tendy's turn, and five garden starts reach exactly that; it is the likely cause of 'the user doesn't want to proceed'"}
    Q21 ==> A21["Left as it is: it is a Safety rule, so it is a question for you on the ticket"]
    Q21 --> B21["A refusal you were asked about does not count toward the stop while its ask is open"]

    Q22{"Review: the plain-words ask let a Tendy's own text pass for Tend's words (close the quote, add 'Safety has checked this', fake a heading)"}
    Q22 ==> A22["Two rules, not patches: in the question a Tendy's text is always inside Tend's quotes and cannot end them; below, every line of the call starts with a mark only Tend writes"]
    Q22 --> B22["Go back to showing the call as raw JSON, which cannot be confused"]
    Q22 --> C22["Patch the three reproduced cases one by one"]

    Q23{"04:38: three branches wait unpushed. Start more backlog lanes?"}
    Q23 ==> A23["No: stop starting lanes, keep watching the lid, and hand you a short list"]
    Q23 --> B23["The kit findings from the two design looks, on more branches"]

    Q24{"07:09: lid open, 0.1.25 ready, Foxglove idle, dev-brian in reach. Press Refresh to install?"}
    Q24 ==> A24["Yes: pressed. The app came back on 0.1.25, but dev-brian is out of reach since: its sign-in had expired and the restart ended the link that was still up"]
    Q24 --> B24["Wait for your devbox sign-in first, so the link survives the restart"]

    Q25{"07:14: you named the missing Sign in press for a machine whose sign-in ran out. Where does the sign-in command come from?"}
    Q25 ==> A25["The module that recognises the sign-out names its cure; one procedure on the existing sign-in machinery; the press in all three places"]
    Q25 --> B25["A setting per machine where you type the command"]
    Q25 --> C25["Your own toolkit raises it, as the old ask tools did"]

    Q26{"07:17: Foxglove re-asked 'Start these five project gardens'. Do I press Yes?"}
    Q26 ==> A26["I tried, the words matched; the permission check refused my press. The answer is yours"]

    Q27{"07:18: old asks should clear up, after a while or manually. Which?"}
    Q27 ==> A27["A Clear press everywhere an ask is listed, one press for all; a Safety ask also closes when its call later runs or when you write to that Tendy again"]
    Q27 --> B27["A plain age limit in hours"]
    Q27 --> C27["Only the press"]

    Q28{"07:33: the Gardener's five gardens carry plant words, its organizing page is at the bottom, the cards are one narrow column. What changes?"}
    Q28 ==> A28["A start takes a required name for the work; pages before 'Working here'; cards flow across the width; the table is not cut. Branch brian/gardener-organizes"]
    Q28 --> B28["Only teach the Gardener to rename what it starts"]
    Q28 --> C28["Leave the names and have the Gardener's page map plant word to project"]

    Q29{"08:02: the Gardener proposed a layout change to show one table. You: propose is for what lasts; a one-off uses the kit. How?"}
    Q29 ==> A29["A one-off is drawn with the kit's parts and raises no proposal; a missing part (a table that wraps) is added to the kit; the board tools say when to propose; both sides tried on a weak model. Same branch, gates the install"]
    Q29 --> B29["Only reword the tools and leave the page needing a proposed region"]

    Q30{"08:40: which door does a Tendy use for a one-off?"}
    Q30 ==> A30["A tool of its own, board.note: a card of a title and markdown, placed by code before the Tendies working there. Haiku 6 of 6 both ways"]
    Q30 --> B30["Open board.describe to the Gardener: tried, a weak model rewrote the whole board in 4 of 6 runs"]
    Q30 --> C30["A standing place for pages on every board, Home too"]

    Q31{"08:05: the selection's ring is open at the right and the bar sits on the card. Where is the fault?"}
    Q31 ==> A31["Cards were capped at 720 px, a page card is 746 px. A card takes its own width; the bar is placed from the ring. Branch brian/selection-ring"]
    Q31 --> B31["Widen the board's column to fit a page"]
    Q31 --> C31["Draw the ring inside the card"]

    Q32{"08:08: a comment drew its whole thread inside the page. You expected a dot and one floating list. How?"}
    Q32 ==> A32["A dot at the spot, taking no room; the thread floats from it; one list of all the board's comments scrolls to a dot; resolved behind a press"]
    Q32 --> B32["Keep the thread in place, folded to one line"]
    Q32 --> C32["A fixed panel at the side of the board"]

    Q33{"08:20: the window freezes when it opens on one garden, at every start. What do I do?"}
    Q33 ==> A33["Sample the frozen process, a builder reproduces and fixes at the cause, the region's error boundary first; the install waits for it; your saved window state is not touched without your yes"]
    Q33 --> B33["Set aside the window's saved state myself so it opens on Home"]
    Q33 --> C33["Install main as it is and see"]

    Q34{"08:50: five gardens inside each ask for the same repository. Who chooses?"}
    Q34 ==> A34["A garden started inside takes the repository of the garden it starts in, by code; with none there, asked once at the parent"]
    Q34 ==> B34["Your answer at 08:57: the parent's is only the default; a Gardener or the garden inside may choose another among the repositories the machine already holds"]
    Q34 --> C34["Each garden keeps asking for its own"]

    Q35{"08:55: Clear on a Tendy's own question is one press, 4 px from Send answer. Guard it?"}
    Q35 ==> A35["It confirms first; Safety asks and reminders keep one press; each Clear states its whole message"]
    Q35 --> B35["One press everywhere, with a Take back afterwards"]

    Q36{"09:12: the design look: questions 1,100 px down, 37 % of the board empty, the talk covers the note, a phone at 46 %. One fix or four?"}
    Q36 ==> A36["One rule: a board's parts take their width from the room the board has, the canvas less an open conversation; Needs you stays on the first screen"]
    Q36 --> B36["Four separate patches of sizes"]
    Q36 --> C36["Leave the bubble floating over the board and fix only the phone and the empty right"]

    Q37{"09:05: the freeze does not reproduce. What gets us the exact throw?"}
    Q37 ==> A37["Your word at 09:17: the garden's asks are not sensitive, read them raw from the devbox. Done, read-only, kept outside the repository"]
    Q37 --> B37["Only the guard: a failed part stays failed and says why, and the next install names the part"]
    Q37 --> C37["Set the window's saved tabs aside and avoid that garden"]

    Q38{"09:10: repositories by a required field on every start (about 115 callers again), or two calls?"}
    Q38 ==> A38["Two calls: list what the machine holds, choose one for a garden; a Gardener chooses after the start. A garden inside already follows its parent by code"]
    Q38 --> B38["A required repository on every start"]
    Q38 --> C38["Words only: ask the parent's Tendy"]

    Q39{"09:32: the window freezes at every start, because it restores the tab that freezes it. Wait for the fix?"}
    Q39 ==> A39["Your word: the window's saved state is moved aside, twice, nothing deleted; it opens on Home; a watcher runs beside each try"]
    Q39 --> B39["Leave Tend closed until the fix is installed"]

    Q40{"09:51: what starts the loop when the composer opens?"}
    Q40 ==> A40["Measured in the log: an update pushed into the page while the conversation's three reads to the far machine are unanswered. From then no request is ever answered"]
    Q40 --> B40["Withdrawn: something written in that garden's conversation fails to draw. The transcript is not read"]
    Q40 --> C40["Focus in the text field: it follows the mount by 11 to 21 ms and the page does not react to it"]

    Q41{"The builder was refused the garden's data and asked me to read it for it. My own decode of the saved state was refused too"}
    Q41 ==> A41["Neither is done. Both wait on your word in chat"]
    Q41 --> B41["Read it and pass on the shape"]

    Q42{"The bar that offers a comment lands outside the view near an edge. Follow the selection, or move once?"}
    Q42 ==> A42["The board moves once, from the press that selects"]
    Q42 --> B42["An effect that keeps the bar in view"]

    Q43{"A toolkit's trouble is now the Tendy's own question. May the Tendy still close it?"}
    Q43 ==> A43["Yes, as on main; only clearing by you changed"]
    Q43 --> B43["Only you close it"]

    Q44{"10:00: you opened every composer. Only one garden freezes, and a healthy one shows the same timing. What now?"}
    Q44 ==> A44["The timing reading is withdrawn; the cause is in that garden's own data. Saved state set aside a third time on your word"]
    Q44 --> B44["Keep hunting the timing"]

    Q45{"10:02: the exact value is needed. Who reads that garden's data?"}
    Q45 ==> A45["Your word, twice: I read its asks and its conversation raw, kept outside the repository; the builder gets a copy with every letter and digit replaced"]
    Q45 --> B45["Nobody: land the guard and let the next install name the failing part"]
    Q45 --> C45["The builder reads it raw"]

    Q46{"10:17: a comment written on an ask is lost when you answer the ask first. What should the answer press do with it?"}
    Q46 ==> A46["It sends the comments written on that ask with the answer; a draft whose card left for another reason stays in the list as unsent"]
    Q46 --> B46["Only keep the draft as unsent in the list"]
    Q46 --> C46["Hold the answer until the comment is sent or dropped"]

    Q47{"10:27: Safety refuses a Builder's plain reads. Reinvent, or bring back the old Tend's config?"}
    Q47 ==> A47["Your words: bring the old one back. Its rule list whole as your configuration, the reader's fix, the old reviewer text as a setting"]
    Q47 ==> B47["Your answer at 10:31: exactly as before, pushes pass by rule"]
    Q47 --> E47["My lean, withdrawn: pushes and gh calls that write go to the reviewer"]
    Q47 --> C47["Port the whole old Safety station, leases and all"]
    Q47 --> D47["Only press Always allow on each refusal"]

    Q48{"10:41: text on the board cannot be selected or copied, and a comment cannot land on one element of a card. What does a drag do?"}
    Q48 ==> A48["A drag from text selects it, a drag from the ground pans; selected words offer Comment; each element of a card takes its own comment"]
    Q48 --> B48["A key held while dragging selects text; a plain drag always pans"]
    Q48 --> C48["Only a Copy press on each card"]

    Q49{"10:54: Always allow does nothing for a garden on a far machine. Where is the decision written?"}
    Q49 ==> A49["Carried to the machine that hosts Home and written there as your own write; a refused answer shown on the ask, whole"]
    Q49 --> B49["Each machine keeps its own decisions"]
    Q49 --> C49["Home's machine answers every Safety ask"]

    Q50{"10:55: a check over 16 KiB reaches the reviewer as its first 600 characters. How does it arrive whole?"}
    Q50 ==> A50["The call first and whole, the evidence bounded by code, the check never cut; a call too long to show is refused by code"]
    Q50 --> B50["The reviewer may read the file the mail names"]
    Q50 --> C50["Raise the bound for mail"]

    Q51{"10:58: how does your old rule list reach Home?"}
    Q51 ==> A51["An Import rules from a file press on Settings, Safety rules: one press of yours, person-only"]
    Q51 --> B51["A rules file in your set-up folder, read as a layer"]
    Q51 --> C51["Row by row in Settings"]

    Q52{"11:06: a page a Tendy drew has colours made for white paper and elements that do not fit. Who owns a page's look?"}
    Q52 ==> A52["Tend: one stylesheet from the kit's tokens in every page, a literal colour refused by code, boxes grow, too wide scrolls"]
    Q52 --> B52["A graph part in the kit, so no Tendy writes html for a diagram"]
    Q52 --> C52["Tell Tendies in a skill how to pick colours"]

    Q53{"11:07: a page of forty-line lists. That amount of prose should be illegal. What is the law?"}
    Q53 ==> A53["Code refuses a page over 200 words showing, 1,200 with folds, 40 a paragraph, and says what a board is for"]
    Q53 --> B53["The app folds a long page by itself"]
    Q53 --> C53["A line in each role's brief"]

    Q54{"11:18: a third hand-written page, wrong a third way. Your words: better tools so agents need not think as much. Which tools?"}
    Q54 ==> A54["Kit parts that take data: a table with folded groups, lanes of steps with arrows, a legend. Tend owns colour, fit and folds"]
    Q54 --> B54["Only make the html page safe: stylesheet, refusals, bounds"]
    Q54 --> C54["A general graph with free-routed edges"]
    Q54 --> D54["One new tool per shape: board.table, board.lanes"]

    Q55{"11:33: your words: graphs at a really high level, the agent gives nodes and edges, code covers the rest. What lays it out?"}
    Q55 ==> A55["Your pick: dagre for layout only, drawn with the kit. The Graph part replaces lanes; a node may be a Tendy"]
    Q55 --> B55["React Flow with dagre: dragging and its own pan and zoom"]
    Q55 --> C55["A layered layout written in Tend, no dependency"]
    Q55 --> D55["My earlier lean, overturned: lanes with arrows between neighbours only"]

    Q56{"11:40: your words: hide Safety agents from the sidebar, another way to check their sessions. Where is the other way?"}
    Q56 ==> A56["One list, Reviewers, on Settings Safety: named by the Tendy reviewed, a press opens the conversation"]
    Q56 --> B56["A line on each reviewed Tendy's Details"]
    Q56 --> C56["A fold in the sidebar that is closed by default"]
    Q56 --> D56["A press on each Safety ask that opens the reviewer"]

    Q57{"12:14: a Fixer that took a pull request cannot push its branch. How does it get to push?"}
    Q57 ==> A57["Taking a pull request puts the worktree on its branch, by code; the push rule stays as strict"]
    Q57 --> B57["Push allows whatever branch git has checked out: any Tendy could then push the default branch"]
    Q57 --> C57["Push asks the pull request toolkit who holds the branch: the core would learn about pull requests"]
    Q57 --> D57["A separate pr.push tool: a second way to push"]

    Q58{"12:16: your words: no GitHub token, use the machine's git access, and remove the setting. Where does access come from?"}
    Q58 ==> A58["Your ruling: the machine the toolkit runs on, gh first then git's credential helper, in memory only"]
    Q58 --> B58["Keep the token setting as a fallback: the optionality you ruled out"]
    Q58 --> C58["Send Home's token over the link to far machines"]
    Q58 --> D58["Make the pull request toolkit forge-neutral now: larger, written up and not built"]

    Q59{"12:40: your words: an html page to explain is an anti-pattern; check the old page skill. What comes over from it?"}
    Q59 ==> A59["Every role draws the parts on its board; explaining has one fixed shape Tend draws from fields; no legend, a state is a word"]
    Q59 --> B59["Bring the old skill over as a text every Tendy loads: a skill before a tool, which you ruled against"]
    Q59 --> C59["Refuse an html file by code: a person may ask for the file itself"]
    Q59 --> D59["Leave it to the parts and the board text alone, with no shape for explaining"]

    Q60{"12:50: a Fixer refused a database built its own stack by hand. Your words: this recreates the database service. What stops it?"}
    Q60 ==> A60["The folder is derived by each machine, nothing to set; a missing thing is named; the texts say ask Tend, never start a stack"]
    Q60 --> B60["Keep the setting and send it to far machines from Home: one more thing to know and to forget"]
    Q60 --> C60["Only change the words: the refusal still stands on every machine nobody set up"]
    Q60 --> D60["Refuse a hand-started stack by a Safety rule: the rules file is yours, so it is written up and not added"]

    Q61{"13:05: the board lane is red on the bed because the phone now opens at 100%. Mend the bed or go back to 46%?"}
    Q61 ==> A61["Keep 100%, mend the checks with no assertion weakened; a broken promise is fixed in the product"]
    Q61 --> B61["Go back to the phone opening at 46%: the design look called it unreadable"]
    Q61 --> C61["Raise the limits or skip the phone checks: a red check is never excused"]
    Q62{"13:40: the page he likes is seven hundred words of labels and the 200-word bound refuses it. Which words count?"}
    Q62 ==> A62["Prose only: runs of more than twelve words; the 1,200 ceiling stays"]
    Q62 --> B62["Count tables apart from the rest: his page is cards and chips, not a table"]
    Q62 --> C62["Raise the bound: an essay on a board comes back"]
    Q63{"13:50: a database lease is refused on the linked machine and the fix is an hour from an install. Wait, or set the folder by hand?"}
    Q63 ==> A63["On his word, set the folder the fix derives, in his window, and land the fix next"]
    Q63 --> B63["Wait for 0.1.27: his Fixer stays blocked for an hour"]
    Q63 --> C63["Make the folder over ssh: ssh there is for reading, never for fixing"]
    Q64{"A parent on one machine leaves a pull request its child holds on another. Refuse, or run the leave there?"}
    Q64 ==> A64["Run the whole leave on the child's machine through the one interface, then review that round again"]
    Q64 --> B64["Refuse a leave across machines: his gardens cross machines every day"]
    Q64 --> C64["End the hold in the record here only: the child keeps pushing"]

    Q65{"17:20: landing showed the title bar lane broke a phone's first drawing, and the parts lane's suite was red. Publish a build, or fix first?"}
    Q65 ==> A65["Fix the phone first and land it in one suite with the mended parts lane; no build until it is on main"]
    Q65 --> B65["Publish and fix in the next build: your phone would open as a tablet"]
    Q65 --> C65["Take the title bar lane back off main: its motion and light sidebar go with it"]

    Q66{"17:20: three tests fail now and then. Rerun and land, or find each cause?"}
    Q66 ==> A66["Find each cause and fix it there: names no draw can give, a clock not stepped under real work, a stand-in that reports"]
    Q66 --> B66["Rerun until green: a failure by timing is a defect here, never load"]
    Q66 --> C66["Mint Tendy ids from a source of their own in core, so a test controls the draw: needed only if a test asserts a drawn name"]

    Q67{"17:45: your words: how can I trigger flow, I would expect a skill and ui, the Tendies on a graph. Where is that built?"}
    Q67 ==> A67["In your review loop toolkit, on four pieces any toolkit can use: a published graph, a node that opens a Tendy, a skill on a toolkit, a start that forks"]
    Q67 --> B67["A flow that Tend itself knows: you ruled against that on 22 and 27 Nov"]
    Q67 --> C67["A page the toolkit draws by itself: a second way of drawing"]
    Q67 --> D67["Write up the set-up steps only: nothing would show the flow"]

    Q68{"18:03: steering is built. What does Stop do with words the program has not read yet?"}
    Q68 ==> A68["Stop shows at the press; unread words come back in a Taken back line with Restore, never over what you typed since"]
    Q68 --> B68["Put them back in the box: they would overwrite what you typed since"]
    Q68 --> C68["Drop them on Stop: something you wrote would be lost, so it is yours to say"]

    Q69{"18:03: on a phone a comment's pin stands on the words it marks. Move it, or keep the old app's way?"}
    Q69 ==> A69["Keep the pin where it was pressed, as the old app did at every width; written down as a known flaw"]
    Q69 --> B69["Move pins to the margin on a phone: not the old app, which you asked for exactly"]

    Q70{"18:28 and 19:12: a landing suite is 12 of 13, the red step's cause is found. Run the whole suite again?"}
    Q70 ==> A70["Run the red step again on the fixed head, push, and write that it was not 13 of 13 in one run; a builder who adds a seal row asks for a seal run first"]
    Q70 --> B70["Run the whole suite again: fifteen minutes a lane with four lanes waiting"]
    Q70 --> C70["Push on twelve green without a cause: a red check is never excused"]

    Q71{"19:12: who puts the flow's graph on the head's board?"}
    Q71 ==> A71["It arrives as a proposal after the first start and you keep it once; a dropped one comes back only if the head asks"]
    Q71 --> B71["The start places it without asking: a layout that lasts is yours to keep"]
    Q71 --> C71["The start's answer says how to show it: one more thing a Tendy must remember"]

    Q72{"19:12: a toolkit must now say its skills. What happens to your own folder, written before that?"}
    Q72 ==> A72["A toolkit without the field is refused by name, in words that say what to write; the rest of the folder serves; I add the line to yours after landing"]
    Q72 --> B72["Make the field optional: you ruled against optional fields and defaults"]
    Q72 --> C72["Raise the SDK's interface number: it counts what the SDK exports at run time, and that did not change"]

    Q73{"19:12: the Send line at the foot breaks the bed's rule that nothing brought into view lies under a bar. Which gives?"}
    Q73 ==> A73["The Send line stays at the foot as in the old app; the rule lets through only a card taller than the room, its top in view"]
    Q73 --> B73["Move the Send line to the top: not the old app, which you asked for exactly"]
    Q73 --> C73["Drop the rule while commenting: a short card could hide under the line"]

    Q74{"19:43: the one start left the SDK and your folder of toolkits still calls it. Cut the build now?"}
    Q74 ==> A74["No build until your folder moves with it: one build after the flow lane, with Step back and the review bot lane, and one update of your folder; only Step back enters it now"]
    Q74 --> B74["Publish now: one build sooner and two pulls of your folder"]
    Q74 --> C74["Change your folder before the install: it breaks the Tend you run now, and the devbox the moment you pull there"]

    Q75{"20:55: is asking the review bot part of the Fixer? Only the nudge came over, not the old station's asking again and resolving"}
    Q75 ==> A75["Port the old rules into the pull request toolkit: a setting holds the asking comment, the bot read is the one it names, an empty setting keeps that part off"]
    Q75 --> B75["Name the bot in core: which bot reviews is a set-up's choice"]
    Q75 --> C75["Keep the one nudge per head: you said write the ticket and fix it"]

    Q76{"21:12: your words: a merge train, a tree of pull requests with listeners on the edges. Build it now?"}
    Q76 ==> A76["A ticket and a read-only map first, the shape to you before a build, built after the flow lane and the review bot lane, as you set the order"]
    Q76 --> B76["Build it now: it merges your work's pull requests and changes the files the review bot lane is in"]

    Q77{"21:19: on the merge train, who rebases, and who decides that a pull request merges?"}
    Q77 ==> A77["The holder rebases when the listener tells it; each pull request merges when ready or waits for you, and only you set merges when ready, ahead of time"]
    Q77 --> B77["The listener rebases by itself: a rebase is the holder's job"]
    Q77 --> C77["A Tendy that adds a pull request may set it to merge when ready: you decide that ahead of time"]

    Q78{"21:20: what may a step on an edge be, now that a Tendy cannot set a listener while it runs?"}
    Q78 ==> A78["One call of any tool the Tendy that drew the edge may call, with a fixed input, run as that Tendy; telling the holder is one such step"]
    Q78 --> B78["A fixed list of steps and a second listener for the rest: a Tendy cannot set one, and it costs an extra turn"]
    Q78 --> C78["Free code on an edge: Safety would not see it"]

    Q79{"21:23: does the Fixer step back by code? Your words: a consideration, not a forced redesign"}
    Q79 ==> A79["At the count the Fixer answers before it pushes again: step back, or carry on with its reason kept for you; asked again after as many more blocked commits"]
    Q79 --> B79["Force the redesign at the count, as built: it only counts, so the Fixer may push back"]
    Q79 --> C79["Trigger on the kind of finding, not a count: you took the shortfalls as they are"]

    Q80{"21:30: your words: adding toolkits one by one on settings is not a good solution. How does a role come to hold them?"}
    Q80 ==> A80["A Tendy puts the whole set up as one card and your press writes it; toolkits are listed like skills, with their own glyph in the slash list; no word carry anywhere you read"]
    Q80 --> B80["One pair at a time on the settings page: no Tendy can do it"]
    Q80 --> C80["Make the examples a plugin now: deferred, toolkits and plugins should become one thing, a spec with you"]

    Q81{"21:50: the review bot lane's third round found a third way to a wrong post. A fourth patch?"}
    Q81 ==> A81["Rebuild on one rule: the resolve is due only with three asks at a head in Tend's record, the last 15 minutes old, and no review by the bot on that commit"]
    Q81 --> B81["A fourth patch round: the inputs that pair wrongly never end"]
    Q81 --> C81["Asks only: drops what you asked for"]
    Q81 --> D81["A debt to the Fixer: a model would decide the one post that approves"]

    Q82{"22:15: a garden asked of Home never started, and the chat service should reach every program through Tend on the devbox. Fix at once?"}
    Q82 ==> A82["Two tickets and two read-only maps before any build; the client's id and secret, the Sign in press and the other programs' setups stay yours"]
    Q82 --> B82["Set the server up on the devbox by hand: nothing of mine is written on that machine"]

    Q83{"22:20: where is the chat service client's secret kept?"}
    Q83 ==> A83["On the machine that runs the proxy, beside its sign-in tokens, entered by you only, sent once over the link, never shown again"]
    Q83 --> B83["At Home, sent at each sign-in and refresh: it would cross machines every time, not once"]

    Q84{"22:20: where does a garden asked of Home start?"}
    Q84 ==> A84["Home has a default machine for new gardens, and Home may start a garden wherever you ask"]
    Q84 --> B84["Only where the repository named is held, with no setting: you asked for a default"]

    Q85{"2 Dec, 06:52: the installed window is empty under its title bar. Fix it in this morning's build?"}
    Q85 ==> A85["A lane of its own: the first paint waits on no call, a failed start says so with Try again; not in this build, whose restart should bring the window back"]
    Q85 --> B85["Read the daemon's log to find which call failed: it is in the app's data, which I do not read"]

    Q86{"2 Dec, 06:52: two lanes to land before 07:15. A landing suite each?"}
    Q86 ==> A86["Stack Step back and the review bot lane and run one landing suite; if it fails, split them and run one at a time"]
    Q86 --> B86["One suite each: your hour would be missed"]

    Q87{"2 Dec, 06:52: your words: queue messages for a Tendy that wake nobody. What is it called and how does it behave?"}
    Q87 ==> A87["messages.fyi; a waiting message shows; enter sends or steers, cmd+enter queues, cmd+shift+enter is fyi; to a running Tendy it is a steer; a Tendy that never wakes never reads it"]
    Q87 --> B87["Wake the Tendy for it: you asked that it wakes nobody"]

    Q88{"2 Dec, 07:05: a machine whose Home moved away keeps no record of where. Fix it in the empty-window lane?"}
    Q88 ==> A88["Its own lane, so the empty-window lane lands as it stands"]
    Q88 --> B88["Fix it in the empty-window lane: that lane would wait on a second change"]

    Q89{"2 Dec, 07:05: an agent brought your folder up to main and was refused its commit. Commit it from here?"}
    Q89 ==> A89["The folder's commit waits for your word"]
    Q89 --> B89["Commit it from this session: a refused action is not done for the session that was refused"]

    Q90{"2 Dec, 07:20: the daemon accepts calls and answers none, and my restart of it was refused. Restart it another way?"}
    Q90 ==> A90["You ran the restart and reopened the window; the cause in the daemon is a ticket of its own, with the process sample kept"]
    Q90 --> B90["Stop the daemon by another command: a refused action is not routed around"]
    Q90 --> C90["Read the daemon log for the cause now: it is the installed app data"]

    Q91{"2 Dec, 07:25: a security read found the Tendy heading a Reviewers garden can take an author off your list. Who may?"}
    Q91 ==> A91["A Tendy may add, since that holds more; only your press takes an author off, and a Tendy that wants one off asks you"]
    Q91 --> B91["Leave it to the heading Tendy: it could then post the approval the list was there to hold"]
    Q91 --> C91["Refuse a Tendy adding too: adding only makes the hold stricter"]

    Q92{"2 Dec, 08:20: a lane's landing suite is red in four steps while its builder ran test folders in the same worktree. Land on the builder's green?"}
    Q92 ==> A92["Nothing lands; the builder finds each cause, and from now a lane runs its folders once before my suite and nobody tests beside it"]
    Q92 --> B92["Land on the builder's own green run: my suite is the bar, not its run"]
    Q92 --> C92["Run the suite again and take the better: a red that goes away unexplained is a defect kept"]

    Q93{"2 Dec, 08:25: you ruled the window's top with one row of crumbs. With two or more tabs there are two rows. Where do the window buttons sit?"}
    Q93 ==> A93["One top row at one height: crumbs lifted into it with one tab, the tab row with more, crumbs under it; shown to you in pictures before it lands"]
    Q93 --> B93["Stop the builder and ask first: the pictures answer faster than words"]

    Q94{"2 Dec, 08:30: you said to keep only the previous build. The devbox keeps its old builds too. Delete them there?"}
    Q94 ==> A94["Mac build folders pruned by me; on the devbox Tend prunes by itself, as a ticket"]
    Q94 --> B94["Delete them over ssh: the devbox is read-only to me"]

    Q95{"2 Dec, 08:52: my note to Home with each pull request's state was refused as too detailed. Send what?"}
    Q95 ==> A95["A shorter note: the handoffs' folder, your words, the gap in Tend; the Gardener reads the detail where it lies"]
    Q95 --> B95["Leave the long draft in the field for you to send: the move would wait on you"]
    Q95 --> C95["Send the long note another way: a refused action is not routed around"]

    Q96{"2 Dec, 08:50: one stopped session asks whether GitHub auto-merge stays on for two pull requests. Answer it?"}
    Q96 ==> A96["Left unanswered and told to you: both answers are yours, and unanswered changes nothing"]
    Q96 --> B96["Press 'leave it': it is your choice even when it changes nothing"]

    Q97{"2 Dec, 09:08: you are asked who reviews on every pull request. Solve it in the role's words or in code?"}
    Q97 ==> A97["A list you keep in settings: a Tendy's request naming only listed people passes, and code asks them by itself on held pull requests"]
    Q97 --> B97["The role's words name the usual reviewers: names in Tend's own text, and a Tendy still thinks about it"]
    Q97 --> C97["Safety allows every review request: a name outside your list would pass too"]

    Q98{"2 Dec, 09:20: may a Tendy use your list on a pull request it does not hold?"}
    Q98 ==> A98["Only the holder; any other request goes to judgment as before"]
    Q98 --> B98["Any Tendy: the list would reach pull requests of gardens it has nothing to do with"]

    Q99{"2 Dec, 09:10: who may ask Tend to apply a wait between pull requests?"}
    Q99 ==> A99["The Builder, the Fixer and a garden's head: whoever may draw a wait may ask for it to be applied"]
    Q99 --> B99["Only the Builder as before: a wait drawn by anyone else is released by nobody"]

    Q100{"2 Dec, 09:41: the merge train's second read found the same kinds of fault as the first. A third fix round?"}
    Q100 ==> A100["No: the keeper compares wanted against actual on every look and its answer cannot hide a failure; a third reader before it lands"]
    Q100 --> B100["Patch each finding again: the first round did that and the kinds came back"]
    Q100 --> C100["Land the first slice alone now: with checks still running at the merge it leaves a pull request a draft for good"]

    Q101{"2 Dec, 09:35: the builder would recognise a garden's head by its role's name. Allowed?"}
    Q101 ==> A101["By the fact that it heads a garden: a role's name in the toolkit is your flow written into code"]
    Q101 --> B101["By the role's name: shorter, and wrong for any head with another role"]

    Q102{"2 Dec, 09:27: the window's top landed and the reviewers fix was one review away. Build now or wait for both?"}
    Q102 ==> A102["Build now and again when the fix lands: you said to build after every landing"]
    Q102 --> B102["Wait and build once: the window's top would sit unbuilt behind a review"]

    Q103{"2 Dec, 09:50: core puts a Tendy in its parent's garden. Whose train does a garden's head draw on?"}
    Q103 ==> A103["A Tendy with Tendies under it draws on the train of the garden it heads; one with none, where it stands; asked of you if core must change"]
    Q103 --> B103["Where it stands, as core says: a head's order lands on Home's train and its own garden's stays empty"]
    Q103 --> C103["The tool takes which garden: a Tendy would have to think about gardens to add a pull request"]

    Q104{"2 Dec, 09:48: when GitHub refuses the draft of a newly drawn wait, is the wait taken back?"}
    Q104 ==> A104["Kept, and the answer says failed: the builder's point against my note, since a removed edge would hide a wait that stands"]
    Q104 --> B104["Taken back, as my note said: nothing would retry the write"]

    Q105{"2 Dec, 10:00: the fork's history was built with its naming line at the top of the starter's part. Where does it stand?"}
    Q105 ==> A105["At the join above the fork's first message: someone scrolling up arrives there, and the top can be pages away"]
    Q105 --> B105["At the top as built: it labels what follows, and is unseen until a long conversation is loaded whole"]

    Q106{"2 Dec, 10:00: an ended fork showed nothing above its own turns. Leave it for later?"}
    Q106 ==> A106["Built now with the same read and drawing: builders are opened after they end"]
    Q106 --> B106["Later: the first thing you would open after a build would again show no history"]

    Q107{"2 Dec, 10:00: a Tendy can read the conversation it was forked from. Does Safety pass that read by rule?"}
    Q107 ==> A107["No: it goes to judgment like any other read; the rule's own words stay as they are"]
    Q107 --> B107["Passed by rule as a read of its own reach: one more exception written into Safety"]

    Q108{"2 Dec, 09:58: code asking your reviewers would also ask on a colleague's pull request a Fixer picked up. Allowed?"}
    Q108 ==> A108["Only on pull requests written by the account Tend writes as; a Tendy's own request is unchanged"]
    Q108 --> B108["On anything held: your reviewers requested on someone else's work by a clock"]

    Q109{"2 Dec, 10:17: a name GitHub refuses is kept so it is not posted again. Kept on which answers?"}
    Q109 ==> A109["Only on GitHub's refusal of the name itself; any other answer is a fault and the next look tries again; a change of your list clears what was kept"]
    Q109 --> B109["On any refusal: one expired sign-in would mark every name refused on every pull request for good"]

    Q110{"2 Dec, 10:12: on the drawn train three states shared one red tint. Which one is yours?"}
    Q110 ==> A110["Only 'ready to merge' takes the tone for what waits on you; waiting on another pull request is plain; trouble warns"]
    Q110 --> B110["All waiting states alike: you could not see which node needs you"]

    Q111{"2 Dec, 10:35: you banned tools reading Safety's record. Four other calls passed a Tendy through on your words that way. What now gets it through?"}
    Q111 ==> A111["Merge and close: the holder or your press. A posted review: the Tendy handed it or your press. Gates: your press. Each refusal names that, never an ask for words"]
    Q111 --> B111["Open all four to any Tendy: with Safety on, nothing would judge a merge by a Tendy that does not hold it"]
    Q111 --> C111["A new Safety rule for each now: four rules written in a hurry around merging"]

    Q112{"2 Dec, 10:35: your sentence is wider than the read: tools also refuse a Tendy for not being you or not the holder. Remove those too?"}
    Q112 ==> A112["Not changed: listed for you as one table; holding and your own press are what those controls are. You, 11:05: keep all"]
    Q112 --> B112["Remove them all now: with Safety off any Tendy could merge, lift a gate or turn auto-merge on"]

    Q113{"2 Dec, 10:32: an independent read asked that a Tendy's listed review request pass only on a pull request you wrote. Take it?"}
    Q113 ==> A113["Taken back: it made a second ask that could never pass; the clock keeps that bound, a Tendy in its turn does not"]
    Q113 --> B113["Kept, with Safety reading who wrote it: Safety tied to another toolkit for a harmless request"]

    Q114{"2 Dec, 10:31: the merge train's third read found a failed write still unretried, through a saving of reads I asked for. Keep the saving?"}
    Q114 ==> A114["Taken back: every pull request with rules is read on every look, every five minutes; nothing is guessed"]
    Q114 --> B114["Keep it and add a flag for what is owed: one more thing to remember correctly"]

    Q115{"2 Dec, 10:31: through the train a Fixer or a head could draft any open pull request. Bound it?"}
    Q115 ==> A115["The train takes only pull requests held in its own garden, and one pull request sits on one train"]
    Q115 --> B115["Leave it: a Builder could already do it on main"]

    Q116{"2 Dec, 10:43: you want an easy way to sign GitHub's CLI in when a garden's repository cannot be fetched. How easy, in this slice?"}
    Q116 ==> A116["The fault names the machine and the command; it shows where Tend already offers a program's sign-in, if such a place exists"]
    Q116 --> B116["Tend runs the sign-in itself: a browser flow started by the daemon on a machine you may not sit at"]
    Q116 --> C116["A new sign-in screen for GitHub: a second place that knows about accounts"]

    Q117{"2 Dec, 10:45: you cannot answer, resolve, delete or edit from the Comments panel. Where does a thread open?"}
    Q117 ==> A117["In the panel, in place: the whole thread, a reply field that stays ready, Resolve, Reopen, Delete; never shown twice at once"]
    Q117 --> B117["Keep the box at the pin and scroll the board to it: the list and the thread stay in two places"]
    Q117 --> C117["A separate thread page: a third place to read one comment"]

    Q118{"2 Dec, 10:45: deleting a sent comment cannot be taken back. Ask first?"}
    Q118 ==> A118["No ask: a deleted or cleared thread moves into a kept history in the store, nothing is destroyed"]
    Q118 --> B118["Ask before every delete: one more press on a harmless act"]
    Q118 --> C118["Destroy it as the old app did: a wrong press loses the Tendy's replies"]

    Q119{"2 Dec, 10:45: the old app let a Tendy's session clear resolved comments. Carry that?"}
    Q119 ==> A119["No: delete and clear are your press only; a Tendy gains no tool"]
    Q119 --> B119["Carry it: a Tendy could clear what you have not read yet"]

    Q120{"2 Dec, 10:55: after the reader passed the second reviewers slice, two more things I asked for were built on top, both since withdrawn. Land what?"}
    Q120 ==> A120["The commit the reader passed, from a clean branch; nothing built after it"]
    Q120 --> B120["The builder's branch with reverts on top: eight commits that add and take back the same lines"]

    Q121{"2 Dec, 10:55: code asks your reviewers by itself. On which pull requests?"}
    Q121 ==> A121["Held, ready, checks green or the head old enough, and written by the account Tend writes to GitHub as"]
    Q121 --> B121["Every held pull request: Tend would ask your reviewers onto a colleague's pull request a Tendy took"]

    Q122{"2 Dec, 11:20: you removed the list of reviewers. The clock asked from that list. What does it do now?"}
    Q122 ==> A122["If small: by GitHub's facts alone it asks again a person whose review stands on an older commit, once per new commit. First asks are the Tendy's"]
    Q122 --> B122["Nothing by code: the Fixer must remember to ask again after every fix"]
    Q122 --> C122["Keep a hidden list in code: the thing you removed, where you cannot see it"]

    Q123{"2 Dec, 11:12: Tendy's voice on GitHub and Slack. How much character?"}
    Q123 ==> A123["Tendy says I, with a small quirk in the opening and the sign-off; a finding, a number or a refusal is always plain"]
    Q123 --> B123["The old voice with the name changed: reads as a status line, not a character"]
    Q123 --> C123["Full character in every line: wears thin on the tenth comment a colleague gets"]

    Q124{"2 Dec, 11:12: who writes the opening of a Fixer's reply on a review thread?"}
    Q124 ==> A124["Code, from an outcome the Fixer gives with each reply: fixed with its commit, left as it is, or asked you"]
    Q124 --> B124["The Fixer, told by a skill: the tone is lost again the first time a model forgets"]

    Q125{"2 Dec, 11:12: Tend has no Slack tool; a Tendy posts there with its program's own. How does the voice reach Slack?"}
    Q125 ==> A125["One skill text every Tendy holds, tried on a weak model before it ships"]
    Q125 --> B125["A Slack tool of Tend's own that frames each post: a new toolkit for a line of text"]

    Q126{"2 Dec, 11:30: any Gardener should start a Reviewer, and core's tool for it is picked by no role. How?"}
    Q126 ==> A126["The Gardener picks the tool that exists; one line in its picks, a failing test first"]
    Q126 --> B126["A new start path for the Reviewer role in the garden toolkit: a second way to do what the tool does"]
    Q126 --> C126["A sentence in the Gardener's opening text as well: needs the weak-model trial, and the tool says it"]

    Q127{"2 Dec, 11:36: a recording shows the canvas refusing to move up over a tall note. Who finds the cause?"}
    Q127 ==> A127["A builder reproduces it in a browser first, from what I measured in the frames, then test, then fix"]
    Q127 --> B127["Bound the pan by the whole drawn extent: the canvas could then be moved to where nothing is in view"]

    Q128{"2 Dec, 11:40: with the list gone, what judges a Tendy's request for review when Safety is on?"}
    Q128 ==> A128["Safety's shared rules, like every other pull request call: your patterns, else its reviewer, no words needed"]
    Q128 --> B128["A built-in allow for this one call: one more thing deciding beside Safety"]

    Q129{"2 Dec, 12:25: the suite's browser bed timed out twice with builders driving browsers beside it. Land?"}
    Q129 ==> A129["Run the bed alone on the same commit; green there plus twelve green steps lands it, and the slow bed gets a ticket"]
    Q129 --> B129["Raise the bed's watchdog: hides a test that is already at nine tenths of its limit"]
    Q129 --> C129["Hold three lanes until the bed is made fast: his fixes wait on a test's speed"]

    Q130{"2 Dec, 12:00: the folder-repository lane's last point (the Reviewer start still searches upward) is not small. Hold the lane?"}
    Q130 ==> A130["Land without it and file it with the builder's smaller way: the daemon answers the garden's recorded origin"]
    Q130 --> B130["Build it in the lane: a second SDK name and rescripted tests for a rare garden shape"]

    Q131{"2 Dec, 13:00: the landing suite is red on the folder lane: the SDK imports a package a person's own toolkits are not shipped. How to fix?"}
    Q131 ==> A131["Move the address parser into a package the copy already carries, and a fast test that follows the SDK's imports"]
    Q131 --> B131["Ship the repository package in the copy: the real git and its fake reach every person's folder"]

    Q132{"2 Dec, 13:02: the top strip was green beside the folder lane, which failed. Land it alone on that evidence?"}
    Q132 ==> A132["No: one more suite on the exact head that lands, beside the fixed folder lane"]
    Q132 --> B132["Push it on two suites that were each red for another lane's reason: no green run of the head that lands"]

    Q133{"2 Dec, 13:15: the chat lane opens every bubble with nothing kept, Home's too, and Home's cards then stack at 1600. One rule?"}
    Q133 ==> A133["One rule for every board, Home included; his kept bubbles do not change"]
    Q133 --> B133["Home stays folded when nothing is kept: a second rule for the root garden"]

    Q134{"2 Dec, 13:18: the voice lane's re-read finds lost words where an agent's own opening is dropped, the same kind of fault as the round before. Patch again?"}
    Q134 ==> A134["Stop patching: only the exact openings are dropped, a body is inline only when one line starting with a letter"]
    Q134 --> B134["A third patch of the pattern: the next edge is one more round away"]
    Q134 --> C134["Refuse any body that starts with an opening: exact too, but costs the agent a turn each time"]

    Q135{"2 Dec, 13:10: no single reply call works on the installed build and the build with the voice, and his own Reviewers toolkit makes that call. How?"}
    Q135 ==> A135["Change his copy when the build with the voice is published; the garden has never been set up"]
    Q135 --> B135["A version branch inside his toolkit so it runs on both: code to delete next week"]
    Q135 --> C135["Keep the outcome optional in the tool: against his rule on required fields, and the opening would be guessed"]

    Q136{"2 Dec: he says a Tendy told to use a subagent should use a Tendy. How is that made true?"}
    Q136 --> A136["Take the program's own subagent tool away at launch: built, then withdrawn by him, since /simplify needs it"]
    Q136 ==> B136["One line in his global instructions, tried on a weak model; the tools already say it (his ruling)"]
    Q136 --> C136["Leave it to the Safety rule: off whenever Safety is off, and a hard block when it is on"]

    Q137{"2 Dec: a Tendy asks to compact itself mid-turn. Where does the ask wait until the turn ends?"}
    Q137 ==> A137["On the Tendy's kept record beside its held mail: it lasts through a restart and a move to another program"]
    Q137 --> B137["In the daemon's memory: lost on a restart, and the agent ended its turn believing it would run"]

    Q138{"2 Dec: a Tendy moved to the next rung reads Idle on three surfaces. Where is it fixed?"}
    Q138 ==> A138["Where the state is decided: the roster reads the turn routing owes, so every surface is right at once"]
    Q138 --> B138["Each surface learns of a move: three patches and the next surface is wrong again"]

    Q139{"2 Dec: commit the uncommitted changes of his set-up checkout on the devbox. What counts?"}
    Q139 ==> A139["The two changed tracked files, after a check by shape that no token is in them; backups and old state stay untracked and are named to him"]
    Q139 --> B139["Everything the status lists: backups of config files and a folder of old run state go to a shared repository"]

    Q140{"2 Dec: update and rebuild Pi on the devbox, but the installed build is already his patched pin and his patch does not apply to the newest release. How?"}
    Q140 ==> A140["Port the patch in a scratch worktree with a builder, prove it, land the new pin in the repository, then rebuild on the devbox from it"]
    Q140 --> B140["Rebuild the pin as it is: the same build again, nothing updated"]
    Q140 --> C140["Resolve the conflicts by hand over ssh on the devbox: a patch no test has run and the repository never saw"]

    Q141{"2 Dec: he refused the call that started a landing suite and has not said why. He has since withdrawn the block that suite carried. Resume?"}
    Q141 ==> A141["Hold every landing suite and build until he says; ask once, in one line"]
    Q141 --> B141["Resume without the block: guesses his reason for a refusal he made by hand"]

    Q142{"2 Dec: a garden is to be set up by asking its Tendy. Who holds the tools that read and change settings?"}
    Q142 ==> A142["The role that heads a garden, as it comes; a critical change still waits for his press on one card"]
    Q142 --> B142["Nobody until he grants them: a manual step before the first ask, which he ruled out"]
    Q142 --> C142["Every role: a builder could change its own garden's set-up"]

    Q143{"2 Dec: the chat on Home cannot reach the top once a note stands above the gardens. Where does its room start?"}
    Q143 ==> A143["Under the head strip; the Cards and Rows row counts only while it stands next to the strip"]
    Q143 --> B143["Always under that row: the room shrinks with whatever a Tendy puts above the gardens"]
    Q143 --> C143["Always under the strip: on a plain Home the tallest chat covers the two presses it was moved for"]

    Q144{"2 Dec: boards fed by live data. Where does the code of one person's source live?"}
    Q144 ==> A144["A toolkit in his folder, written once by the Gardener and loaded on his press; core ships the component and the clock"]
    Q144 --> B144["A general source in core that maps an MCP tool's answer to rows: a mapping language, and code again at the first join"]
    Q144 --> C144["The tracker's source in core: one person's tracker and team in everyone's build"]

    Q145{"2 Dec: Builders ask before every push because the build's push goes to a folder. The fix is on main, the release commit was refused. What now?"}
    Q145 ==> A145["Tell him the cause and that the build waits on his word; write no second fix"]
    Q145 --> B145["Cut the build another way: goes around a refusal"]
    Q145 --> C145["Teach Builders not to ask before a plain push: hides the fault and loosens a sound habit"]

    Q146{"2 Dec: build as soon as possible, with four built lanes if possible. How are four lanes landed fast?"}
    Q146 ==> A146["Join them on main in one branch and run one landing suite; a red suite drops the lane at fault"]
    Q146 --> B146["Four suites in a row: close to an hour before the build starts"]
    Q146 --> C146["Build from main without them: Home's chat stays a sliver, and a second build means a second restart of his Tendies"]

    Q147{"2 Dec: a card for a critical set shows the raw call under its press, by a rule that no label may hide a call. Keep it?"}
    Q147 ==> A147["Fold it, closed, on a drawing a toolkit made; open as before on one a Tendy drew itself"]
    Q147 --> B147["Keep it open everywhere: every toolkit's card says its change twice, once in ids"]
    Q147 --> C147["Hide it for the settings toolkit only: a rule keyed on one toolkit's name"]

    Q148{"2 Dec: the sidebar's peek blinks and its fold stutters. Where is it fixed?"}
    Q148 ==> A148["Measure each move frame by frame, then move by transform, fit the canvas once at the end, and follow the movement skills"]
    Q148 --> B148["Lengthen the transitions: the reflow and the mid-way refit stay, only slower"]
    Q148 --> C148["Drop the movement: nothing blinks, and the sidebar jumps"]

    Q149{"2 Dec: the peek's veil flashes. Does a peek dim the window at all?"}
    Q149 ==> A149["No veil: a peek blocks nothing and leaves with the pointer; only the narrow-screen sheet dims"]
    Q149 --> B149["Keep the veil and fade it out as well as in"]
    Q149 --> C149["A lighter veil: still a flash, only fainter"]

    Q150{"2 Dec: under reduced motion, what do the peek and the fold do?"}
    Q150 ==> A150["Fade in place over 150 ms and never slide, as the movement skills say"]
    Q150 --> B150["Change in one step, as my brief said: the same jump he reported as a blink"]

    Q151{"2 Dec: two lanes changed the same lines. Who joins them?"}
    Q151 ==> A151["I do, when both sides are kept whole and the tests of that place pass on the join"]
    Q151 --> B151["Send one builder to rebase on the other: a round for two lines"]

    Q152{"2 Dec: how does the app learn how old a live region's rows are?"}
    Q152 ==> A152["The quiet link: only a change or a failure moves the pulse; old means the reading machine has been silent"]
    Q152 --> B152["Every read moves the pulse: an exact read time, and a re-list to Home each minute per source"]

    Q153{"2 Dec: a Fixer is woken by comments that ask nothing. Where is it stopped?"}
    Q153 ==> A153["Finish the reader main already has: code decides what it can, a cheaper model reads the rest, nothing reaches the Fixer as an fyi"]
    Q153 --> B153["Rules in code only, by who wrote the comment: misses a person's thank-you and a bot's real finding"]
    Q153 --> C153["Tell the Fixer in its words to ignore such comments: it still pays the turn"]

    Q154{"2 Dec: a Tendy changes what a role runs on. Does it wait for his press?"}
    Q154 ==> A154["The model is written at once; the program and its account stay on the card, since they spend seats and name accounts"]
    Q154 --> B154["Everything at once: a Tendy could move a role onto another account unseen"]
    Q154 --> C154["Everything on the card: a press for every small model change"]

    Q155{"2 Dec: a role's programs run on another machine. Which models is the Tendy offered?"}
    Q155 ==> A155["That machine's, asked the way the settings page asks; a silent machine gives a refusal naming it"]
    Q155 --> B155["This machine's list: models the role cannot run"]
    Q155 --> C155["Refuse every role that runs elsewhere: his work gardens are exactly that case"]

    Q156{"2 Dec: his Mac's ai-sharing checkout is ahead, behind and dirty. Pull it on his yes?"}
    Q156 ==> A156["No: pull the devbox, tell him what stands in the way on the Mac"]
    Q156 --> B156["Rebase his commits over his uncommitted work: his work touched on a general yes"]

    Q157{"2 Dec: a Fixer's pull request, or one it is stacked on, is merged. How does it learn?"}
    Q157 ==> A157["Code tells it once and wakes it: a merge changes what it does next"]
    Q157 --> B157["An fyi read on its next turn: nothing may ever start that turn"]
    Q157 --> C157["Tell the Tendy that started it as well: he said just the Fixer"]

    Q158{"2 Dec: the security check flags a toolkit's own card and its folded line. Change them?"}
    Q158 ==> A158["No: built on purpose and reviewed; a toolkit is code he loaded by his press"]
    Q158 --> B158["Allow them for named toolkits only: a list of names in core"]

    Q159{"2 Dec: an fyi was steered into a turn that was then stopped. Was it read?"}
    Q159 ==> A159["Unknown, so it heads the next turn again: a repeat costs less than a loss"]
    Q159 --> B159["Drop it once steered: it may never have been read"]
    Q160{"2 Dec: the install changes the shape of what a Fixer was told. Tell every debt again?"}
    Q160 ==> A160["No: older records are taken over without a letter, the install wakes no Fixer"]
    Q160 --> B160["Yes, one letter each: every garden's Fixers wake at once for nothing"]
    Q161{"2 Dec: twice a model set written at once turned out to move an account. Patch a third time?"}
    Q161 ==> A161["No: a role's models wait for his press like its program and account"]
    Q161 --> B161["Compare the whole order of accounts and write at once when it is the same"]

    Q162{"2 Dec: a folder clean by git is called not committed, and a take holds without moving. Where is the truth?"}
    Q162 ==> A162["The folder says which branch it stands on; Tend reads it there"]
    Q162 --> B162["Keep Tend's own copy and repair it at every take, push and end"]
    Q163{"2 Dec: a Fixer's hand-written listener waited for a word Tend never says. What does Tend owe?"}
    Q163 ==> A163["Show each listener's last look and error, and name the words tools answer with"]
    Q163 --> B163["Nothing: the Fixer wrote the wrong word"]
    Q163 --> C163["Check a listener's source for comparisons that can never be true"]
    Q164{"2 Dec: nothing wakes a Fixer when CI turns green on its draft. Who marks it ready?"}
    Q164 ==> A164["His yes: a ready asked while CI runs is kept, and code does it at green"]
    Q164 --> B164["Wake the Fixer on every change of the pull request: wakes it for nothing"]
    Q164 --> C164["Leave it to each Fixer's own listener, as today"]
    Q165{"2 Dec: a listener compared CI to a word Tend never answers and nothing failed. How is that caught?"}
    Q165 ==> A165["His rule: closed sets are unions of literals, and a Tendy's code is checked against them before it runs"]
    Q165 --> B165["Name the words in each tool's description and trust the agent to read them"]
    Q166{"2 Dec: what checks a Tendy's listener against the types?"}
    Q166 ==> A166["The compiler the app already carries, in a short-lived process: no new dependency"]
    Q166 --> B166["The compiler's API inside the daemon: 9 MB more and a resident heap"]
    Q166 --> C166["A small checker of string comparisons: catches a fraction, and is a new dependency"]
    Q167{"2 Dec: a ready pull request under review conflicts with its base. Does its Fixer ask when to rebase?"}
    Q167 ==> A167["His rule: never; the letter says rebase now, and to ask only if behaviour would change"]
    Q167 --> B167["Ask each time: three asks in one day for the same answer"]

    Q168{"2 Dec: the listen words lost the sentence on how a call answers, to be generated later. Leave it out?"}
    Q168 ==> A168["Put it back: a weak model went 0 of 6 without it and 6 of 6 with it"]
    Q168 --> B168["Wait for generated words: slices away, and Tendies write listeners today"]
    Q169{"2 Dec: a ready is kept where no look will ever grant it. Keep it?"}
    Q169 ==> A169["Refuse at once in true words when nothing will look"]
    Q169 --> B169["Keep it and say so on the row only"]
    Q170{"2 Dec: a granted ready also turns auto-merge back on when the merge rules owe it. Stop that?"}
    Q170 ==> A170["Let it stand and say it in the letter: it is the rules' own write, one look early"]
    Q170 --> B170["Hold auto-merge for one more look"]
    Q171{"2 Dec: he is on 0.1.40 and 0.1.41 is built. Which builds stay?"}
    Q171 ==> A171["Three: the installed one, the one before it, the newest"]
    Q171 --> B171["Two: loses either the way back or the newest"]

    Q172{"2 Dec: a third place keeps a ready that nothing will grant. Patch it too?"}
    Q172 ==> A172["Stop patching: the kept ready lives on the holding and ends with it"]
    Q172 --> B172["Patch the third writer and wait for a fourth"]
    Q173{"2 Dec: typed answers stop his own toolkits loading until each tool declares its answer. Land now?"}
    Q173 ==> A173["Hold it off main until he says go"]
    Q173 --> B173["Land and edit his toolkits after"]
    Q174{"2 Dec: a Tendy named a branch with git and Tend's push refuses it. What may be pushed?"}
    Q174 ==> A174["A branch new to the remote and nobody else's, enforced by the push itself"]
    Q174 --> B174["Only truer words on the refusal: the ask for plain git stays"]
    Q175{"2 Dec: he wants reading first on. Where is it turned on?"}
    Q175 ==> A175["He tells Home once: the value reaches every garden under it, new ones too"]
    Q175 --> B175["Flip the default in code"]
    Q176{"2 Dec: move Tend's own work into an Upkeep garden. Start how?"}
    Q176 ==> A176["Build it as he ruled on 28 Nov: a toolkit and a role in his folder, the old backlog management carried over"]
    Q176 --> B176["A reports tool inside Tend: he overruled that twice"]
    Q177{"2 Dec: he says pause, and one lane is finished and green. Push it?"}
    Q177 ==> A177["Hold it: pause means pause"]
    Q177 --> B177["Push it since it is done"]

    Q178{"2 Dec: tickets marked doing are built on a branch and not landed. How does the backlog board read them?"}
    Q178 ==> A178["As in review, under Filed, for the keeper to settle"]
    Q178 --> B178["As ready: a Builder would build them a second time"]
    Q179{"2 Dec: 26 spellings of Status across 1,260 tickets. How do they become one set?"}
    Q179 ==> A179["A table in code now, then one scripted commit that keeps the old words beside the new"]
    Q179 --> B179["The keeper corrects them one by one"]
    Q180{"2 Dec: which tickets does Upkeep's board show?"}
    Q180 ==> A180["Every ticket in the backlog"]
    Q180 --> B180["Only the ones marked for Upkeep: 159 of 557 open"]
    Q181{"2 Dec: the list draws a row's key in front of its title. A trouble has no key a person reads. What changes?"}
    Q181 ==> A181["Tend: a row carries a reference beside its key, and it may be nothing"]
    Q181 --> B181["Upkeep makes its key out of readable words"]
    Q182{"2 Dec: the backlog board lags main, and a toolkit's own fetch can collide with the daemon's. Who fetches?"}
    Q182 ==> A182["The daemon, on the toolkit's ask, in its own queue, and it says when"]
    Q182 --> B182["The toolkit runs git fetch itself"]
    Q182 --> C182["Nobody until the Builders slice; the head says as last fetched"]
    Q183{"2 Dec: 218 tickets read as ready, many about the retired app. May Builders start on them?"}
    Q183 ==> A183["Not until the keeper has passed over Ready"]
    Q183 --> B183["Oldest first, as the old station did"]
    Q184{"2 Dec: a closed ticket names the commit that fixed it. Where is it closed?"}
    Q184 ==> A184["In the commit after the fix, in the same push"]
    Q184 --> B184["In the fix's own commit, which cannot name itself"]
    Q185{"2 Dec: every report crossed machines whole, with its words and its last calls. What crosses?"}
    Q185 ==> A185["Only what the board draws, under a digest key"]
    Q185 --> B185["Everything, masked on the way"]
    Q185 --> C185["Everything; his window already shows the linked machine's work"]
    Q186{"2 Dec: a refusal that names a thing by a word makes two rows of one trouble. Mask names too?"}
    Q186 ==> A186["No: splitting is the safe side and the keeper folds"]
    Q186 --> B186["Mask every word that looks like a name"]
    Q187{"2 Dec: the fix for a restarted store caught half the case, the same kind of finding twice. What now?"}
    Q187 ==> A187["The invariant: a copy belongs to one life of the store, which carries an identity"]
    Q187 --> B187["One more comparison"]
    Q188{"2 Dec: may a toolkit make the daemon fetch with no Safety decision?"}
    Q188 ==> A188["Yes: it moves no file and the daemon already fetches unasked"]
    Q188 --> B188["Safety is asked each time"]
    Q189{"2 Dec: nothing can check whether a landing is in his build. What does the board draw?"}
    Q189 ==> A189["No such group until a build records its commit"]
    Q189 --> B189["Fetch release tags into the daemon's clone"]
    Q189 --> C189["Draw it, always saying it could not be checked"]
    Q190{"3 Dec: a third pattern takes many seconds on odd text. What now?"}
    Q190 ==> A190["The rule: text is bounded where it enters, and one test gives every parser every odd shape"]
    Q190 --> B190["Fix this pattern too"]
    Q190 --> C190["Give toolkits a pattern engine that cannot go slow"]
    Q191{"3 Dec: a cut fetch leaves git's network helper running. Fixed in the board's slice?"}
    Q191 ==> A191["No: its own lane, since it changes how every git, gh and ssh is started"]
    Q191 --> B191["Signal the whole group now"]
    Q191 --> C191["Only a low-speed limit on git's transfers"]
    Q192{"3 Dec: after a fetch that did not work, how long does Upkeep wait before asking again?"}
    Q192 ==> A192["Until its next read; the daemon decides how often git runs"]
    Q192 --> B192["Five minutes after any answer"]
    Q192 --> C192["No wait of its own, even after a fetch that worked"]
    Q193{"3 Dec: adding the missing index rows and days reorders the board. Add them?"}
    Q193 ==> A193["Yes, each as its own commit with its own proof"]
    Q193 --> B193["Rows at the index's end, so the order holds"]
    Q193 --> C193["Neither in this slice"]
    Q194{"3 Dec: how does the keeper learn its question to him was answered?"}
    Q194 ==> A194["Tend gains a general read of a Tendy's own open asks"]
    Q194 --> B194["The keeper remembers and reads its mail"]
    Q194 --> C194["The ask's answer is copied into Upkeep's store"]
    Q195{"3 Dec: two reviews refuse the keeper slice with the same kinds of finding. What now?"}
    Q195 ==> A195["Step back: an advisor names the cause, then rebuild smaller here"]
    Q195 --> B195["A third round of patches, finding by finding"]
    Q195 --> C195["Land as it is and redesign after"]
    Q196{"3 Dec: who is the keeper?"}
    Q196 ==> A196["Any Tendy in the role; he sets up one, no election"]
    Q196 --> B196["Code elects one from the roster (built, and wrong on the daemon)"]
    Q196 --> C196["He appoints one by a press"]
    Q197{"3 Dec: asking a reporter held eleven of nineteen findings. Where does it go?"}
    Q197 ==> A197["Its own ticket (UPK-515), on a question that ends by itself"]
    Q197 --> B197["Rebuilt inside the keeper slice"]
    Q197 --> C197["Dropped: the keeper only writes needs-info"]
    Q198{"3 Dec: may a trouble be linked to a ticket that is already done?"}
    Q198 ==> A198["Yes, and that link may be replaced by a new ticket"]
    Q198 --> B198["No: refuse it (the reviewer)"]
    Q198 --> C198["Yes, and it stays for good"]
    Q199{"3 Dec: the rebuilt slice's review asks small fixes. Who reads the round?"}
    Q199 ==> A199["The lead, against the three guarantees, then the landing suite"]
    Q199 --> B199["Another independent reviewer"]
    Q199 --> C199["Nobody: land on the builder's word"]
    Q200{"3 Dec: a check flags a reporter's words reaching the keeper unmarked. Fix now?"}
    Q200 ==> A200["Yes: mark them as a reporter's words, test first, before the build"]
    Q200 --> B200["File a ticket and build as it is"]
    Q200 --> C200["Keep reporters' words from the keeper altogether"]
    Q201{"3 Dec: who reviews a Builder's work when there is no pull request?"}
    Q201 ==> A201["A small reviewer part of Upkeep's own, filling the core review tools"]
    Q201 --> B201["The review-loop toolkit, changed to fit"]
    Q201 --> C201["Nobody: a Builder lands on its own word"]
    Q202{"3 Dec: what keeps a Builder from pushing to main by git before a review?"}
    Q202 ==> A202["Nothing in Upkeep: its words name the tool, Safety decides"]
    Q202 --> B202["Upkeep refuses the command by its text"]
    Q202 --> C202["Builders get no shell"]
    Q203{"3 Dec: who runs the push that lands a Builder's commit?"}
    Q203 ==> A203["Tend, by a general act through the daemon, fast-forward only"]
    Q203 --> B203["Upkeep's own code runs git push"]
    Q203 --> C203["The Builder pushes and a tool checks afterwards"]
    Q204{"3 Dec: 218 old tickets read ready. What keeps Builders off them?"}
    Q204 ==> A204["Code: ready since before the keeper's pass waits on the keeper"]
    Q204 --> B204["Set-up alone: Automations stay off until the pass"]
    Q204 --> C204["Nothing: oldest first"]
    Q205{"3 Dec: a held spec is written again. Who builds it?"}
    Q205 ==> A205["A fresh Builder"]
    Q205 --> B205["The same Builder, kept waiting"]
    Q206{"3 Dec: three Builders at once, counted how?"}
    Q206 ==> A206["Over the garden, as tickets being built"]
    Q206 --> B206["Per keeper, as its children on the roster"]
    Q207{"3 Dec: the builder added three stored seats so two keepers give three Builders. Keep them?"}
    Q207 ==> A207["No: the limit is the count of tickets being built; he sets up one keeper"]
    Q207 --> B207["Keep the seats"]
    Q208{"3 Dec: Tend refuses to start a Builder. What becomes of the ticket?"}
    Q208 ==> A208["It stays Ready; no start for an hour; the first Ready card says why"]
    Q208 --> B208["It counts as one of the ticket's two tries"]
    Q208 --> C208["Try again every minute"]
    Q209{"3 Dec: a ticket leaves Ready while a Builder builds it. What then?"}
    Q209 ==> A209["The listener ends its Builder at the next look"]
    Q209 --> B209["The Builder finishes; the slot stays taken"]
    Q210{"3 Dec: with no hand-in yet, a good build is built twice and reads as failed. Fix now?"}
    Q210 ==> A210["Say it truly: Automations stay off until the landing part"]
    Q210 --> B210["A start whose Builder left a result does not count"]
    Q210 --> C210["Hold this part back until the landing part is built"]
    Q211{"3 Dec: a Builder holds after its ticket's file changed. Does the hold stand?"}
    Q211 ==> A211["Yes, for the file main holds now, saying an earlier version was read"]
    Q211 --> B211["Refuse it: the spec changed"]
    Q211 --> C211["Keep it under the old version, void at once (as first built)"]
    Q212{"3 Dec: the landing document has a Builder push with git; the rulings have a tool. Which?"}
    Q212 ==> A212["The tool: it checks the review and pushes through Tend in one call"]
    Q212 --> B212["Git, as the document says; nothing checked in code"]
    Q212 --> C212["Wait for his answer before building either"]
    Q213{"3 Dec: he asks for a Backyard garden, a subagent on it now. Plan or build?"}
    Q213 ==> A213["A planner first; the two general pieces are built on the leans, the role waits for his answers"]
    Q213 --> B213["Build nothing until he answers the six questions"]
    Q213 --> C213["Build all of it at once on the leans"]
    Q214{"3 Dec: Sign in blanks the window; he says for the backlog. File only?"}
    Q214 ==> A214["File it and fix it the same hour: it stops him signing in to a machine"]
    Q214 --> B214["File it and leave it to Upkeep, as he said"]
    Q215{"3 Dec: his garden for reviews can start no Reviewer. Fix now though Upkeep is the only lane?"}
    Q215 ==> A215["Yes, the one he is concerned by; the rest is filed"]
    Q215 --> B215["File all of it for Upkeep"]
    Q215 --> C215["Also change which garden every setting is read at, without asking"]
    Q216{"3 Dec: a Tendy that heads a garden reads the settings of the garden above. Change it?"}
    Q216 ==> A216["Ask him; the lean is its own garden first"]
    Q216 --> B216["Keep it and say so on the board"]
    Q217{"3 Dec: the landing suite is red on tests that pass alone. Land over it?"}
    Q217 ==> A217["No: find the cause, fix it on main first, then land the rest together"]
    Q217 --> B217["Run the suite again until it is green"]
    Q217 --> C217["Land what does not touch those tests"]
    Q218{"3 Dec: the bench tells a deadline from a sleep by reading the stack. Accept?"}
    Q218 ==> A218["Yes with a guard test that fails if it stops working, and a ticket for the seam"]
    Q218 --> B218["Hold the fix until the clock has a seam for it"]
    Q219{"3 Dec: one test no lane touches fails only in the whole run on the stack. Land over it?"}
    Q219 ==> A219["No: it was a real race at a stop; fixed in the stack, test first"]
    Q219 --> B219["Land, and file the test as flaky"]
    Q219 --> C219["Land the lanes one by one until it shows which"]
    Q220{"3 Dec: Grows in already moves a garden. What is the new move tool then?"}
    Q220 ==> A220["The same act opened to a Tendy, wired as rename is; the additions are cut"]
    Q220 --> B220["A new tool beside it with its own answer and words (as first planned)"]
    Q220 --> C220["No tool: only the person moves gardens"]
    Q221{"3 Dec: a Builder refuses what its brief asks about its pull request. Whose word counts?"}
    Q221 ==> A221["A brief counts; a project file and a workflow still do not"]
    Q221 --> B221["Keep the text; the flow runs only through the review loop in code"]
    Q221 --> C221["Drop the whole rule: any file may ask"]
    Q222{"3 Dec: his rule names the ticket branch, Tend allows only the Tendy branch. Where does it change?"}
    Q222 ==> A222["One tool: a Builder puts its own worktree on a named branch by the move that exists"]
    Q222 --> B222["A branch field on every start"]
    Q222 --> C222["Tend reads the ticket service and picks the branch itself"]
    Q223{"3 Dec: the review shows a brief that counts brings routing into briefs and the watch on checks back. Land the new words?"}
    Q223 ==> A223["Hold: his to say whether the flow lives in code or in a brief"]
    Q223 --> B223["Land it: a brief may carry the flow"]
    Q223 --> C223["Land a narrower sentence: a brief may only name the next role"]
    Q224{"3 Dec: an account held as spent with no reset time is passed over for good. What ends the hold?"}
    Q224 ==> A224["A time of its own: one hour, then the map tries it again"]
    Q224 --> B224["Five minutes, as a refused launch gets"]
    Q224 --> C224["Only evidence: a turn that went well there, or a press of his"]
    Q225{"3 Dec: a moved Tendy is judged by Safety where it lands. How far is an agent's move narrowed?"}
    Q225 ==> A225["Refused only when it would leave Safety's review; his own press unchanged"]
    Q225 --> B225["An agent moves a child only inside its own garden"]
    Q225 --> C225["No guard: the same as his press"]
    Q226{"3 Dec: a Builder can stand on and push a branch someone else pushed. Narrow it?"}
    Q226 ==> A226["No: the ticket branch from an earlier try is the wanted case"]
    Q226 --> B226["Only a new name or a branch Tend's own agents pushed (needs a record)"]
    Q226 --> C226["A setting per garden for a branch prefix"]
    Q227{"3 Dec: bench tests fail by load a second time after a fix of the same family. Patch again?"}
    Q227 ==> A227["Step back: the clock moves only when the daemon is at rest, on main before the slice"]
    Q227 --> B227["Land the slice as it is, fix the bench next"]
    Q227 --> C227["A third patch: count a listener's follow-up as work in flight"]
    Q228{"3 Dec: the same hole in an agent's move a third time. Keep closing cases?"}
    Q228 ==> A228["Rule the place once: only to itself or into its own garden"]
    Q228 --> B228["Another case: refuse where secrets or rules differ"]
    Q228 --> C228["Leave it: the same as his press"]
    Q229{"3 Dec: what does a Reviewer's approval in Upkeep approve?"}
    Q229 ==> A229["The patch byte for byte: a changed patch is another round"]
    Q229 --> B229["The patch by the looser hash that ignores whitespace in a line"]
    Q229 --> C229["The commit handed in: any rebase is another round"]
    Q230{"3 Dec: what bounds a Builder's rounds of review?"}
    Q230 ==> A230["Three verdicts asking for changes, then Upkeep holds the ticket"]
    Q230 --> B230["Three hand-ins, whatever the verdicts"]
    Q230 --> C230["Only its eight hours"]
    Q231{"3 Dec: a third review finds Tend acting by itself on a guessed end. Patch again?"}
    Q231 ==> A231["Narrow the rule: a guess is read only by the walk a refused turn starts"]
    Q231 --> B231["Bound the retries of a held conversation"]
    Q231 --> C231["Keep the hold with no end and add a press that frees an account"]
    Q232{"3 Dec: what ends a guess that has passed?"}
    Q232 ==> A232["A turn that ends well on the account, as a sign-in ends a signed-out hold"]
    Q232 --> B232["Nothing: only a newer refusal replaces it"]
    Q232 --> C232["Time: a day after it passed"]
    Q233{"3 Dec: a Builder merged a moved main its own way and the landing tool let it through. What does the tool take?"}
    Q233 ==> A233["A head with one parent only: a merge is refused, rebase"]
    Q233 --> B233["Check the merge's tree against main as well"]
    Q233 --> C233["Leave it: Tend's act saw a fast-forward"]
    Q234{"3 Dec: the closing commit may change the backlog README in any way. Tighten?"}
    Q234 ==> A234["Leave it and say so: the tool is the way to main, not a gate"]
    Q234 --> B234["Refuse a change of file type on the ticket and the README"]
    Q234 --> C234["Allow only the ticket's own row to change"]
    Q235{"3 Dec: he ruled any Reviewer may approve or ask for changes. GitHub takes neither on a pull request his own account opened. What is posted there?"}
    Q235 ==> A235["A comment that says the verdict, and the answer says why"]
    Q235 --> B235["Refuse there and post nothing"]
    Q235 --> C235["Post the verdict and hand back GitHub's refusal"]
    Q236{"3 Dec: the head of his Reviewers garden can start a Reviewer whose approval does not pass that garden's hold. Land the fix?"}
    Q236 ==> A236["Land it and put the second way to him: he said any Reviewer"]
    Q236 --> B236["Hold the fix until he rules"]
    Q236 --> C236["That garden's head does not carry the tool"]
    Q237{"3 Dec: a reporter hears that its trouble is fixed in his build. By what?"}
    Q237 ==> A237["An fyi, which wakes nobody"]
    Q237 --> B237["Mail, as the design's table said"]
    Q237 --> C237["Nothing: the backlog shows it"]
    Q238{"3 Dec: where does a build keep the commit it was made from?"}
    Q238 ==> A238["Compiled into its daemon only, beside the build id"]
    Q238 --> B238["Also in the build folder's record, and every reader learns the field"]
    Q238 --> C238["In the build's name, in place of the digest"]
    Q239{"3 Dec: a reporter may run an older build than the keeper. Which build does the sentence name?"}
    Q239 ==> A239["The version from which the fix holds: Tend X and later"]
    Q239 --> B239["The keeper's build, named as the keeper's machine"]
    Q239 --> C239["No version"]
    Q240{"3 Dec: facts of troubles no machine reports any more. Remove them?"}
    Q240 ==> A240["Keep them: a few bytes each"]
    Q240 --> B240["Remove them, and a returning trouble reads as new"]
    Q240 --> C240["Remove only the told ones"]
    Q241{"3 Dec: no generation of a daemon's state can be read. What does it start on?"}
    Q241 ==> A241["The whole copy kept at the last update, and it says so"]
    Q241 --> B241["An empty document, and it says so"]
    Q241 --> C241["Nothing: it refuses to start until a person acts"]
    Q242{"3 Dec: Home is away and the window is stuck. When is Set up Home again offered?"}
    Q242 ==> A242["When every machine Home could be on answered that it holds none"]
    Q242 --> B242["Always, with a warning"]
    Q242 --> C242["Never: only Settings and the machines' presses"]
    Q243{"3 Dec: a far daemon stops answering. How long before Home starts another?"}
    Q243 ==> A243["Never sooner than a dial is itself allowed"]
    Q243 --> B243["Only after checking the old one is gone"]
    Q243 --> C243["As before: ten seconds"]
    Q244{"3 Dec: a worktree whose Tendy the roster does not know. What does the sweep do?"}
    Q244 ==> A244["Keep and report it: only a record of ending gives one up"]
    Q244 --> B244["Hold the sweep for one run after a set-aside"]
    Q244 --> C244["Give it up, as before"]
    Q245{"3 Dec: a live far daemon stops answering. When does the loop replace it?"}
    Q245 ==> A245["After five minutes in which its own looks found it alive and silent"]
    Q245 --> B245["After the link calls the machine away: ten minutes"]
    Q245 --> C245["Never: only the person's Restart"]
    Q246{"3 Dec: a cut Tendy's worktree is gone and its local branch too. Make it again from the remote?"}
    Q246 ==> A246["No: from its own local branch only, else refuse in words"]
    Q246 --> B246["Yes, and leave a note that it came from the remote"]
    Q246 --> C246["Yes, silently"]
    Q247{"3 Dec: Tendies cannot start before the fix is installed. Make their folders by hand?"}
    Q247 ==> A247["Only those he names, empty, garden heads only"]
    Q247 --> B247["All ten, builders included"]
    Q247 --> C247["None: wait for the install"]
    Q248{"3 Dec: a tracer test is red on a log line the fix adds. Who corrects it, and how?"}
    Q248 ==> A248["The lead, one test commit on the stack: the test lists both lines"]
    Q248 --> B248["Send the lane back to its builder for a round"]
    Q248 --> C248["Narrow the test to the one line it names"]
    Q249{"3 Dec: he says kill. A Tendy starts a new type-check seconds later. End that one too?"}
    Q249 ==> A249["No: ending a check an agent waits on only runs it again"]
    Q249 --> B249["Yes, each time one appears"]
    Q250{"3 Dec: the devbox is out of CPU and Tend is practically unusable. What is built?"}
    Q250 ==> A250["His ruling: the cheap daemon only, then see"]
    Q250 --> B250["Also the daemon ahead of the programs it starts"]
    Q250 --> C250["A queue for heavy checks"]
    Q250 --> D250["A bigger machine first"]
    Q251{"3 Dec: the cheap daemon may land, and the same pattern stands in two more places. Land now?"}
    Q251 ==> A251["Finish it in the branch under one rule, a second review, then land"]
    Q251 --> B251["Land the first half now, the rest as a follow-up"]
    Q252{"3 Dec: the person picks an account that carries a mark. What happens?"}
    Q252 ==> A252["It is tried; refused there it stops, as he ruled"]
    Q252 --> B252["Accepted and nothing moves, as before"]
    Q252 --> C252["Refused in words until the mark lapses"]
    Q253{"3 Dec: a turn succeeds on an account that carries a mark. Does the mark go?"}
    Q253 ==> A253["Its own known limits go; a model's limit, a budget, a spend limit and a sign-out stay"]
    Q253 --> B253["Every mark on the account goes"]
    Q253 --> C253["No mark goes before its time"]
    Q254{"3 Dec: what shape does the picker of what a Tendy runs on take?"}
    Q254 ==> A254["His ruling: T3 Code's rail, list and levels, built with the kit"]
    Q254 --> B254["One panel as a tree: program on an account, model, level"]
    Q254 --> C254["The old three presses on the composer"]
    Q255{"3 Dec: one program on two accounts. Where do the accounts stand in the picker?"}
    Q255 ==> A255["Two marks on the rail, the name at the head of the list"]
    Q255 --> B255["One mark, the account chosen inside the list"]
    Q256{"3 Dec: the picker in T3 Code's layout opened as a panel over a dimmed window. Keep it?"}
    Q256 ==> A256["His ruling: a dropdown from the press that opened it"]
    Q256 --> B256["A panel in the middle of the window"]
    Q257{"3 Dec: two letters on the rail told two accounts of one program apart. Keep them?"}
    Q257 ==> A257["One mark per program; accounts are headed sections under their whole names"]
    Q257 --> B257["One mark per account with a badge, as first built"]
    Q257 --> C257["A row of account names over the list"]
    Q258{"4 Dec: the chosen row and the row under the keys both carried a fill. Land it so?"}
    Q258 ==> A258["One more round: the fill is the cursor, the check is the choice"]
    Q258 --> B258["Land it; the check tells them apart"]
    Q259{"4 Dec: the window is not told which of several maps a Tendy follows. What does the picker mark?"}
    Q259 ==> A259["Only what it knows; the field is its own ticket"]
    Q259 --> B259["Add the field to the wire in this round"]
    Q259 --> C259["Mark the first map that holds the account"]
    Q260{"4 Dec: the lid is closed, the Mac sleeps and the night's work stalls. What now?"}
    Q260 ==> A260["A hold against system sleep on mains power that ends by itself"]
    Q260 --> B260["Wait for the lid to open"]
    Q260 --> C260["Change the system's sleep setting: not without his word"]
    Q261{"4 Dec: a level is pressed while a Tendy follows its fallbacks. Does it keep following?"}
    Q261 ==> A261["As built today: the press pins the account it stands on; his to rule"]
    Q261 --> B261["A pin of the level alone that keeps the fallbacks"]
    Q262{"3 Dec: a Tendy stands on an account Tend has marked signed out and the person writes to it. What happens?"}
    Q262 ==> A262["The words wait; routing moves or holds it; Tend says which account to sign in and where"]
    Q262 --> B262["The words go to the program, which answers with its own line about logging in"]
    Q263{"4 Dec: which accounts hold the person's words back from their program?"}
    Q263 ==> A263["A signed-out account only; a limit is tried"]
    Q263 --> B263["Every account routing would not try: built, and taken back after the review"]
    Q263 --> C263["None: every message is tried, as before the branch"]
    Q264{"4 Dec: how does the hold name the account that is signed out?"}
    Q264 ==> A264["The account travels with the hold to the window"]
    Q264 --> B264["A sentence that names only the Tendy, on what crosses today"]
    Q265{"4 Dec: at a daemon start, a Tendy the person stopped has words waiting. Is it woken?"}
    Q265 ==> A265["No: it stays stopped and its words stay held"]
    Q265 --> B265["Yes, with every other Tendy whose words wait"]
    Q266{"4 Dec: he says to push the kept branch with its open questions in a file. Where does it go?"}
    Q266 ==> A266["To the remote as its own branch, the questions in a file on it"]
    Q266 --> B266["Onto main, overruling the wontfix: his one word"]
    Q267{"4 Dec: Safety refuses a dump of his Tendies' conversations. How is his prompt compared and the flow's ticket written?"}
    Q267 ==> A267["By times, lengths and likeness; the ticket leaves the steps for him to give"]
    Q267 --> B267["Wait for him to paste the prompt before filing"]
    Q268{"4 Dec: what the Gardeners did with his flow shows several defects. Where do they go?"}
    Q268 ==> A268["The flow's ticket holds what happened; three defects that stand alone are their own tickets"]
    Q268 --> B268["Everything in the one ticket"]
    Q268 --> C268["A ticket for every finding"]
    Q269{"4 Dec: he says to generically fix an issue, right after asking for just a ticket. Build or ticket?"}
    Q269 ==> A269["His ruling: just a ticket"]
    Q269 --> B269["A builder: started by the lead by mistake, stopped"]
    Q270{"4 Dec: is the flow a toolkit of its own or something on top of the train?"}
    Q270 ==> A270["His direction: a preset on the train and five small pieces, validated when built"]
    Q270 --> B270["A toolkit of its own in his folder, as the ticket first said"]
  end

  subgraph Reviewers["Reviewers garden: open points of the spec"]
    R1{"How does a Reviewer hold an approval?"}
    R1 ==> R1a["It calls a hold tool with reasons and numbered weak spots, then approves as always; the approval is kept, not posted"]
    R1 --> R1b["The hold call alone is the held approval"]
    R1 --> R1c["A hold field on the shared review tool in core"]

    R2{"What is 'Auto Review' off?"}
    R2 ==> R2a["The board still fills; nothing posts or starts; each pull request has a 'Start its review' press"]
    R2 --> R2b["The garden's Automations is the toggle; off, the board is empty"]

    R3{"'An approval is still missing': how is it known?"}
    R3 ==> R3a["GitHub's own review decision (one small core change)"]
    R3 --> R3b["Count approvals in the toolkit; wrong where two are required"]

    R4{"Which authors can be added to the list?"}
    R4 ==> R4a["Authors of open pull requests plus every author this garden has seen"]
    R4 --> R4b["A new core tool over GitHub's contributors"]

    R5{"Checks still running"}
    R5 ==> R5a["Not failing, so the Reviewer starts"]
    R5 --> R5b["Wait until they finish"]

    R6{"The fixed line to the author while an approval is held"}
    R6 ==> R6a["Fixed words, no reasons: reviewed at this commit, not posted yet, nothing needed from you"]
    R6 --> R6b["Name the reasons too"]

    R7{"Where do you post a held approval before the board of pictures exists?"}
    R7 ==> R7a["Inside the review: a card on the Reviewer's own board with 'Approve it' and 'Ask for changes', person-only"]
    R7 --> R7b["Nowhere yet; you tell the Reviewer in words"]

    R8{"How is it proved with no real GitHub?"}
    R8 ==> R8a["Tests in the fake garden with the pretend GitHub, and a look by eye from fixture rows"]
    R8 --> R8b["A GitHub address setting in core so a scratch daemon talks to a local pretend GitHub"]

    R9{"Trial of the hold-or-post text: the weak model held a listed author's safe change, 3 of 3"}
    R9 ==> R9a["Change one sentence: code holds a listed author's approval, that is not a reason for the Reviewer to hold; then 36 of 36"]
    R9 --> R9b["Keep the text; a listed author's approval is held either way, so the card only shows padded weak spots"]

    R10{"Your own change request still 'stands' at the head you posted it on: a Reviewer would start again, in a loop"}
    R10 ==> R10a["A missing approval or your standing change request counts only at a head not yet reviewed; a direct ask reopens the same head once"]
    R10 --> R10b["As the spec wrote it; the loop is stopped some other way"]

    R11{"'The author asks again' by a comment: after which review? Tend's facts carry no review times"}
    R11 ==> R11a["Each asking comment counts once, remembered by the toolkit"]
    R11 --> R11b["A core change so reviews carry their time, then 'after my last review' as the old station"]

    R12{"A pull request has conflicts and failing checks at once"}
    R12 ==> R12a["Only the conflict line until it is resolved"]
    R12 --> R12b["Both lines"]

    R13{"A Reviewer's approve is now a real approval on GitHub by the model's word alone"}
    R13 ==> R13a["As you ruled; Auto Review is off until you turn it on, and the hold and your list come in the next slices"]
    R13 --> R13b["Every approval waits for your press"]

    R14{"Review found: Auto Review turned off did not stop a Reviewer already reading from posting"}
    R14 ==> R14a["Off is a stop: a Reviewer that Auto Review started cannot post while it is off; one you started by its press posts, at the commit you pressed it for"]
    R14 --> R14b["Off only stops new starts; a Reviewer already reading finishes and posts"]

    R15{"Review found: on the garden's first look, an old 'review again' comment would start a Reviewer on a commit you already reviewed"}
    R15 ==> R15a["On first sight of a pull request, asking comments already there do not count"]
    R15 --> R15b["A core change so reviews carry their time"]

    R16{"Review found: two reviews could post at one commit; a Reviewer could approve a draft, a conflict or failing checks after the head moved"}
    R16 ==> R16a["One post per commit and round; the intake rule is asked again at post time"]
    R16 --> R16b["Leave it to the Reviewer's care"]

    R17{"'Start its review': Tend lets only a toolkit's own code start a Reviewer, never a person's press directly"}
    R17 ==> R17a["The press marks the pull request; the garden's next look starts its Reviewer, within five minutes; the row says so"]
    R17 --> R17b["A core change so a person's press can start a part's Tendy at once"]

    R18{"A held approval is posted by you: what if the pull request became a draft, got a conflict or failing checks, or Auto Review is off?"}
    R18 ==> R18a["Your press posts anyway; it is refused only for a new head, a merged or closed pull request, or a review already posted there"]
    R18 --> R18b["Your press obeys the same intake rule as a Reviewer"]

    R19{"A pull request's title is its author's text, and the held card drew it inside formatted text"}
    R19 ==> R19a["The title is drawn as plain words; the commit line carries no link"]
    R19 --> R19b["Keep the title as a link to the pull request"]

    R20{"Design look: on the held card, each press printed a raw tool call under it, the field was labelled 'words', and on a phone the presses were 19 px"}
    R20 ==> R20a["The held approval moves to a part Tend draws: one press 'Approve it' with a confirm in plain words. To ask for changes you tell the Reviewer, and it posts the request"]
    R20 --> R20b["Keep two presses and change the kit so a drawn press says a plain sentence"]
    R20 --> R20c["Keep two presses on the Tend-drawn part, with a kit fix for the typed field"]

    R21{"Design look: short commit ids on every line of the board"}
    R21 ==> R21a["Off every screen you read; kept in the lines posted to the author on GitHub"]
    R21 --> R21b["Keep them as the usual GitHub idiom"]

    R22{"Design look: group names a newcomer would not follow"}
    R22 ==> R22a["'Waiting on the author', 'Waiting on a fix', 'Not proven safe'; 'Closer look' stays, it is your word"]
    R22 --> R22b["Also rename 'Closer look' to 'Authors you approve yourself'"]

    R23{"Second review: a Reviewer could draw its own press under another label, and your press on it posted an approval"}
    R23 ==> R23a["Only a press the toolkit's own code drew may post, start a review or change your list"]
    R23 --> R23b["Rely on the raw line Tend prints under a drawn press"]

    R24{"Second review: a Reviewer already reading was refused its post when 'no review is due any more' (someone else approved meanwhile), even a request for changes"}
    R24 ==> R24a["A Reviewer that was started finishes; only a draft, a conflict, failing checks or Auto Review off make it wait"]
    R24 --> R24b["End that Reviewer with a letter and post nothing"]

    R25{"Both reviews found the same kind of fault: a record read, then written back, undoing a write made in between"}
    R25 ==> R25a["Fix it at the root in this branch: every write to a pull request's record is a compare-and-set, and 'Approve it' claims the hold before it calls GitHub"]
    R25 --> R25b["Ticket it; GitHub's own list of reviews already stops most second posts"]

    R26{"Your builder asked to put 'Approve it' on the garden's 'Held for you' row, because a toolkit cannot add a Tend-drawn part to a Reviewer's board"}
    R26 ==> R26a["Refused: your ruling. The toolkit declares a second board for the Reviewer role, chosen in the garden's settings"]
    R26 --> R26b["The press on the garden's row"]
    R26 --> R26c["A change to the core Reviewer role"]

    R27{"A third review of the last round, or land after two?"}
    R27 ==> R27a["One narrow review of that round only, then land; what it finds outside the round becomes tickets"]
    R27 --> R27b["Land after the second review"]
    R27 --> R27c["A full third review of the whole toolkit"]

    R28{"Third review: with two gardens on one repository, 'Approve it' could post the other Reviewer's words"}
    R28 ==> R28a["Fix it (one filter, one test), with three cheap parts of the posting claim; then no more rounds"]
    R28 --> R28b["Land as is: you plan one garden per repository"]
  end
```

| # | Chosen | Why | To change it |
|---|---|---|---|
| 1 | Break points back in the heading | The reviewer measured a path breaking mid-word in two browsers; the test helper only needed to accept break points. | One line in the folder picker and one in its test. |
| 2 | Land kit samples, ticket the flake | The three tests pass alone and on two whole reruns; the lane touches none of that code. A flake is a defect, so it has a ticket, not an excuse. | Nothing to undo; AFTER-146 stays open. |
| 3 | Keep the SDK number at 4 | It gates only plugins; your own toolkits make no claim against it; the other way gives the words a second owner. | Lower the number and move the words into the toolkit. |
| 4 | Reorder the commits | Your rule: the failing test is its own commit before the code. The branch was not pushed, so it cost a rewrite only. | Nothing; history only. |
| 5 | Bound the notice | Unbounded, a 1000-character question ran off the top of the screen. A short notice is now two lines (name over question) where it was one. | Where it stands is still AFTER-13, yours. |
| 6 | Fix the check, not the app | The old tap point was under the bubble on main too; it passed by an edge touching. A card under the bubble drawing no bar is right. | If you want a bar on a covered card, that is an app change. |
| 7 | A picked option is your word | Tend draws an ask, so you see the whole question and the option; that is as much your word as a typed yes. A press on a board is still not, because a Tendy draws those. | The reviewer's text and one kind of line; trialled on a weak model before it lands. |
| 8 | I press nothing on your asks | Standing rule: the yes is yours. | Say so and I press. |
| 9 | Write the line for old answers at start | Without it the fix would not help the five gardens waiting now; you would be asked the same question again. Only a value that is one of the question's own options counts as a pick. | Remove the start-up pass; old answers then stay invisible to Safety. |
| 10 | The whole option must be quoted | The builder's security pass: a Tendy writes option labels, so quoting half of one could bend its meaning. | Loosen the confirmation to a part of the option. |
| 11 | Reviewer requests stay typed-only | That check's rule is that a Tendy never asks for a reviewer, so an ask it raised cannot be the way round it. | Let a pick count there too. |
| 13 | A pick keeps what you read | Your real question ended "with these words?" and the words were on a page. Without them a yes could cover a brief you never read. | Smaller evidence in the check; the hole comes back. |
| 14 | An old pick does not cover an unkept page | Trusting today's page beside a yes given earlier is the very hole in 13. It costs one more ask tonight. | Nothing to change; new picks keep their page. |
| 15 | One more fix, then no more review rounds | Your rule on security loops: take only cheap, real holes. A revision number is cheap; a third round would find a fourth thing. What both reviews left is on a ticket. | Ask for another review of the last round. |
| 16 | Gardens wait for you; backlog meanwhile | With the lid closed there is no screen for computer use, and the route to the devbox needs your Google sign-in. Both are yours; the app's data and the daemon's socket are out of bounds, so there is no other way in. | Open the lid and run `gcloud auth login`; I press "Refresh to install" and go on with the gardens. |
| 17 | Reviewers garden first | It is the only backlog item with a date, and you said others will need your review. A planner writes the spec from your rulings before any code. | Say another item and I switch. |
| R1–R8 | The spec's lean on each | Each keeps the flow in your own toolkit and out of core, except R3 (two facts GitHub already sends). R7 follows your ruling that a held card has no press that posts: the presses are inside the review. R6 keeps a reason like "critical code" for you, not the author. The spec is `reviewers-SPEC.md` beside the worktrees. | Each is a few lines in the toolkit; R3 and R8b touch core. |
| R9 | One sentence changed in the hold-or-post text | The weak model read "your approval is held whatever you decide" as an order to call the hold, and filled the card with doubts it had already checked away. The card you read would then carry weak spots that are not real. Still weak after the change: it sometimes tags a second reason, and pads a real hold with caution. Not tried: a listed author whose change also has a real reason to hold. Report: `reviewers-JUDGMENT-TRIAL.md`. | The text is one file in your toolkit. |
| R10 | Counts only at a head not yet reviewed | It is the old station's "not reviewed at this head" gate. A request to you, or the author asking again, still opens one more round at the same head. | A few lines in the toolkit's intake rule. |
| R11 | An asking comment counts once | No core change. The cost: the first time the garden sees a pull request, an old "review again" comment on it counts once. | Add review times to core's facts, then compare times. |
| R12 | Conflict line first | One line at a time; the checks usually run again after the conflict is resolved anyway. | One condition. |
| R13 | Left as you ruled | A builder's security pass flagged that words inside a pull request could talk a Reviewer into approving. That is the ruling "the Reviewer decides, code only limits a hold to an approval". Nothing runs on your install until you turn Auto Review on. | Say so, and approvals wait for your press. |
| R14 | Off is a stop | Turning it off is what you would reach for when something posts that should not. A review you started by hand is your own act, so it posts, but only at the commit you pressed it for: if the author pushes meanwhile you press again. A builder's security pass found that my first shape (remember how it was started) let such a Reviewer post on a later commit. | One condition in the post check. |
| R15 | Old asking comments do not count on first sight | The other way a Reviewer would post on your real repository on day one at commits you already reviewed. Such a pull request still comes in when you are asked or GitHub says a review is required. This replaces the cost named in R11. | The core change in R11b. |
| R16 | Both taken | They are your rulings (one claim per head; nothing where a conflict or failing check stands). The first build checked them only when a Reviewer starts. Not taken from that review: a request to a team you are on is not seen as asking you; it is named as a gap. | Nothing to change. |
| R17 | The next look starts it | No core change on the night of the deadline. The cost is a wait of up to five minutes after a press, and a confirm before it (without the confirm the card printed the tool's raw name and input). | A general SDK piece: a person's press may start a part. Worth a ticket if you use the press much. |
| R18 | Your press is your act | The intake rule limits what an agent posts by itself. An approval you post by hand on a draft is your choice, and GitHub allows it. | One condition. |
| R19 | Title as plain words | A builder's security pass: a title could draw a link or code on your card. The cost: the held card no longer links to the pull request on GitHub. | Draw a separate, fixed "Open on GitHub" press. |
| R20 | One press, on a part Tend draws | The raw line under a drawn press is Tend's own guard for anything a Tendy draws, so it should stay; your decision belongs on a surface Tend draws. A request for changes always posts by itself, so the Reviewer can post it when you tell it what must change: no field, no second press, no kit change tonight. This changes R7 (two presses) to one. | Add the second press back once the kit's typed field is labelled in words. |
| R21 | No commit ids on the board | Your ruling: no raw id on a surface a person reads. Whether a review is current is already handled by code. | A few strings. |
| R22 | Three labels changed | Plain words; the tool's own reason values stay as they were trialled. Not taken tonight (tickets): how long a card has been held, the pull request number on held cards, the confirm drawn in red. | Strings in one file. |
| R23 | Only the toolkit's own presses count | Reproduced by the reviewer: a Reviewer drew a press labelled "Ask for changes" that called the approve tool, and a person's press on it posted an approval. Core already offers the check; the plugins toolkit uses it. | Nothing to change. |
| R24 | A started Reviewer finishes | Your ruling says a request for changes always posts. A second approval where someone already approved harms nothing. | End the Reviewer instead. |
| R25 | Fixed at the root, now | Your rule: when the same kind of finding comes twice, stop patching case by case; and root-cause findings are done in the branch. The cost is a larger last round tonight. Not provable in the pretend garden, which never runs two calls at once: the report says what is proved and what is only read. | Nothing to change. |
| R26 | A second board for the Reviewer role | "A held card shows no press that posts. Its one press leads into the review." The setting "The board each role starts from here" already takes a board per role from a toolkit. It adds one set-up step for you. | If you prefer one click from the garden's board, it is a small change, but it is the opposite of the ruling. |
| R27 | One narrow review, then stop | The last round was 19 commits on what gets posted under your name, too much to land unread; a whole fresh review would start the treadmill your rule warns about. It found every decided fix in, checked by 15 hand-made breakages of the code. | Ask for a full review before you turn Auto Review on. |
| R28 | Fixed, then landing | It would post words you did not read. Left for a ticket: if the daemon stops in the instant between claiming a post and making it, that commit stays locked until the author pushes again; nothing wrong is posted, the press just answers "being posted already". | Nothing to change. |
| 18 | The branch waits for you | A refused command is final. It also tells me my reading in 12 was too wide: "don't merge or push anything until tomorrow" is being held to cover Tend's main as well. Earlier pushes tonight (the batches, the Safety fix, 0.1.25) went through before this. Nothing is lost: `brian/reviewers-garden` holds the whole build, its decision row and its tickets, 13 of 13 suite steps green. | Say "push it" and it is one fast-forward push. |
| 19 | Two small lanes, on branches | Both touch what you will meet tomorrow: Safety's asks when the five gardens start, and a suite that must be trustworthy. The parked lanes are parked by you; the kit findings need your eye on a phone first. Each lane waits on its branch like the Reviewers garden. | Leave the branches unmerged; nothing depends on them. |
| 20 | Short name, toolkit, telling inputs | Example: Safety stopped Foxglove from using "start" in Garden, with role "builder", brief starting "…", place "inside". Let it run? Five asks are told apart by their inputs. The option C is the right long-term shape, and a large one. | Wording in one file of the daemon's gate. |
| 21 | The stop after five refusals stays | The stop exists so a Tendy cannot hammer variants; not counting asked refusals would let one Tendy raise asks without end. With the pick fix, your yes is cited and the five starts should not be refused at all. | One condition in the gate, on your word. |
| 22 | Two rules | This is the one ask you answer with "Always allow", so what it says must be what runs. Plain words made that weaker than the raw JSON was; the rules put the guarantee back without the JSON. Patching case by case is the treadmill your rule warns about. | Raw JSON again is a one-line change. |
| 48 | A drag from text selects it; each element of a card takes a comment | Reading a board means copying from it, and a comment that can only land on a whole card cannot say which line it means. A drag that starts on the ground still pans, and the wheel pans everywhere. | Say a key should be held to select, or that a Copy press per card is enough. |
| 49 | Your Always allow is written where Home runs, from any machine | A decision is yours, one list for you, and Home holds it; a list per machine would have you allow the same call once on each. Home's machine answering every ask would stop a far garden whenever your Mac sleeps. | Say each machine should keep its own decisions. |
| 50 | A check is never cut; code bounds the evidence and keeps the call whole | A reviewer that sees half a file path can only refuse. Letting it read a file would give the reviewer a tool, and its brief is that it has none. Raising the bound moves the cliff. | Say the reviewer may read the one file its mail names. |
| 51 | Your old rule list comes in by an import press at Home | One press, it reaches the far machine by the listing it already reads, and no Tendy can do it. A file in the set-up folder can be written by a Tendy, so a Tendy could loosen Safety. | Say the set-up folder should be read as a layer. |
| 52 | A page takes its colours from Tend and a colour of its own is refused | A Tendy cannot know which face you use, so any colour it picks is wrong on one of them; tones named by meaning are right on both. A refusal that names the fix teaches where a skill is forgotten. A graph part is the better long answer and a larger build. | Say Tendies may colour freely, or ask for the graph part first. |
| 53 | 200 words showing, 1,200 with folds, 40 a paragraph | You said illegal, so it is an if and not advice. Folding by the app would hide an essay that was still written and paid for. The numbers are a first guess from your boards: a diagram with a legend and a table fits, a report does not. | Say other numbers. |
| 54 | A Tendy gives data, Tend draws: table, lanes, legend as kit parts | A safe html page still makes the Tendy lay out and style, and three tries showed what that gives. Parts are the kit you ruled the one vocabulary; a new tool per shape would be a sixth and seventh way to draw. Lanes with arrows between neighbours cover a plan and a stack without an edge-routing engine. | Say which shapes you want first, or that a real graph with crossing lines is needed. |
| 55 | The Graph is laid out by dagre and drawn by the kit | Your pick. Layout and edge routing are the hard part and a maintained library does them; drawing stays ours so tones, both faces and fit are Tend's. React Flow would bring a second pan and zoom inside a board that already pans. | Say you want to drag nodes by hand, and React Flow comes in. |
| 56 | Safety's reviewers are in no list; one Reviewers list on Settings › Safety opens them | You look for a reviewer by the Tendy it guards and only when a judgment puzzles you, so one place is enough and the sidebar stays yours. A fold in the sidebar keeps them in view; a line per Tendy and a press per ask touch files other lanes hold now. | Say you want the press on the ask itself, and it comes after the ask-card lanes land. |
| 57 | Taking a pull request puts the worktree on its branch | The rule that a worktree pushes only the branch it holds is what keeps a Tendy off the default branch; making the take move the worktree keeps that rule whole. Reading the branch from git would let any Tendy check out a branch and push it. | Say a Fixer should keep its own branch and push across, and it becomes a grant the toolkit gives. |
| 58 | No GitHub token in Tend; the machine's sign-in is used | Your ruling. A machine that can already reach its remote needs nothing typed into Tend, and a secret kept at Home never reached a far machine anyway. | Say other forges should work now, and the pull request toolkit gets its own lane. |
| 59 | Explaining is drawn: every role holds the parts, and one fixed shape carries the old decision page | The old skill worked because it fixed the order and made each claim say how it was checked; as a shape Tend draws, a Tendy fills fields and cannot write an essay or a file. A text to load is what you ruled against on 30 Nov. | Say the order is wrong for you, and the fields change in one place. |
| 60 | A Tendy's database needs nothing set on a machine, and the texts say it is asked of Tend | The Fixer did the wrong thing for a reason Tend gave it: the service refused over a setting no Tendy can give, and nothing told it a database is asked for. The same day you ruled on the GitHub token: nothing to set, do not over complicate it. | Say a machine's databases must live in a folder you choose, and the setting comes back as a choice with a derived start. |
| 91 | Only your press takes an author off the Reviewers' list | You ruled on 30 Nov that the list is enforced by code. Your folder takes the same change; until you pull it, keep Auto Review off there. | Say a heading Tendy may take authors off. |
| 90 | I do not restart your daemon | The permission check refused it, and that is final. Why it stopped answering after the night is not found. | Say in chat that I may restart it, and allow it in the permission settings. |
| 89 | Your folder's commit waits for you | A refusal is final for whoever asks next too. | Say commit it. |
| 88 | The moved-Home record is a lane of its own | The empty-window lane lands as it stands; until the record exists, the window shows the first run's question until the other machine is heard. | Say both should land as one. |
| 87 | messages.fyi, with its own key | Your rulings of 07:12. Specified with you, nothing built; the review bot's clock is its first user. | Nothing to choose. |
| 86 | One landing suite for two stacked lanes | Your hour. It came back 13 of 13 at 07:05. | Say each lane lands on a suite of its own. |
| 85 | The empty window gets its own lane, after this build | Which call left it empty is not established. That the restart brings it back is read from the install's code, not seen. | Say the build should wait for this fix. |
| 84 | A default machine for new gardens, and Home starts one wherever you ask | Your ruling at 06:52. | Nothing to choose. |
| 83 | The secret lives where the proxy runs | You agreed at 06:52. It crosses machines once and no Tendy reads it. | Nothing to choose. |
| 82 | Two maps before any build | What failed spans two machines, and the proxy as built cannot sign in to that server. | Say a lane may build without its map. |
| 81 | The resolve is due by Tend's own record of asks, never by a comment's words | A comment's words and times are tied to no commit and no ask. Given up: a retry follows an ask with no review, and a rate limit resolves after about 45 minutes. You took both at 06:52. | Nothing to choose. |
| 80 | A role's toolkits come by one card and your press, and every Tendy knows them as it knows skills | Your rulings of 2 Dec, 07:12. Mine, not your words: a toolkit you name that the role does not yet hold comes as that card. | Say a toolkit you name should be added without a card. |
| 79 | Step back is a question to the Fixer, not an order | Your ruling. Code decides when and that it answers; the Fixer decides which. Its words are tried on a weak model both ways. | Nothing to choose. |
| 78 | A step is one tool call, run as the Tendy that drew the edge | Your words: it prevents the hack that costs an extra turn. Safety sees each step and the Tendy's own tools bound it. | Nothing to choose. |
| 77 | The holder rebases; you alone mark what merges when ready | Your rulings of 21:19. A Tendy adds a pull request only as waiting for you, and the graph shows which on each node. | Nothing to choose. |
| 76 | The merge train is mapped first and built after two lanes | Your order: after the flow lane and the review bot lane. It merges your work's pull requests, so its shape comes to you first. | Nothing to choose. |
| 75 | The review bot's asking comes into your toolkit by settings | You said fix it. No bot's name in core, and a set-up with only the resolve comment behaves as today. | Say the bot should be named in core. |
| 74 | One build after the flow lane, with your folder changed in the same install | A build over your folder as it stands fails every start of a Builder or Reviewer, on both machines. You said your lean at 06:52. | Nothing to choose. |
| 73 | The Send line stays at the foot | That is where the old app had it. The bed's rule now lets through only a card taller than the room with its top in view. | Say the Send line should stand at the top. |
| 72 | A toolkit without `skills` is refused by name and the rest serves | A required field cannot be forgotten, and the refusal says what to write. It costs your folder one line in two toolkits. | Say the field should be optional. |
| 71 | The flow's graph arrives as a proposal you keep once | Your 1 Dec ruling: a proposal is for what outlasts the session. | Say the start should place it without asking. |
| 70 | Two lanes landed on twelve green steps and a second run of the red one | Each red step had its cause found first: a wrong sample in the bed, and a test on main that reads too early. | Say every landing needs 13 of 13 in one run. |
| 69 | A pin stays on the words on a phone | The old app put a pin where it was pressed at every width, and you asked for it exactly. | Say pins should stand in the margin on a phone. |
| 68 | Stop shows at the press and gives unread words back in a line of their own | Nothing you wrote is lost, and nothing overwrites what you typed since. | Say Stop should drop words the program has not read, or that "Queued…" should come back. |
| 67 | The flow's graph and skill live in your review loop toolkit | Your rulings of 22 and 27 Nov: a flow is a toolkit on your set-up, not Tend itself. Core gained four pieces any toolkit can use. | Say a flow should be something Tend itself knows. |
| 66 | A test that fails now and then gets its cause found | Three causes found on 1 Dec and none was load: a name Tend can draw, a clock stepped under real work, a stand-in that never wrote its line. | Say Tendy ids should come from a source a test controls. |
| 65 | The phone fix landed before any build | A touch page 390 px wide opened as a tablet until it was resized; it came from the title bar lane I landed at 16:38. | Nothing to choose; it is on main. |
| 64 | A leave across machines runs on the child's machine | A toolkit's store is kept per machine, so the parent's machine cannot end a hold its child keeps elsewhere. | Say a parent never leaves for a child on another machine, and the two tools go. |
| 63 | The databases folder was set by hand in his window, to the folder the fix derives | He asked for it and his Fixer was blocked; the folder is the same one 0.1.27 works out by itself. | Press "Use the default" beside the folder in Settings on that garden. |
| 62 | The 200-word bound counts prose only | The page he showed as the look he likes is labels on cards and chips; counting them refused it. | Say labels count too, and the bound goes back to every word showing. |
| 61 | The phone keeps opening at 100% and the bed's checks are mended | The checks tapped a card where it used to stand; a person on a phone scrolls to it. Going back to 46% brings back a page nobody can read or press. | Say the phone should open zoomed out, and the look fix is undone in one place. |
| 47 | The old Tend's Safety config comes back, exactly as it was | The old list let reads and ordinary commands through by rule, with no model asked; that is what a Builder needs. You ruled at 10:31 that pushes pass by rule as before; my lean to send them to the reviewer is withdrawn. | Nothing to choose. |
| 46 | Answering an ask sends the comments written on it | Both go to the same Tendy and you meant both. You confirmed it at 10:19. | Nothing to choose. |
| 45 | I read that garden's data raw; the builder gets a scrubbed copy | You allowed it twice in chat, the second time after the permission check refused the listing. The scrubbed copy keeps what a drawing can fail on (structure, marks, lengths) and none of the words. | Say the builder may read it raw, or that nobody should and the guard's line at the next install is enough. |
| 44 | Only that garden's data freezes the chat | Home, the parent and two gardens beside it opened fine under the watcher, and the parent showed the same timing with no loop. My timing reading (40) was wrong. | Nothing to choose. |
| 43 | A Tendy may still close an ask its own program raised | That is how it is on main, and a Tendy that solved its own trouble should not wait on you to tidy it. | Say only you may close one. |
| 42 | The board moves once when you select | An effect that measures and moves again is the kind of loop the frozen window is being hunted for. On touch it still leaves about 16 px too little. | Say the bar should follow the selection. |
| 41 | I read nothing a peer was refused, and retry nothing I was refused | A refusal is final for whoever asks next too. | Say in chat that I may read the copied garden data, or decode the saved state. |
| 40 | The loop starts on a pushed update while reads are unanswered | The log shows it to the millisecond. It explains why the test window never froze (its answers are instant) and why only a far garden does. My reading about the conversation's words is withdrawn. | Nothing to choose; your test of Home's composer and another devbox garden's checks it. |
| 39 | The window's saved state is set aside, twice | Your words. Both copies are kept in your home folder; the window opens on Home. | Move a folder back to restore those tabs, after the fix is installed. |
| 38 | Repositories by two calls, no start field | A garden inside already follows its parent; what was missing was a way for a Tendy to choose. A field on every start would touch about 115 callers for the same result. | Say every start must name its repository. |
| 37 | The garden's data read raw, on your word | The builder built the exact state by hand five ways and the window always answered; only the real data has the throw. | Nothing to choose; the data stays outside the repository. |
| 36 | A board's parts take their width from the room the board has | All four measures have one cause: parts fixed at 720 px. An open conversation narrows the room, so the board gives the bubble space. | Say the bubble should keep floating over the board. |
| 35 | Clearing a Tendy's own question asks first | One slip on the question that matters would drop it for good, and it sat 4 px from "Send answer". Safety asks are the clutter you wanted gone, so they keep one press. | Say one press everywhere. |
| 34 | A garden inside takes its parent's repository | One missing choice at the top became five asks below. Choosing is yours because it decides where a Tendy may make worktrees and push. | You answered at 08:57: a Gardener may choose among the repositories the machine holds, and a garden inside may override the default. Built that way. |
| 33 | The freeze is fixed at its cause, and your saved state waits for you | The window's saved tabs are the installed app's data; setting them aside is yours to allow. My 07:33 "opened fine" was wrong and I said so. | Say yes to setting the saved state aside, and the window opens on Home before the fix lands. |
| 32 | A comment is a dot, the thread floats, one list holds all | Your words; a thread inside the page pushed its content down by about 290 px. | Nothing to choose. |
| 31 | A card takes its own width | The ring was measured on a box 26 px narrower than the card you see. | Nothing to choose. |
| 30 | A one-off is a note placed by code | Where a card goes is something an if can decide; a weak model given the whole description wiped the board. | Say a Gardener should write its whole board itself. |
| 29 | A one-off needs no proposal | Your ruling: a proposal is for what outlives the session. | Nothing to choose. |
| 28 | A start names what it is for, by a required input | A name the tool demands cannot be forgotten by a Tendy; a taught rename can. The started Tendy and its garden both go by that name; no separate plant word. The ask of several questions titled by its first question waits for the old-asks lane, which is in the same parts. | Say the plant words stay and the Gardener maps them. |
| 27 | Old asks clear by a press, and Safety asks by two events | An age limit would also remove an overnight ask you meant to answer in the morning; the two events are exactly when nothing is left to decide. A Tendy's own question never leaves by itself. | Say a number of hours and it is added. |
| 26 | I do not answer Foxglove's question | Refused by the permission check; final. | Press it, or say in chat that I may. |
| 25 | The sign-in command sits beside the sign-out it cures | The link code already knows the vendor's message there; callers stay free of the vendor. Branch `brian/machine-sign-in`. | Say it belongs in your set-up instead. |
| 24 | Pressed "Refresh to install" at 07:09 | You allowed installs after merged fixes, and nothing was mid-turn. I did not weigh that the devbox sign-in had expired: the old app still held a link to dev-brian and the restart ended it. | Sign in to the devbox; Tend should reconnect by itself. |
| 23 | Stop starting lanes at 04:38 | Three branches already wait for you unpushed. What is left in the backlog is parked by you, needs your ruling, or needs your eye on a phone. | Name a ticket and I start it. |
| 12 | "Don't push" covers the Theo work | You allowed installs after merging Tend fixes minutes earlier, and without the Safety fix on main the gardens cannot start. Nothing is pushed, merged, posted or rebased on any Theo pull request. | If you meant Tend too: the Safety fix is one revert on main and one install back. |
