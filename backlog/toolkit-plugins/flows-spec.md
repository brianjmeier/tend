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

  [Builder]   result: work handed in   (branch, head, words)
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
| setup | per role in the garden: what it carries and the board it starts from; settings with their defaults; the questions it asks (such as the repository) | new |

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
   **Amended the same day** by the gap answers below: enabling passes down
   to the gardens inside, so a setup reaches its garden and the gardens
   under it, never a garden beside or above it.

## v0 first, sharing later

Ruled 6 Dec. Brian: "on does not mean enabled. Disabling without installing
should be a thing. This could allow a simpler first version of this where we
just provide everything but allow the user to configure. On a later version
we deal with upgrading, shareable packages, etc. For this v0 let's just
provide everything (not coupled to my setup) and then we add the plugin
system of upgrade + share later."

```
 v0: Tend ships everything, each garden turns things on
   - the generic toolkits move from tests/own into Tend's toolkits/,
     with nothing of Brian's setup in them: review loop, Reviewers,
     Step back, follow-ups, approval (Upkeep stays his)
   - every shipped toolkit is loaded ("on"); each garden enables or
     disables it, and disabling never uninstalls
   - enabling applies the toolkit's setup in one review the person presses
   - needs, setup and typed results are built
   - the plugin machinery on main stays as it is, untouched

 v1: upgrade and share
   - one lock line per toolkit, "plugin" leaves, toolkits.*
   - install and update from an address, dependents checked on update
   - Brian's folder adopted; finding toolkits in Settings (answer 4)
   - your folder keeps up with Tend: refused is Needs you, behind is
     one line, Update is code (below)
```

The sections below describe the whole move; the v1 parts wait.

## A Tendy knows what is enabled, and only that

Ruled 6 Dec. Brian: "I want toolkits, flows and roles to be known by tendies
when they are active. When active they provide a skill to the tendies that
needs them, when inactive they dont. When active they are mentioned on the
append of agents.md, when inactive they are not." It may land after v0.

```
 garden: review loop enabled, Reviewers disabled

 Gardener launches with                  it does not get
 ───────────────────────────────────     ─────────────────────────────
 skills: review loop (flow),             Reviewers' skills
   review, pr, github ...
 appended words: "Enabled here: the      any word of Reviewers
   review loop: ... Roles here: ..."
```

- **Skills.** A toolkit's, a role's and a flow's skills reach a Tendy only
  while they are enabled in its garden. Tend already builds a Tendy's skill
  list from what it holds (`packages/programs/src/index.ts:60-71`); holding
  now means enabled here.
- **The appended words.** Tend's first words, which it appends to a
  Tendy's instructions (`tendGuidance`, `packages/programs/src/index.ts:84`),
  name the flows, toolkits and roles enabled in the garden, one line each,
  and nothing that is disabled. Words that depend on what a Tendy holds
  exist already (the board and `files.give` lines, `:79-82`).
- **Ruled 6 Dec:** it applies to Tendies started after the change. A Tendy
  already running is not told and keeps what it started with.

## How today's pieces move

Asked 6 Dec ("let's spec it"). Mapped from the code that day; each line
marked **lean** is a choice taken here and waits for Brian's word.

```
 today                                   becomes
 ─────────────────────────────────────   ─────────────────────────────────────
 plugin.json  {name, version,            gone. What a toolkit needs and how it
   writtenFor, toolkits[], roles[]}      switches on is declared in its code
                                         (defineToolkit), so it is typed and
                                         travels with the toolkit
 plugins.lock: one line per plugin       toolkits.lock: one line per toolkit
   (source, commit, files, sha256)       (source, commit, files, sha256)
 plugins.look / propose / press          toolkits.look / propose / press
 Settings › your folder › Plugins        Settings › Toolkits
 a toolkit must hold at least one thing  a toolkit may hold only needs + setup
 shipped toolkits always loaded          shipped toolkits switch off, except
                                         the core
 tests/own examples, copied by hand      toolkits installed from Tend's own
                                         address
 Brian's folder, copied by hand          adopted: each toolkit gets its lock
                                         line, or is installed again from its
                                         address
```

