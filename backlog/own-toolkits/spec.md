# Your own toolkits: keeping a way of working that worked

Written 20 November 2026 from a talk with Brian that day, and changed by his
rulings of 22 November, which are at the end, in two sections, and win where
an earlier part disagrees. What is built so far is listed at the top of the plan. "Saved workflows" was his working name for it, in quotes. The blocks
it is built in are in [`plan.md`](plan.md).

A word changed on 21 November. What the SDK makes with `defineTool` is a
**toolkit** from here on, and a **tool** is one thing an agent calls, such
as `pr.view`, which the SDK calls an action today. Brian: "That are probably
too powerful to be confused with simple tools like any other harness
supports". Where he is quoted saying "tool" below, he said it before that.

## What it is for

His words: "there will be things like 'A fixer filing followups and putting
another agent on it' that will be common for many projects", and of the flow
his projects go through (plan, one agent per ticket, self-review, babysit):
"That is common, and user space. Should not be the only way a garden is
allowed to work and I also shouldn't have to repeat it each time because
agents are going to build it a little differently each time as well."

Today such a thing is kept as a skill: prose an agent has to notice it needs,
remember, and follow. The trigger, the routing and what was already told all
sit in the agent's memory. The aim is to keep them in code the person owns,
and leave the agent the part that needs reading and thought.

## What Tend already has

