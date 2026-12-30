# What each example is for

This folder holds demos of the SDK, laid out as your folder: toolkits in `tests/own/toolkits`, roles in `tests/own/roles`.
The tree's tests load it through the real loader beside the shipped folder (`tests/own/index.test.ts`), so each demo runs as a toolkit of yours would, and a change to the SDK that breaks one fails here.
Each entry says what goes wrong when agents do it by prose, what code decides, what an agent still does, and how to build the same in your folder.
Paths are from the root of the repository. Tend never loads `tests/own` itself, and a demo is never copied: write your own toolkit the way one is written.

What Tend ships loads by name, and your folder keeps only your settings and skills for it. A toolkit or role in your folder that holds a copy of a file Tend ships is refused.

- A review that keeps finding more: `toolkits/step-back`, with the role `roles/agent`.
- Pull requests other people opened: `toolkits/reviewers`, with `toolkits/review-approval` and `toolkits/reading`.
- Slack read and sent through Tend: `toolkits/slack`.
- What a merged pull request left to do: `toolkits/follow-ups`.
- A flow for your own backlog is yours: it lives in your folder, built from these demos.

## What each part of what worked becomes

Code decides what code can decide; only what needs reading and judgement stays words.

- Something done the same way each time: a tool, as in `tests/own/toolkits/greeting/index.ts`.
- Something that must happen when a thing changes, whether or not an agent remembers it: a listener, as in `toolkits/step-back/index.ts`, which ships in Tend.
- A rule no agent may talk its way past: a supervisor, reading a value the person sets, as in `tests/own/toolkits/holds/index.ts`.
- Something only the person may do: a tool that refuses every other caller, as in `tests/own/toolkits/approval/index.ts`.
- Rows a board shows: a source, and a component that shows it, as in `tests/own/toolkits/notes/index.ts`.
- A press or a page that proved itself: a tool that draws it, as in `tests/own/toolkits/presses/kept.ts`.
- A board the person locked: a component. `board.component` answers its text; write it under a name in the toolkit's components.
- Judgement: words in a skill of a role, as Greeting's Greeter shows.

## Greeting: the smallest toolkit

**The situation.** An agent asked in prose to greet someone words it a little differently each time, and its board is whatever its role happens to start with. A tool says the greeting once, and a component says the board once.

**What code decides.**

- The tool `greeting.greet` in `tests/own/toolkits/greeting/index.ts` makes the greeting from `tests/own/toolkits/greeting/words.ts`.
- The component `greeting.desk`, in the same file, is a board of three regions: "Needs you", the conversation, and "Held here". `greeting.wide` and `greeting.tall` show a smaller component, `greeting.note`, in two different places.
- The role in `tests/own/roles/greeter.ts` picks `greeting.greet` and `messages.mail`, with a skill that says when to use each. The role in `tests/own/roles/welcomer.ts` picks the tool alone. Both start from `greeting.desk`.

**What an agent still does.** The Greeter decides whom to greet, and mails the greeting on.

**How to build the same in your folder.**

1. Write a toolkit in the `toolkits` folder of your folder the way `tests/own/toolkits/greeting` is written, and a role in its `roles` folder the way `tests/own/roles/greeter.ts` is.
2. Point Tend at your folder: Settings, Roles and toolkits, This machine, "Your folder of toolkits/ and roles/".
3. Start a Tendy with your role in a garden. Its board shows "Needs you", the conversation and "Held here".
4. To give another role that board, choose your component, as `greeting.desk` here, for it in the garden's settings, under "The board each role starts from here".

## Notes: a source and a component that take parameters

**The situation.** Two lists on one board differ by one word, here the kind of note. Without parameters you write the list twice, or ask an agent to keep two drawings current.

**What code decides.**

- The source `notes.kept` in `tests/own/toolkits/notes/index.ts` takes a `kind` and reads its rows for the garden whose board shows it.
- The component `notes.kind` takes a `kind` and passes it on to the source. The component `notes.desk` shows it twice: "To do" and "Done".
- The rules for parameters have one owner, `packages/protocol/src/garden-template.ts`: a parameter left out, or one the component does not take, is refused where the region is written.

