# The rebuild in `next/`: status

Updated 16 November 2026, 11:46. Branch `t3/gardens-next`, draft
[#556](https://github.com/brianjmeier/tend/pull/556). Nothing is merged
and nothing is installed over the daily app.

## Where it stands

Steps 0, 1 and 2 are built except the parts listed under "Waiting on
you". Step 3 is more than half built. Step 4 has begun: comments are
built, and most of boot.

- **Acceptance run: 8 of 8 scenarios pass** on the real daemon over a
  fake world. The second-machine one runs on two daemons linked over a
  fake pipe, not on two real machines.
- **Tests:** not run again since the last update, because nothing new
  is committed. The last counts stand for what is committed: 2,884
  pass outside the app, three full runs in a row; 530 in the app, the
  view and the client; the four checks clean.
- **Landed since the last update:**
  - A page's words are no longer sent in every update. The update
    names the page; the app reads its words when the board is open and
    again when the Tendy redraws it. An update naming a
    108,000-character page is about 2,200 bytes. While a page is on its
    way the region says so by name; if nothing answers it says that,
    and comes back by itself. Walked on a real page against a throwaway
    daemon.
  - The guard that keeps a test daemon out of other folders is fixed.
    It named the wrong folder for the installed app. Now the daemon
    marks the folder it is given and refuses any folder that holds
    files and no mark, writing nothing into it. Nothing ever touched
    the installed app: every run used a fresh temporary folder.
  - Diagnostics is wired into the daemon: readings of memory and CPU
    that cannot take it down, repeated log lines grouped, and a watch
    that says when the main thread was blocked and by which call.
  - The daemon's start is timed phase by phase and says so in one line:
    on a throwaway daemon, "started in 72 ms", 61 of them loading the
    code.
  - The daemon's stop has a deadline of 5 s. It ends the programs it
    started first, and if it is late it names what had not stopped and
    exits as failed. On a throwaway daemon a stop with a Builder
    mid-turn took 46 ms, and a program that ignored the stop signal was
    still ended.
  - A Tendy cut off in the middle of a turn by a daemon restart
    carries on. Once the daemon is back it is launched again and told
    once, from Tend, "Continue the interrupted work." (decision 21); a
    resting Tendy is left resting. Checked on a throwaway daemon, with
    a clean stop and with the daemon killed outright: each Builder that
    was mid-turn was told once, in the order their turns started.
  - Two real daemons on this Mac now prove the ruling "Home runs every
    Tendy's tool calls" with real processes: a Builder on the second
    daemon shelves an item through its program, Home runs the call, a
    Builder on Home reads it, and only Home keeps the shelf. Before it
    was proven over a fake pipe only.
  - Each daemon says which build it runs, Home names a linked
    machine's build and logs one line when the two differ, and one call
    reads a daemon's start phases and grouped log. Proven on two real
    daemons on this Mac given different builds. This is so a devbox run
    cannot fail on two checkouts nobody can tell apart.
  - Four tests that failed now and then when the machine was busy are
    fixed at their cause (all in the tests, none in the daemon). The
    daemon's main test file then passed 40 runs in a row, four at a
    time.
- **Found by the map of what a Tendy on another machine cannot do**
  (read-only, done):
  - A real Builder cannot start on the devbox at all. It works in a
    worktree of the repository chosen in Settings, and the devbox's
    daemon looks for that setting in its own settings, which hold
    nothing. I checked it on two linked daemons: the start is refused
    "not chosen" although it is chosen at Home. No test caught it
    because every test role works in a plain folder.
  - After the start, in the order a Builder would meet them: Safety's
    reviewer cannot read what it was told (decision 13), it cannot
    start a helper under itself, cannot push or squash, cannot show a
    page, cannot take comments. Opening a pull request works only as a
    shell command on the devbox, with GitHub signed in there
    (decision 25).
  - Keeping a far Tendy's board at Home (lean 7) is mostly removing
    refusals: boards, pages, comments and asks are already Home's.
  - Trust (decision 12) has a middle way, which is what I will build
    on: Home writes down the role, garden and supervisors of every
    Tendy it places on another machine and judges by its own note, not
    by what that machine lists. About two slices, against six to eight
    for moving the whole record to Home.
- **Landed from that map:** a Builder can now start on a linked
  machine, push and squash there. Home works out which repository it
  works in and sends that with the start; the other machine checks out
  on its own disk; a push the Builder asks for runs at Home and is
  done by the other machine's git. Proven on two real daemon processes
  on this Mac with the real Builder role: its branch lands on a local
  remote, a push to another branch is refused, and only the second
  daemon clones. Not proven: a private remote (decision 26).
- **Also landed:** Home reads what a far Tendy was told, so Safety's
  reviewer at Home can judge its calls (decision 13). The conversation
  stays on the Tendy's machine; Home asks for it.
- **Found while building that, and fixed:** the reviewer only worked
  when Safety was picked after the Builder started. Picked first, as
  Home does at first boot, the Builder's call was refused "No reviewer
  could be started". Home copied the picks of the gardens above onto
  the far Tendy and then read the copy back as the Tendy's own. Now a
  garden's picks are read at Home and never copied, and Home says
  whether a Tendy is supervised.
- **A far Tendy's board, pages and comments are kept at Home**, by the
  same code as every other board. Seen for real: two daemons on this
  Mac, a Builder on the second one put a page on its board with its
  own credential, and Home's app showed the page beside its
  conversation. Only Home's daemon kept anything for the board.
- **A Tendy on another machine can split its work.** A far Builder
  starts a Tendy under itself, on its own machine, and ends it, from
  its tools (decision 8). Safety picked on a far Builder itself, by
  you or by its role's code, now gets its reviewer, which runs at Home
  (decision 9); when the Builder ends, Home ends that reviewer.
- **Home runs the listeners of a Tendy on another machine**, as it
  runs its tool calls. The listeners module no longer knows machines.
- **A real bug found by running the daemon's main test file 20 times
  under load, and fixed:** a Tendy whose program had just named its
  conversation and then ended could be launched again with a fresh
  conversation, losing its context, if words reached it before the
  daemon had written that name to its record. It showed once in 20
  runs. Reproduced exactly in a test that holds the write, then fixed:
  a relaunch waits for the record. The two new slices never failed in
  those 20 runs.
- **Home judges a Tendy on another machine by its own note** of
  where it placed it: the machine, role, garden and supervisor picks
  (decision 12, the middle way). The other machine's listing no longer
  carries any of those. A machine that changes a Tendy's role, garden
  or picks in its own record is still judged as Home placed it; a
  Tendy it lists that Home never placed is not shown, its calls are
  refused, and it is reported once. In review I closed one more hole:
  a machine could answer a start with the id of a Tendy Home already
  holds and have that Tendy's note overwritten.
- **Home's gate now hears you speak to a Tendy on another machine.**
  It counts a Tendy's refusals "since the person last spoke", and for
  a far Tendy it never heard you: a call refused once stayed refused
  after you said go ahead, and the stop at the limit reached nothing.
  Now each call the other machine sends Home says how often you have
  spoken to that Tendy, and Home's stop crosses to its machine. Proven
  through two daemons: a repeat is refused, your words reset it, five
  refusals stop the Builder's turn there. Also fixed: when a stop at
  the limit failed, the Tendy was still told "This turn is stopped."
- **The archive works across machines.** A Tendy that ended on
  another machine is in Home's archive, with the link cut and after
  Home restarts too; restored from Home it runs there again in the
  same garden with its board and page as they were; deleted from Home
  it leaves both archives and Home drops everything it kept for it.
  Proven through two daemons on real git.
- **One test that failed once in three full runs is fixed at its
  cause** (in the test: it wanted two looks exactly a minute apart on
  a stepped clock). Then 12 runs under load, clean.
- **Mapped since the last update** (read-only, done): what a daemon
  on another machine still builds that nothing reads. One finding was
  a defect, now fixed (next bullet). The rest is weight, not wrong
  behaviour: that daemon builds the whole call runtime, boards,
  pages, comments, asks and hand-offs and never uses them, makes a
  root Tendy nobody sees, and serves about twenty procedures for
  nobody.
- **A garden's settings are kept at Home for every Tendy** (decision
  28, built on the lean). The defect was real: a test on two daemons
  set Safety to "yolo" on a far Builder's own garden through Home, you
  were told it was done, and a Builder inside that garden was still
  refused; the choice had been written on the other machine. Now Home
  answers both settings procedures from its own settings and sends
  neither over a link: "yolo" lets the call run, set back it is
  reviewed again, a tool's setting chosen two gardens up is inherited,
  and the list reads with the link cut. Home lets go of a far garden's
  settings when an end it sent is answered, and again when you delete
  the Tendy from the archive.