The primitives were ruled on 16 November (`backlog/gardens/README.md`, "How
work moves between Tendies"): a message, a listener that belongs to one
Tendy, a role a Tendy can change for itself, a result, "and a template or a
skill for an arrangement that repeats". A workflow is "the listeners that
exist now". This work builds the last of those, the arrangement that repeats.

In the code:

- A toolkit is tools, listeners, a supervisor and settings
  (`packages/tend/src/toolkit.ts`). A toolkit's listener runs once for each
  Tendy whose role picks any of its tools, as that Tendy, over the toolkit's
  one store (`apps/daemon/src/listeners/index.ts:119`).
- A role picks tools one by one (`roles/reviewer/index.ts:17`), and the
  list is read on every call (`packages/tend/src/admission.ts:33`). A role
  with no `messages.mail` cannot address anyone.
- Settings are kept per garden and inherited down to Home; lists add up
  (`apps/daemon/src/settings/index.ts:163`).
- A ladder of models names the roles it serves
  (`apps/daemon/src/models/routing.ts:84`), so a role can run on a cheap
  model by a garden's settings alone.
- `tend/testing` gives a whole fake garden to test a toolkit or a role in
  (`packages/tend/src/testing/garden.ts`).
- The review loop that ships today is already listeners, inside two stock
  roles: the Builder's start a Reviewer and turn the approved Builder into
  a Fixer (`roles/builder/index.ts:106`, `:152`); the Fixer's mark the
  approved pull request ready and tell it what the pull request owes
  (`roles/fixer/index.ts:190`).

## What is missing

Six seams. Each is a ticket.

| Missing | Why it is needed | Ticket |
| --- | --- | --- |
| The daemon read one folder of code, the one inside the app, until LOAD-1 to LOAD-3 were built on 22 November | Your toolkits and roles need a folder of your own that survives an update and follows you to a linked machine | OWN-01 |
| A role's tools are a fixed list in its file; nothing adds a toolkit to it | "Fixers in this garden also carry `follow-ups`" without copying the Fixer | OWN-02 |
| A tool belongs to a role, wherever its Tendy is started | A Builder that nothing reviews should not have, or be told of, the tool that hands its work in for review | OWN-04 |
| A way of working is spread over its roles' files, each naming the others | One toolkit that ties the roles together, so no role names another | OWN-04 |
| No page shows a Tendy's listeners or when one last looked; only the last look is stored, and nothing reads it (`apps/daemon/src/listeners/index.ts`) | Rules in code are invisible otherwise | OWN-05 |
| "Turn this into a skill" is the only way to keep a session | The same sentence should give a toolkit with a test | OWN-06 |

## What the talk got wrong, and what replaced it

Recorded so nobody builds the first version.

- **A garden's root does not give a role to a Tendy below it.** The ruling of
  16 November: a listener or a Tendy changes that Tendy's own role, "never
  another Tendy's". The code holds it (`apps/daemon/src/tendies/index.ts:327`).
- **A flow sits on the garden's root, as the root's own listeners.**
  Replaced on 22 November: nothing looks on a clock from the root; a Tendy's
  own call sets the code off. What stays true is the last part, that what
  the code starts is a normal Tendy of that garden. As first written: I first
  put it there, then wrote that it could not be there because a listener
  belongs to one Tendy. Brian, 20 November: "the garden's root should be able
  to set listeners and then you've fixed it. If that tool spawns more
  tendies, those are children of the garden's root, hence, normal tendies
  inside that garden." The code agrees: a Tendy started from a listener
  belongs to the Tendy the listener runs as
  (`apps/daemon/src/runtime/index.ts:348`), and the root reads the results of
  the Tendies in its garden. One row cannot run there: a change of role,
  which only the Tendy itself makes. That row is carried by the role it
  changes.
- **The reader of findings needs no map of who holds which pull request, and
  none is stored.** The first sketch kept the holder on each waiting row. The
  simpler form: the reader writes its verdict on the pull request. The
  Fixer's listener is code in the daemon that already reads that pull request
  every two minutes at no cost in tokens; it mails the Fixer's agent only
  when the verdict says there is something to change or answer. A verdict of
  `nothing` wakes no one. Nobody addresses anybody.

## The four examples

Each is built as code the tests load, and described on one page as a use
case. They are the proof that the seams are enough.

1. **Step back.** After three review rounds on one pull request, an advisor
   on a read-only role is started beside the Fixer, pushes are refused with
   words until it leaves its result, and the person is asked one question:
   redesign here, later, or wider. OWN-12.
2. **Follow-ups.** The Fixer's follow-ups are filed as tickets; when ten have
   collected or a day has passed quietly, one Builder is started on the
   batch. The numbers are the old `follow-up-queue.ts`'s. OWN-13.
3. **A project garden.** Dropped 5 Dec (OWN-14, wontfix): the Gardener plans
   and forks itself into one Builder per ticket with `review-loop.start`.
4. **A cheap reader in front of the Fixer.** Comments and threads wait for a
   verdict from a Tendy on a cheap model before the Fixer's model is woken.
   OWN-07.

The pull-request watcher skill
(`brian-setup/pi/agent/skills/pr-watcher/SKILL.md` in the setup repository)
gave three more pieces of stock work, each mechanical: OWN-08 to OWN-11.

## Ruled on 20 and 21 November

1. **Where your folder is.** A setting of this machine that names a folder,
   empty until you set it; the installer never writes it; a linked machine
   receives the folder with the rest of the code. Brian: "agreed".
2. **Your code runs as you.** A toolkit in your folder runs inside the daemon
   with everything a shipped one has, and the app shows the folder's toolkits
   by name. Brian: "agreed, but if that tool spawn agents those agents are
   children of the agent calling the tool and DO get reached by Safety". The
   code holds both halves: the parent is the calling Tendy or its garden
   (`apps/daemon/src/runtime/index.ts:348`), and Safety is asked about every
   Tendy whatever its role or whoever started it
   (`packages/tend/src/ports.ts:142`). A supervisor of your own can add a
   refusal and can never lift Safety's, since any refusal wins.
3. **No new name is needed for a kept flow.** It is a toolkit. On 22
   November it stopped being one a garden's root carries: it is started by
   a call and hands each Tendy its part. Superseded on 6 December by
   [`remove-handing.md`](remove-handing.md): it is started by a call, and its store records each
   Tendy's job.
4. **The package is a toolkit, and a tool is the callable** (21 November).
   Brian, of "toolkit": "love it". The rename is the first thing built.

5. **The review loop is not part of the stock Builder** (21 November).
   Today the Builder's file starts a Reviewer when the Builder leaves
   `ready for review`, sends changes back, stops after three rounds, and
   turns the approved Builder into a Fixer; the Fixer's file then marks the
   pull request ready. Brian: "where is review-loop now? I'm confused. Is
   just part of the builder? That's weird, because the review loop is mine,
   personal. Should be part of the stock builder role." I read the last
   sentence as a question whose answer is no. The stock Builder becomes a
   stage any flow can use, which is what makes "should not be the only way
   a garden is allowed to work" true for the stock roles and not only for
   copies.

6. **The loop's code is an example only** (21 November). It is a toolkit in
   the example folder the tests load, and in your folder. A fresh Tend
   shows a Builder's result and starts nothing; yours carries the loop from
   your folder. Brian: "yes lean". Not taken: a toolkit shipped inside the
   app that no role carries until a garden's settings turn it on. The cost
   accepted: your copy is a second one, about a hundred lines, and can
   drift from the example.

One thing follows for your Mac: the block that takes the loop out of the
Builder is not installed before your gardens carry the loop, or your
Builders stop being reviewed with no message.

## Ruled on 22 November

Brian asked "what's the difference between a flow and toolkit?" before
anything past the rename was built. What came of it, in his words where he
gave them:

7. **There is no table of rows and no word "flow".** "Can't is just be a
   toolkit? What does it prevent us from duplicating? Trying to not add an
   unnecessary concept here". The table saved about ten lines a row, and its
   first user, the review loop, did not fit it.
8. **The caller is inverted.** "Builder finishes and ends with a tool call
   with the result, if that result is ready for review the code reacts and
   spawns the reviewer (the Gardener agent does not need to know). The
   reviewer finishes with a toolcall with the output of the review, the
   code passes that to the builder. The reviewer approves. The code lets
   the builder know and changes its role to a fixer."
9. **The Gardener is not an orchestrator.** "It just decides that we are
   going to run the review loop and then can forget, the loop just runs."
10. **A role's tool calls are decoupled from the loop it is in.** "The
    Reviewer does not message the Builder, it does not even know there's
    one. It just knows there's some work it has to review and then the code
    of the loop will tie the nods."
11. **The loop provides the tools.** "Starting a builder in general is not
    the same as starting a builder in a loop. A builder that will not have
    a reviewer (totally possible) should not be told to call that tool or
    have it."
12. **The Reviewer's tools are polymorphic.** It "will also review
    someone else's pr and have other polymorphic tools to get the work to
    review (from the builder or from a pr) and to post will be
    indistinguishable to the reviewer but do different things depending on
    the context". Both sides are built: "We can spec it now and also build
    it so we prove the interface is generic enough for both cases."
13. **The decoupling is kept by code.** "This decoupling is really
    important to keep roles flexible and we should find a way to make it
    super clear on the code so is hard to miss and drift away from doing
    things like this."
14. **A loop that runs belongs to the Tendy that started it**, and its code
    may act as that owner. That is how a Reviewer's verdict can change the
    Builder's role: the code acts as the parent of both. Brian agreed.
15. **A parent may change the role of a Tendy one level down.** "I agree
    with the first one, a parent may change the role of a Tendy one level
    down". This widens the ruling of 16 November that only the Tendy itself
    and the person change its role.
16. **A pull request is the Fixer's.** "It makes sense for the Fixer to own
    the PR. It does not make sense for the Gardener to do so. The Gardener
    is higher level, there might even be multiple prs in that garden.
    Multiple review-loops. The toolkit should allow the caller to setup
    smaller nested flows, like the Fixer one, so we keep responsibilities
    where they fit best."
17. **Roles declare no outcomes.** A verdict is a fixed choice in a tool's
    input. Brian agreed. OWN-03 is not built.
18. **Trouble goes to the nearest Tendy, never up.** "I don't think we
    should wake the Gardener by default. If a problem can be solved by me
    talking directly to the Reviewer/Builder/Fixer (in this case), the
    closest agent to the problem/question in the general case, that would
    be better. We should never wake a parent agent just to tell me to go
    talk to its child or make the parent a messenger between me and the
    child."

## Ruled on 22 November: the board acts as you

Later the same day, from a look at what three of Brian's sessions on the
devbox do that Tend cannot. He asked for no feature from that list: "We dont
need to implement the specific, we need to make sure we have expressive
enough tools." And: "I want to make sure we stay flexible so we don't
hardcode my workflow anywhere, as it changes a lot. This things should be
equally simple to reuse as to just be built on the spot for a particular
Garden and throw away."

19. **No way to loosen a shipped rule is built.** He had told a session it
    could ignore Tend's merge rules: "I just said that because the merge
    rules were not working properly. If this were tend we would just fix
    them instead of ignoring them."
20. **State is generic, made on the spot, and set by him in the UI.** "A
    toggle on the ui that the Gardener asks to lock is the lock for the
    whole project, but the feature is not 'the lock for the project' the
    feature is 'we can use generic state created by the gardener on the
    spot, on another project that same hold toggle can mean 'we dont run
    previews for this project' or 'we have a particular reviewer prompt for
    this one' whatever."
21. **A board can act, and what it does is known to be him.** "It has to be
    able to send tool calls, send context to the agent, trigger flows, all
    really generic and, important, should be know data that it was me.
    Safety's supervisor should know that is me, if 'only I can do that'
    having a button to do so is a way." His example, and only an example:
    approving a grisha plan from the board instead of the terminal. "This is
    not asking for this particular solutions, these are examples that I
    expect to be buildable on the spot on the board and maybe turned into a
    saved layout."
22. **Tend shows the tool and the input under the label an agent wrote.**
    Agreed.
23. **A press is his word.** "If the agent puts an 'approve plan' button and
    I press it, that counts as my word to approve the plan." Since the call
    is shown with the label, the word covers that call.
24. **Rich UI and an auth layer, both.** "We should really work on making
    those forms varsitile or (and this is a big or) finding a way to let the
    agent write react and still keep an auth layer so the agent can't
    impersonate me." How: an agent's page may run scripts in a sealed frame,
    and only a press Tend draws outside it acts as him. He accepted the
    second click that costs.
25. **UI that proved itself is kept for reuse, and that is not layout.**
    "There could be flows that usually generate the same ui over and over
    again, so we should have another way to save that just like we do
    toolkits. So the first time the agent creates a grisha approve plan
    button is new, but once I'm happy with that is saved and the agent does
    not have to reinvent it. That is not changing the layout, is something
    you will reuse more widely".
26. **How keeping UI reads beside locking a layout** (settled by 27 and 31). "The new concept
    is exactly that Saving UI and Locking in Layout are not the same, but
    maybe too similar for a new user. Let's think about that".

## Ruled on 22 November: layouts are yours too

27. **Saving and locking become one idea.** After ruling 26: "what if we
    make them the same. Layouts also become user configuration and then we
    can unify even further?" So what happens in a garden stays in that
    garden until it is saved, and saving writes into your folder: a layout,
    a piece of UI, a listener, a value.
28. **A layout is not a role's.** The first answer put it in the role's
    file. "I dont love that. It not flexible enough. There will be
    UIs/compoennts/tools that could be shared by many roles." A layout is
    kept in a toolkit and picked by name, as a tool is.
29. **A garden says which layout a role starts with.** "Yes".
30. **A group of regions is reusable too.** Asked whether he meant something
    below a whole layout: "I think that will be useful". Built as a layout
    placed inside a layout, so it is no second concept.

31. **The board keeps one keeping gesture.** "Lock layout" is this
    garden's; keeping anything for reuse is "save this". "Yes and the agent
    proposing those should be aware of this on the prompt/skill."
32. **Saving generalises.** "There's probably a generalization step and
    guidelines that has to be considered when saving something, we should
    not save hardcoded things."
33. **Who sets a value depends on what it is for.** "I don't know if there's
    a generic answer, it will depend on the context of the component,
    right?" So its maker says, each time.
34. **One name, and it reaches the lists Tend has today.** "This
    layouts/componetns/ui (we need to decide on the name and just use one)
    can also replace things like the Reviewers list of prs. That layout can
    be that. The same component maybe is also used by Fixers."
35. **The name is component.** Offered as the one word for what sits in a
    region, whether Tend draws it or a toolkit declares it out of others:
    "I like that!" "Layout" stays only for how one garden's board is
    arranged, so locking a layout and saving a component are two nouns.
    Where rulings 27 to 30 say layout for the thing kept in a toolkit, read
    component.
36. **A toolkit's supervisors judge a press; Safety's reviewer does not.**
    A review of the plan found that a call from the person is judged by
    nobody. Offered: a toolkit's supervisors hear a press with the person as
    its caller and may refuse it, so a hold he set also stops his own merge
    press, and Safety's reviewer is not asked, since it reviews what agents
    do. Brian: "agree with both leans".
37. **A press is as strong as the app, and Safety keeps an agent off its
    credential.** The same review found that the window proves it is him
    with a file any program of his user can read. Offered: a Safety rule
    that never lets a Tendy read that file, and with Safety off a press is
    as strong as everything else the app does for him. Same answer.
    **What the rule does and does not do (found 23 November, by the
    review of PRESS-1).** Safety refuses a Tendy's command or tool that
    names that file, however the path is spelled out. It reads the text of
    a call, so a Tendy that builds the path (a variable, an interpreter,
    `find`, a link made first, an archive of a folder above it) is not
    stopped by it. Until the credential is kept where only the app can
    read it, a Tendy set on pressing as him can. Pressing adds no reach
    the credential did not already give: whoever holds it can already say
    anything as him.
38. **Settings are picked, not typed.** Shown the settings page with his
    folder as a typed path and the linked machines as a box of JSON: "those
    text fields are uglyy. Can't we have better ui ux for choosing machines
    and anything? I dont want to be remembering ids". Offered: a setting
    says what its value is and the page draws the picker for it; a folder
    is browsed inside the app and answered by the daemon of the machine the
    folder is on, so a linked machine's folder is picked the same way,
    against the macOS dialog, which cannot see a linked machine. Brian:
    "first option", and on when to build it, "when you want is fine". It is
    Picking in the plan, built before CARRY-3.

Not asked for and not planned: a skill made on the spot, and a model chosen
per start instead of per role. A brief covers the first for one garden and a
second role covers the other.

How these are built, in three words the plan defines: a toolkit declares
**parts**, its code **hands** a part to one Tendy, and an **open tool** is
declared once and filled by a part. The Gardener of 19 November, worn in any
garden, is the usual starter of a loop, which it can be because a garden's
setting makes it carry the toolkit (OWN-02).

> Superseded on 6 December 2026 by [`remove-handing.md`](remove-handing.md): parts, hands and open
> tools are gone. A role picks a toolkit's tools directly, the toolkit's
> store records which Tendy holds which job, and its tools check that
> record.

## Order

Block by block and module by module, in [`plan.md`](plan.md). The rename
goes first.