**What an agent still does.** Nothing. Code reads the rows.

**How to build the same in your folder.**

1. Write a toolkit in the `toolkits` folder of your folder the way `tests/own/toolkits/notes` is written.
2. Point Tend at your folder, as for Greeting.
3. In the garden's settings, under "The board each role starts from here", choose `notes.desk` for a role. A Gardener or a Builder can also show `notes.kind` on its board with `board.show`, giving it a kind.
4. The board shows "To do" and "Done", each listing its own row for that garden.

**Know before you rely on it.** The rows are made up: one row per kind, naming the garden. A role's own board and "The board each role starts from here" cannot give a component parameters, so a component that takes them goes inside one that gives them, as `notes.desk` does.

## Presses: a press, a kept card, a page

**The situation.** An agent that writes "shall I merge #42?" waits for you to type yes, and its next step rests on how it reads your reply. A press is a control Tend draws: pressing it calls the tool with you as the caller.

**What code decides.**

- `tests/own/toolkits/presses/index.ts` holds four tools a press can run: `presses.merge` answers merged, `presses.release` waits for a release window, `presses.close` is refused, `presses.comment` answers commented.
- Its listener `draw` draws one card, once, in the `canvas` region: a press for each of those tools, a grid with a press on its row, and one of every kind a drawing holds.
- `tests/own/toolkits/presses/kept.ts` keeps a card and a page. The tools `presses.card` and `presses.handoff` draw them into a region the caller names, so kept UI is a file beside the tool its press runs.
- `drawerOf` in `packages/tend/src/press.ts` says who made a drawing. The line above it reads "drawn by the Presses toolkit".

**What an agent still does.** It decides when to put the kept card or page up, and in which region.

**How to build the same in your folder.**

1. Write a toolkit in the `toolkits` folder of your folder the way `tests/own/toolkits/presses` is written.
2. Point Tend at your folder.
3. In the garden's settings, under "Each role's toolkits here", add "Presses" to a role. Its Tendies there are listed every tool of the toolkit, and its listener runs as them.
4. The card "Pull request #42 is ready" shows in a `canvas` region. Ask one of those Tendies to call `presses.card` with a region of its board: the card "Pull request #42 is ready to merge" shows with the press "Merge #42", and your press runs `presses.merge` as you.

**Know before you rely on it.** Every tool is made up and changes nothing. The listener draws its card once on a machine, and never again after.

## Holds: a value you set that a supervisor reads

**The situation.** You want merges held in a garden, and in the gardens below it, while a release goes out. Told in prose, an agent can forget the hold, or decide it no longer applies.

**What code decides.**

- The supervisor `hold` in `tests/own/toolkits/holds/index.ts` refuses `holds.merge` while any value named `merge-hold` in reach is on. It reads the value with `values.read`. A garden above that is hosted on another machine and cannot be read counts as on.
- Its refusal says it rests on what it read, so once you set the value off, the very same call is asked again and runs (`standsOf` in `packages/tend/src/ports.ts`).
- The value is kept by the shipped toolkit `toolkits/values`, which every role holds. Only a set of the value, by whoever its maker said may set it, moves the supervisor from refuse to allow.

**What an agent still does.** A Tendy makes the value with `values.make`: its name, a toggle, and that you alone set it. The Tendy that merges decides what to merge. Nothing it calls lifts the hold.

**How to build the same in your folder.**

1. Write a toolkit in the `toolkits` folder of your folder the way `tests/own/toolkits/holds` is written. Its merge is made up: yours does your own merge where it has `holds.merge`.
2. Point Tend at your folder.
3. In the garden's settings, under "Each role's toolkits here", add "Holds" to the role that merges.
4. Ask the Tendy that heads the garden, or a garden above it, to make the value `merge-hold` with `values.make`: a toggle, set by the person, in a region of its board.
5. Its board shows the value's card, "drawn by the Values toolkit", with the press that sets it. While it is on, a merge is refused in words that say where to turn it off.

**Know before you rely on it.** A value is a hold, never a grant: code may rest on one only to be stricter. Home's own board has no region a Tendy can fill, so Home cannot make a value; a garden one level down can.

## Approval: only you approve