- **Running now**, a second builder on the same slice: a daemon on
  another machine builds only what it uses. Which daemon this is gets
  decided once, into one of two sides, instead of modules that are
  sometimes missing. The first builder stopped without landing
  anything, as told to, when it met a cycle: the roster asks "is this
  Tendy waiting on the person?" for every state, and asks watches the
  roster as it opens. I ruled that "waiting on you" is Home's reading
  and not the roster's (see "Calls I made"), and the second builder
  works from the first one's draft. Its work is in the folder,
  uncommitted and not yet reviewed.
- **A gap this points at, read in the code and not yet run:** a
  Builder on another machine that raised a blocking ask should read
  "idle" at Home, never "waiting on you". Its state comes from its own
  machine, whose asks are empty; the ask is kept at Home. The second
  builder's first step is the test that shows what it reads today.
- **Next:** that daemon opens without a root Tendy and without its
  own settings.
- **What a garden is and how work moves between Tendies are decided**
  (the two "Decided on 16 November" sections). The base fits. To build
  from them, after the builder now running hands back: a start beside
  oneself, listeners a Tendy writes, a role change by a listener, a
  result a Tendy leaves, hand-off out of core, then the review loop.
- **Not proved anywhere real yet:** two machines (no devbox run is
  allowed yet), a real model behind the Safety reviewer, a write to a
  real pull request.

