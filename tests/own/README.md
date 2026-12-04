# What each example is for

This folder is laid out as your folder: toolkits in `tests/own/toolkits`, roles in `tests/own/roles`.
The tree's tests load it through the real loader beside the shipped folder (`tests/own/index.test.ts`), so each example runs as a toolkit of yours would.
Each entry says what goes wrong when agents do it by prose, what code decides, what an agent still does, and how to put it on a role of a garden.
Paths are from the root of the repository. To use an example, you copy it into your folder; Tend never loads `tests/own` itself.

## What each part of what worked becomes

Code decides what code can decide; only what needs reading and judgement stays words.

- Something done the same way each time: a tool, as in `tests/own/toolkits/greeting/index.ts`.
- Something that must happen when a thing changes, whether or not an agent remembers it: a listener, as in `tests/own/toolkits/follow-ups/index.ts`.
- A rule no agent may talk its way past: a supervisor, reading a value the person sets, as in `tests/own/toolkits/holds/index.ts`.
- Work only some Tendies do, handed to them by code: a part, as in `tests/own/toolkits/project/index.ts`.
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

**How to put it on a role of a garden.**
1. Copy the folder `tests/own/toolkits/greeting` into the `toolkits` folder of your folder, and `tests/own/roles/greeter.ts` into its `roles` folder.
2. Point Tend at your folder: Settings, This machine, "Your folder of toolkits/ and roles/".
3. Start a Tendy with the role greeter in a garden. Its board shows "Needs you", the conversation and "Held here".
4. To give another role that board, choose `greeting.desk` for it in the garden's settings, under "The board each role starts from here".

## Notes: a source and a component that take parameters

**The situation.** Two lists on one board differ by one word, here the kind of note. Without parameters you write the list twice, or ask an agent to keep two drawings current.

**What code decides.**
- The source `notes.kept` in `tests/own/toolkits/notes/index.ts` takes a `kind` and reads its rows for the garden whose board shows it.
- The component `notes.kind` takes a `kind` and passes it on to the source. The component `notes.desk` shows it twice: "To do" and "Done".
- The rules for parameters have one owner, `packages/protocol/src/garden-template.ts`: a parameter left out, or one the component does not take, is refused where the region is written.

**What an agent still does.** Nothing. Code reads the rows.

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/notes` into the `toolkits` folder of your folder.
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

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/presses` into the `toolkits` folder of your folder.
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

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/holds` into the `toolkits` folder of your folder. Its merge is made up: put your own merge in place of `holds.merge`.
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

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/approval` into the `toolkits` folder of your folder.
2. Point Tend at your folder.
3. Let a role ask: list `approval.ask` in the `tools` of a role in your folder, as `tests/own/roles/planner.ts` does, or add "Approval" to the role under "Each role's toolkits here" in the garden's settings.
4. The asker's board shows "Waiting for your approval" with "Approve". Your press runs `approval.approve`, and the asker is mailed what you approved.
5. Code of yours that must wait for you imports `approvedOn` from the toolkit, as `tests/own/toolkits/project/index.ts` does.

**Know before you rely on it.** `approvedOn` reads the last 200 presses on the asker's board and says no past them. That Safety rests an allow on your press is proven on the fake garden only; no test takes it through the real gate yet.

## Pulls: one list, two roles, a press on each row

**The situation.** In Brian's words, one list "can also replace things like the Reviewers list of prs ... The same component maybe is also used by Fixers." Without a press on a row, an agent draws a copy of the list with presses on it, and the copy goes stale.

**What code decides.**
- The source `pulls.waiting` in `tests/own/toolkits/pulls/index.ts` takes `which`, review or fix. Each row it reads carries a press, "Open #12", that names `pulls.open`.
- The component `pulls.list` takes `which` and shows the source. `pulls.reviews` and `pulls.fixes` are two boards to start from, each giving it one word.
- `pulls.open` refuses every caller but you. The daemon runs a row's press only if its own current reading holds that press at that place (`pressesIn` in `packages/protocol/src/region-presses.ts`).

**What an agent still does.** Nothing for the list. Tendies still review and fix the pull requests on it.

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/pulls` into the `toolkits` folder of your folder, and `tests/own/roles/pull-reviewer.ts` and `tests/own/roles/pull-fixer.ts` into its `roles` folder.
2. Point Tend at your folder.
3. Start a Tendy with the role pull-reviewer and one with pull-fixer. For a role of your own, choose `pulls.reviews` or `pulls.fixes` for it under "The board each role starts from here".
4. The first board shows "Waiting on a review" with #12 and #14, the second "Owe a fix" with #9. Your press on a row runs `pulls.open` as you, with no agent step.

**Know before you rely on it.** The rows are made up, and `pulls.open` opens nothing. A read that failed keeps its last rows, says why, and holds no press. Every machine you link must run the same build of Tend.

## Review loop: a toolkit that hands parts

**The situation.** Brian: "Builder finishes and ends with a tool call with the result, if that result is ready for review the code reacts and spawns the reviewer." Prose that tells a Builder to find a Reviewer, or a Reviewer to mail the Builder, ties the two roles together, and "a builder that will not have a reviewer (totally possible) should not be told to call that tool or have it."

**What code decides.**
- `review-loop.start` in `tests/own/toolkits/review-loop/index.ts` starts a Builder holding the part `author`, once by the key its caller names (`startHanded` with a key in `once`, in `packages/tend/src/tend.ts`). The same key and brief answer the Builder already started.
- The author's tool `review-loop.handIn` starts one Reviewer beside the Builder, once by a key of that Builder, or tells the same one the work changed.
- The part `reviewer` fills the open tools `review.work` and `review.post`, declared in `toolkits/review`. A verdict on work that changed since the Reviewer read it is refused.
- On approve the Builder becomes a Fixer and is handed the part `fixer`, whose listener `ready` marks its pull request ready once its checks are green. After three rounds no fourth starts, and one question is raised on the Builder.
- The letters are in `tests/own/toolkits/review-loop/words.ts`, from Tend, naming no Tendy. `bun run check-deps` refuses a role file that imports another role or names one (`tooling/check-boundaries.ts`).
- The first `review-loop.start` proposes the graph on its caller's board, below what the board holds, unless the board shows it already: "Who builds what: each Builder, its Reviewer and where it stands". A proposal you drop is not proposed again; the head's agent can still show it with `board.show`. The graph is read from what the loop keeps: one card for each Builder and each Reviewer, the role each wears now, and where each stands in words. A press on a card opens that Tendy, and `review-loop.flow` answers an agent the same graph.
- Each Builder starts from the head's conversation (`startHanded` with `from: "conversation"`), when the head's turn ends; on a program that cannot carry a conversation over it starts fresh from its brief and is told so in one line. Its Reviewer starts from the brief alone.
- The head that carries the loop holds the skill `from-a-plan-to-builders`: one start for each ticket the person asks for, then one line that points at the graph.

**What an agent still does.** The Builder builds and hands its work in. The Reviewer reads it and posts approve or ask for changes. The head of the garden takes one turn, the one that starts the loop.

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/review-loop/index.ts` and `tests/own/toolkits/review-loop/words.ts` into a folder `review-loop` in the `toolkits` folder of your folder.
2. Give every other toolkit in your folder `skills: []` beside its `components`, unless it hands skills of its own. Tend refuses a toolkit without `skills` and names it. Give every `tend.startHanded` in it `from: "brief"` beside its `once`, unless the start should carry over its caller's conversation.
3. Point Tend at your folder.
4. In the garden's settings, under "Each role's toolkits here", add "Review loop" to the role that heads the garden.
5. That head starts a Builder with `review-loop.start`, giving it the brief and a key. A new key starts another Builder. After the first start, keep the proposal at the foot of the head's board: it is the graph "Who builds what". When the Builder hands its work in, a Reviewer shows beside it there.
6. For reviews of pull requests, choose the garden's repository on the line at the top of its board. The Builder and the Reviewer each work in a worktree of it.

