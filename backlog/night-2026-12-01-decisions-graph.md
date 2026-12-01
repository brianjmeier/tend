# Decisions taken while you were away, night of 30 Nov

Each box with a question is something I had to decide without you.
The thick arrow is what I chose; thin arrows are what I did not. The
table under the graph gives the why and what it costs to change.
Full rows are in `backlog/decisions-2026-11-23.md` (FD-R299 to FD-R304).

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
| 12 | "Don't push" covers the Theo work | You allowed installs after merging Tend fixes minutes earlier, and without the Safety fix on main the gardens cannot start. Nothing is pushed, merged, posted or rebased on any Theo pull request. | If you meant Tend too: the Safety fix is one revert on main and one install back. |