## Decisions waiting on you

None stops the work in progress. Each has a lean I am building on.

7. **Where a far Tendy's board and pages are kept.** Built on the
   lean: at Home, with every other board.
9. **Where Safety's reviewer runs when it checks a far Tendy's call.**
   Lean: on Home's machine; it reads only Home's state.
10. **Which machine `tunnels` opens its tunnels on.** Today the machine
    that runs the tool, which under your ruling is Home's. Lean: the
    machine you sit at, so it still works with Home on the devbox.
11. **How the app on the Mac reaches a Home on the devbox.** Not built:
    the app only reaches a daemon on its own machine. Lean: a forwarded
    socket, with Home starting the Mac's daemon over ssh as it starts
    the devbox's today. The other way (the Mac dials Home) reverses the
    whole link.
12. **How much Home trusts the other machine's daemon.** Home takes a far
    Tendy's role, parent and supervisors from that daemon's listing, so
    a daemon that lied could run Home's tools, with Home's secrets,
    under any role and no supervisor. Lean: settle it with decision 7,
    by Home keeping every Tendy's record and the other machine only
    running programs. The map priced it: moving the whole record is six
    to eight slices, most of them splitting the largest module. A
    middle way is two: Home notes the role, garden and supervisors of
    each Tendy it places elsewhere and judges by that note. The other
    machine can then still say which of its own Tendies is calling, and
    nothing more. Lean now: the middle way, and the full move only if
    you want the other machine to be a pure runner. Not blocking: the
    other machine is yours and Home starts its daemon itself. **The
    middle way is built** (16 November). Still yours: whether the
    other machine should become a pure runner.
13. **Safety's reviewer for a far Tendy's call is not built.** The
    reviewer reads what the Tendy was told, and for a far Tendy that is
    on the other machine, so the read is refused. Reported by the
    builder; no test covers what the far Tendy then hears. Follows
    decision 9. Built on the lean: Home asks the other machine for what
    the Tendy was told, and the reviewer runs at Home, also when
    Safety is picked on the far Tendy itself or named by its role's
    own code.
14. **Lock layout locks everything waiting, seen or not.** A proposal a
    Tendy makes just before you press Lock is locked with the rest.
    Lean: the lock names the proposals you saw and is refused if more
    arrived. It changes the wire between the page and the daemon, so I
    have not made it.