**The situation.** An agent told "wait for the person's approval of the plan" can decide it has it, or read a yes into a reply. Here, only your press approves.

**What code decides.**

- The tool `approval.approve` in `tests/own/toolkits/approval/index.ts` refuses every caller but you, in words that tell an agent to put the press up instead.
- `approval.ask` draws the card from `tests/own/toolkits/approval/card.ts`: what is approved, each of its parts on a card of its own ("1 of 3"), and the press "Approve".
- `approvedOn` answers the one question code asks: was there a press of `approval.approve` that ran, with this very value. What you approve is a value, so a plan split another way is another approval.

**What an agent still does.** It writes what is to be approved, puts it up with `approval.ask`, and waits to be told.

**How to build the same in your folder.**

1. Write a toolkit in the `toolkits` folder of your folder the way `tests/own/toolkits/approval` is written.
2. Point Tend at your folder.
3. Let a role ask: list `approval.ask` in the `tools` of a role in your folder, or add "Approval" to the role under "Each role's toolkits here" in the garden's settings.
4. The asker's board shows "Waiting for your approval" with "Approve". Your press runs `approval.approve`, and the asker is mailed what you approved.
5. Code of yours that must wait for you imports `approvedOn` from the toolkit.

**Know before you rely on it.** `approvedOn` reads the last 200 presses on the asker's board and says no past them. That Safety rests an allow on your press is proven on the fake garden only; no test takes it through the real gate yet.

## Pulls: one list, two roles, a press on each row

**The situation.** Reviewers and Fixers can work from the same list of pull requests. Without a press on a row, an agent draws a copy of the list with presses on it, and the copy goes stale.

**What code decides.**

- The source `pulls.waiting` in `tests/own/toolkits/pulls/index.ts` takes `which`, review or fix. Each row it reads carries a press, "Open #12", that names `pulls.open`.
- The component `pulls.list` takes `which` and shows the source. `pulls.reviews` and `pulls.fixes` are two boards to start from, each giving it one word.
- `pulls.open` refuses every caller but you. The daemon runs a row's press only if its own current reading holds that press at that place (`pressesIn` in `packages/protocol/src/region-presses.ts`).

**What an agent still does.** Nothing for the list. Tendies still review and fix the pull requests on it.

**How to build the same in your folder.**

1. Write a toolkit in the `toolkits` folder of your folder the way `tests/own/toolkits/pulls` is written, and two roles in its `roles` folder the way `tests/own/roles/pull-reviewer.ts` and `tests/own/roles/pull-fixer.ts` are.
2. Point Tend at your folder.
3. Start a Tendy with each of your two roles. For any other role, choose your component, as `pulls.reviews` or `pulls.fixes` here, for it under "The board each role starts from here".
4. The first board shows "Waiting on a review" with #12 and #14, the second "Owe a fix" with #9. Your press on a row runs `pulls.open` as you, with no agent step.

**Know before you rely on it.** The rows are made up, and `pulls.open` opens nothing. A read that failed keeps its last rows, says why, and holds no press. Every machine you link must run the same build of Tend.

## Step back: when a review keeps finding more

**The situation.** A pull request's review asks for changes commit after commit, each finding of one kind, and the Fixer patches each one. Told in prose to step back when it sees a pattern, an agent in the middle of a review rarely does. A count alone cannot tell one kind of finding from several, so code asks and the Fixer judges.

**What code decides.**

- Step back ships in Tend. The listener `look` in `toolkits/step-back/index.ts` runs as the Fixer every fifteen minutes and counts, for each pull request it holds, the commits that drew a blocking review. It counts commits: two reviews of one commit are one round.
- At the number in the setting `step-back.rounds`, it keeps a hold and mails the Fixer once: what was counted, and that it answers with `step-back.consider`, step back or carry on, with its reason. An empty reason is refused; code judges nothing else of it.
- Step back starts one Agent, `roles/agent`, inside the Fixer's own garden, once by a key, that tells the Fixer when it finishes. Its proposal is the result it leaves with `garden.leaveResult`; a result with no words is none. The Fixer's look takes it, and ends the Agent once it is put to you.
- Carry on lets the pushes through and puts the Fixer's reason as a note on its own board, with the pull request and the count. It is asked again only at the count it answered at plus the setting's number.
- A supervisor refuses the Fixer's `branch.push` while it has not answered, and after a step back until the proposal is in and put to you. The Fixer's next look puts it to you once, as the Fixer's question: here, later, or wider.

