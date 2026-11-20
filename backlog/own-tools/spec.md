# Your own tools: keeping a way of working that worked

Written 20 November 2026 from a talk with Brian that day. Nothing here is
built. "Saved workflows" was his working name for it, in quotes; no name is
ruled.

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

- A tool is actions, listeners, a supervisor and settings
  (`packages/tend/src/declare.ts:128`). A tool's listener runs once for each
  Tendy whose role picks any of its actions, as that Tendy, over the tool's
  one store (`apps/daemon/src/listeners/index.ts:119`).
- A role picks actions one by one (`roles/reviewer/index.ts:17`), and the
  list is read on every call (`packages/tend/src/admission.ts:33`). A role
  with no `messages.mail` cannot address anyone.
- Settings are kept per garden and inherited down to Home; lists add up
  (`apps/daemon/src/settings/index.ts:163`).
- A ladder of models names the roles it serves
  (`apps/daemon/src/models/routing.ts:84`), so a role can run on a cheap
  model by a garden's settings alone.
- `tend/testing` gives a whole fake garden to test a tool or a role in
  (`packages/tend/src/testing/garden.ts`).
- The stock review loop is already listeners: the Builder's start a Reviewer
  and turn the approved Builder into a Fixer (`roles/builder/index.ts:106`,
  `:152`); the Fixer's tell it what its pull request owes
  (`roles/fixer/index.ts:190`).

## What is missing

Six seams. Each is a ticket.

| Missing | Why it is needed | Ticket |
| --- | --- | --- |
| The daemon reads one folder of code, the one inside the app (`apps/daemon/src/main.ts:28`) | Your tools and roles need a folder of your own that survives an update and follows you to a linked machine | OWN-01 |
| A role's tools are a fixed list in its file; nothing adds to it | "Fixers in this garden also carry `follow-ups`" without copying the Fixer | OWN-02 |
| An outcome is any text up to 40 characters; no role says which it may leave (`packages/tend/src/tend.ts:165`) | A table that routes on outcomes can only be checked if the outcomes are a closed list | OWN-03 |
| A flow is written listener by listener, inside each role | One table a person reads and keeps, turned into the same listeners | OWN-04 |
| No page shows a Tendy's listeners or when one last looked; the times are stored and unread (`apps/daemon/src/listeners/index.ts:60`) | Rules in code are invisible otherwise | OWN-05 |
| "Turn this into a skill" is the only way to keep a session | The same sentence should give a tool with a test | OWN-06 |

## What the talk got wrong, and what replaced it

Recorded so nobody builds the first version.

- **A garden's root does not give a role to a Tendy below it.** The ruling of
  16 November: a listener or a Tendy changes that Tendy's own role, "never
  another Tendy's". The code holds it (`apps/daemon/src/tendies/index.ts:327`).
- **A flow is not owned by the garden's root Tendy.** A listener belongs to
  one Tendy and is an edge. So each row of a flow runs as the Tendy it is
  about: "when I, a Builder, leave `built`, start a Reviewer beside me". That
  is what the Builder's code does today; the table only moves where it is
  written.
- **The reader of findings needs no map of who holds which pull request, and
  none is stored.** The first sketch kept the holder on each waiting row. The
  simpler form: the reader writes its verdict on the pull request, and the
  holder's own listener, which already reads that pull request every two
  minutes, tells its own Tendy. Nobody addresses anybody.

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

## Yours to rule

1. **Where your folder is, and how the daemon is told.** My lean: a setting
   of this machine that names a folder, empty until you set it; the installer
   never writes it; a linked machine receives the folder with the rest of the
   code.
2. **Your code runs as you.** A tool in your folder runs inside the daemon
   with everything a shipped tool has. A supervisor in it is asked about
   every call of every Tendy on the machine, since supervisors cover all
   roles (`packages/tend/src/ports.ts:142`). My lean: accept it, as your own
   code on your own machine, and show the folder's tools by name in the app.
3. **A different flow is your own role, not a changed Builder.** "Also carry"
   adds to a role; it cannot take the Builder's own hand-offs away. So the
   project garden uses roles in your folder. Lifting the hand-offs out of the
   stock Builder, so one Builder serves many flows, is left until copying it
   hurts. This is the old ruling "Customize = copy".
4. **A name.** Tool and role are already the words for the parts. The thing
   kept is "the arrangement that repeats" in your ruling; "template" is taken
   by boards.

## Order

1. OWN-01, then OWN-02: nothing else can be yours without them.
2. OWN-12 and OWN-13 on top of those two: the first proof.
3. OWN-07, with OWN-08 to OWN-11 beside it, since they touch only the `pr`
   tool and the Fixer.
4. OWN-03, OWN-04, then OWN-14.
5. OWN-05, then OWN-15.
6. OWN-06 last: it is a brief and a test recipe once the rest stands.