### The toolkit declares its needs and setup

- `defineToolkit` (`packages/tend/src/toolkit.ts:105-176`) gains `needs`
  (toolkit ids) and `setup` (per role: carries, board; settings defaults;
  asks). Declared in code, the loader checks them like the rest
  of a declaration, and they travel with the toolkit's files.
- A toolkit holding only `needs` and a setup is allowed. Today one that holds
  nothing is refused (`toolkit.ts:174`).
- Raising the SDK interface (`SDK_INTERFACE`, `packages/tend/src/version.ts:1`)
  comes with it; `writtenFor` stays the one check between a toolkit and Tend.

### One lock line per toolkit, not per plugin

- `plugin.json` goes. An address holds a folder laid out like a person's
  (`toolkits/`, `roles/`). Installing picks one or more toolkits from it;
  each gets its own lock line, so update and remove work per toolkit.
- **Ruled 6 Dec: roles stay separate.** A role is installed on its own,
  beside toolkits; a toolkit's setup only names the roles it uses.
- The lock file is renamed `toolkits.lock`. Lock lines on machines today are
  read once in the old shape and written in the new (the file is per
  folder, so this is one step at load).
- The hand-off to a linked machine carries the lock already
  (`machines/own.ts:22-44`); `needs` and setup travel inside the code.
- The rules that exist stay: an id that arrives twice refuses the newcomer
  (now shown on the review, answers 2 and 3); a hand-edited toolkit keeps
  its edit (answer 1), and its update is done by an agent with the person.

### The word "plugin" leaves

- `plugins.*` tools and procedures become `toolkits.*`; the Settings list
  "Plugins" becomes "Toolkits"; the words, tests and fixtures move with them.
- Claude Code's own plugin folder (`packages/programs/src/claude-code/launch.ts:51`)
  is a different thing and keeps its name.

### Shipped toolkits switch off, the core stays on

The core is wider than `base: true` (`garden`, `memory`, `values`): Tend's
own code names `messages` (`isolate/index.ts:28`), `files`
(`machines/route.ts`), `board` (`settings/tend.ts:157`) and `safety-rules`
(the gate, `gate/asked.ts:255-263`), and the `gardener` role is required
(`registry/index.ts:393`).

- **Lean, core (always on):** garden, memory, values, messages, files,
  board, tendy, safety-rules, and the settings toolkits.
- **Lean, switchable:** pr, github, review, tickets, push, tunnels,
  databases, saving.
- **Waits for Brian:** which ones are core.

What has to change first, because today a shipped problem refuses the whole
load (`registry/index.ts:345,365`):

1. A role's pick of a tool from a toolkit that is off is dropped, and shown
   as off, not refused. Today `pr` off would fail the gardener, builder,
   fixer, reviewer and reader.
2. A board region shows rows from the toolkit that owns them. Today
   `board`'s components bind `databases` and `safety-rules` sources
   (`board/index.ts:173-175,330-332`) and `pr`'s binds `databases`
   (`pr/index.ts:67`), so none of them can be off alone.
3. A supervising toolkit is in use only while it is on. Today it is always
   in use (`registry/index.ts:34`).

Shipped toolkits live in the app, not in the person's folder, so switching
one off is a setting, not an uninstall.

### Switching on and off in a garden

- Switching on writes the setup through `settings.change` in one batch
  (`apps/daemon/src/settings/change.ts`). `roles.carry` is
  critical, and every enable waits on a review (gap answer 5).
- Switching off removes what the setup wrote, except a value the person has
  since changed (answer 1).