16. **Comments on an html page: on its elements, or only on the page as
    a whole?** The new page shows a Tendy's html in a frame that runs no
    script, so the page cannot tell which element you pressed. The old
    page ran a small script inside the frame for that. Lean, built: a markdown page takes comments on its elements; an html page
    takes them on the page as a whole. The other ways: let the app read
    inside the frame (the frame then shares the app's origin, with "no
    scripts" as the only wall), or bring the script back.
17. **Where a comment you have not sent yet lives.** Lean, built:
    in the page only, as the rewrite plan says, so a reload loses an
    unsent draft and the Mac and the phone do not share one. The old
    daemon kept drafts. Blocks nothing; changes what the app slice
    builds.
18. **Does a comment on a question answer it?** The old app did this:
    a comment on an ask's block was taken as the answer. The rewrite
    plan says an answer goes in one press on its card, never with
    comments, and an ask has no page to comment on now. Lean: put to
    you; not built either way.
19. **Does your comment count as your own words for Safety?** Today
    Safety's reviewer may rest an allow only on a line you typed. The
    old Safety also read an approval you gave in a board comment. Lean:
    yes, shown to the reviewer as "comment on page X". Built for now as
    no: a comment never counts until you rule.
20. **May a Tendy resolve your comment threads?** The old tree let the
    agent resolve. Lean, built: yes, the page's own Tendy and you,
    and either can reopen.

21. **What a Tendy is told when a restart cut its turn off.** You will
    see this line in its conversation. Lean: one line from Tend,
    "Continue the interrupted work.", sent once after the daemon is
    back, to a Tendy that was working; a resting Tendy is left resting.
    The other way: say what was cut off and let the Tendy decide.
22. **A restart with no gap for Home.** Today a second Home daemon is
    refused while the first runs, so a new build means stop, then
    start, then the cut-off Tendies carry on. The old plan had the new
    daemon take over from the running one. Lean: stop then start is
    enough for the acceptance run; the take-over comes after it.
    Nothing in step 4 installs over, replaces or restarts the app you
    use.
23. **A long page scrolls the whole board.** When a Tendy's page is
    longer than the window, the board scrolls as one, and the
    conversation beside the page scrolls away with it. Lean: the page's
    region scrolls and the rest of the board stays put. Not built: it
    changes how every board is laid out, which you approved in the
    shell.
24. **An html page in dark mode sits on white.** A Tendy's html page is
    its own document, and with no colours of its own it is black on
    white whatever the app's theme. Making it follow the theme would
    turn a page that sets dark text and no ground unreadable. Lean:
    leave it white, and tell the Tendy in its board tool which ground
    and ink the app uses, so it can write a page that fits.

25. **Who opens a pull request for a Builder on the devbox.** No tool
    opens one today: a Builder runs `gh pr create` in its own shell, on
    the machine it runs on, with GitHub signed in there. Every read and
    write after that goes through Home with Home's token. Lean: leave
    it so, and add a tool only if signing in on the devbox is a burden.
26. **How git on the devbox reaches a private repository.** The
    daemon's git gets no credential helper and no agent, so today only
    a key file with no passphrase under the home folder works. Options:
    pass the ssh agent through, keep the key file, or have Home send a
    token. Lean: the agent, chosen by whoever launches the daemon
    there. Blocks the first real push from the devbox, not the tests.

27. **Changing a Tendy's role to one that works in a worktree.** Today
    it keeps its plain folder and gets no worktree, on either machine,
    so a Tendy made a Builder this way cannot push. Lean: refuse the
    change and say to start a new Tendy in that role. The other way is
    to check out a worktree when the role changes.
28. **Where the settings of a far Tendy's own garden are kept.**
    Built on the lean: at Home, like every other garden's, so what you
    choose through Home is what Home judges by. Blocks nothing; say if
    you want them kept on the Tendy's machine.
29. **What a daemon on another machine answers on its own socket.**
    Nobody but its Tendies' helper connects to it today. Lean, being
    built: it keeps the calls of its own Tendies, its own list,
    archive and start, its roles and its start report, and stops
    serving settings, machines, templates, boards, asks, comments and
    published tools, which are Home's. Blocks nothing.

## Decided on 16 November: what a garden is

1. A garden is a project of any size. "Billing rewrite", a follow-ups
   garden and one Builder alone on a small task are all gardens.
2. Every Tendy is also a garden: its context, its board and the Tendies
   in it. "The agents are aware of the context but the primitives are
   the same."
3. A garden is created by starting its Tendy. The person names it; its
   Tendy may propose a name.
4. A garden is defined by the roles of the Tendies running in it now.
   No garden is the place of one kind of work: "there's no such thing
   as 'builder's garden', that is creating stations all over again."
5. Any role can be started in any garden. A garden has no set of roles
   as a limit: "it can spawn any agent with any role." A garden
   creating roles of its own comes later.
6. A Tendy that needs another has two choices: start it in its own
   garden, or have it started beside itself, on the same level, in the
   garden it stands in. Code does the second at once, as the frontline
   worker's delegate tool does; no Tendy is asked.
7. Examples that must stay possible, none asked to be built: a project
   garden led by a role like Home's, only smaller, with Builders and
   Reviewers inside; a follow-ups garden whose role judges quick wins
   and squashes them into one pull request; a Builder alone.

With them, for pull requests: a Builder's own listener starts its
Reviewer and its Fixer; the Fixer is a role the Builder takes; a
self-review never posts to GitHub, and a review of someone else's pull
request posts only under a setting you turn on.

Built and fitting: every Tendy is a garden, a Tendy starts another in
its own garden, any role stands in any garden, settings and listeners
follow the tree.

## Decided on 16 November: how work moves between Tendies

"Simple primitives that let us do complex stuff, and not complex code
that gets all cases covered."

1. The primitives are: a message from one Tendy to another; a
   listener, which is a condition and an action belonging to one
   Tendy; a role, which a Tendy can change; a result a Tendy leaves;
   and a template or a skill for an arrangement that repeats.
2. A workflow is the listeners that exist now, between Tendies and the
   world, and the roles the Tendies hold. A listener is an edge: the
   Builder's listener waits for the Reviewer's result and tells whoever
   needs it; another turns the approved Builder into the Fixer; another
   watches GitHub's checks and wakes the Fixer.
3. Nothing in core decides who receives work. No rule of the kind "it
   goes back where it came from" or "the nearest Tendy in that role".
4. A listener, or the Tendy itself, may change that Tendy's own role,
   judged by its supervisors. Never another Tendy's. The person may
   change any.
5. A Tendy leaves a result, and a listener reads it. When a turn ends
   with no result, the listener tells the Tendy to leave one, so code
   catches what an agent forgets.
6. Any Tendy may write a listener for itself while it runs. What
   repeats, like the review loop, ships as a role's code or a template,
   so nobody builds it twice. Every listener's calls are judged.
7. Handing work to a role is not a primitive: the call and its waiting
   queue leave core.

Also decided that day:

- After repeated refusals a Tendy is told to stop and say why in its
  answer, never to ask you. (Built as "ask the person"; to change.)
- A refusal may name Safety. As built.
- A Tendy started by a Tendy on another machine runs on its starter's
  machine. As built.

Not built yet, from both sets of decisions:

- A Tendy starting another beside itself.
- A Tendy writing a listener for itself while it runs.
- A listener or a Tendy changing that Tendy's own role.
- A result a Tendy leaves and a listener reads.
- A listener keeping what it knows per Tendy.
- Handing work to a role taken out of core.
- The review loop built from these, with a Reviewer role.
- You naming a garden when you start it, and a Tendy proposing a name.
- The second acceptance scenario starting its Reviewer beside the
  Builder; today it starts it inside the Builder's own garden.

## Ruled on 15 November, to build

- **A supervisor never asks you.** Built: scenario 4 proves it, and the
  ask is out of the SDK and the daemon.
- **A listener's calls are judged by the supervisors over the Tendy that
  set it, and that Tendy is told when it fails.** You corrected my
  reading on 15 November: no listener goes to Home, each Tendy handles
  its own. So a tool's listener belongs to each Tendy whose role picks
  the tool. A listener works like a monitor: one Tendy's own, and a
  tool five Builders pick runs five times, each result to its own
  Builder. Built.
- **Home runs every Tendy's tool calls, wherever the Tendy runs** (you
  chose B on 15 November), and Home may be the daemon on the devbox.
  Built on fakes: scenario 3 passes on two linked daemons. A real
  two-machine proof still needs the devbox run. Not built: what needs
  the Tendy's own machine from Home (push, its board, starting a Tendy
  under it), each refused in words.
