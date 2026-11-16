# The rebuild in `next/`: status

Updated 16 November 2026, 03:48. Branch `t3/gardens-next`, draft
[#556](https://github.com/brianjmeier/tend/pull/556). Nothing is merged
and nothing is installed over the daily app.

## Where it stands

Steps 0, 1 and 2 are built except the parts listed under "Waiting on
you". Step 3 is more than half built. Step 4 has begun: comments are built.

- **Acceptance run: 8 of 8 scenarios pass** on the real daemon over a
  fake world. The second-machine one runs on two daemons linked over a
  fake pipe, not on two real machines.
- **Tests:** 2,615 pass outside the app, three runs in a row; 0 fail;
  the four checks are clean. The app, the view and the client: 502
  pass, three runs in a row.
- **Landed since the last update:** Home runs the tool calls of a Tendy
  on another machine. That machine's daemon checks the Tendy's
  credential and passes its tool calls, its tool list and the checks of
  its program's own commands to Home, and runs none itself. Home runs
  them only for a Tendy it lists on that machine, under Home's
  supervisors, settings and the one copy of each tool's store. With the
  link down, a call says Home is unreachable and when Home tries again;
  a call Home had already been sent says it may have run.
  And a Tendy proposes a change to its own board (add, move or remove
  a region); the page shows "Proposed by" its name and you keep, drop
  or lock it. Walked on a real page against a throwaway daemon.
  And a Tendy hands work to a role: the Tendy wearing it in that garden
  gets one letter, and work handed before anyone wears the role waits
  and is delivered when one does, across a restart and across machines.
  No role uses it yet.
  And the Fixer role exists (its tools and its fixing skill from the
  old fix brief, no listener), with a tool action that lets an agent
  hand work to a role. Nothing starts a Fixer or uses the action yet.
  And the daemon is now held to the SDK's contract: one bench runs
  eight of its suites on the real daemon, where four ran before. It
  found three broken promises, all fixed: a start whose brief names a
  call its role does not pick is refused; a Tendy never hears from its
  supervisor; and a Tendy's roster no longer shows supervisors' helpers.
  And the page comes back by itself after the daemon restarts: the
  board stays on screen with one line saying Tend is not reachable, and
  it dials again with no press. A page's headings now read as headings
  (three sizes). Walked on a real page against a throwaway daemon.
  And a supervisor's own listeners run: a role you pick as a supervisor
  can look on a schedule at the Tendies it covers. That was the last
  contract case the daemon left out; it now keeps every suite but the
  one that waits on listeners a Tendy writes itself.
  And comments on a board's pages, both sides. On a page a Tendy drew
  you turn on Comment, press a paragraph, a heading or a list (or "The
  page as a whole"), write, and the comment waits as "Not sent" until
  one Send puts them all in one letter to that page's Tendy. The Tendy
  reads, replies, resolves and reopens with its board tool; you read
  its reply under the block, reply, resolve and reopen there. When the
  Tendy redraws the page a thread follows its words, and says so when
  the words are gone. Walked on a real page against a throwaway daemon.
  Built on the leans in decisions 16 to 20.
  And the foot of a long page now scrolls clear of the Tendy resting
  over it, so it no longer covers a thread's Reply and Resolve there.
  Measured on a real page.
- **Boot, handover and diagnostics are mapped** (read, not built). Two
  things it found that matter now:
  - A Tendy cut off in the middle of a turn by a daemon restart is not
    told to carry on. It keeps its conversation and wakes when you or
    mail reach it, but a Builder halfway through its work stays silent.
    This is built next.
  - The guard that keeps a test daemon out of the installed app's
    folder names the wrong folder, so it would not refuse it. Every
    run so far used a fresh temporary folder, and nothing touched the
    installed app. Fixed next, before any real run, with a rule that
    needs no app name: a folder this daemon did not make is refused.
- **Running now:** two builders on separate paths. One takes a page's
  words out of the data frame, so the page fetches them when its board
  is open. One builds diagnostics on fakes: readings that never take
  the daemon down, grouped logs, and a watch that says when the main
  thread was blocked. It is not wired in yet.
- **Stopped short of, on purpose:** the Reviewer role and who starts a
  Fixer or a Reviewer. They rest on decisions 2 to 4 and 15, which shape
  your pull-request flow, so I am not building them on my leans.
- **Not proved anywhere real yet:** two machines (no devbox run is
  allowed yet), a real model behind the Safety reviewer, a write to a
  real pull request.

## Decisions waiting on you

None stops the work in progress. Each has a lean I am building on.

1. *(Ruled 15 November: Home runs it. See "Ruled, to build".)*
2. **Who starts a Reviewer and a Fixer for a pull request, and where.**
   Lean: a listener on the Builder role, in the Builder's own garden.
   Blocks the PR roles' listeners.
3. **Does a Reviewer post to GitHub by itself?** Lean: a self-review never
   posts (its findings go to the Builder); reviewing someone else's pull
   request posts only under a setting you turn on.
4. **Is the Fixer a second Tendy or a role the Builder takes?** A Tendy
   started as a Fixer gets its own branch and cannot push to the pull
   request; a Builder that becomes a Fixer is already on the branch.
   Lean: a role the Builder takes.
5. **What a Tendy is told after repeated refusals.** After three and
   five refusals the gate tells it to "ask the person how to proceed",
   which makes you the blocker. Lean: it says to stop and say why in its
   answer.
6. **May a refusal name Safety?** A refused call answers "safety refused
   shelf.put: reason". Lean: yes; "the Tendy never hears from Safety"
   means it gets no mail from it.
7. **Where a far Tendy's board and pages are kept.** Today on its own
   machine, and Home shows an empty canvas for it. Lean: at Home, with
   every other board.
8. **Which machine a Tendy started by a far Tendy runs on.** Lean: its
   starter's machine, unless the start names another.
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
    running programs. Not blocking: the other machine is yours and Home
    starts its daemon itself.
13. **Safety's reviewer for a far Tendy's call is not built.** The
    reviewer reads what the Tendy was told, and for a far Tendy that is
    on the other machine, so the read is refused. Reported by the
    builder; no test covers what the far Tendy then hears. Follows
    decision 9.
14. **Lock layout locks everything waiting, seen or not.** A proposal a
    Tendy makes just before you press Lock is locked with the rest.
    Lean: the lock names the proposals you saw and is refused if more
    arrived. It changes the wire between the page and the daemon, so I
    have not made it.
15. **Who a hand-off reaches.** The rule built is "the Tendy wearing the
    role in the caller's garden", and a Tendy stands in the garden of
    whoever started it. Worked through: Home starts a Builder, the
    Builder starts a Reviewer. The Reviewer hands findings to "builder":
    today that looks among the Reviewer's siblings (other Tendies the
    Builder started) and never reaches the Builder itself, so it waits
    forever. The Builder handing to "reviewer" looks among its own
    siblings under Home, not at the Reviewer it started. Lean: nearest
    first, so the Tendies the caller started, then the Tendy that
    started it, then its siblings. Blocks the Reviewer's findings going
    back to the Builder.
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
- A Tendy on another machine has no listeners yet, and until its calls
  go through Home it uses that machine's copy of a tool's store.
- A Tendy's brief is sent as its first words when it starts.
- The palette's Recent list lasts only while the page is open.
- Diagnostics: the part that names the hottest code during a freeze
  (the sampler) is not carried over yet. A blocked main thread names
  the work in flight, not the code. I carry the sampler when a freeze
  in the new daemon has no name.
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
- [~] The canvas page's rough edges: headings now read by level, and
      the foot of a page scrolls clear of the Tendy resting over it;
      still open are page bodies sent in every data frame
- [ ] A renderer for structured views and their presses (nothing draws
      one yet)
- [x] Role listeners, once per Tendy wearing the role
- [x] A tool's listeners run for each Tendy whose role picks the tool,
      not in Home
- [x] `tend.handOff`: work handed to a role, kept while nobody wears it
- [~] The PR roles: the Fixer role is built (no listener, nothing
      starts it); the Reviewer waits on decisions 2 to 4 and 15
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
- [~] Boot, handover and diagnostics: mapped; diagnostics is being
      built on fakes
- [ ] A Tendy cut off by a restart carries on when the daemon is back
- [ ] The guard that keeps a test daemon out of a folder it did not make
- [ ] Boot in named phases with a stop that ends cleanly during start,
      the build named on health, and diagnostics wired in
- [ ] A new Home daemon taking over from a running one (after the
      acceptance run)
- [x] A far Tendy's call through Home, and two daemons in the harness
- [ ] What needs a far Tendy's own machine from Home: push and squash,
      its board and pages, starting a Tendy under it, what it was told,
      its listeners; and the far daemon's leftover stores and Gardener
- [ ] The phone gateway (on the module map; the plan names no step for it)
- [ ] The native shell (`native/tend-shell`) pointed at the new wire
- [ ] The acceptance run on the Mac and the devbox
- [ ] Delete the old tree and the Rust port (`dioxus/`), and move `next/`
      to the root