- Settings are keyed by toolkit id (`roles.carry`, `roles.board`, each
  toolkit's own). A pair whose toolkit is gone is shown with a fault today
  (`packages/tend/src/holding.ts:152-157`); that stays.

### Examples and Brian's folder

- The `tests/own` examples become toolkits installed from Tend's own
  address (finding them in Settings is later, answer 4). They stay loaded in
  the tree's tests as now.
- 9 Dec: gap answer 12 retires his copies of the shipped five, so after
  v0 only Upkeep and what he adopts later stay; see "Your folder keeps up
  with Tend".
- Brian's folder (`~/dev/ai-sharing/brian-setup/tend-gardens`) has no lock;
  its source commits are in README prose. Each toolkit there is adopted (a
  lock line written for the copy as it stands) or installed again from its
  address. `review-loop`, `reviewers` and `step-back` are what others would
  want; `upkeep` keeps Tend's own backlog.

## Every result becomes typed

Ruled 6 Dec: every result an agent writes as free text, or routes itself,
becomes a typed result its toolkit enforces, acted on by a listener. Mapped
from the code that day.

### The pattern that shipped, and left

**Gone since 6 Dec.** The `review` toolkit went with handing (`7f6db89306`).
Since then the Reviewer is started only by `pr.startReviewer` and posts only
with `pr.review`, so GitHub is its one way out. The section "Units: one way
in, one typed result out" below brings it back as a unit.

What it was: `review.post` (`toolkits/review/index.ts:3,14-19`), a verdict
from a closed set, then words. The same unit was filled by four flows, each
with its own listener, and the Reviewer's code never changed:

```
 Reviewer ─ review.post {verdict, words} ─┬─▶ pr: post to GitHub        pr/reviewing.ts:85-97
                                          ├─▶ review loop: approve →    review-loop/index.ts:292-302
                                          │   Builder becomes Fixer
                                          ├─▶ upkeep: mail the Builder  upkeep/review.ts:204-211
                                          └─▶ reviewers: post or hold   reviewers/index.ts:807-900
```

A part's `owes` (`apps/daemon/src/owing/index.ts:45-62`) already reminds a
Tendy, or raises trouble, when its turn ends without the call it owes. That
is how a typed result is enforced: the unit's last act is a tool with a
typed input, and the daemon holds it to that.

### What changes

| Result today | Where | Becomes |
|---|---|---|
| `tendy.leaveResult`: a free label of 1 to 40 characters "the reader branches on", and free words | `toolkits/tendy/index.ts:15-19` | gone; each toolkit declares its unit's own result |
| Builder: outcome `done` set by its skill text, link and head in prose | `roles/builder/index.ts:3` | `{ branch, head, summary }`, owed by the Builder's part; the seam opens the pull request (ruling 1, 9 Dec) |
| Fixer: `fixed` or `nothing to change` set only by its skill text | `roles/fixer/index.ts:7` | deferred with ruling 3 (9 Dec); when it comes, it names no pull request |
| a pull request link read out of a result's words by a regex | `toolkits/pr/holder.ts:56-60` | gone; the holder record `pr.open` keeps is the one way a pull request is held (9 Dec) |
| the Fixer asks for review, choosing whom | `roles/fixer/index.ts:7` | stays the agent's first ask (gap answer 21); code re-asks stale reviewers, as `pr/asking.ts` does |
| the Reviewer posts to GitHub itself with `pr.review` | `roles/reviewer/index.ts:3,7` | only `review.post`; a listener posts (the default action when the change has a pull request) |
| the Gardener ends a Tendy once it judges the work finished | `roles/gardener/index.ts:13` | stays the Gardener's or the person's; a result only marks it finished (gap answer 19) |
| follow-ups branch on `outcome === "done"` | `tests/own/toolkits/follow-ups/index.ts:128` | read the Builder's typed result |
| review loop's hand-in: head asked for in the words | `tests/own/toolkits/review-loop/index.ts:478-482`, `words.ts:11` | goes with `review-loop.handIn` (ruling 4); `head` is a field of `build.handIn` |
| the Builder in the review loop also leaves `done`: two channels | `roles/builder/index.ts:3` with `review-loop/words.ts:11` | one typed hand-in |
| Reviewers' findings parsed from the review's words, a line each | `tests/own/toolkits/reviewers/findings.ts:88-96` | `findings: [{ path, line, body }]` |
| Upkeep's ticket status: an agent edits a `Status:` line, code parses the file | `tests/own/toolkits/upkeep/keeper.ts:159` | a tool sets the status from the closed set |
| the example Greeter mails its greeting on itself | `tests/own/roles/greeter.ts:7` | a listener mails it |

Already right, kept as they are: `pr.reply` (`REPLY_OUTCOMES`), Step back's
`consider` (`step back` or `carry on`), `safety-rules.verdict`, Reviewers'
`judge`, Upkeep's `hold` and `report`, and `approval.approve`, which only
the person's press calls. Brian's folder holds older copies of the same
toolkits (its `reviewers` differs from `tests/own`'s): they change the same
way.

### What is not a result

**Ruled 6 Dec:** a result is what a unit leaves when its work
ends, for the next unit. Two kinds of words are not results and stay
free:

- talk with the person ("tell the person it is saved",
  `roles/builder/index.ts:21`; Step back's proposal, which the person reads);
- conversation between Tendies while they work (`messages.mail` and
  `messages.fyi` on the Builder and the Fixer), and the Gardener passing on
  the person's own words (`roles/gardener/index.ts:9,11`).

## Units: one way in, one typed result out

Ruled 9 Dec, after Brian ran the review loop in three of his gardens on 8
and 9 Dec and it did not work. Brian: "If you have a builder, then you
should have a way to tell it what to build … And the same for the reviewer.
The reviewer should know what to review from and how to post a review.
Again, generically. It doesn't matter if it's to our builder, to another
different role or to GitHub … keep the roles generic so they can fit in many
workflows and many situations, and only the seam that connects them changes
per situation, per flow."

### What the field test showed

The loop's units were not generic, so its own code broke at each edge:

- **The verdict was a free word.** The loop compared a Reviewer's
  `garden.leaveResult` outcome to `"approve"`. The Reviewers wrote
  `"approved"`, so no approval moved a Builder to Fixer.
- **The Reviewer only knew GitHub.** The loop started it through
  `pr.startReviewer`. When `pr.review` then refused it ("not yours to
  review"), it had no other way to leave its review.
- **Hand-in was not idempotent.** `review-loop.handIn` started a Reviewer
  inside a 60 s call with no `once`. Each retry after a timeout started
  another Reviewer, and those rounds went unrecorded.
- **The Builder had to know its flow.** `loop-builder` is a second Builder
  that exists only to call `review-loop.handIn`. The shipped Builder's skill
  says the opposite of what the loop needs. The copy then drifted: it lacked
  `pr.attach`, so a start whose brief named it was refused.
- **The head was woken by every result** (`tells: "starter"`), so the
  Gardener routed by hand. The skill said it should not.
- **The loop started only new work.** It could not take a pull request that
  already existed, so one garden rebuilt it by hand from Fixers and
  `pr.startReviewer`.
- **It stopped at ready for review.** Merging, auto-merge, approvals and the
  next ticket fell to Gardeners and listeners they wrote themselves.

### The contract

```
             in: assign (what to work on)              out: a typed result
 Builder     { key, role, then,                        handIn  { branch, head, summary }
               work: { brief, repository, base }       stopped { why }
                   | { findings on your change } }
 Reviewer    { key, role, then, round,                 review  { head, verdict: approve | changes,
               change: { repository, base,                       summary,
                         head, from },                           findings: [{ path, line, body }] }
               against: what it was for }
```

- One verb in, one typed result out, per unit. The result is the unit's last
  act, owed by its part and refused in another shape. An agent never sends
  its result onward.
- `then` names the tool that receives the result inside the unit's own call
  (gap answer 17). With `then: null` the unit's default acts: a Builder's
  hand-in goes to `pr.handedIn`, which opens a draft pull request; a review
  is only kept. A typed read answers the kept result after the unit ends
  (`build.handedIn`, `review.reviewed`). (9 Dec, PLUG-30 and PLUG-31.)
- `assign` is called by a seam or by the person, never by an agent routing
  work.
- No unit knows GitHub. A pull request is something a seam may make. It is
  not part of a unit's result.

### The seams, per flow

```
 build and land:   plan agreed ─assign─▶ Builder ─handIn─▶ open draft PR ─assign─▶ Reviewer
                   Reviewer ─changes─▶ assign the findings to the Builder (at most 3 rounds, then ask)
                   Reviewer ─approve─▶ Builder becomes Fixer ─▶ ready ─▶ land
 Reviewers garden: someone else's PR ─assign─▶ Reviewer ─review─▶ post on GitHub, or hold for a press
 Upkeep:           ticket ready ─assign─▶ Builder ─handIn─▶ Reviewer ─approve─▶ land on main, no PR
 a friend:         friend asks ─assign─▶ Reviewer ─review─▶ the friend's mail
```

With no flow enabled, each result has a default action that keeps the unit
working alone (gap answer 17). A handed-in Builder's default opens a draft
pull request. A review's default posts on GitHub when the change has a pull
request.

### Rulings, 9 Dec

1. **The seam opens the pull request.** The Builder hands in a branch and a
   head. Whether a pull request exists is the flow's choice: Upkeep lands
   without one, a repository reviewed on GitHub needs one.
2. **One Reviewer per change, kept across rounds.** Each new head is
   assigned to the same Reviewer, which checks its earlier findings first.
   Assigning the same head again starts nothing and answers the same
   Reviewer. Brian had asked for this in a garden ("keep the reviewer for
   the next cycles").
3. **The Fixer stays a role for now.** The `pr` toolkit's orphan pull
   requests use it on their own. Whether it collapses into a Builder
   assigned "carry this change until it lands" is looked at once landing is
   built.
4. **The loop has no role of its own.** `loop-builder` and
   `review-loop.handIn` go: the flow is listeners on the units' results.
5. **Lean, waits for Brian's word: the flow is named "Build and land".** It
   plans, builds, reviews and lands. Review is one step inside it. One name
   for toolkit, settings label, board region and skill, given together with
   the landing step and never before it, so the name never promises more
   than the code does.

## Gap answers, 6 December

A check of this spec against the code (six readers, each gap tried by a
skeptic) found 28 gaps. Brian answered the ones he named; for the rest he
agreed the lean.

**Enabling**

1. **Enabling passes down.** A toolkit enabled in a garden is enabled in
   every garden inside it, nearest wins: a garden inside can disable it for
   itself and the gardens under it. The setup's writes pass down the same
   way, and only while the toolkit is enabled in the reading garden.
2. **Disabled means gone for that garden.** Its tools, listeners,
   supervisor and board sources are off for the Tendies there; a call to its
   tool is refused. There is no separate machine-wide off: machine-wide is
   enabling or disabling at Home, which passes down.
3. **A supervisor checks only where its toolkit is enabled,** and disabling
   a toolkit with a supervisor needs the person's press, as enabling does.
4. A running Tendy keeps everything it started with (tools, listeners,
   supervisor, parts, skills, words) until it ends.
5. Every enable waits on a review before anything is written, whoever
   starts it (SET-07's waiting change).
6. **Enabling and disabling get a new Toolkits section in Settings,**
   coordinated with the option C Settings work on `brian/settings-option-c`.
7. Switching off removes only what the setup wrote: Tend records each value
   the setup wrote, and removes it only if it still holds that value and no
   other enabled toolkit uses it.
8. Enabling brings the needed toolkits in the same review. Disabling one
   another enabled toolkit needs is refused, naming that toolkit.
9. The setup asks its questions (the repository) in the same review, and
   the person's press writes the answer.
10. A missing secret is asked in the same review, through SET-06's handle.
11. A missing GitHub sign-in shows on the review as a row with the command to
    run; a sign-in panel is v1.
12. The five toolkits move from `tests/own` into `toolkits/`; Brian's copies
    with the same ids are retired in the same landing, his Reviewers changes
    carried over.
13. A core role is always active; any other role is active while an enabled
    toolkit's setup names it. No second switch.
14. Every garden head holds one tool listing each shipped toolkit and flow,
    on or off there, so a disabled flow can be found and proposed.
15. Every Tendy sees the enabled flows by name only; only the Gardener gets
    a flow's skill with its routing.
16. Each line of role text declares the toolkit whose tools it names, and is
    dropped while that toolkit is off.

**Results**

17. A flow acts on a result inside the agent's call (as `review.post` is
    filled today), so a refusal reaches the agent and it tries again. A
    default action keeps a unit working with no flow enabled; other
    listeners may react to the stored result afterwards.
18. The Builder's result is a closed set: `handed in { branch, head,
    summary }` or `stopped { why }`. (9 Dec: the seam opens the pull
    request, so the Builder hands in a branch, not a pull request.)
19. The Gardener or the person ends a Tendy, as now; a result only marks it
    finished.
20. **Automations goes; one Pause stays.** Enabling a toolkit or flow is the
    consent for work that starts by itself. One Pause press on Home stops
    every listener's looks and restart revival on the machine; it is not
    paused by default. The per-garden Automations setting, its glossary word
    and its banner go. (Brian: "I think the concept of automations on/off is
    weird." It came from the 15 Sep cost ruling; the press to enable now
    carries that consent.)
21. **The agent keeps the first ask for review.** The Builder and the Fixer
    ask with `pr.requestReview`, from whom the person named or else who owns
    the code; code only asks again reviewers whose review is out of date, as
    `toolkits/pr/asking.ts` does now. Their typed results carry nothing about
    GitHub. The "a listener asks when the pull request is ready" row in
    "What changes" is replaced by this. (Brian rejected a `reviewers` field on
    the result as coupling the review to GitHub, then chose this over noting
    names on a pull request.) (9 Dec: the Builder unit knows no GitHub, and
    its typed result still names no pull request. The receiver of its
    hand-in answers inside the Builder's call, and under the default,
    `pr.handedIn`, that answer names the pull request it opened, so the
    Builder's role can still make this first ask. The answer is talk to the
    agent, not part of the result.)
22. **A garden's head follows the garden it heads** (GDN-16, lean taken):
    what a garden enables, with its skills, words and settings, holds for
    its head as well as the Tendies inside it, nearest wins. Today the head
    takes its toolkits from the garden it heads but their settings from the
    garden above (`apps/daemon/src/runtime/index.ts:571,582,583`); those reads
    change. Which program and model the head runs on still comes from the
    garden above, which started it.
23. Gardens that exist when v0 lands have every toolkit enabled, and values
    set before v0 count as the person's: switching off never removes them.

**Engineering, taken as leaned:** several listeners may react to one stored
result; each unit's result is declared by a small unit toolkit
(`build.handIn`, `fix.done`), as `review` owned `review.post` and will again; core keeps a
last-result slot per Tendy for display (`garden.peers`, the board, the
archive); `owes` counts only turns that end with nothing pending; Reviewers'
findings become a required typed list on `review.post`.

## Foundation first: a listener does what its Tendy can

Asked 6 Dec, before the rest. Brian: "A listener should be able to run any
tool or sequence of tools (through codemode) the tendy can run. It should
not be restricted." When a listener cannot do something, the workaround is a
listener that wakes the agent to do it, which costs more.

**What is already true.** A listener calls as its Tendy, through the same
admission and tool list as a turn (`apps/daemon/src/listeners/index.ts:240-243`,
`packages/tend/src/admission.ts:32-47`, `packages/tend/src/holding.ts:56-70`):
every Tend tool the Tendy holds, carried and handed ones included, and
push, squash and moving its worktree. Listeners are code, so sequences work.

**What changes** (ruled 6 Dec):

1. **Judged commands and fetches.** A listener can run its program's own tools
   in its Tendy's worktree, as two methods on the Tend object: `tend.run(line)`
   runs a shell command, which also writes files, and `tend.fetch(url)` reads a
   web address. They are not toolkit tools: they hold only for roles
   whose `programTools` are `"all"` and respect a reading-only `worksIn`,
   and Safety judges each once, as a command or a web call the listener
   made, the way it judges the same one in a turn. The program's own MCP
   servers stay out unless listed in the MCP proxy.
2. **Own-call actions.** A listener may land, give a file, erase a card and
   describe the garden. Forking and starting from its conversation stay the
   Tendy's own (`packages/tend/src/tend.ts:393,455`).
3. **A call Safety has not decided is never lost.** Today a listener's call
   still undecided after 45 s comes back `queued`, counts as success and is
   never replayed or reported (`runtime/index.ts:307`,
   `listeners/index.ts:186,311-313`). It becomes a failure the Tendy hears.
4. `tendy.listen`'s words say "every call you hold", not "any call your role
   picks", and stop presenting mail as the way to act
   (`toolkits/tendy/index.ts:46`).

Known limits that stay: a listener's calls take the weaker Safety path (no
one-time allows, no refused-until-the-person-speaks memory,
`apps/daemon/src/gate/index.ts:368-393`); a written listener runs in a sandbox
with 128 calls and 60 s for each `when` and `then`
(`apps/daemon/src/isolate/index.ts:16-26`). Work that needs judgment, such as
resolving a rebase's conflicts, still wakes the agent.

## Your folder keeps up with Tend

Folded in from OWN-21, 9 Dec. Brian, after a side session hand-fixed his
folder: "we should have a process for tend to update toolkits to new
versions. Doing this outside tend and without me even knowing if i need to
is bad ux". The same day `defineToolkit` began to require `words`
(`d7c4f2b63e`), and his Tend refused all four of his folder's toolkits at
load without anyone being told. Asked whether this is a separate thing:
"plugins and toolkits should be the same, didn't we unify alreadY?"

### What exists

- A lock line records where a copy came from, at which revision, and a hash
  of its files (PLUG-05, `plugins.lock`). At load, a line whose `writtenFor`
  is newer than this Tend's `SDK_INTERFACE` refuses its toolkits in words
  (`lockedIn`, `apps/daemon/src/registry/index.ts:190`).
- That check cannot see the case that started this: a new required field
  leaves `SDK_INTERFACE` as it is (AFTER-189), so a folder written for an
  older Tend passes it and is refused only when its declaration is read.
- One refused toolkit no longer refuses the rest of the folder (PLUG-01),
  and a toolkit missing a required field is refused by name in the SDK's
  words (AFTER-189). The refusals show in Settings under the folder and to
  a Tendy that calls `saving.where`. Nothing draws attention to them: no
  item on Home, nothing on Needs you.
- Update fetches the source when asked, shows what changed, and replaces
  the files on a press. A copy changed by hand is said to be, and never
  overwritten (PLUG-07, FD-R35).
- A compiled build knows the commit it was made from (`builtFromOf`,
  `apps/daemon/src/itself.ts:42`); a build run from source does not.
- PLUG-21 already asks that a toolkit written for an older Tend be refused
  in words when the folder is read, and that an install say beforehand
  which toolkits the new version refuses.

### What v0 already takes off the table

Gap answer 12 moves review loop, Reviewers, Step back, follow-ups and
approval into Tend's `toolkits/`, and retires Brian's copies with the same
ids. A shipped toolkit is built with the app, so it is never behind the app.
After v0, his folder holds only what is his own (Upkeep) and anything he
adopts later. What follows is for those.

### What is added, in v1

Ruled 9 Dec: behind shows, quietly (3); updating is code (4); Home is the
agent beside it (5). The rest was leaned and he took the leans: "take the
leans".

1. **Every copy from an address has a lock line** Adopting a copy
   writes one with the revision it was last brought up to and the hash of
   the copy as it stands, so a copy fixed by hand before adoption is not
   called changed. A toolkit with no line is his own: it is never called
   behind, and a refusal of it offers only Ask Home.
2. **Refused at load is Needs you** A toolkit the SDK refuses
   becomes one item on Home's Needs you: its name and the SDK's words
   (PLUG-21's refusal), with Update when its source has a newer revision
   and the copy is unchanged, and Ask Home (5) always.
3. **Behind is one quiet line, not an alarm.** Ruled 9 Dec: "yes, but with a
   smaller msg, dont oversell it". When a lock line's source has a newer
   revision of the toolkit, its row in Settings › Toolkits says so in one
   short line, with Update or Ask Home beside it. It does not appear on
   Needs you. How it is known: for a copy from Tend's own repository
   (a lock source naming it, with the toolkit's path inside it), the build
   packs each of its toolkits' last-changed commits, so no network is
   needed; a build that does not know its commit says nothing. Any other
   address is looked at only when the person asks for an update.
4. **Updating is code.** Ruled 9 Dec ("what Builder?"): Update is
   PLUG-07's update: fetch, show what changed, replace, move the lock line.
   No Tendy is started for it.
5. **Ask Home beside every row.** Ruled 9 Dec: Brian wants "an agent
   that's aware of the changes … a new button there on the board component
   so you can ask an agent to explain more and guide you through decisions",
   and asked whether that is Home or a Builder. Ruled the same day: "Yes,
   Home". Ask Home is on
   every row, refused or behind. Home is told the toolkit, what changed and
   any refusal, explains, and decides with him. A copy edited by hand is
   never offered Update, behind or refused, since PLUG-07 will not replace
   it: Ask Home is its only press, and Home brings the edit across with him
   (answer 1), starting a Builder in his folder when that is real work. He
   talks only to Home.
6. **What's new names them** After an update, OWN-22's page lists
   the toolkits this build refuses, and those known to be behind without a
   fetch, in the same words.

Tickets, 9 Dec: PLUG-40 (item 1, and Update from a source with no
`plugin.json`), PLUG-41 (items 2 and 5), PLUG-42 (items 2 and 3), PLUG-43
(items 4 and 5, edited copies), and the last slice of OWN-22 (item 6).

**How it is proved**: a scratch daemon and folder. A toolkit missing a
required field shows on Needs you in the SDK's words while its neighbour
serves. A copy from Tend's repository whose source moved shows one line in
Settings, not a Needs you item, and its Update replaces the files and moves
the line. An edited copy offers only Ask Home. Ask Home on any row starts a
turn of Home's that names the toolkit, what changed and the refusal.

## Still open

- Listeners look on an interval (`every`), so a result is acted on at the
  next look, not the instant it is left. Kept as is, 6 Dec: "listener" stays
  the word, and no hook is added. A listener that runs the moment a typed
  result is left would be a new kind beside it, taken only if that delay
  turns out to matter.
- Which shipped toolkits a new garden has enabled when it is made (v0 above).
- The core contract tests lean on `tendy.leaveResult`'s free label
  (`packages/tend/src/testing/contract.ts:1387-1469`,
  `apps/daemon/src/compose.test.ts:10245-10427`): they move to a toolkit's
  typed result when it goes.