- **A Tendy proposes a change to its own board through a tool action, and
  you lock.** Built.
- **Delete leaves the commits a Tendy archived on the remote.** As built.
- **An ended Tendy is kept until you delete it.** As built.

## Waiting on you to unblock

- **A devbox run** (step 4 and scenario 3 need two real daemons).
- **CI on #556** fails in seconds: GitHub billing.
- **The `databases` tool** needs Docker and the Supabase CLI checked for
  real.
- **Claude Code clean recordings** cannot run: sign-in here is a local
  proxy. `codex` and `opencode` have no recordings at all.
- **Push credentials** for a real remote, and whether Tend may write to a
  real pull request in a proof.

## Calls I made that you may want to overrule

- A waiting hand-off whose letter is refused is dropped and its hander
  told, not kept and tried again.
- A garden holds at most 100 hand-offs waiting for a role nobody wears.
- With two Tendies wearing the role in a garden, the first on the list
  gets the work.
- Dropping a proposed region also drops the later proposals that move or
  remove it (they had no row left to drop them from).
- A Tendy's brief is sent as its first words when it starts.
- The palette's Recent list lasts only while the page is open.
- Diagnostics: the part that names the hottest code during a freeze
  (the sampler) is not carried over yet. A blocked main thread names
  the work in flight, not the code. I carry the sampler when a freeze
  in the new daemon has no name.