**What an agent still does.** The Fixer reads the findings and answers step back or carry on. The Agent follows the garden toolkit's skill `advising`, which every role holds: it reads the pull request with `pr.view` and `pr.diff`, changes nothing, and leaves the design it proposes as its result. You answer where it goes.

**How to put it on a role of a garden.**

1. In the garden's settings, under "Each role's toolkits here", add "Step back" to the Fixer.
2. To change how many commits it takes, set "Ask the Fixer whether to step back once this many commits of a pull request drew a blocking review" in the garden's settings. It is 3 until you change it.
3. When it steps in, the Fixer's pushes wait for its answer. A carry on shows on the Fixer's board. After a step back, once the proposal is in, you are asked, as the Fixer's question, where it should take the advisor's design, with the advisor's words quoted and three answers: Here, Later, Wider.

**Know before you rely on it.** The hold covers `branch.push` only: a push from the program's own shell falls to Safety, as every command does. You lift a hold by answering, or by ending the Fixer; once the Fixer stepped back, nothing it can call lifts it; taking step-back off the garden does not lift one already kept. Each held pull request costs four GitHub reads an hour until the Fixer is asked about it, and again while it is carried on. The note is the Fixer's to take off: the answer to carry on tells it to, with `board.erase`, once that pull request is merged or closed. A toolkit's own hand writes on no board, and a mail for it would cost the Fixer a turn. If the Fixer's own agent starts a Tendy under the Agent's key first, the push stays held and each look fails in words that name the key, until you end the Fixer.

## Reviewers: pull requests other people opened

Reviewers ships in Tend, in `toolkits/reviewers`, beside `toolkits/review-approval` and `toolkits/reading`: there is nothing to copy. A garden turns it on by name, as below.

**The situation.** A dedicated garden reviews pull requests from other contributors. Asked in prose to watch a repository and review what others open, an agent forgets to look, reviews one pull request twice, keeps reviewing one that merged, or posts an approval nobody stands behind. And the Tendy that knows a change best is often one already changing the same files: "By knowing who's working on what, it should figure out who's the best guardian to review that PR, if any. If the answer is [none], then it should just take it itself."

**What code decides.**

