# Your own toolkits: keeping a way of working that worked

Written 20 November 2026 from a talk with Brian that day. Nothing here is
built. "Saved workflows" was his working name for it, in quotes. The blocks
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
  (`packages/tend/src/declare.ts:128`). A toolkit's listener runs once for each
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
| The daemon reads one folder of code, the one inside the app (`apps/daemon/src/main.ts:28`) | Your toolkits and roles need a folder of your own that survives an update and follows you to a linked machine | OWN-01 |
| A role's tools are a fixed list in its file; nothing adds a toolkit to it | "Fixers in this garden also carry `follow-ups`" without copying the Fixer | OWN-02 |
| An outcome is any text up to 40 characters; no role says which it may leave (`packages/tend/src/tend.ts:165`) | A table that routes on outcomes can only be checked if the outcomes are a closed list | OWN-03 |
| A flow is written listener by listener, inside each role | One table a person reads and keeps, turned into the same listeners | OWN-04 |
| No page shows a Tendy's listeners or when one last looked; the times are stored and unread (`apps/daemon/src/listeners/index.ts:60`) | Rules in code are invisible otherwise | OWN-05 |
| "Turn this into a skill" is the only way to keep a session | The same sentence should give a toolkit with a test | OWN-06 |

## What the talk got wrong, and what replaced it

Recorded so nobody builds the first version.

- **A garden's root does not give a role to a Tendy below it.** The ruling of
  16 November: a listener or a Tendy changes that Tendy's own role, "never
  another Tendy's". The code holds it (`apps/daemon/src/tendies/index.ts:327`).
- **A flow sits on the garden's root, as the root's own listeners.** I first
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
3. **A project garden.** A planner leaves an approved plan; one Builder per
   ticket; review; the approved Builder babysits as a Fixer. Written as one
   table. OWN-14.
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
3. **No new name is needed for a kept flow.** It is a toolkit that a
   garden's root carries.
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

## Yours to rule

**What does a fresh Tend do with a Builder that says `ready for review`?**
Once the loop is out of the Builder, its code lives in one of two places.

- **An example only.** The loop is a toolkit in the example folder the
  tests load, and in your folder. A fresh Tend shows a Builder's result and
  starts nothing. Yours carries the loop from your folder.
- **Shipped, carried by nobody.** The loop is a toolkit inside the app that
  no role carries. One setting on a garden turns it on. You keep no copy,
  and Tend ships a way of working that is yours.

My lean: an example only, from your word "personal". Its cost is a second
copy of about a hundred lines that is yours to keep. Either way, the block
that takes the loop out of the Builder is not installed on your Mac before
your gardens carry the loop, or your Builders stop being reviewed with no
message.

## Order

Block by block and module by module, in [`plan.md`](plan.md). The rename
goes first.