- A page that could not be read because nothing answered is read again
  by itself; any other refusal waits for your "Try again".
- A page's words are not kept across a reload of the app: every open
  page is read again.
- The daemon must be launched with `--build <name>`; without it, it
  ends on its usage line. The name is whatever the launcher says.
- A blocked main thread names a call only for the time it blocks
  before its first wait. Naming the code inside a longer freeze needs
  the sampler, which is not carried over yet.
- A stop that runs past its deadline names what was slow by kind (the
  start, serving, the programs, background work), not by single task.
- A Tendy that could not be brought back after a restart shows
  "interrupted by a restart" with no reason on the page; the reason is
  in the daemon's log. It is told to continue when you next wake it.
- An empty folder that other users of the machine can open is made
  yours only when a daemon is started on it, where before it was
  refused.
- A push or squash for a Tendy on another machine that was sent
  twice because the link dropped runs once. If that machine's daemon
  restarted in between, a squash can make a second commit.
- A listener's look at a Tendy on another machine that fails while
  the link is down is reported once, by the Tendy's name, and is not
  told again later: there is no queue of missed looks.
- A supervisor's helper left at Home from before a restart, whose far
  Tendy ended meanwhile, may not be ended by itself.
- A refusal that names the garden of a Tendy on another machine may
  call that garden "Home".
- Home's note of a Tendy it placed elsewhere is dropped only when
  you delete that Tendy from Home. One that vanishes from the other
  machine's list keeps its note, board, pages and comments at Home.
- A Tendy on another machine whose garden you deleted at Home cannot
  be restored; a Tendy here would come back under Home instead.
- A restart of either daemon resets a far Tendy's count of refusals.
- The other machine sends its whole archive with every listing. Fine
  at today's sizes; a very large archive would make listings heavy.
- If Home cannot write its note of a Tendy another machine just
  started, Home ends that Tendy there and says so.
- Another machine can still rename the Tendies Home placed on it and
  set their state and line; only role, garden and picks are Home's.
- "Waiting on you" is worked out at Home, for every Tendy on Home's
  list, by the part that keeps asks. A Tendy's own record no longer
  knows about asks. Being built, not landed.
- A far Tendy that the other machine ended on its own keeps its
  garden's settings at Home until you delete it from the archive.
  A Tendy ended through Home loses them at once, as one at Home does,
  so a restored Tendy starts from the gardens above it.
- Comments: a letter of comments reaches the Tendy as mail from Tend
  that says "The person left…", not as words in your own hand.