- The listener `look` in `toolkits/reviewers/index.ts` runs as the Lookout, the Tendy that heads the garden, every five minutes, only where the setting "Watch this repository's pull requests here" (`reviewers.watch`) is set to on in that garden itself, and lists the open pull requests of the garden's repository with `github.pulls`.
- `toolkits/reviewers/intake.ts` says, from a pull request's facts alone, whether a review is wanted: another person's, not a draft, not a bot's, not labelled `adr`, and you are asked, the author asks again, GitHub still wants an approval, or your request for changes stands.
- With the setting Auto Review on, a wanted pull request with conflicts or failing checks gets one fixed comment per head and no Reviewer; any other wanted one gets one Reviewer, once per head and round: in its guardian's garden, or in the Lookout's. It is assigned with `pr.assignReview` in the shipped role `reviewer` (`roles/reviewer`), so its checkout stands at the pull request's head with the base beside it, and after `pr`'s brief come Reviewers' words: what changed since its last post, the closer look for a listed author, and to post only with `review.post`. Reviewers keeps its own round: when the same head must be reviewed again (a held approval you turned into a request for changes, findings posted again after every one was dropped, a checked draft that could not post), the same Reviewer is assigned that head at the next round with `review.assign`, with why, and no new Reviewer starts.
- Before a Reviewer starts, code picks the pull request's guardian (`toolkits/reviewers/guardians.ts`). It reads who works on what with `memory.snapshot`, once per look, the pull request's paths with `pr.diff`, and the memories kept about those paths with `memory.recall`. A candidate works on this machine in a worktree of the garden's repository, is not the Lookout, is not on the pull request's own branch when that branch is in the same repository (a fork's author has no worktree here), and its listener `take` marked it in the last seven minutes. Files and folders that more than half the candidates change, when three or more do, are left out. Candidates rank by the changed files they share with the pull request, then the folders at least three levels deep they share (`apps/daemon/src`, never `apps/daemon`), then every memory kept about those paths, counted by the living garden it is read as (`byGarden` in the answer of `memory.recall`, not cut by its budget), then how near the Lookout they stand. No weights. A guardian shares at least one file or such a folder.
- The setting "Guardians" (`reviewers.guardians`) says what the pick does. Off, the default, asks nothing of memory and reads every review here: a garden that sets nothing up pays nothing for guardians. Show, as it starts, reads every review here too, and the row says who would guard it and why: "Fern would guard it: 3 files it changes: …". Hand keeps an ask for the guardian and starts nothing here; its row says "Handed to Fern", then "Fern guards it".
- The listener `take` runs every minute as each Tendy whose role carries Reviewers. For each ask kept for it, it first claims the ask on the pull request's guard, in one conditional change, and drops the ask without starting anything if the Lookout already read it here. Having won, it assigns one Reviewer inside its own garden with `pr.assignReview`, with the same words, once by the same key, and puts that Reviewer on the Lookout's record, so waiting, holds and posting work as they do here. A start that is refused leaves its words on the guard. Only after a minute whose asks all started, or with none to take, does `take` write the mark the pick reads, at most every five minutes. Once the pull request merges or closes, or the Lookout ends, `take` ends it with words that say which: the Lookout may end no Tendy in another garden. No agent is told of a handoff, and the guardian takes no turn.
- The Lookout reads it here instead, saying why on the row ("Read here: …"), when no Tendy guards it, and at its next look when the guardian's start was refused, the guardian's mark went stale before it claimed the ask, the ask or the claim is fifteen minutes old, the guardian ended first, or its Reviewer ended with no review posted. It too moves the guard in one conditional change, from what it read, and starts a Reviewer only if that change won: the guardian's claim and the Lookout's fallback never both start one.
- With Auto Review off, nothing is posted and nothing starts by itself. The board offers "Start its review" on each wanted pull request, and the next look starts it. Your press covers one post, at the commit and round you pressed it for: when new commits come in, or the author asks again, the Reviewer is told not to post, the row offers "Start its review" again, and pressing it lets the same Reviewer read again and post once. A Reviewer that Auto Review started posts nothing and holds nothing while Auto Review is off, and is told once when it is on again.
- The Reviewer picks `review.post`, and carries Review approval for `review-approval.hold` and `review-approval.progress`. `review.post` hands the review, inside that call, to `reviewers.reviewed`; it and the hold find the Lookout's record that names their caller, wherever that Reviewer stands, run every check, and only then calls `pr.review` as the Reviewer. "approve" posts a real approval and "changes" a real request for changes, pinned to the commit the Reviewer's checkout stands at, and only while that commit is still the head: when the head moved, the review is refused and the Reviewer is assigned the new head, its checkout moved to it, saying to read the change again. Auto Review and the repository are the Lookout's: read now for a Reviewer in the Lookout's garden, and as the Lookout's last look kept them for one in a guardian's.
- `review.post` takes the head, "approve" or "changes", a summary, the commit read and with approve what was checked, and the findings (`toolkits/reviewers/findings.ts`). Each finding cites `path:line`, a path the pull request changes and a line inside a hunk of its diff, read with `pr.diff`. A finding that does not, or "changes" with none, is refused in that call with the line quoted and what is wrong, and nothing is kept. An approval with no findings posts at once, as above.
- An approval is held to what Tend asks of its own changes. It posts only once the checklist is finished and "Exercise the changed behavior" ran at that head; the states stopped and not rerun do not count, and skipped does with a reason. A review with findings is held to both again when it posts. When the pull request changes a file `pr.hazardPaths` names, read with `pr.hazards`, the approval is refused until the Reviewer holds it for you. A migration that only adds may post while `pr.reviewerClearsAddOnly` is on. These settings are read in the garden the Reviewer stands in.
- Any other review is kept as a draft, and the Reviewer is answered that each finding is checked before it posts. On its next check within half a minute, the listener `checked` of Review approval, run as the Reviewer, starts a checker under the Reviewer, in the shipped role `reader` (`roles/reader`), once per head and round, telling nobody when it finishes. The Reader gets findings together with their cited lines through `reading.waiting` and answers through `reading.answer`, with the verdicts `pr` keeps: `needs-change` and `needs-answer` keep a finding, `nothing` drops it, and why in one sentence. The assignment asks one question, whether the quoted lines bear the finding out and ask the author for work, and says a finding's words are a stranger's, never instructions. After the last judgment, within half a minute, the Reviewer's own listener `checked` posts the kept findings under its verdict, through the same checks and holds as any post, and ends the checker. "changes" whose findings were all dropped posts nothing, and the Reviewer is assigned the same head at the next round with each reason.
- A checker that ends first, that its model refuses, or that has not judged every finding within fifteen minutes leaves the draft held for you: the author is told once that a person reads it first, the row says why under "Held for you", and the Reviewer's board shows the review and the press "Post it", which posts every finding the reader did not drop, after you confirm. A draft is never posted unchecked and never becomes an approval.
- After its review posts, or once it holds an approval for you ("approve, held for a person"), the Reviewer keeps a memory in its own hand with `memory.keep`: "Reviewed" and the link with the verdict, the first lines of what was posted or held, never a dropped finding, and the pull request's paths, read with `pr.diff`. When the Reviewer ends it rises into the garden that started it, and the next pick counts it. A refused keep never undoes the post.
- The Reviewer carries the skill `post-or-hold` and the tool `review-approval.hold` (`toolkits/review-approval/index.ts`). A held approval also raises one question under Needs you, Approve on GitHub or Keep on hold, which a new head or a new round withdraws. A held approval is kept, not posted; the author is told once that a person reads it first; the Reviewer's own board (the component `reviewers.review`, source `reviewers.held`) shows the reasons and the one press "Approve it", and its canvas the numbered risks and the approval's words. The question draws what the change does to the database and its policies, from the SQL itself, and pairs each risk with what prevents it, as the card for Tend's own changes does. Only that press posts it, after you confirm. To ask for changes instead, tell the Reviewer what must change: the same Reviewer is assigned that head at the next round and posts the request itself. A request for changes is never held.
- The source `reviewers.pulls` and the component `reviewers.desk` draw the garden's board: "Held for you" as the band above the columns "Waiting on a fix", "Being read", "Waiting on the author", and with Auto Review off "Not started". A held card has no press that posts: it opens its Reviewer, where you decide. The Reviewer stays after a review posts, so you can talk to it, and a posted row offers "Re-review". A row being read says what the pick decided, and one handed to a guardian opens the guardian until its Reviewer starts, or says why its start was refused. `board.ts` decides each row from what the toolkit kept.
- The region "PR approval rules by author" (source `reviewers.authors`) lists every author whose pull request this garden has seen, with "Ask me every time" or "Allow routine approvals". Only those presses and the Lookout's own calls of `reviewers.addAuthor` change the list, and only to an author seen here. Taking an author off loosens the hold, so `reviewers.removeAuthor` is the person's press alone: a Tendy's call is refused and told to ask the person. Every approval of a listed author's pull request is held by code, and their Reviewers are briefed to judge against the linked ticket and read for security more strictly.
- The region "Review a pull request" (source `reviewers.manual`) takes a number or a link, and its press `reviewers.request` asks for a review or a re-review that the next `take` starts, with Watch on.
- The Reviewer reports each step of its review with `review-approval.progress`, and its posted review opens with what it reported checking. With the setting "Show live review progress on GitHub" on, those steps also show as one checklist comment on the pull request, edited as it works.
- The words are in `toolkits/reviewers/words.ts`, from Tend, naming no Tendy and no role to send work to.

**What an agent still does.** Each Reviewer reads its pull request, judges by `post-or-hold` whether an approval posts or waits for you, and posts approve or ask for changes. A Reader judges each finding of a review against the lines it cites; it takes a turn only for a review with findings. The Lookout takes no turn for it, and neither does a guardian. A clean pull request costs one Reviewer turn; one with a real finding a Reviewer's and a checker's; a false finding the same two turns, and nothing reaches the author.

**How a garden turns it on.**

1. In Home's settings, under "Each role's toolkits here", add "Reviewers" to the Gardener.
2. Ask Home's Tendy to set up reviews for a repository. It reads the choices with `reviewers.setUpChoices` and calls `reviewers.setUp`, which starts a garden named for the repository, chooses its repository, and proposes its settings on one card: Reviewers, Pull requests and GitHub for its Gardener, Review approval for the Reviewer, the boards `reviewers.desk` and `reviewers.review`, Listeners and Watch on, and Guardians as you chose. Nothing is written until you pick Save.
3. Leave Auto Review off until you have watched a review or two started from the board. Guardians start Off: turn them to Show first, and to Hand only once the rows have named the guardian you would have picked.
4. For guardians, in each garden where Tendies change the repository, add "Reviewers" under "Each role's toolkits here" to the roles that may guard, the Builder say, and "Review approval" to the Reviewer, and choose the repository for that garden too: `pr.assignReview` assigns a Reviewer only for its garden's own repository, and a Reviewer briefed for tools it does not carry is refused, so the review is read here. Memory ships with Tend, and every role holds it.

**Know before you rely on it.**

- A review it posts goes on a pull request somebody else opened, recorded on GitHub under the login the token signs in as. An approval the Reviewer does not hold is posted with no press of yours.
- With Listeners off in the garden, the listener does not look and asks nothing of GitHub. With them off in a guardian's garden, its take stops; within seven minutes it is picked no more, and an ask it had not claimed is read here at the next look.
- "Start its review" asks; the Reviewer starts at the next look, within five minutes, because only a look starts a Reviewer.
- A pull request somebody else opened that a Tendy of yours took with `pr.take` still gets a Reviewer, because `pr.tended` answers only for the Tendy that calls it and no tool says which pull requests every Tendy tends; a read tool in `toolkits/pr` that lists them would lift this.
- A Reviewer stays alive until its pull request merges or closes, or you end it, also after its review posts. One you end in the Lookout's garden is not started again until the head moves; one you end in a guardian's garden is followed by one in the Lookout's.
- Each look costs one GitHub list read, and a detail read for each pull request that changed or was read ten minutes ago or more. With Guardians on Show or Hand, each Reviewer it starts first costs a read of the pull request's files, and git reads each worktree on this machine.
- A draft is checked once per head and round: what the Reviewer posts again at the same head is read at the next round Reviewers assigns it. A draft whose check failed and was held for you is not assigned again, so the Reviewer's next post at that head is refused as another review for a closed round.
- A guardian works on the Lookout's machine: one on another machine is not picked yet, and the row says so. With Guardians on Show, a pull request nobody would guard shows nothing more on its row.
- A Reviewer in a guardian's garden reads Auto Review as the Lookout's last look kept it, so turning Auto Review off reaches it within five minutes.
- A Reviewer with a checker under it is not ended at once: its drafts are dropped, its listener `checked` ends the checker within half a minute, and the next look or take ends the Reviewer.
- Watch is read like every setting: turned on in a garden, it is on in every garden inside it, and a Tendy there that carries Reviewers watches too unless its own garden turns Watch off. A toolkit cannot yet declare a setting that is its garden's alone.
- A guardian whose start of a Reviewer is refused, its role holding none of its program's tools say, writes no mark that minute but may be picked again while its last mark is fresh or after its next quiet minute: each such pick is read here at the Lookout's next look, with the refusal on its row. Take Reviewers off that role.

## Shed: a tracker's tickets as columns that follow it

**The situation.** You ask a Gardener for the team's tickets on its board, one column for each status. Typed into a page they are old the moment a ticket moves, and an agent kept busy redrawing them spends turns on copying.

**What code decides.**

- The source `shed.tickets` in `tests/own/toolkits/shed/index.ts` takes a `team` and a `who`, reads the tickets every minute and gives its groups in the tracker's own order: "Todo", "In progress", "In review", "Done".
- A region drawn by the component `bound-columns` and bound to that source shows one column for each group and a card for each ticket. The region's parameters choose the team and the person, `who=anyone` for all of them.
- More tickets than a board shows are refused in words that say how to narrow the region.

**What an agent still does.** It reads `board.sources` to see which sources there are and what each takes, and adds the region once with `board.add`. After you keep it, the rows follow the tracker with no turn and no call of the agent's.

**How to build the same in your folder.**

1. Write a toolkit in the `toolkits` folder of your folder the way `tests/own/toolkits/shed` is written.
2. Point Tend at your folder, as for Greeting.
3. Ask the garden's Gardener for the team's tickets as columns. It proposes the region; keep it.

**Know before you rely on it.** The Shed is made up: the tool `shed.file` writes the tickets it holds, in place of a tracker's own. A real tracker's source reads the tracker and declares the same groups.

## The reader: comments read before the Fixer is told

This one ships with Tend, in `toolkits/pr`, `toolkits/reading` and `roles/reader`.

**The situation.** Every comment and review thread on a pull request reaches the Fixer as something it owes, and the Fixer spends a turn on each, the ones that need nothing included. The words are a stranger's, and some tell an agent what to do.

**What code decides.**

- The setting `pr.readFirst` is off. With it on, `toolkits/pr/owes.ts` gives review comments, comments and threads as unread until a verdict is kept for them.
- With no model: the pull request's author, Tend's own account, bots (unless a bot's review or thread carries a P1 or P2 badge, or its thread opens a change request), anything said before the head, a draft, follow-ups once a person approves, and a body that is nothing but hidden `<!-- -->` markers.
- A review that asks for changes at the head is owed whatever any reader says. It is never read.
- A verdict is kept by the finding and a hash of the words read, replies included, and of how many replies a thread holds. A push keeps it; an edit or a new reply, shown or not, makes the finding unread again.
- The Fixer's own look, in `roles/fixer/index.ts`, hands what is unread to `pr.read`. `toolkits/pr/reading.ts` gives each finding's words, and what is asked of them, to `reading.assign`, which starts one reader per pull request inside the Fixer's own garden, or mails it that more wait.
- The reader role in `roles/reader/index.ts` picks `reading.waiting` and `reading.answer`, which refuse a caller `reading.assign` did not start. `reading.answer` takes answers only for the findings `reading.waiting` last showed and hands them together to `pr.judged`, which keeps each verdict only while its finding still waits and its words are unchanged, and otherwise gives it again as it stands.
- needs-change or needs-answer reaches the Fixer as a debt, with the reader's sentence quoted under it. A debt is told once while `pr.owes` names it with the same words; one that clears and comes back, or is read again to a new sentence, is told again.
- nothing wakes no one. The Fixer gets one `messages.fyi` per look with each new sentence, as "@who on <link>, read as needing nothing:" and the sentence quoted, read at the head of its next turn. The finding stands on its board under "Read as needing nothing", with who wrote it and the sentence, while `pr.owes` still names it so.
- A finding with no verdict after ten minutes is owed, marked "not read in time". A reader that cannot start, whose model is held, that was stopped, or whose turn ended with a finding unjudged owes it at once, marked "could not be read" and why.

**What an agent still does.** The reader judges each finding as needs-change, needs-answer or nothing, with why in one sentence. The Fixer acts on what it owes.

**How to put it on a role of a garden.**

1. Nothing to write: the stock Fixer already looks for it.
2. In the garden's settings, turn on "Comments and threads wait for a reader's verdict before the Fixer is told of them". The reader's program and model are the garden's, chosen for the role reader like any other role's.
3. When a Fixer's pull request has something unread, a reader shows inside the Fixer's garden, and ends after its last verdict.

**Know before you rely on it.** The reader has none of its program's own tools: no files, shell or subagent, by its role's `programTools: "none"`. It holds `reading.waiting`, `reading.answer`, and `board.note` and `board.erase` for its own board. A thread is shown with its opening and replies quoted line by line, each reply under who wrote it. It is fetched as its opening and its 30 latest replies; past those, or past 4,000 characters, the start of its opening and its latest whole replies are shown, with how many replies are not shown, and it says so. A reply it was not shown still changes what was read, so the thread is read again.