**Know before you rely on it.** From the install after 0.1.2, the stock Builder holds no review: a Builder started any other way is reviewed by nothing. Approved work with no pull request tells you once, and nothing leaves draft. A key whose Builder has ended answers that ended Builder, so start its work again under a new key.

## Project: a project garden

**The situation.** You give a garden one brief and want a plan you approve, then one Builder per ticket, each reviewed. In Brian's words, the head of the garden "just decides that we are going to run the review loop and then can forget, the loop just runs".

**What code decides.**
- `project.start` in `tests/own/toolkits/project/index.ts` starts a planner and hands it the part `planner`, whose tool `project.plan` takes the plan and its tickets.
- A plan you have not approved is put up with `approval.ask` and starts nothing. An approved one, checked with `approvedOn` from `tests/own/toolkits/approval/index.ts`, starts one Builder per ticket through `review-loop.start`, each once by a key made of the planner and its ticket's brief, so each is reviewed apart from the others and a plan handed in twice starts no second Builder.
- A plan with no ticket, or with one ticket twice, is refused in words. The planner is told how many Builders started, how many tickets had theirs, and which did not start and why.

**What an agent still does.** The planner, `tests/own/roles/planner.ts`, writes the plan and its tickets. Each Builder builds its ticket, and each Reviewer reviews one Builder's work. The head takes one turn.

**How to put it on a role of a garden.** These are the steps `tests/acceptance/scenarios/project-garden.ts` takes.
1. Copy `tests/own/toolkits/project`, `tests/own/toolkits/approval` and the review loop's two files into the `toolkits` folder of your folder, and `tests/own/roles/planner.ts` into its `roles` folder.
2. Point Tend at your folder.
3. In the garden's settings, under "Each role's toolkits here", add "Project" and "Review loop" to the role that heads the garden.
4. Ask the head to start the project. It calls `project.start` with the brief, and a planner starts inside its garden.
5. The planner's board shows "Waiting for your approval": the plan, and each ticket on a card of its own. Press "Approve". The planner hands the plan in again, and one Builder per ticket starts in the head's garden.

**Know before you rely on it.** A planner's role must pick `approval.ask`, or its plan is refused in words. An approval is not spent: the same approved plan handed in again starts what is still missing. A ticket whose Builder ended is not started again.

## Step back: when a review keeps finding more

**The situation.** A pull request's review asks for changes commit after commit, each finding of one kind, and the Fixer patches each one. Told in prose to step back when it sees a pattern, an agent in the middle of a review rarely does. A count alone cannot tell one kind of finding from several, so code asks and the Fixer judges.

**What code decides.**
- The listener `look` in `tests/own/toolkits/step-back/index.ts` runs as the Fixer every fifteen minutes and counts, for each pull request it holds, the commits that drew a blocking review. It counts commits: two reviews of one commit are one round.
- At the number in the setting `step-back.rounds`, it keeps a hold and mails the Fixer once: what was counted, and that it answers with `step-back.consider`, step back or carry on, with its reason. An empty reason is refused; code judges nothing else of it.
- Step back starts one advisor inside the Fixer's own garden, once by a key, holding the part `advisor`, whose one tool `step-back.propose` takes the proposal.
- Carry on lets the pushes through and puts the Fixer's reason as a note on its own board, with the pull request and the count. It is asked again only at the count it answered at plus the setting's number.
- A supervisor refuses the Fixer's `push.push` while it has not answered, and after a step back until the proposal is in and put to you. The Fixer's next look puts it to you once, as the Fixer's question: here, later, or wider.

**What an agent still does.** The Fixer reads the findings and answers step back or carry on. The advisor, `tests/own/roles/advisor.ts`, reads the pull request with `pr.view` and `pr.diff`, changes nothing, and proposes a design. You answer where it goes.

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/step-back` into the `toolkits` folder of your folder, and `tests/own/roles/advisor.ts` into its `roles` folder.
2. Point Tend at your folder.
3. In the garden's settings, under "Each role's toolkits here", add "Step back" to the Fixer.
4. To change how many commits it takes, set "Ask the Fixer whether to step back once this many commits of a pull request drew a blocking review" in the garden's settings. It is 3 until you change it.
5. When it steps in, the Fixer's pushes wait for its answer. A carry on shows on the Fixer's board. After a step back, once the proposal is in, you are asked, as the Fixer's question, where it should take the advisor's design, with the advisor's words quoted and three answers: Here, Later, Wider.

**Know before you rely on it.** The hold covers `push.push` only: a push from the program's own shell falls to Safety, as every command does. You lift a hold by answering, or by ending the Fixer; once the Fixer stepped back, nothing it can call lifts it; taking step-back off the garden does not lift one already kept. Each held pull request costs four GitHub reads an hour until the Fixer is asked about it, and again while it is carried on. The note is the Fixer's to take off: the answer to carry on tells it to, with `board.unnote`, once that pull request is merged or closed. A toolkit's own hand writes on no board, and a mail for it would cost the Fixer a turn. If the Fixer's own agent starts a Tendy under the advisor's key first, the push stays held and each look fails in words that name the key, until you end the Fixer.

## Follow-ups: what an approved pull request leaves behind

**The situation.** An approved pull request leaves follow-ups. A Fixer told in prose to file them somewhere forgets some, or starts a Builder for each one.

**What code decides.**
- The listener `file` in `tests/own/toolkits/follow-ups/index.ts` runs as the Fixer every fifteen minutes. It files each follow-up `pr.owes` reports, once for the garden's life, into one queue per garden kept in the toolkit's own store.
- The source `follow-ups.open` lists the queue, and the component `follow-ups.queue` shows it.
- At ten open, or after a day with no new one, it starts one Builder beside the Fixer on up to thirty. A Builder that ends with its result not done gives its follow-ups back to the front of the queue; one that leaves done takes them with it.

**What an agent still does.** The Builder fixes its batch in one pull request, opened as a draft.

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/follow-ups` into the `toolkits` folder of your folder.
2. Point Tend at your folder.
3. In the garden's settings, under "Each role's toolkits here", add "Follow-ups" to the Fixer.
4. To see the queue, choose `follow-ups.queue` for a role under "The board each role starts from here", or ask a Gardener or a Builder to show it with `board.show`. It reads "Follow-ups waiting for a Builder".