- Comments: a comment is on a whole block (a paragraph, a heading, a
  list, a quote, a code block, a table), with the words you selected
  inside it as its quote; there is no pin on a single word.
- Comments: composers and threads open in the flow under their block,
  never floating over the page.
- Comments: a Send that was refused is sent again with "Try again",
  with the comments as they read then.
- Comments: resolved threads leave the page and sit in one "Resolved"
  fold under the region's heading.

---

## The plan in detail

Source: [rebuild.md](rebuild.md). `[x]` is built and checked, `[~]` is
part built, `[ ]` is not started.

### The acceptance run (the finish line)

- [x] 1. From Home, a Builder is started in a garden; its rows come back
- [x] 2. The Builder starts a Reviewer; they mail each other
- [x] 3. The same on a second machine: Home runs a far Tendy's calls (on
      two daemons over a fake pipe)
- [x] 4. A call goes admit, supervise, call; what Safety's rules cannot
      settle goes to its reviewer, and you are not asked
- [x] 5. A role's code is edited on disk and served without a restart
- [x] 6. A Builder becomes a Fixer and keeps its conversation and garden
- [x] 7. A tool Home holds listens on its schedule and feeds a region
- [x] 8. Home's board is changed by proposing a region and locking it
- [ ] All eight against two real daemons, on the Mac and the devbox

### Step 0: the frame

- [x] `next/` imports nothing outside itself and never says "station";
      in the type, dependency, runtime and test checks
- [x] Contracts, each with a fake and a contract suite: protocol, world,
      the SDK (`defineRole`, `defineTool`), programs, repo, pipe
- [x] The eight acceptance scenarios written against fakes
- [x] The SDK reviewed and its review fixes landed (14 November)

### The tracer

- [x] One thin slice with real processes: typed in the page, a Builder
      started, rows back, one tool call through the runtime

### Step 1: what needs only contracts

- [x] `state` (the writer, the lock, generations)
- [x] `registry` and `loader` (role and tool code reloads without a
      restart)
- [x] `admission`, `gate`, and the gate's hook for a program's own
      commands (checked with real Claude Code)
- [x] `runtime` (every call goes admit, gate, tool)
- [x] `turns` (conversations, transcript pages, delivery)
- [x] `worktrees` and the git adapter
- [x] `link` (both ends over the fake pipe)
- [x] Tools: `push`, `tunnels`, `tickets`, `safety-rules`, `github`,
      `messages`, `board`, `tendy`, `pr`
- [x] `models` routing (ladders, fences, spent marks, retries, pins)
- [x] `pi` adapter (replays its recordings; composed nowhere yet)
- [ ] Tool: `databases` (waits on Docker and the Supabase CLI)
- [ ] `claude-code` recordings on a clean setup (the lane is built, no
      recording made)
- [ ] `codex` and `opencode` adapters (no recordings)
- [ ] `models` second half: sign-in, Pi's catalog, trying a spent account
      again

### Step 2: Tendies and the shell

- [x] Tendies: start, rename, change role, adopt, start over, end,
      restore, delete; the archive kept
- [x] A Tendy's brief is its first prompt
- [x] Mail between Tendies, and the courier across machines
- [x] Settings (per garden, secrets, the settings page)
- [x] Templates
- [x] Machines and the ssh pipe (never run against a real machine)
- [x] The garden shell: Home, tabs, the gardens list, Needs you, the
      floating Tendy, spawn, rename, the row menu
- [x] The real transcript and composer
- [x] The archive page (search, Restore, Delete)
- [x] The ⌘K palette
- [x] Asks (raise, answer from Needs you, withdraw, close)
- [x] The first roles: Gardener, Builder, Safety, Safety reviewer
- [x] The acceptance harness on the real daemon
- [x] The page comes back by itself after a daemon restart, the board
      kept on screen meanwhile
- [ ] Follow-ups: the storage line; asks undo; the reviewer's model
      rules; a starter rules file; the palette's Recent across reloads

### Step 3: gardens, boards, listeners, the PR roles

