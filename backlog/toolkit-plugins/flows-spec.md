# Toolkits, roles and flows

Written with Brian, 5 and 6 December 2026, for PLUG-11 ("Toolkits and plugins
are one thing"). The model came out of a debate between two agents (one
concept against separate concepts) and Brian's answers to what it left open.
Nothing here is built yet; tickets follow once he agrees the spec.

## Why

Tend's power today lives in Brian's own folder: the review loop, Reviewers,
Step back and Upkeep. A stranger who wants PR review copies a toolkit out of
`tests/own`, then sets eight things by hand that only README prose describes:
which role carries what, two boards, a flag, a repository, Automations, and
that `pr` and `github` are needed too. Tend is a solo app until a person can
pick what they want, install it in one press, and share their own.

## The words a person meets

- **Role**: a job a Tendy does (Builder, Reviewer, Fixer, Gardener).
- **Toolkit**: what you install and switch on in a garden.
- **Flow**: a named way that units connect. A flow is described, not run.

"Plugin" stops being a word a person learns. A toolkit's own manifest records
where it came from; you install a toolkit from an address.

## The first principle: the edges of a flow are code

For an edge to stay generic, nothing that crosses it is left to an agent.
In Brian's words, 6 Dec:

> For the edges of the flows to stay generic, it is really important that
> the results are not left to the agent. If a reviewer has to provide a given
> formatted output after review then that has to be guaranteed and enforced
> by code, same thing with what happens next. The flow invoker does not
> coordinate. It is not that the decision "here's a review result, now let's
> post it to GitHub" is agentic. It is code.

So:

1. **A unit's output is a typed result its toolkit declares and enforces.**
   The Reviewer leaves a review whose shape `review.post` decides (a verdict
   from a closed set, then its words). Output in another shape is refused in
   words, so the agent tries again. An agent never sends its output onward
   itself.
2. **What happens to an output is a listener: code.** "A review was left →
   post it to GitHub", "→ mail the Builder", "→ mail a friend" are listeners
   that read the typed result. No agent reads a result and decides where it
   goes.
3. **The one who starts a flow does not coordinate it.** The Gardener starts
   a Builder and forgets it. Hand-off, review, rounds and the Fixer happen on
   the listeners.
4. **A unit knows nothing of the flows it is in.** The Reviewer's toolkit is
   the same code whether the review came from an internal Builder, a
   stranger's pull request or a friend's ask. Only the listener that receives its
   output differs.

```
units: each works alone and knows nothing of any flow

  [Builder]   result: work handed in   (pull request, head, words)
  [Reviewer]  result: a review         (verdict, words)   ← same code everywhere
  [Fixer]     result: fixed | nothing to change

a flow: which result goes where, as listeners (code)

  review loop:  Builder ─handed in─▶ Reviewer ─review─▶ Builder becomes Fixer
  Reviewers:    pull request opened ─▶ Reviewer ─review─▶ GitHub
  a friend:     friend asks ─▶ Reviewer ─review─▶ the friend's mail
```

This is the test for every flow: could each unit run alone, or in another
flow, unchanged? If a unit has to know which flow it is in, the flow is
built wrong.

## What a toolkit may hold

Every part is optional.

| Part | What it is | New? |
|---|---|---|
| code | tools, listeners, boards, settings, secrets, parts, skills | as today |
| roles | the jobs it brings, such as `advisor` with Step back | as today |
| results | the typed outputs its tools leave and enforce | the principle above |
| `needs` | the other toolkits it requires | new |
| setup | per role in the garden: what it carries and the board it starts from; settings with their defaults; the questions it asks (such as the repository); Automations on or off | new |

A toolkit with no code of its own, only `needs` and a setup, is allowed. It
is how someone shares a different arrangement of existing units, such as
"Reviewers without guardians". The install review says whether new code
comes with it.

## What a flow is

A flow is a skill plus listeners:

- **The skill** is the flow's name and description: the units it connects,
  which result goes where, and what must be switched on. People read it to
  understand the flow. The Gardener reads it to explain the flow, propose it
  and set it up.
- **The listeners** live in toolkits (point 2 above). The review loop's
  glue becomes a small toolkit of listeners and nothing else.
- **The setup** is the data above, applied in one review the person
  confirms.

Tend's core never runs a flow and never routes work. `AGENTS.md`'s "no
workflow concept ever earns a Tend code path" changes in wording only: a
flow is a description plus listeners, and core never decides who receives work.

## Installing and switching on

1. The person, or a Tendy proposing, picks a toolkit.
2. Tend reads its `needs` and brings them along.
3. One review shows everything the setup will set, any clash with what is
   already there, and whether new code comes with it.
4. The person presses. A Tendy may propose; only the person's press installs
   (ruled 27 Nov).

## Brian's answers, 6 December

1. **Edits after switch-on.** The person's edit is kept. Updating is not
   banned but agent-driven: the Tendy doing the update resolves conflicts
   with the person.
2. **Two toolkits want the same slot** (two boards for one role): the review
   shows the clash, and the person and the agent decide together.
3. **The same name from two places:** as 2.
4. **Finding what exists to install:** it moves to Settings, with a tool on
   the Gardener that lists what is available. Later, beside the Settings work
   on `brian/settings-option-c` (SET-02 a garden lists what it sets itself,
   SET-06 secrets by handle, SET-07 a Tendy's change reviewed before Save).
5. **Versions between toolkits:** `needs` names toolkits only, never
   versions. When a toolkit is updated, Tend checks what depends on it, and
   the agent and the person decide what to do about a break.
6. **Reach:** where something runs is the person's choice, and machines are
   theirs to arrange. A setup never reaches outside the garden it is
   switched on in: a flow that spans gardens is switched on in each.

## Still open

- Listeners look on an interval (`every`), so a result is acted on at the
  next look, not the instant it is left. Kept as is, 6 Dec: "listener" stays
  the word, and no hook is added. A listener that runs the moment a typed
  result is left would be a new kind beside it, taken only if that delay
  turns out to matter.
- How the existing pieces move: `plugin.json` (`toolkits[]`, `roles[]`) and
  the lock file become the toolkit's own manifest; the shipped toolkits
  (`pr`, `github`, `tickets` and the rest) become toolkits that can be
  switched off, with the core always on. Which ones are core is his to say.
- Which results today are still free text an agent writes and routes, and
  must become typed results with listeners (the review loop's hand-in, the
  Fixer's outcome, `tendy.leaveResult`'s free label).