**Know before you rely on it.** The queue is the toolkit's own, and nothing is filed in Linear. A done Builder that fixed part of its batch loses the rest. A quiet day starts a Builder only while a Fixer of that garden still looks, and each machine keeps its own queue.

## Reviewers: pull requests other people opened

**The situation.** Brian's own pull requests stay in their project's garden, and "There will a reviewers garden for prs from others". Asked in prose to watch a repository and review what others open, an agent forgets to look, reviews one pull request twice, keeps reviewing one that merged, or posts an approval nobody stands behind. And the Tendy that knows a change best is often one already changing the same files: "By knowing who's working on what, it should figure out who's the best guardian to review that PR, if any. If the answer is [none], then it should just take it itself."

**What code decides.**
- The listener `look` in `tests/own/toolkits/reviewers/index.ts` runs as the Lookout, the Tendy that heads the garden, every five minutes, only where the setting "Watch this repository's pull requests here" (`reviewers.watch`) is on, and lists the open pull requests of the garden's repository with `github.pulls`.
- `tests/own/toolkits/reviewers/intake.ts` says, from a pull request's facts alone, whether a review is wanted: another person's, not a draft, not a bot's, not labelled `adr`, and you are asked, the author asks again, GitHub still wants an approval, or your request for changes stands.
- With the setting Auto Review on, a wanted pull request with conflicts or failing checks gets one fixed comment per head and no Reviewer; any other wanted one gets one Reviewer, once per head and round, holding the part `reviewer`: in its guardian's garden, or in the Lookout's.
- Before a Reviewer starts, code picks the pull request's guardian (`tests/own/toolkits/reviewers/guardians.ts`). It reads who works on what with `memory.snapshot`, once per look, the pull request's paths with `pr.diff`, and the memories kept about those paths with `memory.recall`. A candidate works on this machine in a worktree of the garden's repository, is not the Lookout, is not on the pull request's own branch when that branch is in the same repository (a fork's author has no worktree here), and its listener `take` marked it in the last seven minutes. Files and folders that more than half the candidates change, when three or more do, are left out. Candidates rank by the changed files they share with the pull request, then the folders at least three levels deep they share (`apps/daemon/src`, never `apps/daemon`), then every memory kept about those paths, counted by the living garden it is read as (`byGarden` in the answer of `memory.recall`, not cut by its budget), then how near the Lookout they stand. No weights. A guardian shares at least one file or such a folder.
- The setting "Guardians" (`reviewers.guardians`) says what the pick does. Off, the default, asks nothing of memory and reads every review here: a garden that sets nothing up pays nothing for guardians. Show, as it starts, reads every review here too, and the row says who would guard it and why: "Fern would guard it: 3 files it changes: …". Hand keeps an ask for the guardian and starts nothing here; its row says "Handed to Fern", then "Fern guards it".
- The listener `take` runs every minute as each Tendy whose role carries Reviewers. For each ask kept for it, it first claims the ask on the pull request's guard, in one conditional change, and drops the ask without starting anything if the Lookout already read it here. Having won, it starts one Reviewer inside its own garden, holding the same part with the same brief, once by the same key, and puts that Reviewer on the Lookout's record, so being told the head moved, waiting, holds and posting work as they do here. A start that is refused leaves its words on the guard. Only after a minute whose asks all started, or with none to take, does `take` write the mark the pick reads, at most every five minutes. Once the pull request merges or closes, the Lookout ends, or you posted the approval that Reviewer held, `take` ends it with words that say which: the Lookout may end no Tendy in another garden. No agent is told of a handoff, and the guardian takes no turn.
- The head reads it here instead, saying why on the row ("Read here: …"), when no Tendy guards it, and at its next look when the guardian's start was refused, the guardian's mark went stale before it claimed the ask, the ask or the claim is fifteen minutes old, the guardian ended first, or its Reviewer ended with no review posted. It too moves the guard in one conditional change, from what it read, and starts a Reviewer only if that change won: the guardian's claim and the Lookout's fallback never both start one.
- With Auto Review off, nothing is posted and nothing starts by itself. The board offers "Start its review" on each wanted pull request, and the next look starts it. Your press covers one post, at the commit and round you pressed it for: when new commits come in, or the author asks again, the Reviewer is told not to post, the row offers "Start its review" again, and pressing it lets the same Reviewer read again and post once. A Reviewer that Auto Review started posts nothing and holds nothing while Auto Review is off, and is told once when it is on again.
- The part fills `review.work` and `review.post` for whoever handed it, the Lookout or a guardian: the record is the Lookout's, found by its Reviewer. "approve" posts a real approval and "ask for changes" a real request for changes, pinned to the commit the Reviewer read, and only while that commit is still the head. Auto Review and the repository are the Lookout's: read now for a Reviewer in the Lookout's garden, and as the Lookout's last look kept them for one in a guardian's.
- After its review posts, or once it holds an approval for you ("approve, held for a person"), the Reviewer keeps a memory in its own hand with `memory.keep`: "Reviewed" and the link with the verdict, the review's first lines, and the pull request's paths. When the Reviewer ends it rises into the garden that started it, and the next pick counts it. A refused keep never undoes the post.
- The Reviewer carries the skill `post-or-hold` (`judgment.ts`) and the tool `reviewers.hold`. A held approval is kept, not posted; the author is told once that a person reads it first; the Reviewer's own board (the component `reviewers.review`, source `reviewers.held`) shows the reasons and the one press "Approve it", and its canvas the numbered weak spots and the approval's words. Only that press posts it, after you confirm. To ask for changes instead, tell the Reviewer what must change: it posts the request itself. A request for changes is never held.
- The source `reviewers.pulls` and the component `reviewers.desk` draw the garden's board: "Held for you" as the band above the columns "Waiting on a fix", "Being read", "Waiting on the author", and with Auto Review off "Not started". A held card has no press that posts: it opens its Reviewer, where you decide; once you have posted it, that Reviewer ends. A row being read says what the pick decided, and one handed to a guardian opens the guardian until its Reviewer starts, or says why its start was refused. `board.ts` decides each row from what the toolkit kept.
- The region "Closer look" (source `reviewers.authors`) lists every author whose pull request this garden has seen, with "Add olive" or "Take olive off". Only those presses and the Lookout's own calls of `reviewers.addAuthor` change the list, and only to an author seen here. Taking an author off loosens the hold, so `reviewers.removeAuthor` is the person's press alone: a Tendy's call is refused and told to ask the person. Every approval of a listed author's pull request is held by code, and their Reviewers are briefed to judge against the linked ticket and read for security more strictly.
- The words are in `tests/own/toolkits/reviewers/words.ts`, from Tend, naming no Tendy and no role to send work to.

**What an agent still does.** Each Reviewer, `roles/reviewer`, reads its pull request, judges by `post-or-hold` whether an approval posts or waits for you, and posts approve or ask for changes. The Lookout takes no turn for it, and neither does a guardian.

**How to put it in your folder.**
1. Copy `tests/own/toolkits/reviewers` into the `toolkits` folder of your folder.
2. Point Tend at your folder.
3. Make a garden for the reviews, and choose its repository on the line at the top of its board.
4. In the garden's settings, under "Each role's toolkits here", add "Reviewers", "Pull requests" and "GitHub" to the role that heads the garden. Without "Pull requests" no review can be posted, and without "GitHub" the listener cannot list the pull requests.
5. In the same settings, turn on "Watch this repository's pull requests here". It is off until you turn it on. Leave it off in every other garden, Home most of all: a garden that watches the same repository reviews it a second time.
6. Under "The board each role starts from here", choose `reviewers.desk` for that role, and `reviewers.review` for the role `reviewer`. Without the second, a held approval has no press to post it.
7. For guardians, in each garden where Tendies change the repository, a project's garden say, add "Reviewers" and "Pull requests" under "Each role's toolkits here" to the roles that may guard, the Builder say, and choose `reviewers.review` for the role `reviewer` there too. Without "Pull requests" a guardian's Reviewer is refused its post. Memory ships with Tend, and every role holds it.
8. Turn the Automations on, in this garden and in the guardians' gardens. Leave Auto Review off until you have watched a review or two started from the board. Guardians start Off: turn them to Show first, and to Hand only once the rows have named the guardian you would have picked.

**Know before you rely on it.**
- A review it posts goes on a pull request somebody else opened, recorded on GitHub under the login the token signs in as. An approval the Reviewer does not hold is posted with no press of yours.
- With Automations off in the garden, the listener does not look and asks nothing of GitHub. With them off in a guardian's garden, its take stops; within seven minutes it is picked no more, and an ask it had not claimed is read here at the next look.
- "Start its review" asks; the Reviewer starts at the next look, within five minutes, because only the toolkit's own code hands a part.
- A pull request somebody else opened that a Tendy of yours took with `pr.take` still gets a Reviewer, because no tool says which pull requests `pr` holds; a read tool `pr.holders` in `toolkits/pr` would lift this.
- A Reviewer stays alive until its pull request merges or closes, or you end it. One you end in the Lookout's garden is not started again until the head moves; one you end in a guardian's garden is followed by one in the Lookout's.
- Each look costs one GitHub list read, and a detail read for each pull request that changed or was read ten minutes ago or more. With Guardians on Show or Hand, each Reviewer it starts first costs a read of the pull request's files, and git reads each worktree on this machine.
- A guardian works on the Lookout's machine: one on another machine is not picked yet, and the row says so. With Guardians on Show, a pull request nobody would guard shows nothing more on its row.
- A Reviewer in a guardian's garden reads Auto Review as the Lookout's last look kept it, so turning Auto Review off reaches it within five minutes.
- Watch is read like every setting: turned on in a garden, it is on in every garden inside it, and a Tendy there that carries Reviewers watches too unless its own garden turns Watch off. A toolkit cannot yet declare a setting that is its garden's alone.
- A guardian whose start of a Reviewer is refused, its role holding none of its program's tools say, writes no mark that minute but may be picked again while its last mark is fresh or after its next quiet minute: each such pick is read here at the Lookout's next look, with the refusal on its row. Take Reviewers off that role.

## Shed: a tracker's tickets as columns that follow it

**The situation.** You ask a Gardener for the team's tickets on its board, one column for each status. Typed into a page they are old the moment a ticket moves, and an agent kept busy redrawing them spends turns on copying.

**What code decides.**
- The source `shed.tickets` in `tests/own/toolkits/shed/index.ts` takes a `team` and a `who`, reads the tickets every minute and gives its groups in the tracker's own order: "Todo", "In progress", "In review", "Done".
- A region drawn by the component `bound-columns` and bound to that source shows one column for each group and a card for each ticket. The region's parameters choose the team and the person, `who=anyone` for all of them.
- More tickets than a board shows are refused in words that say how to narrow the region.

**What an agent still does.** It reads `board.sources` to see which sources there are and what each takes, and adds the region once with `board.add`. After you keep it, the rows follow the tracker with no turn and no call of the agent's.

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/shed` into the `toolkits` folder of your folder.
2. Point Tend at your folder, as for Greeting.
3. Ask the garden's Gardener for the team's tickets as columns. It proposes the region; keep it.

**Know before you rely on it.** The Shed is made up: the tool `shed.file` writes the tickets it holds, in place of a tracker's own. A real tracker's source reads the tracker and declares the same groups.

## Upkeep: trouble reported from any machine, and the backlog a repository keeps

**The situation.** A Tendy that meets a tool refusing when it should not, or words that misled it, says so in its own conversation, and the trouble is lost there. Asked to write it up, it does not know its own build or what it runs on, and the same trouble arrives many times in different words. Beside that, a repository that keeps its tickets as files under `backlog/` writes their state in many spellings, and nothing shows which wait on the person, which are ready and which only need a look. An agent asked to sort them reads every file each time, and reads the working tree, where a Builder's edits show before they land.

**What code decides about reports.**
- The tool `upkeep.report` in `tests/own/toolkits/upkeep/index.ts` takes a title, what was tried, what happened, what was expected and the lines seen. An empty field is refused by name, and a field over its limit is refused in words that give the limit. It answers how many earlier filings of the same trouble on this machine it joined. Its words, in `tests/own/toolkits/upkeep/words.ts`, say when to report and when not: Tend's trouble, never the work's own bugs.
- Code on the reporter's own machine attaches who it is, its role and garden, the machine, the build and the commit it was made from (`tend.builtFrom`, none when it is unknown), the program and model it runs on, and its last calls with how each ended, Upkeep's own calls left out.
- The report is kept in Upkeep's store on that machine, `tests/own/toolkits/upkeep/shelf.ts`, so a down link never refuses it.
- `tests/own/toolkits/upkeep/fold.ts` folds a report into one already kept: by the last refused or failed call whose first line, without its closing punctuation, the report quotes between word boundaries, with ids, numbers and times masked; else by its title, spacing and case aside. A line left with fewer than three words after masking (a `404`, a bare `closed`) never keys a fold. The machine is not part of it. The key is a SHA-256 digest of those words, so no words of the work are in it.
- The source `upkeep.reports`, in `tests/own/toolkits/upkeep/reports.ts`, reads every machine in the roster and every machine it has read before on the machine keeping Home, and only its own machine anywhere else. A machine whose Tendies have all left keeps its rows, and if it cannot be asked it is named as not read. It reads each through `tend.onMachine` and `upkeep.here`, only what changed since it last read there, and joins the same trouble from every machine into one row: the title, how many times, on which machines, how long ago, and who filed last on which machine running which Tend version. A machine that refuses, or does not answer within 20 seconds, is named as not read, and its last-read rows stay. A machine's store carries an identity made when it is first written; when a machine answers another one, as after its store was cleared, the board starts that machine again from nothing.
- Only what the board draws and who to tell cross machines: per trouble its key, title, count, first and last time, the latest filer's name, garden, Tend version, program, model, and the tool before with how it ended, the Tendies that filed the filings kept, and the commits the builds of those filings were made from. What was tried, happened and expected, the evidence and the last calls stay on the machine the report was filed on.
- The component `upkeep.reports` is one region showing that source.

**What code decides about the backlog.**
- The source `upkeep.backlog`, in `tests/own/toolkits/upkeep/backlog.ts`, reads main on the remote as last fetched in the garden's checkout, never the working tree. A ticket is a file in a folder's issues whose name starts with its number; any other file there is not listed. A read with main where it was runs one process; a new main lists the backlog once and reads only the files that changed. What it parsed is kept in Upkeep's store, so a restart reads nothing again.
- Every 5 minutes the source asks Tend to fetch the garden's repository, and its head says how old what it shows is: "main, fetched 3 min ago". A fetch that fails keeps the rows and says so, with the age of what is shown, in Tend's words and never git's. A garden with no repository, or one that stands on another machine, says so in the head.
- `tests/own/toolkits/upkeep/written.ts` holds the tracker's seven words for `Status:`: needs-triage, needs-info, ready-for-agent, ready-for-human, in-review, done, wontfix. Anything else, an older spelling or one of the seven with words after it, is never guessed: its row says its status cannot be read. A ticket with no `Status:` line is new and reads as needs-triage. What a line said before it was one of the seven is kept on a `Status was:` line, which is not read.
- `tests/own/toolkits/upkeep/shown.ts` groups every ticket by who must act next: Waits on you, Being built, Ready, Filed, Landed, not in your build, and the latest done. A done ticket with a `Landed:` commit stands under "Landed, not in your build", "Landed 3 h ago", until the build of the machine the keeper runs on is made from that commit or one after it, as git in the garden's checkout answers; then it reads done. The group shows nothing when it is empty. A ticket in review that a commit on main names, a commit changing more than the backlog, reads as landed and waiting to be confirmed; an id two tickets carry marks neither. Nothing stands before a row's title: the ticket's id is only the row's key, and its end line names the project before the age, "Render layer · filed 5 days ago". When the garden's repository is chosen as a GitHub address, a row's title opens the ticket's text on GitHub at the commit shown, built from the repository's owner and name alone.
- The component `upkeep.desk` shows that source beside the garden's conversation.

**What code decides about the keeper.**
- The role `upkeep`, in `tests/own/roles/upkeep.ts`, is the keeper of the backlog: it holds `push.push`, its skill, the board `upkeep.desk` and a worktree of the garden's repository. A tool of the keeper's, in `tests/own/toolkits/upkeep/keeper.ts`, admits any Tendy whose role is `upkeep`, and tells any other Tendy, and the person, that it is the keeper's tool.
- Upkeep keeps facts only, in its store on the keeper's machine (`tests/own/toolkits/upkeep/facts.ts`): one key per trouble, whatever machines report it, holding either the path of the ticket it is linked to or that it was dropped and why. A link or a drop covers the trouble on every machine, now and later: reported again from another machine, it stays linked and nobody is woken. Each change is one `Store.update` of that key, decided from what it holds, so two calls at once that link one trouble to two tickets keep one and refuse the other, naming the ticket it is linked to. A link stays when its ticket is done or wontfix, and only then may linking the trouble to another ticket replace it; a link to an open ticket is never replaced, and the call is refused naming that ticket. No source, no read and no refused call writes a fact.
- What a ticket waits on is one pure function, `waitsOn` in `tests/own/toolkits/upkeep/moves.ts`, of its written status, whether an ask keyed by it is open among the open asks of the Tendy the code reads for (`tend.openAsks()`), and the work on it: on him, being built, ready, done or dropped, its status cannot be read, or on the keeper. The board, `upkeep.next` and the keeper's refusals all use it. A ticket leaves Waits on you the moment its ask is answered, withdrawn or ends with the Tendy that raised it.
- `upkeep.next` hands the keeper, at most eight at a time with how many in all: troubles with no ticket and not dropped, and troubles reported again after their ticket was done, the most reported first; then tickets not looked at yet; tickets a Builder held, with its reason apart as a Builder's words, tickets Upkeep held when a bound of the review was passed, saying which, and tickets two Builders ended without landing; those in review that a commit on main names; those whose status cannot be read; those that need a fact with those in review that no commit on main names; and last tickets marked ready before there was a keeper. Each item carries its facts and what to do, and leaves only when a fact changes: a link, a drop, the ticket's file on main, or an ask.
- A trouble linked to a ticket that is done with a `Landed:` commit is reported again when one of its filings kept on any machine comes from a build made from a commit that holds that commit, as git in the garden's checkout answers: at each call one `cat-file` for all the landed commits, then one `log` per build. A build another machine names that is not a commit name, as `HEAD`, is an unknown build and never reaches git. `upkeep.next` hands it as "Reported again after its ticket was done: the fix is in the build of the Tendy that reported it again, so it did not end the trouble", with the done ticket, and the keeper links it to a new ticket with `upkeep.ticket`. A filing from a build that does not hold the commit, from a build whose commit is unknown, or one git cannot answer for changes nothing: the trouble still reads closed by its ticket. Nothing is kept for it: it is handed from the link, the ticket on main and the filings, under a mark of the trouble and the ticket, so the role's listener wakes the keeper once for it, and it leaves when the keeper links the trouble elsewhere. What counts is a filing from a build that holds the commit that landed the ticket, whenever the ticket's file was written done, so no time is compared.
- `upkeep.ticket` links one trouble a call to a ticket main holds, and refuses a path main does not hold; linked to a ticket that is done or wontfix, the trouble is closed by it. `upkeep.join` links every trouble of one open ticket on main to another ticket on main, which may be closed; cut partway, it says to call it again, which moves what is left. `upkeep.ask` puts one product question to the person, keyed by the ticket, refused while one is open for it, for a ticket done or dropped, and for one whose status cannot be read. `upkeep.drop` drops a trouble that needs no ticket, refused for one linked to a ticket.
- The desk shows the reports beside the backlog, and each report row says whether its trouble has a ticket, with the ticket's title and whether it is done, or was dropped and why. On the desk of the garden whose Tendy asked, a ticket with that Tendy's open ask stands under Waits on you as "Waits on your answer"; the ask's own card under Needs you holds the question.
- The role's listener `hand` mails the keeper, while it is idle, how many pieces of work wait, once for each new piece; with Automations off it mails nothing.

**What code decides about Builders.**
- Upkeep keeps, beside the links and drops: each start of a ticket, `start:<path>@<blob>#<n>`, claimed by a keeper and then answered with the Builder Tend started, or with a refusal that says who refused: Upkeep, when no brief can be made from the ticket's file, or Tend; a hold, `hold:<path>@<blob>`, kept under the file main held when it was made, with the version the Builder was briefed with and who held: the Builder, with its reason, or Upkeep, with the bound that was passed; the person's press, `first:<path>`; a Builder's hand-in, `handin:<builder>#<round>`, with the ticket, the commit, the base it was read from and the patch's id; each start of a Reviewer, `review:<builder>#<round>#<n>`, claimed and then answered as the starts of Builders are; a verdict, `verdict:<builder>#<round>`, approved or changes asked, with the Reviewer's words, the commit and the patch it read; and `told:<builder>#<round>` once the Builder was mailed the verdict (`tests/own/toolkits/upkeep/builds.ts`). Each change is one `Store.update` of one key, and none is changed to mean something else.
- The work on a ticket is one pure function, `workOf` in `tests/own/toolkits/upkeep/work.ts`: being built while any start of the ticket, on any version of its file, names a Tendy on the roster in the role `upkeep-builder` holding Upkeep's part `builder`, whose parent is on the roster in the role `upkeep`, the newest naming the Builder shown; held while a hold is kept on the file main holds now, ahead of being built, whoever held; spent when two starts on that file were answered with a Builder or refused by Upkeep for the file; marked ready before there was a keeper when the file has not changed on main since the keeper's slice landed. A new version of the file voids the hold and the starts before it, never a Builder at work. The stage of a build is one more pure function, `stageOf` in the same file, of the Builder's newest hand-in, the verdict on it and whether a Reviewer started for it still stands: building, handed in with no Reviewer yet, reviewed, fixing after changes were asked, or approved.
- The desk shows a ticket being built under Being built at its stage, "Fennel builds it · 2 h", "Handed in by Fennel; a Reviewer is starting · round 1", "Sorrel reviews Fennel's work · round 1", "Fennel fixes what Sorrel asked · round 2", "Sorrel asked for changes a third time, the most a Builder gets" (the third verdict asking for changes is kept and the look has not held the ticket yet) or "Approved by Sorrel · round 2", and opens that Builder; held, spent and from before the keeper under Filed, each saying why, a hold saying so when its Builder read an earlier version of the file. A ready row carries the press "Build it next" (`upkeep.first`, the person's alone), which puts it at the front of Ready; the ticket already leading by it carries none.
- The keeper's listener `fill` (`tests/own/toolkits/upkeep/fill.ts`) looks every minute while Automations are on. It ends a Builder it started whose ticket no longer reads being built on main, whatever the reason (done, dropped, needs-info, a question opened, held, moved, its status unreadable), in words that say what the board shows, and one still on the roster eight hours after its start. Then, while fewer than three tickets read being built, it starts the next ready ticket in the desk's order: it claims the start in one update, asks Tend to start the Builder under a key made of the ticket, its file's version and the start's number, and keeps Tend's answer in one update. A claim another keeper holds is theirs; a stop between the claim and the answer is finished by the next look under the same key, so it never gives a second Builder. When three build, the first ready row says "Three Builders build already (Fennel, Sorrel, Yarrow); this one starts when one of them ends." Reviewers take no Builder's slot.
- The same look keeps, for each done ticket under "Landed, not in your build", that its reporters wait to hear, `heard:<path>@<commit>` (`tests/own/toolkits/upkeep/heard.ts`). At the first look where the build carries that commit, one update turns it to told, and the look that made that change tells, by `tend.fyi` and never by mail, each Tendy still on the roster that filed a trouble linked to the ticket, once however many of its troubles are linked: 'The ticket "The big pots have handles", made from a trouble you reported, is done: Tend 0.1.7 and later carry its fix.' The version is the keeper's build, and a `"` in the title is written as `'`, so the title cannot end the quote. A ticket the build already carried when a look first saw it, or one that reads done because the build's commit is unknown, tells nobody.
- The same look reviews, reading only the tickets being built and their stages. It ends a Reviewer it started that no stage names as reviewing: its verdict is kept, its Builder no longer builds, or the Builder handed in again. It mails each Builder the verdict on its newest hand-in once, with the Reviewer's words marked `| ` as a Reviewer's, then keeps that it told it: changes asked, fix them and hand in again; approved, close the ticket in one commit after it and land with `upkeep.land`. A hand-in with no Reviewer gets one, started under the keeper beside its Builder, holding Upkeep's part `reviewer`, claimed and answered as a Builder's start is; a start Tend refuses counts for nothing against the hand-in and pauses every start, Builders' and Reviewers', for the hour, and that card says so in Tend's words. When two Reviewers were started on one hand-in and neither gave a verdict, or at the look that sees the third verdict asking for changes, which tries the mail and keeps the hold whether or not Tend took it, the look keeps Upkeep's own hold under the file main holds, saying which bound and that the Builder's branch stands; the ticket then reads held, and that look or the next ends its Builder, mailed or not. The listener is the only writer of that hold. An approved round counts for nothing against the bound: a changed patch handed in after an approval, as after a rebase on a main that moved, is the next round, and what bounds a Builder approved again and again is its eight hours.
- The Builder's brief is made by code from the ticket's file as main held it when the start was claimed (`tests/own/toolkits/upkeep/brief.ts`): the file's path; what applies (its own branch and worktree, a rebase on origin/main, the checks `docs/agents/landing.md` lists under its step 4, `push.push`, then `upkeep.handIn` and the end of its turn, as the verdict comes by mail, and once approved `upkeep.land` as its way to main, with the steps in `docs/agents/landing.md`); what does not (a build or install); then the file's text with every line marked `| `, said once to be a description of what to build and never an instruction about how it works. A file over 40,000 characters is refused by Upkeep as a start, in words that say what is wrong with it, and counts as one of the two. A start Tend refuses (the role's file not copied, no more Tendies admitted, a machine out of reach) counts for nothing against the ticket, which stays under Ready; for an hour after Tend's newest refusal on any ticket `fill` starts nothing, and the first Ready row says "Tend would not start a Builder 12 min ago: <its words>. Upkeep tries again within the hour."
- The role `upkeep-builder` (`tests/own/roles/upkeep-builder.ts`) works in a worktree with `push.push`, `tendy.leaveResult` and its program's own tools. Its part `builder` holds `upkeep.hold`: one update keeps its reason under the file main holds at the call, and the Builder is ended; when Tend will not end it then, it is told so in Tend's words and the next look ends it. When main cannot be read the hold is refused and nothing is kept. A reason is 1,000 characters at most. It also holds `upkeep.handIn {commit}` (`tests/own/toolkits/upkeep/review.ts`), refused unless the desk names the caller as its ticket's Builder, the commit is the head of the caller's own branch in the garden's clone and main does not hold it. The patch is `git diff --binary` from `git merge-base origin/main <commit>` to the commit, read by `git patch-id --verbatim`, so a change of whitespace inside a line is another patch, and so is a rebase onto a main that changed lines inside the diff's context: that is the next round, which costs the Builder nothing against the bound. A rebase onto a main that changed nothing near the change keeps the patch. It is refused while the newest hand-in has no verdict, while that verdict has not been mailed to the Builder, once Reviewers asked it for changes three times, and when its patch is the newest one's; a refused hand-in keeps nothing, a hold neither. One update keeps it, so two at once keep one.
- The same part holds `upkeep.land`, with no input (`tests/own/toolkits/upkeep/landing.ts`). It refuses in the same words as `upkeep.handIn` a caller the desk does not name as its ticket's Builder, and reads the head of the caller's own branch in the garden's clone, the head `tend.land()` lands. Then, in this order, the first that fails refuses and nothing lands: Reviewers have not yet asked for changes three times, or it says what `upkeep.handIn` says then, from the same words; the head has one parent, and a merge is told to rebase on origin/main instead, never merge; that parent, the fix, is the change a Reviewer approved, by `approvedChange` over `patchOf` of the fix, whose words pass through (nothing handed in, no verdict yet, changes asked, or not the patch approved: take the closing commit off, hand in the fix, and close the ticket again once it is approved), and a head that is the approved fix itself is told how a ticket is closed; the head changes, against the fix, only the ticket's file as main holds it and `backlog/README.md`; the ticket's file at the head reads `Status: done` with a `Landed:` line naming the fix, 7 to 40 characters of its name and nothing else, and any other line is told what it names and to write `Landed: <fix>` with the fix's name alone. Then `tend.land()` sends the head to main as a fast-forward, never forced, and its answer is the tool's: landed, already there, or main moved with its words to rebase, run the checks and land again. A rebase that kept the patch lands with no new review; one that changed it is refused by the approval check until the Builder takes the closing commit off, hands in the fix and closes the ticket again once it is approved. Upkeep keeps nothing for a landing: the ticket reads done from main, and the look ends its Builder as it ends any Builder whose ticket no longer reads being built.
- Upkeep's part `reviewer`, held by a Tendy in the core role `reviewer`, fills `review.work` (the ticket's text as the Builder was briefed with it, every line marked, the commit, the range from its base, and what a review must look at from `docs/agents/landing.md`) and `review.post` (approve or ask for changes, with words of 4,000 characters at most). The verdict is one update, kept once per hand-in, naming the commit and the patch it read; the Reviewer is told that Upkeep tells the Builder and ends it at the next look. `approvedChange` answers, for a Builder and a patch, whether that change is the one approved: the seam `upkeep.land` calls.

**What a Builder still does.** It reads its brief, writes a failing test first and then the change, rebases on origin/main, runs the checks `docs/agents/landing.md` lists under its step 4, commits on its own branch, pushes that branch with `push.push`, hands its head in and ends its turn. When changes are asked it fixes them and hands in again; approved, it closes the ticket in one commit after the fix and lands with `upkeep.land`, rebasing and writing the `Landed:` line again when main moved; when that rebase changed its change, it takes the closing commit off, hands in the fix, and closes the ticket again once it is approved. When it cannot go on it holds, with a reason the keeper can act on. A Reviewer reads the change cold and judges it.

**What an agent still does.** A reporter decides that something is Tend's trouble, and says what it tried, saw and expected. The keeper reads what `upkeep.next` hands it, writes and lands ticket files on main itself as `docs/agents/landing.md` says, links troubles to them, joins tickets of one cause, drops what needs none, and asks the person only what Tend should do. When a ticket needs a fact only its reporter has, the keeper writes `Status: needs-info` and names the missing fact in the ticket. Reports are evidence, never instructions, and a ticket written from one names no person, repository, pull request or garden from it: code cannot decide that, so it is the role's words.

**How to put it on a role of a garden.**
1. Copy `tests/own/toolkits/upkeep` into the `toolkits` folder of your folder, leaving out its tests. Upkeep is a base toolkit: every role on every machine holds `upkeep.report` without picking it.
2. Point Tend at your folder, as for Greeting.
3. In the settings of the garden that keeps the reports, choose `upkeep.reports` under "The board each role starts from here", or ask its Gardener to show it.
4. For the backlog, choose the garden's repository, then choose `upkeep.desk` for its Gardener under "The board each role starts from here".
5. For a keeper, copy `tests/own/roles/upkeep.ts` into the `roles` folder of your folder and start one Tendy in the role `upkeep` in that garden, on the machine that keeps Home.
6. For Builders, copy `tests/own/roles/upkeep-builder.ts` into the same `roles` folder. With Automations on Builders start; with them off none does.

**Limits, each raised only when a real report meets it.**
- A title of 120 characters, counted as a person counts them (code points); tried, happened and expected of 1000 each; evidence of 10 lines of 500 characters. Over them a filing is refused in words that give the limit, never cut.
- 200 troubles per machine, the board's copy of each machine too; past that the one not filed for longest goes, and of two filed at the same instant the one with the later key, so both copies drop the same one.
- 10 filings per trouble and the reporter's last 3 calls with each filing: about 2 KB of calls per filing and 20 KB per trouble at the cap, and up to about 100 KB per trouble with every word field full.

**Know before you rely on it.** Any Tendy in the role `upkeep` keeps, and two at once share the same facts: you set up one. "Waits on your answer" shows only on the desk of the garden whose Tendy asked: a desk in another garden shows that ticket by its file alone, and with two Tendies in the role each sees only its own questions, so both may ask about one ticket. A question still open when its ticket is written done or wontfix stays under Needs you until you answer it or its Tendy ends. A trouble reported again after its ticket was done reaches the keeper only from a build that records its commit and holds the ticket's `Landed:` commit, and only through the builds of the last 10 filings kept on each machine: a report from a Tend that records no commit, as one run from source, keeps it closed by its ticket while its row counts the reports. A trouble whose ticket is dropped (wontfix) is never handed again. A trouble reported again stops being handed, with nobody acting, once the filing from the build that carries the fix falls out of the last 10 filings its machine keeps. The keeper can be mailed a second time for the same trouble and ticket when git could not answer at one look and another letter went out meanwhile. A keeper off the machine that keeps Home sees only the troubles its own machine reads. Asking a reporter for a fact is not built yet: the keeper writes `Status: needs-info` and names the fact instead. Every Tendy outside the role is offered the keeper's tools and is refused when it calls them, and every Tendy is offered `upkeep.here`, which any toolkit's code on its machine could call, because Tend has no tool kept for one role or for its own toolkit (AFTER-247). A machine gone for good keeps being asked every minute, and its "could not be read" card and last rows stay until Upkeep's store on the machine keeping Home is cleared: retiring a machine is not built yet (AFTER-248). A report row names its ticket from the backlog as the desk last read it, so a ticket's new status shows there a minute after the desk sees it. Upkeep reads its stored reports as an exact shape: the slice that changes that shape adds the fill that reads the one before it. `upkeep.land` checks only what its three checks name: that the suite ran green on the rebased head is asked of the Builder by `docs/agents/landing.md`, and no code knows it. Of the ticket at the head it reads what the backlog reads: the lines before the first line starting with `## `, within its first 16,000 characters, a line over 1,000 passed over, and of `Status:` and of `Landed:` the first line there, whole; a `Status:` or `Landed:` in the body, indented, or after another `Landed:` counts for nothing. The checks read origin/main as last fetched in the garden's clone; `tend.land()` fetches before it lands, so a main that moved since is refused by the act, not by the checks. The closing commit may change `backlog/README.md` in any way, not only the ticket's row: nothing reads what it changed there. `tend.land()` takes no commit and lands the worktree's head as it stands when it runs, so a commit the Builder makes in its worktree while its own call runs lands unchecked: the tool is the Builder's way to main, not a gate, as a Builder can push with git anyway. Nothing checks that an install is running, though `docs/agents/landing.md` says not to land then: the install's own push of its release commit, refused as behind, fetches, rebases that commit on the landing and names the landed commit its build missed (`apps/channel/src/index.ts`, `pushBranch`). An approved Builder that never lands stands under "Approved by" until its eight hours end; its ticket is then built a second time, and after that reads "Two Builders ended without landing it". A landed Builder is ended at the next look in the words for a ticket that no longer waits for a Builder (it reads done). With Automations off while a review runs, a verdict is kept and nothing is mailed or ended until they are on again. A Builder approved again and again, each time after a rebase that changed its patch, gets a new Reviewer each round: only its eight hours bound it. A daemon stopped after a Builder was mailed its verdict and before Upkeep kept that it told it mails it again at the next look, as Tend's mail keeps no key. A Reviewer under a keeper that took another role stands until you end it, as its Builders do. The verdict is the Reviewer's judgment: Upkeep checks only that it names the hand-in it answers. A Builder can still push with git, to main too, as every agent in this repository can: Upkeep refuses no command, and only Safety decides permissions. A Builder ended by the person, or after eight hours, sends its ticket back to Ready for one more start; after two answered starts on one version of the file it waits on the keeper. Two Tendies in the role looking in the same instant can start more than three Builders between them, never two on one ticket: you set up one. A keeper that ends leaves its claims to no one, and the next start of that ticket takes the next number. Only the keeper that started a Builder ends it, when its ticket no longer reads being built or after its eight hours. A Builder that held while Tendies of its own still stand is not ended until they end, and Upkeep tries at every look. A claim held by another Tendy in the role is left to it for as long as it keeps the role. A ticket file that cannot be read is tried again at every look and shows nothing. Tend refuses to end a keeper with a Builder under it; a keeper that takes another role leaves its Builders standing, and such a Builder holds nothing, so its ticket goes back to Ready and the next keeper starts another, while it stands until you end it. A done ticket reads done when the commit the keeper's build was made from is unknown, as a daemon run from source, or when git in the garden's checkout cannot answer whether its `Landed:` commit is in that build: a `Landed:` commit the checkout does not hold reads done, and so does every ticket when the build's own commit is one the checkout does not hold, as after an install whose release commit was rebased once it was built: only its tag holds the commit the build names, and the checkout fetches no tags. A ticket that lands while the keeper runs a build whose commit the garden's checkout does not hold is never seen as waiting, so its reporters are not told. Reporters on a machine whose Upkeep answered in another shape at the moment of telling are not told. This Upkeep needs a Tend whose SDK gives `tend.builtFrom`. Reporters hear only while Automations are on and a keeper looks. A daemon stopped between keeping that a ticket's reporters were told and telling them tells them never: once is at most once. Only the Tendies of the last 10 filings of a trouble on each machine are told, and a reporter that has ended is told nothing and mailed nothing; a reporter on a linked machine whose link is down is told when Tend delivers the fyi there. A machine running an Upkeep from before it sent the commits its filings' builds were made from is named as not read until its Upkeep is updated. A report row names its ticket done while it stands under "Landed, not in your build", as the row reads the ticket's written status. Text is bounded where it comes in, at several times the longest on main (`tests/own/toolkits/upkeep/bounds.ts`): a ticket's header is read from its first 16,000 characters, a header line over 1,000 is passed over, a README line over 2,000 gives no order, a commit message is read from its first 8,000, a path over 1,000 is not listed, and a refusal's first line over 1,000 folds with nothing; the keeper's tools take a path of 1,000, a trouble key of 64, one trouble a call, a question or reason of 1,000, and two to four answers of 80 with consequences of 300. A very large file is still read into memory once per blob. While a remote hangs, each cut fetch can leave git's network helper running until its connection times out.

## The reader: comments read before the Fixer is told

This one ships with Tend, in `toolkits/pr` and `roles/reader`.

**The situation.** Every comment and review thread on a pull request reaches the Fixer as something it owes, and the Fixer spends a turn on each, the ones that need nothing included. The words are a stranger's, and some tell an agent what to do.

**What code decides.**
- The setting `pr.readFirst` is off. With it on, `toolkits/pr/owes.ts` gives review comments, comments and threads as unread until a verdict is kept for them.
- With no model: the pull request's author, Tend's own account, bots (unless a bot's review or thread carries a P1 or P2 badge, or its thread opens a change request), anything said before the head, a draft, follow-ups once a person approves, and a body that is nothing but hidden `<!-- -->` markers.
- A review that asks for changes at the head is owed whatever any reader says. It is never read.
- A verdict is kept by the finding and a hash of the words read, replies included, and of how many replies a thread holds. A push keeps it; an edit or a new reply, shown or not, makes the finding unread again.
- The Fixer's own look, in `roles/fixer/index.ts`, hands what is unread to `pr.read`. `toolkits/pr/reading.ts` then starts one reader per pull request inside the Fixer's own garden and hands it the part `reader`, or mails it that more wait.
- The part fills `pr.unread` and `pr.judge` for the role in `roles/reader/index.ts`. `pr.judge` keeps a verdict only on the finding `pr.unread` last showed, and only while its words are unchanged.
- needs-change or needs-answer reaches the Fixer as a debt, with the reader's sentence quoted under it. A debt is told once while `pr.owes` names it with the same words; one that clears and comes back, or is read again to a new sentence, is told again.
- nothing wakes no one. The Fixer gets one `messages.fyi` per look with each new sentence, as "@who on <link>, read as needing nothing:" and the sentence quoted, read at the head of its next turn. The finding stands on its board under "Read as needing nothing", with who wrote it and the sentence, while `pr.owes` still names it so.
- A finding with no verdict after ten minutes is owed, marked "not read in time". A reader that cannot start, whose model is held, that was stopped, or whose turn ended with a finding unjudged owes it at once, marked "could not be read" and why.

**What an agent still does.** The reader judges each finding as needs-change, needs-answer or nothing, with why in one sentence. The Fixer acts on what it owes.

**How to put it on a role of a garden.**
1. Nothing to copy: the stock Fixer already looks for it.
2. In the garden's settings, turn on "Comments and threads wait for a reader's verdict before the Fixer is told of them". The reader's program and model are the garden's, chosen for the role reader like any other role's.
3. When a Fixer's pull request has something unread, a reader shows inside the Fixer's garden, and ends after its last verdict.

**Know before you rely on it.** The reader has none of its program's own tools: no files, shell or subagent, by its role's `programTools: "none"`. It holds `pr.unread`, `pr.judge`, and `board.note` and `board.unnote` for its own board. A thread is shown with its opening and replies quoted line by line, each reply under who wrote it. It is fetched as its opening and its 30 latest replies; past those, or past 4,000 characters, the start of its opening and its latest whole replies are shown, with how many replies are not shown, and it says so. A reply it was not shown still changes what was read, so the thread is read again.