- [x] Kept boards: one per Tendy, changed by propose, drop, discard, lock
- [x] The page's proposals, Keep, Drop, Discard and Lock layout
- [x] A tool's listeners on their schedule, and its published values
- [x] What a Tendy puts on its board: a page on its canvas, markdown or
      html in a locked frame, kept across a restart
- [x] The canvas page's rough edges: headings read by level, the foot
      of a page scrolls clear of the Tendy resting over it, and a
      page's words are fetched when its board is open
- [ ] A renderer for structured views and their presses (nothing draws
      one yet)
- [x] Role listeners, once per Tendy wearing the role
- [x] A tool's listeners run for each Tendy whose role picks the tool,
      not in Home
- [x] `tend.handOff`: work handed to a role, kept while nobody wears it
- [~] The PR roles: the Fixer role is built (no listener, nothing
      starts it); the Reviewer is not built
- [ ] A Tendy starts another beside itself, in the garden it stands in
- [ ] A Tendy writes a listener for itself while it runs
- [ ] A listener or a Tendy changes that Tendy's own role
- [ ] A result a Tendy leaves and a listener reads
- [ ] A listener keeps what it knows per Tendy
- [ ] `tend.handOff` and its waiting queue leave core
- [ ] The review loop built from messages, listeners, roles and results
- [ ] You name a garden when you start it; a Tendy proposes a name
- [ ] The `pr` tool's listener that keeps a pull request's rules (after
      a listener's calls are judged: it writes to pull requests)
- [x] A Tendy proposes a change to its own board
- [x] The SDK's contract runs on the daemon's real runtime (every suite
      but listeners a Tendy writes itself, which wait on the isolate)
- [x] A supervisor's listeners, and `tend.covered`
- [x] The supervisors over a listener's Tendy judge its calls, and the
      Tendy is told when it fails
- [x] A supervisor's ruling is allow or refuse: the ask is out of the
      SDK and the daemon
- [ ] A garden naming a kept template as its board
- [ ] The other roles the map names: Plan, Spec writer, Upkeep
- [ ] A real tool in `next/tools` that listens or publishes (today only
      the acceptance code's pantry does)

### Step 4: comments, boot, and the real run

- [x] Comments on a board's pages (threads, reply, resolve), the
      daemon's, the Tendy's and the page's side
- [ ] Comments, what is left: marks on a page, comments on a far
      Tendy's page, a proof in WebKit that a composer never scrolls the
      page, and what decisions 18 and 19 rule
- [x] Boot, handover and diagnostics mapped
- [x] Diagnostics wired into the daemon
- [x] A Tendy cut off by a restart carries on when the daemon is back
- [x] The guard that keeps a test daemon out of a folder it did not make
- [x] The start in named phases and a stop that ends by a deadline
- [x] The build named on health, the grouped log readable in one call,
      and a linked daemon's build named by Home
- [ ] A page that shows a daemon's health and log
- [ ] A new Home daemon taking over from a running one (after the
      acceptance run)
- [x] A far Tendy's call through Home, and two daemons in the harness
- [x] What a Tendy on another machine still cannot do, mapped
- [x] A start on another machine carries where the Tendy works
- [x] Push and squash for a Tendy on another machine
- [x] What a far Tendy was told, read from Home (Safety's reviewer)
- [x] A garden's supervisor picks read at Home, never copied onto a
      far Tendy
- [x] A far Tendy's board, pages and comments kept at Home
- [x] A far Tendy starting one under itself, and ending it from a tool
- [x] Home's own note of what it placed on another machine
      (decision 12, the middle way)
- [x] Home's gate hearing the person speak to a far Tendy, and
      stopping its turn
- [x] Listeners for a far Tendy
- [x] The archive across machines: restore and forget a far Tendy
- [x] What a far daemon builds that nothing reads, mapped
- [x] A far garden's settings kept at Home (decision 28)
- [ ] The far daemon stops building the Home-only parts (decision 29,
      running)
- [ ] The far daemon opens without a root Tendy and without its own
      settings
- [ ] The phone gateway (on the module map; the plan names no step for it)
- [ ] The native shell (`native/tend-shell`) pointed at the new wire
- [ ] The acceptance run on the Mac and the devbox
- [ ] Delete the old tree and the Rust port (`dioxus/`), and move `next/`
      to the root
