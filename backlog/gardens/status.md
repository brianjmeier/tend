# The rebuild: status

Updated 21 November 2026. The whole move is
on `main`: `brian/gardens`
([#560](https://github.com/brianjmeier/tend/pull/560)) was merged on
20 November, as you asked, and the station app and the Rust version
left `main` with it. Both are whole on the branch
`backup/main-before-gardens`. Of the three earlier pull requests,
#554 and #555 were closed from your account seconds after the merge
(not by me), and I closed #556 on your "yes". "Tend Gardens" 0.1.1 is
installed beside the daily app, which was not touched, and is ready
for your QA tonight. Nothing on this Mac was changed for it.

`next/` is at the root on `main`:
[#561](https://github.com/brianjmeier/tend/pull/561) was merged on
21 November on your word ("you can merge it right away"), by a
fast-forward push, so its seven commits keep their hashes. The same
merge takes "next" out of the commands and the cache folders. Entries
below that were written before either still write `next/` and
`install:next`. The installed 0.1.1 was built before the move and
still prints the old names.

| Was | Is |
|---|---|
| `bun run install:next` | `bun run install:gardens` |
| `bun run rollback:next` | `bun run rollback:gardens` |
| `bun run build:next` | `bun run build` |
| `bun run build:next-app` | `bun run build:page` |
| `bun run dev:next-app` | `bun run dev` |
| `bun run test:next-shell` | `bun run test:shell` |
| `bun run check:next-shell` | `bun run check:shell` |
| `.cache/next-updates`, `next-install`, `next-build`, `next-app`, `next-receipts` | `.cache/gardens/updates`, `install`, `build`, `page`, `receipts` |

On 25 November 2026 the product became "Tend", to replace the older
app at `/Applications/Tend.app`. Entries below written before then
still say "Tend Gardens" and the old commands.

| Was | Is |
|---|---|
| "Tend Gardens", `/Applications/Tend Gardens.app` | "Tend", `/Applications/Tend.app` |
| `dev.tend.gardens` | `dev.tend.app` |
| `tend-gardens` (the window's program), `tend_gardens` | `tend-window`, `tend_window` |
| `tend-gardens://` | `tend://` |
| `bun run install:gardens` | `bun run install:local` |
| `bun run rollback:gardens` | `bun run rollback:local` |
| `.cache/gardens/…` | `.cache/tend/…` |
| `http://127.0.0.1:5197/latest.json` | `http://127.0.0.1:5197/tend-latest.json` |
| `Tend-Gardens-<version>-macos-arm64.app.tar.gz` | `Tend-<version>-macos-arm64.app.tar.gz` |
| tag `gardens-v<version>`, `chore(release): gardens <version>` | tag `v<version>`, `chore(release): tend <version>` |
| `TEND_GARDENS_SOCKET`, `TEND_GARDENS_CREDENTIAL` | `TEND_DEV_SOCKET`, `TEND_DEV_CREDENTIAL` |
| relay worker `tend-gardens-door` | `tend-relay` |

In order: where it stands, what is pending (what needs you first),
the calls I made, what landed, what you decided, and the plan with
its boxes.

## At a glance

Steps 0, 1 and 2 are built except the parts listed under "Not built
yet, from the plan". Step 3 is more than half built. Step 4 has begun: comments are
built, and most of boot.

- **The old code is off `main`** (20 November, your words: "delete
  the old ts version and dioxius versions on the garden branch and
  merge it"). 4,035 files: the station app (`apps/daemon`,
  `apps/desktop`, `apps/mobile`, `apps/relay`, `apps/cli`,
  `packages/`, `native/`), the Rust version (`dioxus/`), the
  stations in `examples/`, the old acceptance tests, `poc/`, the
  tooling that built, released and tested them, and the five GitHub
  workflows, which ran only them.
  - **Where it went:** the branch `backup/main-before-gardens` is
    `main` as it was (alpha.268), pushed before anything was
    removed.
  - **Every commit on `main` is in:** `main`'s last commit is the
    one this branch stands on. Three more commits exist only in
    your Mac's main checkout, from 11 November. One is a backlog
    ticket (agents' scratch files pile up in the devbox home
    folder) and is brought across. The other two hold session
    transcripts and local agent notes; I left them where they are
    and pushed neither.
  - **Moved, not removed:** the app's icons and the test preload,
    into `next/`; the nine Claude Code recordings of the Rust port,
    into `backlog/rust-rewrite/recordings`, as you ruled on 18
    November.
  - **Kept:** `next/`; the three checks in `tooling/`; the landing
    page in `apps/site`, which Vercel deploys from `main`; `docs/`,
    which describes the station app and is history now; the
    backlog. `AGENTS.md` and `README.md` are rewritten for the tree
    that is left.
  - **Checked on the trimmed tree:** the types and the three checks
    clean; one run of every test, 6,111 pass, none fail, 9 todo,
    in 370 files; the window's Rust, 122 pass, built with the moved
    icons. The count agrees with the runs before it: those counted
    the 287 tests of the view and the client in both groups.
  - **The gate you set on 18 November was not met.** You asked for
    a goal reviewer to say when this is safe, "after proven
    stable". Its one reading said the Rust port could go once three
    things were done, and the old version not yet. I deleted on
    your word of today. Of what it asked for, done: `next/` owns
    its packages, test setup and checks; the recordings are moved;
    the design page's fonts load from `next/`. Not done: goals 2
    and 7 are proved only by files that are on the backup branch
    now, and the second reading was never run.
  - **What `main` no longer has, because the rebuild does not hold
    it:** the phone app and its relay (the phone is put off by
    your ruling), the `tend` command, and the stations, which
    roles replace.
  - **Not done:** no workflow on GitHub runs the checks. The
    boundary check still carries rules for folders that are gone;
    they match nothing.
- **`next/` is at the root** (20 November, your "yes"), merged to
  `main` on 21 November as
  [#561](https://github.com/brianjmeier/tend/pull/561).
  The same files, one folder up: `apps`, `packages`, `native`,
  `roles`, `tools`, `tests`.
  - **Checked on the moved tree:** the types and the three checks
    clean; one run of every test, 6,111 pass, none fail, 9 todo, in
    370 files, the same count as before the move; the window's
    Rust, 122 pass, and clippy clean; a real build,
    which made the app with its roles and tools, the icon, and the
    Mac and Linux archives.
  - **Not run:** an install from the new layout. The installed
    0.1.1 was built from the old one.
  - **The worktree `~/.t3/worktrees/tend/brian-gardens` has to stay
    on its commit** until an install runs from a checkout with the
    new layout. The update server's launch agent runs
    `next/apps/channel/src/main.ts` from it; updating that worktree
    removes the file and launchd restarts the server without end.
    The next install from the new layout rewrites the launch
    agent.
  - **"next" is out of the commands and the cache folders** (your
    "yes"). The table at the top has every name.
    - **Why two commands and the folders say "gardens":** your
      daily Tend's installer is `bun run install:local`, and it
      writes `.cache/updates`, `.cache/install` and
      `.cache/local-updates.log` in its main checkout. Its update
      server serves that `.cache/updates`, and both apps sign with
      the same key. Today that server runs from the Upkeep keeper's
      own clone, so the two do not meet. With the bare names they
      would meet the day both are installed from one checkout or
      its worktrees: a Tend Gardens build would land in the folder
      the daily app updates from. So the two commands that change
      this Mac, and everything Tend Gardens writes under `.cache`,
      carry the product's name.
    - **What it means for the installed 0.1.1:** nothing until the
      next install. That install publishes to
      `.cache/gardens/updates` and points the update server there.
      `.cache/next-updates` and the other old folders in your main
      checkout are then unused; I did not remove them. The
      installer's test receipts start empty, so that install runs
      all four test groups.
    - The installed 0.1.1 still prints the old command names
      (`bun run rollback:next`) until it is replaced.
    - The dev page's two settings are `TEND_GARDENS_SOCKET` and
      `TEND_GARDENS_CREDENTIAL` now. `TEND_SOCKET` is the daily
      app's, so they keep a word of their own.
  - **`docs/` went with it, my call on your "idk, maybe, if code is
    self documented enough yes".** 165 files that describe the
    station app: of the 301 code paths they name, 25 still exist.
    Kept: `docs/agents/issue-tracker.md` and
    `docs/agents/triage-labels.md`, the backlog's conventions. It
    is its own commit, so it can be dropped, and the folder is
    whole on `backup/main-before-gardens`.
  - **The two-hourly status job is deleted**, as you said.
- **Acceptance run: 8 of 8 scenarios pass** on the real daemon over a
  fake world. The second-machine one runs on two daemons linked over a
  fake pipe, not on two real machines.
- **Tests:** the last full run on what is committed: 4,954 pass
  outside the app; 1,375 in the app, the view and the client; 122
  Rust tests in the window; no
  failure; the checks clean. The window's own Rust (42 tests)
  and its linter ran again on the whole port, with the page
  built: clean. The whole suite,
  old tree and rebuild together, ran on the one branch after its
  rebase on 20 November: 24,557 pass, none fail, 232 skipped, 27
  todo, with the types of all four projects and the checks clean.
  The window's Rust was not run again there: no file under
  `next/native/` changed since its last run.
- **The whole move is one branch on today's main** (alpha.268):
  `brian/gardens`, the three stacked branches rebased on 20
  November, never a merge of main into them. Two conflicts, both
  in the old palette's index against main's "each PR once" fix,
  and both keep both sides. `next/` is byte for byte what was
  tested before the rebase. The type check then found what git
  could not: main's failed-review fix imported a function from a
  file this branch had moved it out of. One import line fixes it.
  What main gained that the rebuild does not hold yet is listed
  under Step 5 and in the pull request.
- **The rebuild is its own program, `dev.tend`** (first slice,
  built). Its guard refuses the installed Tend's four folders by
  name and accepts its own; the socket has one name; a daemon on
  another machine is handed none of the installed Tend's names.
- **Automations are a setting, and they are off** (built). With
  nothing chosen the daemon runs no listener and starts no Tendy
  a restart cut off; you turn them on per garden, with no
  restart. A quiet band over a garden's board says so, with a
  press to its settings.
- **Four small things main gained are in** (built): the palette
  stays where you scrolled it, the Tendy that started a merge
  rule's setter can clear it, read-only git stays read-only
  whatever a ref is called, and the memory gauge is pinned to a
  read that takes constant time.
- **Programs are your list, and Tend prefers none** (first slice,
  built). The list of programs and the model ladders are two
  settings on a garden. The daemon's start command names no
  program; each Tendy starts on the entry its route names, and
  two kinds of program run from one daemon. With nothing listed
  a start is refused in words that say what to do, and Home's
  Tendy rests. Pi is wired at last, proved on its stand-in only.
  Not built yet: the app's side, `codex` and `opencode`.
- **Tend asks each listed program for its models** (built). Each
  adapter asks its program once, on a run that keeps nothing, and
  the daemon keeps the answer on disk: each model with the effort
  levels that model takes. It asks again an hour later, a minute
  after a failure, and at once when you add or change a program.
  After a restart the kept answer is there before the first ask.
  Proved on the two stand-ins only: no real program was asked.
- **A conversation moves to another program** (hand-off, built).
  A launch that cannot continue the program's own conversation
  starts fresh, and Tend's own history of it goes ahead of your
  next message, once. A move to another program is never
  refused, and a program that cannot reopen its conversation no
  longer leaves the Tendy resting.
- **Three patches removed at the cause** (built). A Tendy's
  record is read as it is written, never converted from an older
  shape; the state file has no migration step; a letter carries
  its sender's name across the link; and a route with no model
  is "the program's own choice", not a made-up name. Two of
  these the goal reviewer had found.
- **A Tendy's route can be picked** (the daemon's side, built). A
  pin holds a ladder of the garden's or one picked route: a
  program, a model and an effort level. A start may name its
  route and then needs no ladder. A pick, a pin and an unpin move
  a running Tendy at once. One read tells the app what may be
  picked, answered by the daemon that would run the Tendy.
- **The app picks it** (built). One picker, under a conversation,
  in the spawn dialog and in a ladder's rungs: a program, then
  its models by the names the program gave, then that model's
  effort levels. Programs and Models in a garden's settings are
  rows, each program with what it offers and when that was
  checked. Seen only on a harness with fake data and in page
  tests, not yet against a real daemon.
- **Running now: the first release, in the shape you spelled
  out.** Installed beside the other Tend; a set-up flow at first
  launch that picks where Home runs from your ssh hosts; the first
  connection installs the daemon on that machine by itself.
  All four pieces are built: the daemon as one file for the Mac
  and for Linux; the first connection, which puts that file on a
  machine and starts it with no step by hand; where Home runs as
  a choice, with the set-up flow on that first page (ssh hosts,
  then the programs found); and the window, the launch agent and
  the install command. The install command is proved against a
  scratch home and has never run on your Mac. By your word of 18
  November, late, the install itself waits for the whole port
  and for the four gaps between machines to be closed.
- **Every open question is answered** (18 November, late). Twelve
  answers, listed first under "What you decided". In short: Home's
  Tendy runs on the machine you pick and the Mac keeps a small
  daemon; the app is called Tend Gardens; I ask before the install
  and again before the first ssh to the devbox; one real turn on
  Claude Code and one on Pi may run from this checkout before
  that; your QA starts after all 21 port slices; two port builders
  at once; a program's own question is a Tend ask shown on the
  board and in the conversation; nothing more from T3 Code's
  left-out list; a tool's action across machines is judged once;
  the four gaps between machines are closed now; the four pieces
  the first workflow missed are built.
- **Tend is one file a machine runs** (built). `bun run
  build:next` writes one program for the Mac (63 MB) and one for
  Linux (82 MB), with the roles and tools as a folder beside it;
  no `bun`, checkout or dependencies are needed where it runs.
  The Mac file was run from a folder away from the checkout:
  it listened, loaded every role and tool, ran a Tendy on the
  stand-in program and left nothing running. The Linux file has
  not run on a Linux machine: it is only checked to exist, match
  its hash and be an x86-64 program.
- **The port: 115 behaviours of the old app are owed.** You
  ruled that what is not part of the change from stations to
  gardens comes over whole. Every behaviour of the old app was
  listed against the rebuild
  (`backlog/gardens/reviews/parity-map.md`): 177 listed, 36
  carried, 31 carried with less, 84 missing, 25 changed by a
  ruling of yours. The composer and conversation alone miss 55.
  They come over in 21 slices, each starting from the old files;
  the list is under "The port" in the plan below.
- **The first real programs ran under the rebuild** (19
  November, on your word: one turn each, from the built file, in
  a scratch folder, automations off).
  - Claude Code: works. Home's Tendy answered "ready" in 5 s
    through the daemon, and the daemon stopped with nothing left
    running. It ran as it is signed in on your Mac.
  - Claude Code's list of models was refused whole: it names
    `claude-sonnet-5-5[1m]`, and Tend's rule for a model's name
    had no square brackets. Fixed: a model's name may hold them.
  - Pi's list of models reads: 76 models, each with its own
    effort levels (some reach `xhigh` or `max`, two have none),
    your usual one marked. The three field names I had taken on
    trust hold.
  - Pi's turn did not run, and spent nothing. Pi could not get
    its key: its key command (`sh
    ~/.config/pi/secrets/resolve-litellm-key.sh`) failed in the
    daemon's bare environment. I guessed the cause was `PATH`.
  - That failure showed a second defect: the Tendy went back to
    idle with nothing said. Pi reported the error and the rebuild
    dropped it. Fixed with live replies: the error is said under
    the reply.
  - **Tried again with the `PATH` fix in, and it failed the same
    way.** The daemon asked your login shell and had its `PATH`
    in 176 ms; Pi's key command still failed, and Pi does not say
    why. Nothing was spent, the error was said under the reply,
    and nothing was left running. So `PATH` was not the cause, or
    not the only one. What I can say without reading your key
    script, which I have not opened: Pi was started with eight
    variables (`PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`,
    `TMPDIR`, `LANG`, `TERM`) and on its own sign-in, with no key
    tag. The old Tend gives Pi a key tag (`LITELLM_KEY_TAG`) when
    an account names one. My lean was that your key command
    needs that tag, or another variable your terminal has.
  - **Pi's turn ran, and both my guesses were wrong.** Pi
    answered "ready" in 3 s through the daemon, on
    `openai-codex/gpt-6-luna` and your ChatGPT sign-in, at a
    cost Pi reports as $0.00, with the daemon started on what
    launchd would give it. Nothing was left running.
    - The real cause of the three failures: the key script
      Pi's settings name for LiteLLM
      (`~/.config/pi/secrets/resolve-litellm-key.sh`) is not on
      this Mac. I checked only that the file exists; I have
      not looked inside that folder. Your terminal sets
      `PI_MODEL_PROFILE` to `personal`, so Pi in your terminal
      never asks for that key; the daemon does not have that
      variable, in the old Tend either, so a rung that names
      no model gets Pi's work profile and its LiteLLM model.
    - So it was never `PATH` and never the list of variables.
      The whole environment is still what the old daemon does
      and what you asked for; it was not what broke Pi.
    - What this means for your Mac: a Pi rung has to name a
      model Pi can reach here (one on your ChatGPT sign-in or
      on OpenCode Go), or the key script has to be put on the
      Mac. A rung on a LiteLLM model fails here as it did.
    - Two tries failed on the way and spent nothing:
      `openai-codex/gpt-5.5`, which Pi lists and the service
      refuses for a ChatGPT account, and the first try, which
      named no model.
- **Fifty-six things landed since the morning of 19 November**,
  each checked by my own full run after the builder's. The last
  run is under "Tests" above.
  - **Grisha's rules, honoured in most of what the branch
    adds.** `grisha rules` counted 512 added lines that broke
    a rule; it counts 168 now. Under `next/` it was 440 and is
    96. No rule was edited.

    | Rule | Before | Now |
    |---|---|---|
    | Casts in tests | 267 | 40 |
    | Sleeps in tests | 98 | 29 |
    | Effects in components | 55 | 24 |
    | Comments | 47 | 47 |
    | Real clock in tests | 17 | 6 |
    | Timers in components | 12 | 6 |
    | Silenced checks | 12 | 12 |
    | SQL in tests, a skipped test, an optional clock | 4 | 4 |

    - The last slice (`b69db421b`): the composition root's
      test went from 174 casts to 3. Each answer from the
      daemon is decoded with its procedure's own decoder
      through one typed call; every answer decoded, so no
      cast was hiding a fault. Same 342 tests and 884
      assertions before and after. It touches that one test
      file, so I ran its two halves and the types, not the
      whole suite again.
    - What is left, and why: the 47 comments and about 25
      other lines are in the old tree, which goes when `next/`
      moves to the root; the 12 silenced checks are type
      tests where `@ts-expect-error` is the assertion; the
      sleeps left prove that nothing happens, or wait on
      something the daemon does not announce; the effects
      left need a redesign at the source of an event. Each is
      listed in its builder's hand-back.
    - The rule's pattern is wrong in seven places: test names
      with the words "as any role" or "as any action" count
      as casts, and a file path ending in `.sql` followed by a
      backtick counts as SQL. That is for the rule, not for
      the tests.
  - **Modules own what the composition root knew**
    (`73a2fc8fb`), the cleanup's fourth and last slice.
    `compose.ts` went from 1,114 lines to 886 with no test
    edited. Out of it and into modules of their own: the
    folder claim, the start phases, the terminal's login
    shell, the roster this daemon shows, Tend's own settings,
    the answer translations and the terminal verbs. The joined
    roster is built once per data line, not five times.
    - Partly done, six findings of eleven. What stays in the
      root, each with its reason in the builder's hand-back:
      the MCP proxy's setting lines, the downloads verbs, and
      helpers that would have one caller.
  - **Tests wait for the thing, and read no real clock**
    (`52d51d71b`, `43520a729`), Grisha's rules, first of four.
    In its folders 83 sleeps became 19 and 12 reads of the
    real clock became 4. One helper holds the daemon's data
    stream and looks again when a line arrives; about forty
    tracers use it in place of their own 25 ms poll.
    `next/tests` runs in about 166 s where it took 213.
    - The sleeps were hiding two races, both in tests, both
      fixed. The picks tracer said its next words when the
      hand-off note showed, before the move had finished. The
      MCP proxy tracer read every file under a live daemon's
      folder while the state writer rotated its document.
    - Left, each with its reason in the builder's hand-back:
      waits on things the daemon does not announce (a
      grandchild process ending, a role reloaded from disk,
      model catalogs kept on disk), and tests that prove
      nothing happens for a while.
    - For you: words said between the hand-off note and the
      end of a move land in the transcript before the move's
      row. I left the daemon as it is.
  - **The page's components read values and hold fewer
    effects** (`f21bce666`), Grisha's rules, third of four.
    Effects in components went from 50 to 19 and timers from
    12 to 6. Twenty-eight reads and subscriptions are hooks
    named for what they give, in files of their own; two
    focus and scroll effects are ref callbacks. Nothing a
    person sees changed and no page test was edited for it.
    - Left: 19 effects whose fix is a redesign (notifications
      that compare the data stream with what came before; the
      comment page's "aim" carried as state; the
      conversation's writes back into its parent's store; the
      terminal's mount; toast and tip lifetimes, where the
      wait is the time itself).
    - This one was checked by the page's own tests, the
      checks, and the outside tests that use the page; it
      touches nothing else, so I did not repeat the full run.
  - **The helper sweep, done** (`faabf9853`, `2a57c5183`,
    `b25163f3e`): the program adapters, the installer, the
    page and the daemon use the one timestamp, token,
    error-in-words, path-name and process-words helpers, the
    one `isRecord` and the one health path. The packer keeps
    its own version on purpose: it keeps only the last twelve
    lines. The client's one copy stays: the client may not
    import the world package. All three parts are in the last
    full run.
  - **The MCP proxy provides its own tool** (`31790e920`, the
    third of your three). The daemon module that implements
    the proxy hands its `mcp_proxy` tool to the registry, which
    now takes tools a daemon module provides beside the code
    folder's and refuses, in words, a tool in the folder with
    the same id. The SDK names nothing of the proxy, and the
    tool that only forwarded to it is deleted. A Tendy sees
    the same three calls with the same words.
    - Six listings in the composition root's test gained the
      three calls: every daemon now holds the tool, where the
      test's code folder never had it. I accepted that.
    - The cost, as designed: a tool of your own can no longer
      call a signed-in MCP server through the SDK. Nothing did.
  - **No cast in a test, outside the composition root and the
    page** (`7c8f57526`), Grisha's rules, second of four. In
    its folders 68 lines became 9. About fifty casts were
    never needed; the rest are built whole, narrowed by kind,
    or decoded with the decoder their module already has. No
    production file changed, and no cast was hiding a fault
    in production (one test-built roster entry lacked a
    required field).
    - Left: five lines that hand a wrong value to a function
      whose parameter is the narrow type (the fix is to widen
      those production signatures); four test names with the
      words "as any role", which the rule's pattern takes for
      a cast; one `@ts-expect-error` that is itself the
      assertion (a raw string is not a branch).
  - **The page and the view, cleaned** (`033cf1004`), the
    cleanup's third slice. Nothing a person sees changed.
    - Less work per render: the transcript is sorted once per
      change, not twice per streamed chunk; a board is filled
      once per render, not up to three times; a row no longer
      rescans every Tendy.
    - The first-run flow and the machine words left the view's
      `fill.ts` for files of their own (451 lines to 280).
    - One list component for rows that can be added, one
      `grownInto`, one `REST` role id; about a dozen names
      nothing read are deleted, with the two tests of one of
      them (`placementRefusal`).
    - The view no longer branches on the Gardener's id: its
      colour comes from its slot.
    - Not done: the Rust half of one finding (the window's
      `open_with_system`), outside the builder's folders.
  - **A message said just as Pi's turn closes is no longer
    lost** (`ef1baf480`). The cause was real: the Pi adapter
    counted a turn as over when the daemon read "turn ended",
    not when Pi said it. In between, words went to Pi as a
    steer or a follow-up to a turn that was over; Pi answers
    "queued" and does nothing with them.
    - The fix is the old adapter's way
      (`packages/tend/src/pi-transport.ts`): every delivery is
      a prompt that names how it joins a running turn, and Pi
      decides. Claude Code's adapter had the same flag with a
      milder effect and is fixed; Codex and OpenCode had no
      such window.
    - Proof: a new adapter test, with no sleep, fails on the
      old code 3 of 3. The builder could not make the tracer
      itself fail under load, before or after (66 runs each
      way), so the proof is that test.
    - My own run failed once, in another test: a real login
      shell took more than five seconds to start on the loaded
      machine. It passed 9 of 9 alone. It now has the twenty
      seconds its neighbours on real processes have
      (`7336986ad`); the full run was not repeated after that
      one line.
  - **One of each small helper at the world's edge**
    (`6c631f8ce`), the cleanup's second slice. A timestamp, a
    hex token, "an error in words", what a process said, a
    path's name and folder, the variables handed on to a
    child, and the loopback server each had several copies;
    each now has one, in `world`, with its own test. No
    existing test edited.
    - Not done: the copies in folders other builders held
      (the composition root, the page, the program adapters).
      A sweep takes them once those builders have landed.
  - **Every Tendy tends its own garden, one level down**
    (`d3132e07f`), on your "go" of 19 November.
    - A base tool `garden`, held by every role: start, start
      once, peers, end, rename, the ended ones, and propose a
      deletion. "One level down" is enforced in the daemon's
      roster: a Tendy two levels up, one beside it and a
      helper are each refused in words.
    - A deletion is only proposed. "Needs you" shows one row
      per proposal with what would stay of the Tendy (nothing,
      its commits, or its checkout and why), and **Delete** and
      **Keep**. The agent is not told which you pressed.
      Restoring a Tendy drops its proposal.
    - The Gardener can be worn in any garden. Home still wears
      it.
    - Calls of the builder's that I kept and you may overrule:
      the Gardener is listed last among roles, so the Spawn
      dialog does not default to it; a proposal's row shows in
      the proposer's garden and on Home's board.
    - Proved on the real daemon with the stand-in program: a
      Builder starts, renames, ends and proposes deleting a
      Tendy of its own, and the Tendy's own credential is
      refused the delete.
    - Pictures: `.cache/app-shots/garden-tool/`.
  - **The data stream sends what changed** (`3e27082b0`, the
    second of your three). A line names the items that
    changed, by part and position, compared as the text that
    would be sent, so a line cannot be stale and the serve
    layer learns nothing about what a part means. For a
    made-up roster of twenty Tendies the first line is 20,045
    bytes and the line after one Tendy's activity is 878;
    before, every line was the whole 20,046. Windows in step
    share one encoding. The page's interface did not change.
    - Not done: the daemon still builds the whole document
      once per change.
  - **Going back to the build before the last** (`97b99568e`),
    the old `tend rollback` as `bun run rollback:next
    [--yes]`. The state document names the build that wrote
    it; a newer build keeps the older build's document once
    and says so at start; the command prints its plan and,
    with `--yes`, trades the apps and the documents back,
    deleting nothing. The Updates page reads "<name> is kept:
    bun run rollback:next". A linked machine needs nothing:
    Home already replaces any other build on it when it
    connects.
    - Not run on a real install. No press on the page, as in
      the old Tend.
  - **Main's ten commits of 18 and 19 November**
    (`6616b6d97`), carried wherever the rebuild has the thing
    they fix.
    - Carried: Cmd K matches a number exactly; `pr.attach`
      uploads images and mp4 demos through `gh attach`, only
      from inside the Tendy's checkout.
    - Already true here, now pinned by main's own tests: the
      three read-only git commands, a failed review resting, a
      self-review resting.
    - No such thing in the rebuild: the preview round runner,
      the fake-GCS storage sweep, "each PR once" in Cmd K (its
      palette has no PR rows), the Safety-outage detector, and
      a review coming back on a press or a Safety decision.
    - The automated security read flagged two things on
      `pr.attach`, both main's behaviour carried: a link
      swapped between the check and the upload, and `gh` run
      from the checkout. I left both: the only party who could
      use either is the Tendy's own program in its own
      checkout.
  - **The program adapters, one of each thing** (the first
    slice of the cleanup). The four adapters shared nothing
    and repeated much: listing models (three copies), the
    queue of events (four), the JSON-RPC client (two), the
    ordered writer of lines (five), the decoder of an entry
    (four). Each is now written once. 548 lines out, 158 in.
    No existing test was edited; what a program is sent stays
    the same to the byte.
    - Left as it was: Pi's own request matching, which is not
      JSON-RPC.
  - **The window's updater in two files** (the first of your
    three): the phase machine apart from the custody of its
    tasks, and one function where two handed a thing to
    `open`. The 122 Rust tests pass unedited.
  - **Stop and start a linked machine's daemon from its
    settings** (`d89d4cf8c`), the feature you called "really
    important".
    - A Daemon row on the machine's settings page: what it
      runs and since when, then Stop, Start and Restart. Stop
      asks first and names the Tendies at work and which of
      them continue by themselves when it starts again.
    - Stop works whether or not the far daemon answers: Home
      runs a small helper on the machine, which asks whoever
      holds the daemon's folder to stop and waits 30 seconds.
    - A daemon that will not stop: the press is refused in
      words and only then the row offers Force stop, which
      kills that process and what it started. It never runs
      by itself.
    - Stopped stays stopped: the mark survives Home
      restarting, and Home neither starts the daemon nor
      dials the machine while it stands. No banner, no
      notification, no "Reconnecting": the page says "Stopped
      by you at 22:40", and a conversation with a Tendy there
      says "devbox is stopped. Start it in devbox's
      settings."
    - From the second machine the row shows the state and
      offers no press.
    - Calls of the builder's that I kept and you may overrule:
      Start on a machine that was not stopped is refused and
      points to Restart; Force stop's confirm button reads
      "Kill pid 48211"; a stopped machine's page still says
      "Its settings appear when it answers." under the row.
    - Not built: a Stop for Home's own daemon.
    - Proved on two real daemons joined by the fake pipe, and
      on real processes for the helper. Not on a real linked
      machine.
    - Pictures: `.cache/app-shots/remote-stop/`.
  - **The swap, the window's side** (the rest of the Updates
    part of port slice 16). The old updater carried into the
    window, with its tests. Nothing was published, served or
    swapped for real yet.
    - The window looks for a build on this Mac's own server
      (`127.0.0.1:5197`) every ten minutes, on wake, and when
      `bun run install:next` pokes it. It downloads a newer
      signed build, test-runs the new daemon against your kept
      state, and keeps a copy of the running app as the
      previous build.
    - It then asks the daemon for the hold, says what it waits
      for ("alpha.86 waits: 1 Tendy at work") with a **Switch
      now** press, replaces the app in place, tells the daemon
      to stop, and restarts.
    - A window and a daemon of two builds show one line saying
      which runs what and no garden, until they agree.
    - "Updates" in Settings, after Keyboard, and a strip above
      the board only when something waits on you.
    - Three things I changed while joining it to the daemon's
      side:
      - **The hold needs the app's credential.** The old Tend
        took it with none; here any Tendy's program could have
        asked Tend to hold new work. This is my call on the
        question I put to you; undoing it is one line.
      - **The poke goes where the window listens**: the
        command pokes in the daemon's data folder; it was
        aimed at a folder the window never opens.
      - **The version stays in three files**, the ones the
        command bumps. The builder had put it in the window's
        config as a fourth, which a bump would have left
        behind.
    - Not built yet: going back to the kept build (being
      built, as the old command). The kept build is named on
      the page.
    - Pictures: `.cache/app-shots/swap/`.
  - **The swap ran for real, up to your press**, in a scratch
    folder under `/tmp` with a scratch home and a throwaway
    signing key (your key, your home and the installed Tend
    were not touched; everything is stopped and removed).
    - Two builds packed from a throwaway copy of the code,
      0.1.0 and 0.1.1, the second bumped by the command's own
      pins. The window with the updater compiles and packs.
    - 0.1.0's daemon and window ran, the window in the
      background. 0.1.1 was signed and served on port 5197.
      Poked, the window found it, checked the signature,
      downloaded it, unpacked it beside the app and kept 0.1.0
      as the previous build.
    - The staged daemon's dry run said: "…/state opens under
      build 0.1.1+7ab5d773f6a5 as it is."
    - The packed 0.1.0 daemon gave the hold, stopped by itself
      once the hold was committed and let go, and the packed
      0.1.1 daemon opened the same state.
    - **A fault it found and I fixed:** the archive the command
      makes for the window held a hidden macOS metadata file
      beside the app, and the window refused it ("The download
      holds no single application."). Every real publish would
      have failed. The command now leaves those files out, and
      its test reads the archive the way the window does.
    - **A test that stays:** the window's own hold-and-commit
      code against a real daemon started from source. It reads
      the build, takes the hold, and the daemon stops once the
      window commits and lets go; a credential that is not the
      app's is refused in the daemon's words.
    - **Not run:** the press "Refresh to install" (I cannot
      press in a real window), so also not the app being
      replaced in place and the window restarting; signing with
      your key; launchd starting the new daemon.
  - **The swap, the daemon's and the command's side** (the
    Updates part of port slice 16; your answer of 19 November:
    "we just build locally and then switch with the same
    system as the old TS version"). Nothing was published,
    served or installed for real; all of it ran on the fake
    world or in scratch folders.
    - The daemon takes a hold for an update only when nothing
      is at work, refuses new words while it stands ("Tend
      Gardens is waiting to install an update; send the next
      message after it finishes."), and stops when a committed
      hold closes. Only the app can commit.
    - `tend-daemon --prepare` test-runs a new daemon against a
      copy of your kept state and says whether it opens.
    - A build is named by its version and a digest of its
      source (`0.1.0+<digest>`), as the old one is.
    - `bun run install:next` is one command for both cases:
      with nothing installed it puts the app in place as
      before; with the app there it publishes a signed build
      to a small server on this Mac (port 5197) and pokes the
      open window. It runs the tests first, bumps the version
      in one commit, tags it and pushes the branch.
    - The window's update key is in place now that the
      window's side landed: the same public key the old app
      checks, so a real publish signs with your key, which no
      test and no builder reads.
  - **A Tendy's terminal** (port slice 19, your answer of 19
    November: "a terminal on the same directory the agent
    runs."). Your login shell in the folder the Tendy's program
    runs in, on the Tendy's machine, in a tab named "Terminal ·
    <name>". It opens from a row's menu ("Open terminal"), from
    a button over a board, and from the palette ("Terminal:
    <name>"). Only you can use it: a Tendy's call is refused. A
    far Tendy's terminal goes through Home over the link.
    Switching tabs loses nothing; closing the tab, archiving
    the Tendy or stopping the daemon ends the shell; a reload
    opens a new shell. Ported from the old terminal's daemon
    side, panel, controller and sanitizer, with their tests by
    name. Proved on a real shell in scratch folders and across
    the fake link; no real far machine. Pictures are in
    `.cache/app-shots/terminal/`.
  - **The first connection to a machine puts Tend there and
    starts it.**
  - **Live replies** (port slice 2, with the opening half of 3):
    words, thinking and a running tool's arguments and output
    paint as they are written; the page follows one line of
    changes per Tendy and no longer re-reads every second; the
    line is relayed from a linked machine.
  - **Keys and panes** (port slice 17): one table of keys read by
    the app, the palette and a Keyboard page in settings; back
    and forward; panes split by a key or by dragging a tab or a
    row to an edge; the layout kept across a reload; a board in a
    window of its own. Four things are still less than the old
    app, listed under slice 17 in the plan.
  - **The daemon launches programs on your login shell's
    `PATH`**, as the old one does: asked once at start (10 s at
    most), asked again later if the shell was slow, your own
    `PATH` kept behind it. Programs, their model lists, ssh and
    git all follow it. No test ever runs your real shell: every
    test daemon is started without it, and a test fails if a new
    one forgets.
  - **Codex is a program a Tendy runs on** (port slice 23), a
    port of the old transport: the conversation with
    `codex app-server`, steer and interrupt, the old gated
    config, and Codex's own approval asks answered by Tend's
    gate. Proved on a stand-in only. No frame was captured from a
    real Codex, so its first real turn may show wrong field
    names; that turn needs your word.
  - **A run's credential opens while its program is still
    launching.** Codex reaches Tend's tools during its launch
    and would have been turned away.
  - **Your words stand at once, and a queued message is yours
    to steer or take back** (port slices 1 and 8). Your bubble
    stands the moment you send, with a clock while it travels;
    a send that fails for a passing reason is tried again at 1,
    2, 4, 8 and 15 s under one id, so the program gets it once;
    one that cannot go stays on its row as "Not delivered" with
    the reason, Retry and Delete. A queued row says "Queued…" or
    "Steering…", comes from the daemon so a reload shows the
    same rows, and has "Steer now" and "Take back". Taken-back
    words wait in a "Taken back: … Restore" line when the box
    holds something. Pictures of each state, light and dark, are
    in `.cache/app-shots/words/`.
  - **OpenCode is a program a Tendy runs on** (port slice 24), a
    port of the old transport: the conversation with
    `opencode acp`, the old gated configuration laid over your
    own, and OpenCode's permission asks answered by Tend's gate.
    Every kind of program the old app ran is now in the rebuild.
    Proved on a stand-in and on the old tape of OpenCode
    1.18.31; a real OpenCode turn needs your word, and the
    installed build is newer than the tape.
  - **Where Home runs is your choice.** A new daemon starts with
    no Home. The app's first page asks "Where should Home run?",
    lists this machine and each linked one with how lately it
    was heard, and one press starts Home there. A second start
    is refused and names the machine Home runs on. Which
    machines this Mac reaches is now this Mac's own setting,
    under "This machine" in settings, and Home's settings can be
    written from the window when Home runs on the other machine.
    Proved on two real daemon processes on this Mac over a
    stand-in for ssh, not on two machines. Pictures are in
    `.cache/app-shots/home-placed/`.
  - **A long conversation reads whole, and what the Tendy did is
    drawn** (port slice 7 and the rest of 3). Earlier rows load
    from the daemon; the page shows 200 at a time from the last
    compaction and keeps your place when rows come in above. A
    cut row says "+N lines — show the rest" and reads it; a very
    large one opens in a paged dialog. A Tendy's message to
    another is "Message to X"; a switch is drawn old → new with
    why; a compaction and a start over are dividers. Pictures
    are in `.cache/app-shots/long/`.
  - **The box remembers** (port slice 5). The daemon that runs
    a Tendy keeps its draft, so it survives a reload and is
    there in another window. ⌘S puts the draft aside as a chip
    and brings the latest back. ↑ and ↓ walk what you sent. ⌥↑
    and ⌥↓ step the effort. With a run live, Enter sends your
    words into it and ⌘↵ or Tab queues them for after. The
    box's keys are on the Keyboard page and in the palette.
    Pictures are in `.cache/app-shots/box/` (I took them; the
    builder had not).
  - **The set-up flow.** The first page offers the ssh hosts
    your Mac knows under "This machine". Choosing one makes the
    press "Connect to X"; its row then says where the first
    connection stands, or why it failed with "Try again"; once
    connected the press is "Start Home on X". After Home is
    started the page lists the programs found on that machine
    and on this one, each with "Add", and "Open Home" leaves.
    Proved on the stand-in for ssh and stand-in programs only.
    Pictures are in `.cache/app-shots/set-up/`.
  - **A program's own question is a Tend ask** (port slice 22).
    When Claude Code, Pi or Codex asks you something, it is
    listed under what needs you and drawn in that Tendy's
    conversation, and answered in either: pick one, pick
    several, or type your own words, hidden as you type when
    the program asks for a secret. "Dismiss" declines it. A
    question OpenCode raises that Tend cannot show can only be
    dismissed. With one open question that takes words, Enter
    in the box answers it. Proved on the stand-ins and the old
    app's recorded frames only: no real program was asked.
    Pictures are in `.cache/app-shots/program-asks/`.
  - **Files given to a Tendy** (port slice 4). The paperclip,
    paste, and dropping files on the conversation each upload at
    once to the machine the Tendy runs on and show as chips; the
    files go to the program with your words; a sent message shows
    its files; Stop brings back the files of words the program
    had not taken; a message too long to send as words is sent as
    a file, and the box says so first. Each program is handed
    files its own way, and a send over a program's limits is
    refused before it is queued. Proved on the stand-ins only.
    Pictures are in `.cache/app-shots/files/`.
  - **Tend Gardens has a window of its own, and one install
    command.** `bun run build:next` now also makes `Tend
    Gardens.app` (109 MB, signed for this Mac only): the window,
    the Mac's daemon, the roles and tools, and the Linux file the
    first connection copies. The window opens no port: the page
    asks the window's program, which talks to the daemon's socket
    and adds the credential the page never holds. `bun run
    install:next` puts the app in Applications, writes the launch
    agent `dev.tend.daemon`, starts it, and waits until the
    daemon answers with the build it installed; `bun run
    install:next remove` takes both away and keeps your data.
    **Nothing was installed**: the command ran only against a
    scratch home with a scripted `launchctl`. The built window
    was opened twice in the background against a scratch folder
    with stand-in programs: the daemon saw its stream open and
    its calls arrive with the credential. I have no picture of
    the real window: the system refused the screen capture, and
    I did not try again. The built page was pictured in WebKit
    instead (`.cache/app-shots/window/`), where 80 lines typed
    into the box never scrolled the page.
  - **Three gaps between machines are closed.** A call cut
    while it ran on the other machine is never run a second
    time: Tend answers it with a refusal that names the machine,
    says it may or may not have applied, and says to look before
    sending it again. A call asked again while its first attempt
    still runs waits for that attempt and gets its answer. When
    a Tendy ends while the link is down, each tool's clean-up
    that did not finish is kept and run again when a link
    connects, at start and every few seconds, so its tunnels on
    the other machine are closed with no call from anyone; one
    that keeps failing is reported once per reason. The time a
    link was last heard is written down and reads the same after
    a restart. Proved on two daemons over the fake pipe, never
    on two real machines. Still not built: "always once" (see
    the open points).
  - **Two fixes of mine, each found by my own runs.** A write
    asked a moment before the daemon stops is now written: the
    state writer waited for its queue at stop and refused what
    was in it, so a listing or a last-heard time asked just
    before was reported as a failure (one daemon test failed 31
    times in 40 without the fix and never in 20 with it). And a
    stopped turn read as idle a moment before its "Stopped."
    note was written, which made one tracer fail now and then; a
    turn now reads as working until its last rows are written.
  - **A Tendy gives you a file** (port slice 11, first half). A
    Tendy calls `files.give` with a path on its machine; Tend
    copies the file at once and it lands in
    `~/Downloads/Tend/<the Tendy's name>/` on the machine you sit
    at, from this machine or a linked one. The reply shows a card
    (downloading with a bar, done with "Open" and "Download
    again", failed with why and "Retry"), and a Tendy row's
    "More" menu gains "Downloads (n)" with the list. A file is
    marked as downloaded before it takes its name, so macOS asks
    before running it. Proved on the stand-ins and two daemons
    over a fake pipe; no real machine has given a file. Pictures
    are in `.cache/app-shots/given-files/`.
  - **A conversation resumes on whichever account runs it.**
    The old daemon keeps a program's conversations once, in
    your own home for that program, and every account's home
    links to them. The rebuild only linked those folders when
    they happened to exist already, so on a machine where the
    program had never run, an account kept its conversations
    to itself and a move to another account lost them. Now
    the folders are made in your own home, anything an
    account held of its own is moved in (never over a
    conversation already there, and its old folder is set
    aside, not deleted), and a link that leads elsewhere is
    put right. Claude Code on an account also gets the MCP
    servers of your own `.claude.json`, as before. Proved on
    the stand-in files; no real program ran on an account.
  - **A program is launched on the daemon's whole environment**
    (your answer of 19 November on Pi's key: "exactly the same as
    the old TS version"). Every program now gets every variable
    the daemon has, then what its account sets, then Tend's own,
    for the launch, the model list and the version read. The
    lists of variables "passed on" that the rebuild had invented
    are gone, from the code and from the Programs settings. On
    its own sign-in Pi keeps the key tag the daemon's
    environment holds. Proved on stand-ins and on one tracer
    with the real daemon; no real program ran in it. Pictures
    are in `.cache/app-shots/launch-env/`.
  - **The MCP proxy is a base tool** (your comment of 19
    November). The tool that was called `proxied` is `mcp_proxy`
    now, and every role holds it without naming it: a Tendy of
    any role can search, describe and call the tools of the MCP
    servers its machine is signed in to, and sees the pinned
    ones under their own names. "Base tool" is new in the SDK: a
    tool says `base: true` or `base: false`, and every role
    holds every action of a base one. A role that also picks a
    base tool's action is refused when the code loads, in words
    that say why. The settings section is labelled "MCP
    servers", and the code says "MCP proxy" throughout.
  - **Accounts, without signing in** (part of port slice 16).
    A machine's settings list its accounts for each program it
    runs: the machine's own sign-in first, then the accounts you
    added, each saying "signed in", "signed out", "unknown" or
    "key tag", and when it is spent, the limit, when it frees
    and why. "Add account" or "Add key tag" takes a name; the
    trash removes the account, its home folder and its marks. A
    key tag takes a daily reset ("Resets daily 09:00
    Europe/Berlin"). The picker offers a program's accounts on a
    rung, a refusal fallback and a pick. Claude Code now runs on
    an account's home. Each linked machine has its own section
    in settings, with its settings, its accounts and its proxied
    servers, read and written across the link. Proved on
    stand-ins and on two real daemons over a fake pipe; no real
    program ran on an account. Pictures are in
    `.cache/app-shots/accounts/`.
  - **A machine out of reach, and leaving** (port slices 25 and
    26). After ten minutes away a banner over the page says
    "devbox has been out of reach since 11:16 AM: no connection
    could be opened." with "Try again now", which redials that
    machine alone; Tend Gardens tells the system "devbox is out
    of reach" and later "devbox is back". A conversation with a
    Tendy on that machine says "Reconnecting to devbox. This
    chat may be behind." for two minutes, then "devbox is
    unreachable. This chat stopped updating." with "Retry". On
    the second machine the banner has no press. An archived
    Tendy leaves the page at once with the Tendies that help it,
    its tab closes, and it comes back with the refusal if Tend
    refuses. Proved on the page's fake data and on two real
    daemons over a fake pipe; no real machine was out of reach.
    Pictures are in `.cache/app-shots/reach-leaving/`.
  - **Proxied servers** (part of port slice 16). "This machine"
    in settings lists the MCP servers Tend signs in to there:
    add one by name and address, "Sign in" opens the server's
    own sign-in page and you paste the address it lands on,
    "Sign out" forgets it, the trash removes it and its sign-in.
    A Tendy whose role picks the new `proxied` tool can search
    those servers' tools, read one's input and call it. A role
    can also pick one tool of one server alone, and then the
    Tendy sees that tool as its own, with the server's own
    description. Proved on a fake sign-in server on this machine
    and a stand-in program; no real server was asked anything.
    Pictures are in `.cache/app-shots/proxied/`.
  - **A ladder's rules, and "Waiting for an agent"** (part of
    port slice 16). Each ladder in settings has its rules:
    Warning ("Stay until the limit is spent" or "Write a
    handoff, then move"), Return ("Go back when the limit
    resets" or "Stay on the fallback"), Refused (a route a
    refused turn falls to, or none) and, with one, Back ("Go
    back on the next message" or "Stay on the refusal
    fallback"). A new ladder is not saved until each rule is
    chosen. A rung that names no model shows what it would start
    on. While every rung is spent the conversation says "Waiting
    for an agent: free again at 21:00" and the Tendy's row reads
    "waiting for an agent". A new setting stops a rested Tendy's
    program after 5, 15, 30 or 60 idle minutes; it starts at
    never. Proved on stand-ins, one of which warns near a limit;
    no real limit was met. Pictures are in
    `.cache/app-shots/ladder-rules/`.
  - **The picker's extras, and two small settings** (port slice
    15 and part of 16). The picker has a search field, puts the
    models you picked lately first (the last 5, kept by the
    daemon), says when a program's list was read ("may be stale"
    after an hour or a failed read), and says "Model changes
    apply to the next turn." while its Tendy works. A row says
    what its program's own list says of the model: its route and
    price under the name, its context and output sizes on hover.
    Appearance is kept by the daemon, so every window agrees and
    a reload keeps it. The Keyboard page lists "⇧↵ New line" and
    "/ Commands". Proved on the page's fake data and one real
    daemon with stand-ins; no real program's list was read.
    Pictures are in `.cache/app-shots/picker/`.
  - **What was left of tabs, and a Health page** (port slices 17
    and 21). A tab has its old menu: "Close tab", "Close
    others", "Close to the right", "Close all"; Home always
    stays. A tab moved to a window of its own now leaves the
    main window. "Health" is a tab opened from ⌘K or from "This
    machine" in settings: for each machine its build, since when
    it runs, how long each part of its start took, and what went
    wrong, newest first; a machine that is not connected says
    so in its place. It reads when opened and on "Read again",
    never on a timer. Proved on the page's fake data and on two
    real daemons linked over a fake pipe. Pictures are in
    `.cache/app-shots/tabs-health/`.
  - **Notifications, and the rest of the archive and palette**
    (port slices 18 and 20). A new question from a Tendy you are
    not looking at raises a notice in the corner with "Open";
    several at once make one notice ("3 new questions"). With
    the window away, Tend Gardens also tells the system, and
    coming back opens what was named. In the archive each row
    names its machine, "Read" opens an ended Tendy's
    conversation with "Restore" where the box would be, and
    "Clear all" deletes every row after a confirmation and says
    which could not be deleted and why. What you ran from ⌘K
    leads the list again after a reload. Proved on the page's
    fake data, one real daemon with stand-ins, and the window's
    own Rust tests; no real notification was posted. Pictures
    are in `.cache/app-shots/notify-archive/`.
  - **Review notes on a diff, and mail rows whole** (port slices
    12 and 14). A file edit in a tool's row shows its diff, for
    Pi, Claude Code and Codex. You note a line ("Annotate line
    N"), the notes gather over the box ("2 notes to review · not
    sent"), and "Add notes to draft" puts them in your draft. A
    letter's row shows the letter's own words under "Message
    from <name>"; a letter still in the queue says "waiting"
    with "Steer now"; a letter about a comment names its page
    ("2 comments on <page>", "Reply on <page>") and a click
    opens the page at that thread. Proved on the stand-ins and
    one real daemon with them; no edit by a real Pi was read.
    Pictures are in `.cache/app-shots/notes-and-mail/`.
  - **The program's extras** (port slice 13). What Pi prints as
    a widget shows above or below the box, folded or open, as in
    the old app. The commands menu ends with the line that says
    which skills came from Tend and which are the program's own.
    When you stop a turn, or its program dies mid-turn, the send
    press becomes "Continue" while the box is empty, and one
    press carries the turn on. A Tendy cut off by a restart says
    "Tend stopped during this turn. The agent picks it up when
    it is back, or answers you first if you write." Proved on
    the stand-ins and one real daemon with them; no real Pi has
    printed a widget here. Pictures are in
    `.cache/app-shots/program-extras/`.
  - **A file link in a reply opens on the Tendy's machine** (port
    slice 11, second half). A path in a reply wears a file glyph;
    a click opens it in your editor, at its line when it names
    one. For a Tendy on a linked machine it opens through that
    machine's ssh host in the editor's remote window; with no
    host known you are told so and nothing opens on your Mac.
    In the browser the press says it opens from the desktop.
    Proved by tests of the command the window would run; no
    editor was opened. Pictures are in
    `.cache/app-shots/file-links/`.
  - **The four pieces the first workflow missed.** A result has
    an id Tend gives it; the list a role or tool reads carries
    each Tendy's whole result and the count of turns it has
    ended; a Tendy reads its own result, its peers and its
    listeners, and the results of the Tendies beside and below
    it, without the reviewer. The review loop is rewritten on
    them: the Builder reminds a Reviewer on the first look after
    its turn ended with no result, and tells results apart by id,
    not by time. Proved on the stand-ins and two daemons over a
    fake pipe.
  - **Going back to a message** (port slice 10). A pencil shows
    on a message of yours on hover; press it and the
    conversation goes back to just before that message, the box
    holds its words, and what came after leaves the view. `/fork`
    lists your earlier messages to do the same from the
    keyboard. The same program starts fresh and is handed what
    came before under "Returned to an earlier message. Workspace
    files are unchanged." Nothing is deleted: a divider marks
    where you went back, and the daemon serves no row past it to
    the page, a second window, a reload, ↑ in the box or the
    program. A draft that was in the box is stashed. Words you
    send while it goes back wait and go after it. Only you can
    do it, and only while the Tendy is idle with no ask open and
    nothing queued. Proved on the stand-ins, with one run on real
    processes; pictures are in `.cache/app-shots/go-back/`.
  - **The last two gaps between machines are closed.** Every
    call from one machine to the other now says how much its
    sender had listed, and the receiver answers only after it
    has read that much. If it cannot within 10 seconds the call
    is refused in words, nothing is done, and sending it again
    is safe. So a start sent in the instant after a setting was
    written on the other machine is no longer refused as "not
    chosen". And with three machines, the machine you sit at
    passes on where Home runs, so a linked machine that does not
    run Home refuses a second Home, shows the tree and reads
    settings up to Home. Proved on two and three daemons over
    real sockets in tests, on no real machine.
  - **A third fix of mine: one compaction of Pi's is one row.**
    Asked to compact, Pi both answers the request and says
    "compaction ended". When the answer came first, the Tendy's
    conversation got two "context was reset" rows for the one
    compaction. A failing test showed it; the answer and the
    line are now read as one. No real Pi has compacted yet, so
    which order the real one uses is not known.
  - **The line under the box** (port slice 6). The line prints
    what the program says about itself, joined with " · ":
    context used, cost, cache, Pi's pace, Codex's sandbox, Pi's
    extension statuses. The daemon keeps a Tendy's last facts,
    so the line is still there after a reload. A spent usage
    limit is the amber chip with a second line saying why and
    what Tend did; a warning ("seven-day limit 82% used") is a
    plain word, shown only in the conversation that heard it.
    Claude Code's rejected limit now reaches Tend as a refusal,
    which the rebuild did not read before. The leaf over the box
    reads "Compacting…" and stands still while a program
    compacts, and a compaction's row opens on the summary the
    program wrote (Claude Code and Pi; Codex gives none). Proved
    on the stand-ins and the old fixtures only. Pictures are in
    `.cache/app-shots/print-line/`.
  - **Commands in the box** (port slice 9). `/` opens a menu
    over the box: Tend's own rows first (`/compact`, `/model`,
    `/effort`), then the program's own commands, eight rows, ↑ ↓
    Tab Enter Esc. Tend's commands run only when they are the
    whole message. `/compact` asks the program to compact, each
    program its own way, and is refused in words while a turn
    runs, while an ask is open, or where the program cannot.
    `/reload` is offered only when the program lists it. `@`
    lists the other Tendies and inserts `@name`. A Tendy's name
    or id in a reply is a link that opens it. "Steer now" is
    hidden where the program cannot steer. Esc in the chat tray
    closes an open menu first, not the tray. Proved on the
    stand-ins and the old fixtures only. Pictures are in
    `.cache/app-shots/commands/`. Two changes of mine went in
    with it, each from a failing test first:
    - A compaction the program ends without saying its context
      was reset, or a program that exits while it compacts, left
      the Tendy on "Compacting…" for good, holding every send.
      A turn that ends, or the program's exit, now ends it.
      This is the old Tend's stuck compaction, which must not
      come back.
    - OpenCode's compaction hands its words over as the row's
      summary, as the old app made them the compaction's note;
      the builder's version dropped them.
- **Six reviewers read `next/` for the simplify and restructure
  passes you asked for**, and changed nothing: code written
  twice, needless complexity, wasted work, fixes at the wrong
  depth, and two who mapped the modules without seeing each
  other's notes. Their reports are in `.cache/simplify/`. The
  edge that hides the real world holds everywhere but one place.
  The fixes are in four slices that keep behaviour exactly the
  same, each proved by the existing tests left unedited: the
  program adapters (landed), small helpers written many times
  over (landed), the page and the view (landed), and what
  `compose.ts` knows that a module should own (landed).
- **Three things you asked for late on 19 November, beyond a
  cleanup that keeps behaviour:**
  - Landed: the data stream sends what changed, not the whole
    document.
  - Landed: the window's updater file in two.
  - Landed: the MCP proxy without a verb of its own in the
    SDK.
- **"Tend Gardens" 0.1.1 is installed on this Mac, beside the
  daily app** (20 November, 04:11, `bun run install:next` from
  the `brian/gardens` checkout). Open it from `/Applications`.
  No builder is at work.
  - **Checked:** the installer's own test stage passed all four
    groups on the commit it built; the update is signed with
    your key and verifies against the key the app carries; the
    app is in `/Applications`; launchd runs its daemon, which
    started in 39 ms and answers "ready" as build
    `0.1.1+c9f062b6efb7`; the server for updates answers on port
    5197 with that build's manifest. I opened the window once in
    the background: it started and held its connection to the
    daemon. Then I closed it. I did not see the window, so what
    it draws is yours to judge.
  - **The installed Tend was not touched:** its daemon is the
    same process as before the install, and nothing was written
    under `~/.config/tend`.
  - **The first real run found three faults in the installer,
    all fixed** in one commit under the release commit. The
    first try published nothing.
    - The build command's tests spelled `0.1.0`, so the
      installer's own bump to 0.1.1 failed five of them and its
      test stage refused the build. They read the version pin
      now.
    - The update server's launch agent named a program in the
      main checkout, which has no `next/` until this branch
      merges, so launchd restarted it 78 times. It runs the
      program of the checkout that published now; a new test
      failed on that first.
    - The command said "in the background" and held the terminal
      until the publish ended. It returns in three seconds now,
      as the old installer does.
  - **What follows from the second fix:** until `next/` is on
    main, the update server runs from the worktree
    `~/.t3/worktrees/tend/brian-gardens`, so that worktree has
    to stay. Run `bun run install:next` there for the next
    build.
  - **What the installer pushed:** the release commit to
    `brian/gardens`, and the tag `gardens-v0.1.1`. The tag
    started the Release and Gate workflows; neither ran a job
    (the billing stop) and no release was made. With billing
    back the Release workflow would refuse the tag, since it is
    not a version of the old app, and show as a failed run each
    time. Say if the workflows should skip `gardens-v` tags.
  - **Still not proved:** "Refresh to install" under a press
    (it needs a second build and the window open), and
    `bun run rollback:next`.
- **The old swap is carried, both halves, and run for real up to
  the press** (the Updates part of 16). What the old app does, which
  is what was carried: `install:local` builds a signed copy of
  the app into a folder that a small server on this Mac serves;
  the open window finds it, downloads it, test-runs the new
  daemon against your kept state, and asks the running daemon
  for a hold. The daemon waits until nothing is at work (or you
  press "Switch now"), the window replaces the app in place and
  restarts, and launchd starts the new daemon. The rebuild had
  none of that: its install stopped the daemon and asked you to
  quit the window first.
- **Every part of the port that did not wait for you is built
  and landed.** Signing in from Tend comes after the first
  install, as you ruled.
- **`backlog/gardens/composer-proposal.md` is rewritten** on the
  right base: part 1 is the port, part 2 the twelve things T3
  Code does past the old Tend, for after the QA.
- **The run-from-a-checkout step was stopped.** It ended in a
  command that printed steps for you to run on the devbox by
  hand, which is the shape you ruled out. Its builder had written
  nothing.
- **The old keys under `dev.tend` on your Mac are deleted**, on
  your word: the Rust port's update key and Android upload
  keystore from 5 November. Nothing in use read them. The folder
  is empty and is the rebuild's.
- **Not proved anywhere real, and the first real start will meet
  it:** no real machine has been reached over ssh, no real
  program has run on an account or in a real Tendy's work, no
  real MCP server has been called, and no build has been
  swapped in under a press. What has run for real: the install
  on this Mac (20 November), one turn each of Claude Code
  and Pi through a packed build in a scratch folder, and the
  swap up to the press (see "The swap ran for real").
- **`codex` and `opencode` come in before your QA, as ports**
  (your word of 19 November). The source is the old TypeScript
  that runs Codex and OpenCode today
  (`packages/tend/src/codex-transport.ts`, `programs/codex.ts`,
  `programs/opencode.ts`), not the Rust port. Codex first, on top
  of the live-replies work; then OpenCode. The earlier Codex
  builder had been writing fresh from the Rust port; what it left
  is kept outside the tree as something to take from, not as the
  base.
- **`codex` and `opencode` are built, on stand-ins only.** Both
  are gated through the program's own approval asks, which Tend's
  gate answers, so what the program never asks about is never
  shown to the gate: for Codex, commands it deems safe; for
  OpenCode, reads, searches, its own subagents and your own MCP
  servers. That is how the old app gates them. Everything you
  asked on 18 November is one list, Step 5 at the end of the
  plan, in your order.
- **The goal reviewer's first reading: the Rust port can go once
  three small things are done; the old version cannot go yet.** A
  fresh agent that built none of it read the whole rebuild
  (`goal-review.md` is its brief, `reviews/goal-review-1.md` its
  report). In short:
  - A rewrite, not a patch: no old word, no patch word, nothing
    that reads the old version's state. Three places bend a
    primitive: core names Home's role, the state file keeps a
    migration step nothing uses, and a link is opened from Home's
    side only.
  - It does not stand alone yet: the rebuild borrows the old
    tree's list of packages, its test setup and its checks.
  - You would lose things on the day the old one goes: fourteen
    things the installed Tend does are not built and were on no
    plan. You ruled the same day: build all of them but Ogidoc,
    the file explorer, the memory and disk checks around
    databases, the sample stations and a rollback command of its
    own. They are Step 6.
  - Stable is not shown yet: nothing has run on two real
    machines, on Pi, or with a real model behind Safety, and the
    acceptance run uses stand-in roles, not the ones that ship.
  It runs again as groups land, and once more as the gate before
  anything is deleted.
- **The two proposals are answered** (`proposals.md` beside this
  file: the Lead as your front end with the rules every prompt is
  held to, and forks). You agreed with every lean on 18 November;
  they are under "What you decided".
- **A push and a pull request's writes are proved on the real
  GitHub**, on the tend repository as you said. A program ran the
  `push` tool and the `pr` tool's own code over the daemon's own
  git: a scratch branch was pushed, squashed and pushed again
  under a lease; a scratch draft pull request was opened, read,
  commented on, given a progress comment that was then edited in
  place, renamed and closed. It ran twice, so two closed scratch
  pull requests stay on GitHub, #558 and #559, never merged, each
  with three comments; the scratch branch is gone. Not sent, ever:
  a merge, a ready, a review, a request for review.
- **A Tendy gets a database of its own, and its checkout is
  pointed at it** (the `databases` tool, both slices). A Builder's
  or a Fixer's Tendy asks; the database is built from the
  `supabase/` folder of its worktree on the machine it runs on;
  the checkout's env file gets the lines that point at it and the
  project's seed is run once; the Tendy is told when it is ready
  or why it failed. How a project's checkouts are pointed and
  seeded is one setting on its garden. Run against the real Docker
  and Supabase CLI on this Mac: built, pointed, seeded, stopped
  with its data kept, started again, removed with nothing left and
  the env file as it was.
- **A reviewer stands folded under the Tendy it reviews.** It is a
  Tendy under that one in the tree, ended and moved with it, and
  the app shows it only under that Tendy's line, behind the fold a
  garden has.
- **Safety's decisions and rules are settings on gardens now.**
  Chosen on the settings page, read down the gardens on both
  machines, and with the link down a Tendy is judged by what was
  last read. No decision lives in a tool's memory and no rules are
  read from a file path. A decision that is not one, or rules that
  are not rules, are refused where you type them, in words under
  the field.
- **The one interface between machines: all six steps are built,**
  with two things left open under them. Each machine runs and keeps
  what belongs to its own Tendies; there is one root and both
  machines hand the app the same tree and the same archive; a
  Tendy is started, restored and forgotten from either machine by
  the same calls; changes that can wait do so while the link is
  down and are applied once; Home keeps no note of what runs
  elsewhere; the app chooses the machine a new Tendy runs on and
  says what is last heard while a link is down; a tunnel asked for
  on either machine opens on the machine Home runs on. Left open:
  a tool that reads a setting gets no mark that the value is last
  read, and links are listed and pressed from Home's machine only.
- **Not proved anywhere real yet:** two machines (the devbox run
  comes last, with you present), a real model behind the Safety
  reviewer, and on a real pull request the presses that merge,
  mark ready, review or ask for review (the other writes were sent
  to two scratch pull requests on the tend repository).

## What is pending

### Decisions waiting on you

One, from the talk about your feedback list (nothing is built
on it):

1. **What a required end state looks like**, now that leaving a
   result is no longer voluntary. Part of it: a Tendy is not
   told when one of its Tendies finishes, so a Gardener only
   tidies when it is spoken to or mailed.

For the swap: I made the update hold need the app's credential
when I joined its halves. The old Tend took the hold with none.
Say if you want the old behaviour back.

Also yours to say: whether every role keeps the whole MCP proxy,
`mcp_proxy.call` included (see "What the MCP proxy leaves").

And for your Mac's setup, before the install: which model Pi's
rungs name here. Pi's LiteLLM key script is not on this Mac, so
a rung on a LiteLLM model fails; one on your ChatGPT sign-in
works (see "The first real programs ran under the rebuild").

### Waiting on you to unblock

- **The talk about your feedback list.** The list arrived on 19
  November (21 entries) and you asked to take it slowly: your
  ideas and mine first, then a design under which these problems
  cannot happen, not patches. What is settled so far is first
  under "What you decided". Late on 19 November you gave the
  word to install on this Mac for your QA once the builders have
  landed and the cleanup is done, so the install no longer waits
  for this talk. I still ask before the first connection to the
  devbox.
- **Two places where the rebuild repeats a problem on your
  list**, found while reading it and not fixed, because the fix
  belongs to the design we are talking about: leaving a result
  tells nobody (the tool's own text says so), and a start "at
  most once" is keyed by a word the Tendy makes up. I read only
  the tool texts and the state types for this; the rest of the
  list is not yet checked against the rebuild.

### Decided by you, not built yet

- **The rebuild is its own program, `dev.tend`, run beside the
  installed Tend with automations off** (18 November). Two
  daemons, two apps, nothing shared, no data carried over. Step 5,
  first group. The program, its window and the install command
  are built; the install itself waits for your word.
- **Main's newer features in the rebuild** (18 November). The
  rebase is done; what main gained that the rebuild lacks is Step
  5, second group.
- **Every prompt, skill and tool description short enough to read,
  and the Lead as a front end, never an orchestrator** (18
  November). Step 5, third group; proposal in `proposals.md`.
- **Work begins from the Tendy that already knows, by fork or by a
  change of role** (18 November, lower priority). Step 5, fourth
  group; proposal in `proposals.md`.
- **Giving a secret to the second machine from the app** (16
  November, machines). A Tendy there uses the secrets given on that
  machine, and the app can only give one to the machine it is
  connected to. Comes with calls addressed to a machine.

### Open points I have not settled

None blocks the work running now. Each is mine to design and yours to
weigh when it comes up.

- **What the two machines still answer differently.** From the
  second machine's app the list of linked machines is empty and its
  presses are refused, since a link is opened from Home's side; the
  app itself shows each link's state from both. The settings page
  shows Home's settings as last read, with this machine's own
  secrets, and now names the machine a secret is given on. What a
  tool publishes, and the calls that wait, are each machine's own
  by design. Everything else is the same from both.
- **What the program's extras leave.**
  - Only Pi sends widgets and says which commands are skills.
    Claude Code and OpenCode list commands without saying, so
    their menu has no skills line; Codex lists none.
  - Widgets are held in memory, as the facts under the box are:
    a restart of the daemon shows none until the program prints
    again.
  - A Tendy whose program died mid-turn shows as idle with
    "Continue" and no sentence saying why.
  - In a short pane, tall widgets leave little room for the
    conversation above them; each folds, and a long one scrolls.
  - One test failed once for the builder under load and never
    again ("with three machines, a linked daemon learns where
    Home runs": a write landed after its test removed the
    folder). Fixed since, in the test: it reads the folder
    after the daemons have stopped.
- **What the launch environment leaves.**
  - The launch builder reported that the old daemon, on the
    machine's own sign-in, pointed a resumed Claude Code at
    the folder its conversation was recorded under. Reading
    the old code showed what makes a resume work across
    accounts is something else: conversations are kept once.
    That is ported (see "A conversation resumes on whichever
    account runs it"), and with it the recorded folder is
    always your own home, so that line has nothing left to
    do and is not carried.
  - What an account's home already holds of its own, other
    than conversations, is kept as it is. The old daemon set
    such a file aside and linked yours in its place.
  - Two starts on one new account at the same instant can
    both try to make the same link, and one is then refused
    once. The old daemon queued them. An account's home is
    prepared when the account is added, so this needs a new
    file to appear in your own home between two such starts.
  - The old Pi wrapper script (`TEND_PI_PARENT_PATH`) is not
    carried: the rebuild starts Pi directly and has no wrapper
    on `PATH` to step over.
  - The plan and the older entries below still say "passes
    on" where they describe how things stood on the day they
    were written.
- **What accounts leave.**
  - A spent mark kept before this slice has no reason, and a
    daemon that finds one refuses to read its marks at all
    ("the models part … does not read"). Nothing is installed,
    so none exists, and I kept the field required rather than
    fill it in. Say if you want old marks read.
  - An account with a home of its own is signed in by you, with
    the program's own login run against that home; the row says
    where the home is. Signing in from Tend comes after the
    first install.
  - No real program ran on an account: what Claude Code is
    handed for an account's home is proved on the stand-in.
  - A linked machine's section that says "waiting" reads again
    when you open it again, not by itself when the link is back.
  - A linked machine's section offers the picks of Home's
    garden.
  - A zone for a daily reset is typed, as on the old page; a
    zone that is not one is refused in words.
  - The accounts builder ran `bun x prettier --version` once,
    against its rules. The package cache already held prettier
    from 16 November and no newer copy appeared, so I believe
    nothing was downloaded; I cannot prove no request was made.
- **What a machine out of reach and leaving leave.**
  - Why a machine is out of reach is kept in memory only. After
    the daemon restarts the banner waits its ten minutes again
    before it shows.
  - While a Tendy is being archived, a row under "Needs you"
    about it reads "a Tendy" until the daemon answers.
  - If Tend refuses the archive the Tendy comes back, but its
    tab stays closed.
  - The link's ten-minute timer on the second machine did
    nothing before this slice; it runs now.
  - Fixed on the way (the builder's): Home's watch for a linked
    machine's given files could start on a link that was down
    and sleep through its coming back; it now wakes when the
    link is back.
- **What the MCP proxy leaves** (it was called "proxied
  servers" until your comment of 19 November).
  - `mcp_proxy` is the only base tool so far. `tendy.peers`,
    `messages.mail` and `files.give` are picked by most roles
    and may be the next ones; a base tool is held whole, so a
    tool with actions only some roles should have would need
    splitting first. I moved none of them.
  - Every role now reaches every tool of every MCP server its
    machine is signed in to, the Reviewer too, whose own picks
    only read. That is what "all roles" means here, and it is
    wider than the old app, where a station had to be granted
    it. What stands between a Tendy and a call that changes
    something is Safety, as for any other tool's action; search
    and describe only read. Say if a role should be kept out.
  - The Safety reviewer is a role, so it lists the MCP proxy's
    three actions too. It cannot use them: the rule "The Safety
    reviewer answers checks and runs nothing else" refuses every
    call of its but its verdict.
  - A role can no longer be narrowed to one tool of one server
    (`proxied.call@notes.search`). With every role holding the
    whole tool that had no use left, so the `@` form is removed
    from the SDK.
  - A linked machine's MCP servers are on the page, in that
    machine's section (built with accounts).
  - A Tendy passes an MCP tool's arguments as JSON written out
    as text when it calls through `mcp_proxy.call`. A tool
    listed under its own name takes them plainly.
  - A server's row has no editor: to change its address or its
    pinned tools you remove it and add it again, and sign in
    again. A row says its pinned tools (mine; they were hidden).
    A signed-in server's row still cuts a long address; hover
    shows it whole.
  - The sign-in is kept in a file only you can read under the
    daemon's folder, as a secret you enter is. The old app's
    macOS keychain store is not ported.
  - The address a sign-in lands on is one nothing listens on:
    you copy it from the browser's bar and paste it. No real
    server's sign-in has been through this.
- **What a ladder's rules leave.**
  - A rung with no model of its own shows what it would start on
    in the same words as a chosen one ("work-pi · Opus X ·
    high"). On the page you cannot tell the two apart without
    opening the picker.
  - No real program has warned near a limit, been refused or
    been held here: all of it is proved on stand-ins.
  - The picture of the idle setting shows its old label,
    "Release". The retake failed after the rebase and I did not
    repair its harness.
  - A ladder kept before this slice has no Warning rule and is
    not read. Nothing is installed, so none exists.
- **What the picker's extras leave.**
  - If the daemon cannot be reached when the page loads, the
    page shows System until the window is next focused, even if
    you had chosen Dark.
  - A choice of appearance made in one window reaches another
    when that window is next focused or shown, not at once.
  - The note on a list's age does not change while the picker
    stays open: the page reads the list when the picker opens.
  - What a row says depends on the program: Pi's list gives
    route, price, sizes, reasoning and images; Codex's only
    images; OpenCode's only the route; Claude Code's nothing.
    This is read from the old parsers and fixtures, not from a
    real program.
  - The press under the box prints a model's id, not its name
    ("lab · opus-x · high"). It did so before this slice.
- **What notifications and the archive leave.**
  - No real notification has been posted, and the system's
    question about allowing them has not been seen: the tests
    stop at the window's own command. The first install shows
    both.
  - A Tendy counts as "on screen" when its tab is the one shown
    in a pane of the main window. A board in a window of its own
    is not counted, so a question from a Tendy you watch there
    still raises a notice in the main window.
  - A new question raises a corner notice even while Home's
    board shows it under "Needs you". The page does not know
    which regions a board holds.
  - "Read the whole" on a cut row of an ended Tendy on another
    machine may be refused as gone: that one call is not yet
    sent across for an ended Tendy.
  - A ⌘K history that cannot be read refuses its two calls and
    says why; it does not stop the daemon, as an unreadable
    list of asks does.
  - One test read a usage warning at a moment that could fall
    after the turn's end, and failed once in five of the
    builder's runs. It reads at settled points now (mine).
- **What review notes and mail rows leave.**
  - Pi's own numbered diff of an edit is read the way the old
    app read it, with no frame recorded from a real Pi to check
    against. If a real Pi sends it otherwise, its edits show
    without line numbers.
  - OpenCode's edits show no diff: it sends no old side.
  - A call held for a link and written to disk before this
    change is not read back. Nothing is installed, so none
    exists.
  - Nothing is drawn under an opened letter where the old stamp
    stood, and a notice cannot yet open a conversation at a
    letter (that comes with notifications).
- **What the file link and the four pieces leave.**
  - A link to a PDF or a picture opens in the editor too, not in
    its usual viewer (see the call below on why).
  - After a Pi or OpenCode compaction, a turn the program begins
    by itself before you or anyone sends it words is taken for
    the compaction and not counted. The fix is for each program
    to say whether its compaction runs a turn of its own; today
    Tend cannot tell Pi's order of events from Claude Code's.
  - A build after the first install cannot add to what is kept
    (the open point further down): the four pieces added two
    fields to a Tendy's record with no reading of the older
    shape, which is right only while nothing is installed.
- **What a Tendy giving you a file leaves.**
  - A download cut by a restart of the daemon shows as failed
    with "Retry"; it does not start again by itself, as in the
    old app.
  - While a file downloads the page asks for its progress every
    half second; the daemon does not push it.
  - Whether a second Mac of yours should also receive given
    files is not decided: today only the machine that dials
    downloads.
  - One test, "an approved Fixer's stacked draft stays a draft",
    failed for two builders under load and never in my runs or
    alone. It steps a fake clock on a 5 ms real wait. I have not
    changed it.
- **What going back to a message leaves.** The files of the
  message you go back to stay kept as sent and do not return to
  the box, as in the old app; the builder suggests returning
  them, which I have not built. A long message you sent while it
  went back, if the going back is then refused, returns to the
  box as its attached file and notice, not as the long text.
  Until a page has read the divider, a "load messages in this
  gap" line can show above it.
- **What the closed gaps between machines still leave.** A call
  cut while it ran is refused, never run twice; whether it applied
  is yours to look at, since "always once" would need every action
  to write its own mark. A daemon that dies outright in the middle
  of a tool's clean-up keeps no record of that one clean-up. On
  the machine that dials, "last heard" is the moment the link was
  found down, not the last byte that arrived. The first call
  across the link after something changed on the sending machine
  waits for the other machine to read the sender's list once,
  which is one more trip of the link in the other direction;
  calls while nothing changes wait for nothing. With three
  machines a linked machine still cannot act on a Tendy that
  runs on the other linked machine: such a call is refused in
  words that say to make it on the machine you sit at.
- **What a tool on the second machine can now make Home's machine
  do.** Run that tool's own actions there, in the tool's hand, with
  Home's settings and secrets, not judged again. The Tendy's call
  that led to it was judged on its own machine. So the second
  machine's copy of a tool's code decides the input of an action
  that runs on your Mac. It can run only what Home's copy of that
  tool declares. You ruled on 18 November: keep it as built.
- **One test hung once.** In the builder's first full run a test of
  the calls that wait ran ten minutes before giving up. It passed
  in every run since: ten times alone, three more full runs of the
  builder's and three of mine. Cause not found; I am watching for
  it.
- **A tool that reads a setting is not told it is last read.**
  The app now says so for a person; a tool on a machine whose link
  to Home is down gets the value as last read with no mark.
- **"Last heard" is forgotten when the daemon restarts.** The time
  a link was last connected is kept in memory only, so after a
  restart with the link still down the app says "not heard from
  yet" where it would have said "last heard 5m ago". You ruled on
  18 November: closed before the install (Step 5).
- **A second machine before it first hears from Home** shows no
  Tendy and says "This machine has not heard from Home yet". Its
  settings page is empty until then, so a secret cannot be given
  there before Home has connected once. After the first time it
  keeps what Home listed, across restarts.
- **What the mail slice left open.** Mail on the second machine to
  a Tendy at Home that its list does not hold yet is refused as
  unknown, where the courier used to queue it; the list lags a
  start by one read.
- **A change that lands late lands on the Tendy as it is then.** A
  rename that waited overwrites a rename made since; words that
  waited arrive after words said since; an end that waited ends a
  Tendy that may have new work. That is what "it waits" means, and
  the list with its drop is how you stop one. Four presses that
  name nothing of what they judge do not wait for that reason (see
  "Calls I made").
- **Applied once has two gaps, both narrow.** The machine that
  receives a call writes down that it applied it after the call ran.
  If its daemon dies between the two, or the call is cancelled or
  the daemon stopped while the call runs and the call finished all
  the same, the call is not written down and runs again when it is
  asked again. Closing that needs each procedure to take part. It
  holds across a lost answer and across a restart, which are the
  cases a link makes. You ruled on 18 November: closed before the
  install (Step 5).
- **A call that never returns on the other machine holds the queue
  for that machine**, until you drop it. Asking it again joins the
  one still running, so everything behind it waits. Dropping it
  stops it on the other machine and lets the rest go.
- **The whole list is read again on every change.** Every change on one machine makes
  the other read its whole list again and save it if it differs. A
  list with one Tendy is one to two kilobytes. Kept as it is; sending
  only what changed can come later if it is slow on a real link.
- **What a Tendy on the second machine no longer shares with Home.**
  Its tools remember on that machine, so two
  Builders on two machines no longer see each other's pull request
  claims; it uses the secrets given on that machine, and the app
  cannot give one there yet (that comes with calls addressed to a
  machine, step six); your saved Safety decisions are settings on
  gardens and read from both machines. Nothing real runs
  on a second machine today, so none of this breaks anything in use.
- **A test timed out once, not explained.** In one of a builder's full runs the
  test of stopping a running turn timed out after 5 s. It passed
  alone five times and in my three full runs after. Its code did not
  change today.
- **A build after the first install cannot add to what is
  kept.** A record is read exactly as it was written, and since
  18 November there is nothing that reads an older shape: a
  state kept by an earlier build is refused, naming the Tendy
  and the field. That is right today, with nothing installed.
  After the first install, the first update that adds a field
  to a Tendy's record would refuse your state. It needs a way to
  carry kept state forward before the second build is installed,
  not before the first.
- **Nothing checks a result's words for a secret.** A result's
  words already travel between machines, and with the four
  pieces every listener and tool that lists Tendies reads them.
  Tend has no check for a secret in words anywhere (mail and
  conversations are the same), so I built none here.
- **What the first workflow showed is missing from the pieces.**
  You ruled on 18 November: build all four (Step 5). Mapped, and
  their brief is written; what I decided in it is under the
  calls below.
  - A listener cannot tell that a turn ended, only that a Tendy rests.
    The loop waits for two looks in a row before it reminds a
    Reviewer. A count of turns on each Tendy would replace that.
  - Results are told apart by their time alone.
  - A list shows a result's label and time; its words take a second
    read.
  - With Safety reviewing, every read a Tendy makes itself goes to
    its reviewer, including reading a result. A role's own listeners
    are not reviewed.

### Not built yet, from the plan

Every open box of "The plan in detail", grouped by what it waits on.
The plan at the bottom has the full wording and everything built.

Being built now, in the order you gave on 18 November (Step 5 of
the plan has every box):

1. The rebuild as its own program, `dev.tend`. Built: its folder
   and names, automations off as a setting, the daemon as one
   file, the first connection, the set-up flow, a window of its
   own, and an install command that is never run without your
   word. Left: the gaps between machines, what the first workflow
   missed, Pi's one real turn, and the first real start.
2. What main gained that the rebuild lacks: five small ones, board
   comments that keep their history, Safety counting your comments
   and answers as your words, mail that lands alone or combined, a
   tool raising a secret or sign-in ask.
3. The prompts and the Lead: the defects first, then the facts a
   Lead needs kept as data, the Lead in place of the Gardener,
   every skill on one screen, and a page that shows the words a
   role's Tendy is handed.
4. Carrying what a Tendy knows: a start that is a fork, what a
   fork inherits, the same first request across launches, forks by
   default.

Before that, in this order (one interface between machines), all
built:

1. Mail as a call like the rest, in four parts: the runtime's door
   (built), each machine names its root to the other (built), mail
   itself with the list of calls that wait for the link (built), one
   leftover kind of caller deleted (built), a call asked twice is
   applied once (built), then every change waits and you see what
   is waiting, in three parts: an answer can say "it waits" (built),
   every change is kept with a list you can drop from (built), and
   the app shows the list (built). All of it is built.
2. Lists and data joined both ways, and the app working against
   either daemon. Built.
3. Settings read up the gardens across the link. Built, but for
   saying a value is last read.
4. Home's note, and what it kept for Tendies elsewhere, deleted.
   Built.
5. Calls addressed to a machine, and tunnels on your machine.
   Built: a tool runs its own action on a machine it names, and a
   tunnel opens on the machine Home runs on. A secret is given on
   its own machine and does not cross, as you ruled.

Then, in this order:

- Safety, what is left: your saved decisions and the rules as
  settings on gardens. Built, with a bad value refused where you
  type it.
- A reviewer shown folded under the Tendy it reviews. Built.

Skipped by your ruling of 17 November, not to be picked up:

- Claude Code recorded and replayed. The recording lane is built
  and no recording was made. Its adapter stays built and proved
  only by its own tests, never against a recording. The same
  holds for `codex` and `opencode`: their adapters are built
  (Step 6), their recordings are not made.

Not started, nothing blocks:

- `models`, second half: sign-in, Pi's catalog, trying a spent
  account again.
- Step 2 follow-ups: the storage line; asks undo; the reviewer's
  model rules; the palette's Recent across reloads. (A starter
  rules file is no longer needed: with no rules chosen every call
  goes to the reviewer.)
- A renderer for structured views and their presses (nothing draws
  one yet).
- The PR roles, what is left: a review of someone else's pull
  request.
- The `pr` tool's listener that keeps a pull request's rules.
- A garden naming a kept template as its board.
- The other roles the map names: Plan, Spec writer, Upkeep.
- A real tool in `next/tools` that listens or publishes.
- Comments, what is left: marks on a page, comments on a page of a
  Tendy on another machine, a proof in WebKit that a composer never
  scrolls the page, and what decisions 18 and 19 rule.
- A page that shows a daemon's health and log.
- The phone gateway (the plan names no step for it).
- The native shell pointed at the new wire.

Last, with you present:

- All eight scenarios against two real daemons, and the acceptance
  run on the Mac and the devbox. Automations off on that run, so no
  review or fix starts by itself: the old Tend still runs there.

After that:

- A new Home daemon taking over from a running one.
- Delete the old tree and the Rust port, and move `next/` to the
  root. Both done: #560 on 20 November, #561 on 21 November.

## Calls I made that you may want to overrule

- **The data stream names what changed by position, not by a
  key (19 November).** A line says "item 7 of the Tendies is
  now this". No list has to say what identifies its items, so
  none can be wrong about it; an insert at the front re-sends
  what moved, which is correct and only larger. What changed
  is found by comparing the text that would be sent, so no
  module has to say what it touched and a line cannot be
  stale. The cost I left: the daemon still builds the whole
  document once per change.
- **The MCP proxy provides its own tool (19 November, built).**
  The cost: a tool of your own could no longer
  call a signed-in MCP server through the SDK. Nothing does
  today.
- **The state writer has two doors (19 November).** The daemon
  opens the state as its build; `--prepare` and readers open
  it as no build, which keeps nothing. The builder left both
  rather than hand a build to fifty callers.
- **A program gets everything the daemon has (19 November).**
  This is the old daemon's behaviour, which you asked for. Two
  things follow that the rebuild's named lists had prevented,
  and both are true of the old Tend today.
  - Any variable in the daemon's environment reaches every
    program a Tendy runs, and so every command that program
    runs. Started by launchd, the daemon has little: your
    login shell's `PATH`, `HOME`, `USER`, `SHELL`, a temporary
    folder and the ssh agent's socket.
  - If `ANTHROPIC_API_KEY` is ever in the daemon's environment,
    Claude Code uses it in place of your subscription. launchd
    does not set it, so it is not there on your Mac today.
  - When Claude Code only lists its models, Tend's own two
    variables (the socket and the session's token) are left
    out, since no Tendy is running yet.
- **The swap, as it is being built (19 November).** It is the old
  system, carried. These are the only places it differs, each
  because Tend Gardens sits beside the old Tend or lives on a
  branch. Say if any of it is wrong.
  - It signs with the old app's key (`~/.tauri/tend.key`, read by
    the command as `install:local` reads it; no builder and no
    test reads it). The builds never leave this Mac.
  - Its own server, on port 5197 with its own launchd label; the
    old app's stays on 5198.
  - `install:local` builds only from the main checkout on `main`.
    Here it builds from a clean branch that is not behind origin,
    until `next/` is merged.
  - The version bump is committed as `chore(release): gardens
    <version>` and tagged `gardens-v<version>`, so neither meets
    the old app's, and the branch is pushed as `install:local`
    pushes `main`.
  - One command, `bun run install:next`: with nothing installed
    it puts the app in `/Applications` as it does today; after
    that it builds, publishes and tells the open window, which
    does the swap.
  - Not carried: the cutover floor (it exists for the phone).
  - Calls the builder made on the daemon's and the command's
    side, each yours to overrule:
    - The hold is asked for with no credential, on the daemon's
      own socket, as in the old Tend. Any program on the machine
      can ask Tend to hold new work; it cannot make the daemon
      stop. My lean is to ask for the app's credential there
      too when the two halves are joined.
    - While a hold stands, new Tendies are refused as well as
      new words. A Tendy that a listener starts in those
      seconds has its brief refused.
    - A Tendy waiting on your answer counts as at work, as in
      the old Tend, so a hold that waits for idle waits for
      your answer. "Switch now" does not.
    - A build placed, asked or started on a linked machine
      counts as work in progress.
    - The channel is its own app (`next/apps/channel/`), not
      part of the build.
    - The tests run before a publish are four groups (types,
      checks, the app, the daemon); only the groups whose
      folders changed since the last tested build run again.
    - The version goes up by a patch each time. A build from a
      checkout with changes is named "-dirty" and is never
      published.
    - No `bun install` before publishing; a checkout whose
      dependencies are a link into another checkout is refused.
    - The served file is named
      `Tend-Gardens-<version>-macos-arm64.app.tar.gz`.
  - Built after these two: rolling back to the previous build,
    and what a linked machine does when its build is newer than
    the Mac's.
- **The line under the box, as built (19 November).** Say if any
  of it is wrong.
  - The line prints everything the program says about itself, as
    the old one did: context used, cost, cache, Pi's pace,
    Codex's sandbox, Pi's extension statuses, joined with " · ".
  - Tokens per second only ever came from Pi in the old app, as
    "Pace". It stays Pi's alone; nothing times the other
    programs.
  - Changed: the daemon keeps a Tendy's last facts, so the line
    survives a reload. The old page lost them.
  - The program's status line is not in this slice. The old app
    never drew it under the box, only as the line on a board
    card; it comes with the program extras (slice 13).
  - A spent limit is drawn from what the models module already
    keeps, in the rebuild's words ("free again at", where the old
    app said "frees at"). A warning ("7-day limit 82% used") is
    shown only in the conversation that heard it, as before.
    "Signed out" waits for accounts.
  - "Compacting…" stands over the box while a program compacts,
    and a compaction's row opens on the program's summary where
    the program gives one (Claude Code and Pi; Codex gives none).
  - What it leaves: a spent limit's chip is gone after a daemon
    restart until the program is refused again, since refusals
    are held in memory; Pi is asked for its session stats at
    start and after every turn, as the old app did; the warning
    has no tooltip; and a long line wraps between two facts.
- **Review notes, mail rows and the program's extras, in the two
  briefs (19 November).** Both are built now; what changed in
  the building is in the two "as built" calls below. Say if any
  of it is wrong.
  - A diff in a tool's row, old: only Pi's edits, and only
    inside the Workers station's own view. Now: Tend's own row
    draws it, for Pi, Claude Code and Codex. Each program's
    adapter hands over the diff of its own edits; the page never
    looks at which program it was. OpenCode sends no old side,
    so its edits stay as they are today.
  - The old bar at the left of a hovered diff line does not
    come over, by your ruling on left-border accents.
  - A folded letter today most likely reads "Mail from name
    (id):" as its one line and not the letter (read from the
    code, not run). The builder proves it first and fixes it.
  - A letter waiting in the queue shows as "waiting" with "Steer
    now". It has no "Take back": it is not yours to withdraw.
  - A comment you leave on a Tendy's page arrives as a letter
    that names the page and the place, and a click opens the
    page at that thread, as before.
  - **Not ported: the stamp under an opened letter** ("via
    action · tags · message n"). Everything it named was a
    station's. Say if you want something there.
  - **Not ported here: opening a conversation scrolled to a
    letter.** Nothing called it but a station's view; it comes
    with notifications (slice 18), its first caller.
  - Pi's widgets are kept to 64 KiB for one Tendy, where the old
    app allowed 1 MiB and put off sending them when too large.
    The page reads them again on every change, so I kept the
    whole small. Say if your extensions print more.
  - "Continue" hands every program the words "Continue the
    interrupted work.", as the daemon already does after a
    restart. The old Codex began an empty turn instead.
  - "Continue" is also offered when the program ended in the
    middle of a turn, not only after your Stop.
  - **Not ported: "Revive" as its own press.** Words wake a
    resting Tendy, a turn cut by a restart is revived by the
    daemon, and a turn cut by the program ending is carried on
    by "Continue". Say if you want the press back.
  - **Not ported: the program's status line on a Tendy's row.**
    Nothing in either tree ever wrote it.
  - **Moved: "Waiting for an agent: free again at …"** goes with
    the ladder's policies in the settings slice (16). The line
    under the box already says when a spent limit is free again.
  - The skills line at the foot of the `/` menu: the adapter
    says which skills Tend gave the program; the page no longer
    matches folder names.
  - "Tend stopped during this turn. … or answers you first if
    you write." The rebuild seems to send the continue words
    before yours (read, not run); the builder proves it and
    makes your words come first.
- **The four pieces the first workflow missed, in the brief its
  builder has (19 November).** Being built; say if any of it is
  wrong.
  - "A result has a name of its own" is an id Tend gives each
    result when it is left. Nobody picks a name, and a Tendy
    still holds one result at a time; a new one replaces the one
    before. Several named results per Tendy would be a much
    larger change, and nothing reads them.
  - "A Tendy reads a result addressed to it without the
    reviewer" is: a Tendy reads the results, the peers and the
    listeners inside its reach without the reviewer (its own,
    its peers beside, the Tendies below). Your words on 18
    November were "its own results"; that alone would not cover
    the one case the loop has, a Reviewer reading its Builder's
    result. A result has no "for whom", and the Builder leaves
    its result before its Reviewer exists, so it could not name
    one. The reviewer is shown the call and never the words it
    returns, so reviewing the read protected nothing. Every
    other read still goes to the reviewer.
  - The count is of turns of work a Tendy has ended, whatever
    woke them and however they ended. A compaction alone does
    not count. A turn cut by the daemon dying counts once, when
    the turn it is revived with ends.
  - The words of a result reach every listener and tool that
    lists Tendies, on either machine. The app's own list keeps
    the label and time only: nothing on the page reads the
    words, and they would ride every list.
  - No reading of older kept state is written, as you ruled on
    18 November, since nothing is installed. See the open point
    on what that means after the first install.
  - A listener is still woken by its timer alone, every 30
    seconds for the loop. Waking it on a change is not built.
  - The Builder then reminds a Reviewer on the first look after
    its turn ended with no result, where today it waits for two
    looks in a row.
- **A Tendy gives you a file, as built (19 November).** Say if
  any of it is wrong.
  - Any Tendy may give any file its machine's user can read; the
    path is not held to its worktree. The file goes to you, and
    the Tendy gets back only the name and size, so it reads
    nothing it could not read before. With Safety reviewing, the
    give is judged like any call that changes something. An
    automated security check flagged this; I left it.
  - Every role's tool list gains `files.give`, except the Safety
    reviewer's.
  - The machine that downloads refuses a file that would leave
    it under the free-storage floor, and one listed as over
    1 GB. The old app checked neither; I added both.
  - "Download again" makes a second copy with " (2)" and never
    overwrites, as before.
- **Review notes and mail rows, as built (19 November).** Say
  if any of it is wrong.
  - A diff is drawn only for an edit that ended done. Pi's has
    line numbers when Pi hands its own diff, and the old and new
    text without numbers when it does not; Claude Code's has no
    numbers; Codex's has them.
  - The line you point at or have open is marked by an outline,
    not the old bar at its left.
  - Notes are refused by the daemon's own rule for a long
    message, which counts the draft as it is written to disk. A
    draft full of quotes or line breaks is refused a little
    before 16 KiB of typed text.
  - "Remove note N" is a glyph alone; a queued letter's "Steer
    now" sits on its own line.
  - A letter's row holds the letter's own words. The program
    still hears "Mail from <name>" before them.
  - Not built, as the brief said: the stamp under an opened
    letter, and "Station · Action by <name>".
- **The program's extras, as built (19 November).** Say if any
  of it is wrong.
  - If you write while a cut-off Tendy is still coming back, your
    words go alone. Before, Tend's "Continue the interrupted
    work." went first, ahead of yours.
  - "Continue" is offered only when nothing else is on the way:
    the box empty, no file attached, no question open, nothing
    sent or queued or waiting on a link.
  - Not ported, as the brief said: "Revive" as its own press and
    the status line on a Tendy's row.
- **Accounts, as built (19 November).** Say if any of it is
  wrong.
  - A program that takes no accounts (OpenCode) still shows the
    machine's own sign-in and says "opencode takes no accounts:
    it runs on the machine's own sign-in."
  - An account's home is in a folder of its program, so two
    programs' accounts with one name never share a folder.
  - A name is 1 to 80 letters, digits, - and _, starting with a
    letter or a digit; "own" is refused.
  - Removing an account in use removes it at once, as the old
    app did. A Tendy running on it keeps running; its next
    start on a rung that names it is refused in words that name
    the account.
  - Only the first rung's missing account refuses a start. A
    move between rungs passes a missing one over, and the rung
    says so in red on the page.
  - "tries again at …" is left off a spent account's line: it
    came from the timed probe, which comes with sign-in.
  - A pick now always says which sign-in it is on; a caller
    that leaves it out is refused.
  - A secret on a linked machine has no press and says "Entered
    on devbox itself; only whether each is entered reaches
    here."
- **A machine out of reach and leaving, as built (19
  November).** Say if any of it is wrong.
  - The causes a banner can give: "no connection could be
    opened", "it refused the connection: …", "its sign-in has
    run out", "it went silent: nothing came back within 15 s of
    a ping", "its daemon did not answer within 15 s", "no Tend
    daemon is running there", and on the second machine "it has
    not reached this machine again".
  - While a machine is away, the conversation's banner about it
    takes the place of "The connection dropped".
  - The Health page gives the same cause: "Out of reach since
    11:25 AM: no connection could be opened."
  - The banner is not drawn while the page itself has lost its
    own daemon: that line already says what is wrong.
- **A machine out of reach and leaving, in the brief (19
  November).** Built now; what changed in the building is in the
  call above.
  - The daemon already counts the ten minutes and knows the
    cause; nothing listened. The banner, "Try again now" and the
    two notes to the system ("is out of reach", "is back") come
    over as they were.
  - "Try again now" redials the machine its banner names. The
    old press redialed every machine.
  - A far Tendy's conversation says its machine is away, as
    before: "Reconnecting to …" for two minutes, then "… is
    unreachable" with "Retry". For a link that waits for a
    sign-in it says so and offers "Retry", not "Sign in": signing
    in from the app is its own piece of the plan.
  - Not ported: the window redialing at once when the Mac wakes
    or the network changes. Here the link redials by itself, at
    most 30 seconds apart.
  - An archived Tendy leaves the page at once with the Tendies
    that help it, and comes back if Tend refuses. A Tendy with
    live Tendies under it is still refused, as built; the old
    gardens daemon handed them to its parent instead. Say if you
    want that.
- **Accounts and proxied servers, in their two briefs (19
  November).** Both are built now; what changed in the building
  is in the calls above.
  - Signing in from Tend stays for after the first install, as
    you ruled. Until then an account you add with a home of its
    own is signed in by you, with the program's own login run
    against that home.
  - The machine's own sign-in is a row for every program. The
    old page showed it for Pi alone, because the old Tend never
    ran Claude Code or Codex on it; the rebuild runs every
    program on it today.
  - Claude Code gets to run on an account's home in this slice,
    proved on the stand-in only. Without it an account added for
    Claude Code could be chosen on a rung and never start.
  - A rung that names an account no longer on the machine is
    refused at launch, in words that name it. It never falls
    back to the machine's own sign-in.
  - Each linked machine gets a section in settings with its own
    settings and accounts. A secret on another machine still has
    no press to enter it from here, as in the old app.
  - Not ported with accounts: "Try it now", the timed probe of a
    spent account, and a sign-out raised as an ask. They come
    with sign-in.
  - A proxied server's sign-in is kept where the rebuild keeps a
    secret you enter, not in the macOS keychain, unless the
    rebuild's secrets already use the keychain.
  - Which Tendies may use proxied tools was a station's grant.
    You ruled on 19 November that every role holds it: see "The
    MCP proxy is a base tool".
  - Proved on a fake sign-in server on this machine only. No
    real server is asked anything.
- **Tabs and the Health page, as built (19 November).** Say if
  any of it is wrong.
  - The press to Health in settings sits in "This machine",
    "Health of every machine": the settings page has no list of
    machines to put it in.
  - "Close all" in a window with several panes closes that pane;
    in a single pane it leaves Home alone. A row of the menu
    that would change nothing is off.
  - A pane has no menu of its own, so none was added.
  - The report's line about the start itself is left out of
    "What went wrong": it only repeats the start times above it.
  - Not ported on a tab's menu: rename, archive and the other
    verbs of a session. They are on a Tendy's row.
- **Proxied servers, as built (19 November).** Say if any of it
  is wrong.
  - A server cannot be named "tend", "mcp_proxy" or as one of
    Tend's own tools, so an MCP tool's name never collides with
    a Tend tool's.
  - Removing a server signs it out. Changing its address makes
    its kept sign-in unusable, so you sign in again.
  - "Sign in again" on a signed-in server always asks the server
    afresh; a sign-in begun twice keeps only the second.
  - A proxied call that changes something goes through Safety
    like any other tool's action; search and describe only read.
  - Every Tendy is listed each server's pinned tools under
    their own names, beside search, describe and call.
- **A ladder's rules, as built (19 November).** Say if any of it
  is wrong.
  - The setting the old app called "Release" is labelled "Stop a
    rested Tendy's program" (mine). Its choices read "never" and
    "after N minutes idle".
  - Rested means all of: no turn open, nothing queued or being
    delivered, no question waiting on you, not held, and not in
    the middle of a switch, a compaction or a handoff.
  - "Go back on the next message" moves the Tendy back to its
    best free rung as soon as the refused turn's fallback turn
    has ended, so your next message already lands on the ladder.
  - After a handoff on a warning, the Tendy does not climb back
    to the warned account until a limit set on it after the
    warning has run out.
  - During a handoff you read Tend's request to the agent, the
    agent's handoff as an ordinary reply, and "Moved from X to
    Y. Y gets the handoff X wrote, not the whole history, with
    the next message." An empty handoff hands the whole
    conversation over and says so.
  - While a Tendy is held, the line under the box drops its
    "free again" time, so the time is said once, in "Waiting
    for an agent: …".
  - Fixed on the way: a refusal fallback on the same account as
    a rung never went back to the ladder.
  - Not ported, as the brief said: "Compact: from N% full".
- **The picker's extras, as built (19 November).** Say if any of
  it is wrong.
  - Recent models are one list for you on each machine's
    daemon, never sent to another machine. A pick of "the
    program's own choice" records nothing.
  - A change of model within one program also waits for the
    running turn, for every program, so the sentence about the
    next turn is always true. The old "Change programs after the
    current turn finishes." is not ported.
  - The search field has no clear press of its own; delete the
    words, or press a program. Escape still closes the picker.
  - The page draws nothing until the daemon has said which
    appearance is chosen, so it never shows the wrong one first.
  - Not ported, as the brief said: a row greyed with why it is
    refused, and the star for a station's default.
- **Tabs, health, the picker and a ladder's rules, in three
  briefs (19 November).** Tabs, health and the picker are built;
  the ladder's rules are handed back. Say if any of it is wrong.
  - The health page is new: the old app had none, and its grouped
    log was read only by the Upkeep station. It is a tab of its
    own, "Health", opened from the palette and from the machines
    on the settings page, and it shows every machine: the build,
    since when it runs, how long each phase of its start took,
    and what went wrong, newest first.
  - A tab gains its old menu: "Close tab", "Close others", "Close
    to the right", "Close all". A tab moved to a window of its
    own leaves the main window.
  - Recent models are kept by the daemon the page talks to, the
    last 5, as before; an entry is now a program and a model.
  - The picker does not read the list again every 30 seconds as
    the old one did: it shows when the list was read and "may be
    stale" after an hour.
  - A model's row shows its price, route, context size and the
    rest only when the program's own list says them. Tend names
    no model and invents no number.
  - A Tendy held because every rung is spent reads as held on its
    row too, not as idle, beside the old line in its
    conversation ("Waiting for an agent: free again at …").
  - A new ladder is not written until you choose each of its
    rules, as before; today the rebuild fills them in for you.
  - "Compact: from N% full" is not ported: a moved Tendy starts
    fresh here, so there is nothing carried to compact.
  - "Release" is ported though no parity row names it: a Tendy
    that rested 5, 15, 30 or 60 minutes has its program stopped
    and starts again on its next words. It starts at "never",
    which is today's behaviour.
- **Notifications and the archive, as built (19 November).**
  Say if any of it is wrong.
  - The line over the archive for a machine that is not
    connected reads "<machine> is not connected, so its archived
    Tendies may be missing or out of date." Home keeps the last
    list it heard, so the rows often still show; the brief's
    "are missing" was untrue on screen and I changed it.
  - The notice to the system is titled with the Tendy's name;
    its body is the question's first line, with "Waiting: "
    before it when the Tendy waits for you, cut at 1,000
    characters.
  - The window refuses a notice with no title, a title over 256
    characters or a body over 1,024, and drops control
    characters from both.
  - The page reads the ⌘K history once when it loads as well as
    on each open, so Recent leads the first time you open it.
  - "Clear all" deletes newest first, one row at a time.
- **Notifications and the archive, in the brief (19 November).**
  Built now; what changed in the building is in the call above.
  - "Open" on a notice opens the Tendy's conversation, where its
    question stands above the box. Several questions at once open
    Home's board, where "Needs you" lists them all (the old
    Questions page is that region now).
  - Only the main window notifies. A board in a window of its own
    raises nothing, or each window would.
  - The system notification goes through one command of the
    window's own, with the title and body checked, not through
    the notification plugin opened to the page. It posts with the
    same crate the old app used.
  - Opening a conversation at a given message is not ported. Only
    a station's own view used it; the old notice never did, and
    nothing in the rebuild would call it.
  - "Clear all" is the page deleting each archived Tendy in turn
    and gathering what each answered, not a new call in the
    daemon. What you see is the same: the confirmation, "Deleted
    N.", and one line per Tendy that could not be deleted.
  - A machine that is not connected gets its line over the
    archive ("its archived Tendies are missing"), with no
    "Retry": its list arrives by itself when the link is back.
  - Each archived row gains "Read", which opens the ended Tendy's
    conversation read-only with "Restore" where the box would be.
    The old app had no such thing; the parity map lists it.
  - What the palette ran before is kept by the daemon the page
    talks to (the last 500), never sent to another machine, as
    before.
  - Not ported: rows grouped under a station's plate.
- **A file link, as built (19 November).** Say if any of it is
  wrong.
  - A file link is never launched. The old app sent a link with
    no line number to the system opener, so a link a Tendy wrote
    to a `.command` or an `.app` would have run on your click,
    past Safety. Now every local file link opens in the editor
    (Cursor, VS Code, VS Code Insiders or VSCodium, the first
    installed), or in the text editor when none is installed.
    The cost: a PDF or a picture opens there too.
  - The notice for a file on another machine names the machine,
    not its ssh host.
  - On a board page, outside a conversation, a path stays a
    plain link, as in the old app.
- **The four pieces, as built (19 November).** Say if any of it
  is wrong.
  - A rule or a decision of yours on one of those reads still
    wins over the built-in "no reviewer" rule: an allow or a
    refuse is taken as written, and a rule that says "check"
    still sends the read to the reviewer. The builder's version
    let a "check" rule through; an automated security check
    caught it and I fixed it with two tests.
  - The words of a result ride the list every tool and role
    reads, for every Tendy, not only those in the reader's
    reach. No tool that ships hands a Tendy the words of a
    result out of its reach (`tendy.peers` and `tendy.result`
    both hold to reach). A tool you write could. The same check
    flagged it; holding the list itself to reach is the change
    if you want it.
  - A Reviewer started for an ask counts every turn it ends; one
    that already exists counts from its turns when it was mailed,
    or one more if a turn was running.
  - A Stop while a turn runs counts as a turn ended; a
    compaction alone does not.
- **Files a Tendy hands to you, in the two briefs (19
  November).** Both are built; what follows is what the briefs
  decided.
  - I split the slice in two, so each comes back small enough to
    read whole: a Tendy gives you a file (the card, the
    downloads, the list), then a file link in a reply that opens
    on the Tendy's machine.
  - Every program in the rebuild is already told to give you a
    file with `files.give` and never to name a path, and no such
    tool exists yet. A program that follows that today is
    refused. The first half makes it true.
  - The give is a tool, `files.give`, as mail is `messages.mail`.
    The SDK gains one function for it. Only a Tendy may give,
    as before.
  - The copy is kept on the Tendy's machine until the Tendy is
    forgotten. The old app dropped it when the session was
    archived; in the rebuild an ended Tendy's conversation can
    still be opened, so its "Download again" must still work.
  - A give that would leave that machine short of free space is
    refused in words. The old app did not check.
  - Files land in `~/Downloads/Tend/<the Tendy's name when it
    gave the file>/`. The folder was the call sign, and call
    signs are gone. A renamed Tendy's later files go to a folder
    under its new name.
  - Only the machine you sit at downloads, and it learns of new
    files the way the old app did, by a waiting call to each
    linked machine. The other way was to add it to the listing
    two machines exchange; I chose against it because another
    builder is changing that listing now.
  - "Downloads (n)" sits in a Tendy row's "More" menu and opens
    the same dialog as before. The rebuild's conversation has no
    menu of its own to hold it.
  - "Open" may only show a folder inside `~/Downloads/Tend`; the
    window refuses any other path.
  - Two guards the old app lacked: a file or folder name coming
    from another machine that would land outside
    `~/Downloads/Tend` is refused.
  - A file link opens through the ssh host you set for that
    machine, which `machines.links` will now answer. A link from
    a Tendy on a machine this one has no host for is refused in
    a notice and never opened as a file on your Mac.
  - With three machines, a Tendy on a machine yours has no link
    to cannot hand you a file; I asked the builder to say what
    its card shows, not to build a relay.
  - The phone is put off by your ruling, so the old read-only
    list for the phone does not come over.
- **Going back to a message, as built (19 November).** Say if
  any of it is wrong.
  - As the old app did, no program is asked to go back. The
    same program is started fresh and handed the rows before
    that message with your next words, under "Returned to an
    earlier message. Workspace files are unchanged."
  - Nothing is deleted. A divider row marks where you went
    back, and the rows after that point are no longer served to
    anyone: the page, a second window, a reload, ↑ in the box,
    the program. The old app moved to a new folder and dropped
    the old one later.
  - Changed: a draft that was in the box is stashed, where the
    old app replaced it.
  - Not needed: restoring a long message whole. In the rebuild
    a message of yours is never cut; a long one goes as an
    attached file.
  - As before: the files of the message you go back to do not
    come back into the box; everything after the point goes
    from view, mail, tool calls and a role-change note
    included; nothing else is undone (results left, the Tendy's
    role as it is now, its files on disk).
  - Only you can do it, and only while the Tendy is idle with
    no ask open and nothing queued or held.
  - Words sent while it goes back wait in the page and go after
    it, where the old app lost them.
- **The last two gaps between machines, as built (19
  November).** Say if any of it is wrong.
  - With three machines, the machine you sit at passes on where
    Home runs, so a linked machine that does not run Home knows
    it, refuses a second Home, and shows the tree. It does not
    pass calls on: a call about a Tendy on a machine this one
    has no link to is refused with "… only the machine you sit
    at links every machine, so ask it there". Your first release
    has two machines, so this is a guard, not a feature.
  - Every call between machines says how much its sender had
    listed, and the receiver answers after it has read that
    much. The other way was to read the sender's list before
    every call; I chose against it because it would read the
    list for every piece of an upload and every draft you type.
  - If the receiver cannot catch up within 10 seconds the call
    is refused with "… had not yet read what … changed before
    it sent …, so nothing was done: send it again". It is never
    judged on the older list.
  - The two machines change together (the first connection puts
    the same build on the other machine), so I carry no second
    version of what they say to each other. A call or a list in
    the older form is dropped as unreadable.
  - A machine's own calls (its health, its list, its live line)
    never wait.
- **Commands in the box, as built (19 November).** Say if any of
  it is wrong.
  - `/compact`, `/model` and `/effort` run only when they are the
    whole message, as before: `/compact keep the plan` goes to
    the program as words.
  - `/reload` is offered only when the program lists it, as
    before. Changed: it shows as your row in the conversation.
  - `@` lists the other Tendies by name and inserts `@name`,
    spaces included. Tendies have no call sign now.
  - A Tendy's name or id in a reply is a link. A name two
    Tendies share stays words. A click does what a click on that
    Tendy's row does; the old app opened it beside.
  - "Steer now" is hidden where the program cannot steer (Claude
    Code, OpenCode), which the queue slice left owing.
  - `/fork` is the next slice.
  - What it leaves: a ⌘ click on a name does what a click does,
    since the rebuild's board rows have no ⌘ click yet (the old
    app opened a tab); the old "reloading" notice is gone, since
    `/reload` now shows as your row; the chat tray sits further
    left while a notice shows at the foot of the page; and no
    real program has been asked to compact or to list its
    commands.
- **Three gaps between machines, as built (19 November).** Say if
  any of it is wrong.
  - A call cut while it ran on the other machine is never run
    again: it is answered with a refusal that says it may or may
    not have applied and to look before sending it again. That is
    "never twice", not "always once": once exactly would need
    every action to write its own mark, and is not built.
  - When a Tendy ends while the link is down, Tend keeps each
    tool's clean-up that did not finish and runs it again when
    the link returns. This is for every tool, not written for
    tunnels: the tunnels tool's clean-up is what closes them.
  - The time a link was last heard is written down.
  - Mine, past the brief: a call asked again while its first
    attempt still runs waits for it, where the builder refused it
    at once as cut off, which would have raised a false alarm
    after every short drop of the link. A kept clean-up that
    keeps failing is reported once per reason, not every time it
    is tried.
  - Left for a second brief, because both change what the
    machines list to each other: a call says how much its sender
    had listed; and with three machines, a linked machine learns
    where Home runs and refuses a second Home. A call from that
    third machine to Home through your Mac stays unbuilt.

- **The window, the launch agent and the install command, as
  built (19 November).** Say if any of it is wrong.
  - The window is a new, small shell of its own in `next/`, for
    the Mac only. It opens no port: the page asks the shell, and
    the shell talks to the daemon's socket and adds the
    credential, which the page never holds. It reaches the
    daemon's calls, its data stream and a Tendy's live line, and
    nothing else.
  - The app is "Tend Gardens" with its own identity
    (`dev.tend.gardens`); the daemon's folder stays `dev.tend`.
    It uses the old Tend's icon for now, so the two look alike
    in the Dock. A face of its own is your call.
  - A link opens in your browser. A tab moved to its own window
    becomes a real second window with the tab's name as its
    title.
  - The launch agent (`dev.tend.daemon`) is written by the
    install command, not by the app. It keeps the Mac's daemon
    running and starts it at login.
  - One command, `bun run install:next`: puts the app in
    Applications, writes the agent, starts it, and waits until
    the daemon answers with the build it just installed. It
    refuses while Tend Gardens is open. A second form removes
    the app and the agent and keeps your data. It never names
    the Tend you use today, and a test holds that.
  - Left out of this slice: updates by themselves, desktop
    notifications (port slice 18), the phone.
  - The install refuses in words: off an Apple silicon Mac;
    with no packed build of this checkout; while Tend Gardens is
    open ("Quit Tend Gardens first."); when the folder in
    Applications is not this app; when the old launch agent will
    not stop within ten seconds; and when the daemon does not
    answer within thirty seconds or answers as another build,
    with the end of its log.
  - Run from a checkout with a scratch folder, the window keeps
    its page data (appearance, stashes) apart from the installed
    app's.
  - When the daemon goes away the page now tries again after 1,
    2 and then every 3 seconds. It was 1, 2, 4, 8 and then every
    15, which left the window blank too long after an install
    restarts the daemon. This holds in a browser too.
  - A window the shell refuses to open says why on the page, as
    the browser's refusal does. The builder had left it in the
    console; I changed that.
  - Not proved in the real window, only in page tests and
    WebKit: typing, a link opening in your browser, a tab moved
    to its own window, and dropping a file on a conversation. I
    turned off the window's own handling of dropped files so the
    page's "Drop to attach" receives them; that is unproven
    until a real window is driven. Your QA is the first time
    these are seen for real.
  - A picture of the real window needs the Screen Recording
    permission for the program that runs me. Say if you want to
    give it; otherwise WebKit pictures stand in.
  - The full test run now needs the Rust toolchain: one tracer
    builds the window and the app (about a minute the first
    time in a checkout). Without `cargo` that one tracer fails
    in words.

- **The first release, as I am building it (18 November).**
  - Order: the daemon as one file, then the first connection
    copies and starts it, then the set-up flow, then the window,
    the launch agent and the install command. Nothing is
    installed on your Mac and no machine is connected to until
    all four pass against stand-ins, and you are told before the
    first real one of either.
  - One file with modes: the daemon, its helper and its isolated
    child are one program, compiled for the Mac and cross-compiled
    for Linux on the Mac. The roles and tools ship as files beside
    it, so hot reload stays.
  - The daemon's data is `dev.tend` itself, as you said. The
    copied program sits outside it on a second machine, at
    `~/.local/lib/dev.tend/<build>/`, so the daemon's rule about
    a folder holding files it did not write is untouched.
  - A compiled file carries its build name and refuses to be
    told another. A home folder so long that a socket's path
    would pass 104 bytes is refused in words at the start.
  - The roles and tools take the SDK from the running program,
    not from a file, whether Tend runs compiled or from source.
  - Your configuration: nothing is read from the installed Tend.
    The set-up flow fills in Claude Code and Pi from where they
    are on the chosen machine; they are used as they are already
    signed in there.
  - The machine is reached by plain `ssh <host>` from your ssh
    config, and the Linux file is copied over that same
    connection, again whenever the two builds differ.
  - The app's name in Applications is "Tend Gardens", as you
    chose.

- **The app's pages for programs (18 November).**
  - The picker is a centred overlay in all three places, as the
    palette is. Anchored under its press it ran off the bottom of
    the window in the spawn dialog and in settings.
  - The separate pin control under a conversation is gone: the
    picker is the one place a Tendy's route is chosen. The ladders
    come first in it, then the programs.
  - A program's path is still typed when you add it. Finding the
    programs installed on a machine is not built.
  - The press under a conversation names the model by its id until
    the picker is opened; the picker names it properly.
  - Seen and left: a settings group's small caption repeats the
    section's name in lower case ("programs" over "Programs").
    Every settings group does this; it is one fix for the page,
    not for these two.
- **Where Home runs, in the brief its builder gets (19
  November).** Today the daemon you sit at makes Home's Tendy by
  itself when it first starts, so Home can only run there.
  - Home's Tendy is started by you, once, on the machine you
    pick. A new daemon starts with no Home, and the app's first
    page asks "Where should Home run?". The set-up flow (ssh
    hosts, programs found) will extend that same page.
  - Which machines this Mac reaches becomes a setting of this
    Mac, not of Home. Otherwise a Mac whose Home runs on the
    devbox could not read its own list of machines.
  - Home's settings can be changed from the window when Home runs
    on the other machine. This overrules a narrowing I made on 17
    November ("a daemon answers no settings write about its own
    root from the other machine"); with Home on the devbox that
    rule would lock you out of Home's settings from your Mac. A
    secret still never crosses.
  - Moving Home to another machine after it is started is not
    built, and says so.
  - As built, three more things. With three machines, a linked
    machine does not learn that Home runs on another linked
    machine: a start sent through your Mac is refused, one sent
    straight to that machine's own socket is not. Still
    open: the set-up flow did not need it. It closes before the
    install, with the four gaps between machines. The
    tunnels tool opens on the machine Home runs on, which can be
    the linked one. And every row of the first page carries the
    machine icon: the builder gave "This machine" the house
    icon, which is the Home tab's and read as "Home is here"
    before you chose.
- **Long conversations (19 November).**
  - Tend now keeps the whole of a text it cuts, so "show the
    rest" can read it: up to 16 MiB a text, as the old app. I
    added a bound the builder had not: 256 MiB a conversation,
    past which the oldest are let go and their rows say so. The
    number is mine.
  - No "Load newer messages" press. The page always holds the
    newest row, so there is nothing newer to ask the daemon for.
  - The compaction divider does not open yet: no program hands
    Tend a summary through the contract. Pi reports one. It
    comes with slice 6, which carries usage and context size
    from the programs anyway.
  - A switch to another program shows two rows: "old → new" with
    why, and the note that the next program gets the history. I
    left both. They are written by two owners for two events (a
    route moved; a launch that starts a conversation fresh), and
    the second also happens with no route moved.
  - A start over bounds the 200-row window as a compaction does,
    as in the old app.
- **The set-up flow, as built (19 November).** The old app has
  no such flow, so this is new.
  - Your ssh hosts are read from `~/.ssh/config` (and the files
    it includes) only when the first page asks, by this Mac's
    daemon. Only the host names are kept and shown; patterns are
    left out.
  - Nothing connects until you press "Connect to X", and only
    that one host. A host connected by mistake can be let go
    from the same row.
  - After Home is started the page lists the programs it found
    on that machine by path. None is added without your press,
    since Tend prefers no program.
  - No test reads your real ssh configuration or opens a real
    connection: each names its own scratch home and uses the
    stand-in for ssh.
  - Bounds on the read, each said in a sentence on the page:
    256 KB a file, includes 8 deep, 32 files, 64 hosts. `Match`
    blocks are ignored, and an include by a pattern in a
    folder's name is not followed.
  - "Let go" is on every linked machine's row before Home is
    started, not only on the one this window connected.
  - A linked machine that is not connected can no longer be
    picked for Home: its press is off until it connects. Before
    this it could be pressed and the start waited.
  - A program you add takes its kind's name ("claude-code"); a
    second of the same kind on another machine is named
    "claude-code-devbox".
  - Every start of a linked machine's daemon now shows "asking
    X what it runs" for a moment, on the settings page too.
  - Two windows adding a host or a program at the same moment
    could lose one of the two: each reads the list, then writes
    it whole.
- **The box remembers, as built (19 November).**
  - ⌘↵ with no run live sends at once, like Enter.
  - What you sent, for ↑: the newest 100, and no more than 128
    KiB of them. The old app kept paging past that; the rebuild
    drops the oldest.
  - ⌥↑ and ⌥↓ start from the model's own default when the
    Tendy has no effort set, and go round at each end.
  - The stash is kept by the page (this browser), per Tendy.
    The draft is kept by the daemon.
  - A draft over 16 KiB is refused by the daemon and the page
    says the draft could not be saved. That changes with files
    (slice 4), where a message that long is sent as a file.
- **A program's own question, as built (19 November).**
  - One record: a program's question is an ask in the same
    keeper as a Tendy's own, answered to the program, not by
    mail.
  - A Tendy whose program asked reads as waiting on you while
    its turn runs.
  - You can dismiss a program's question. A Tendy's own ask
    still cannot be dismissed by you.
  - Words you say into the run dismiss that Tendy's open
    program questions, as in the old app; words queued for
    after do not.
  - Enter in the box answers the question when exactly one is
    open and it takes your own words.
  - The same card is drawn under what needs you and in the
    conversation, for a Tendy's own asks too.
  - The safety rule that refused a program's own question now
    lets it through with no review.
  - Changed from the old app: a switch or a start over is not
    refused while a question is open; the program's stop
    settles its questions.
  - Claude Code's part rests on the old app's recorded frames.
    Whether the real program still sends its question when the
    gate's hook sees the call first needs one real turn, which
    needs your word. The same holds for Pi's free text in two
    steps, for when Codex takes a question back, and for
    OpenCode's request names.
  - Any other tool Claude Code asks permission for is drawn as
    Allow or Deny, as in the old app. The card always shows the
    tool's name and what it would run or touch; the program's
    own description is only shown under it.
  - A hidden answer is never written down. If the Tendy's
    machine gives no answer, the answer is refused and says to
    send it again once the machine is linked, where any other
    answer would wait in the list.
  - Each way a question ends is said in words on a later call:
    answered, dismissed, taken back by the program, the turn
    ended or was stopped, the program ended, its deadline
    passed, Tend started again, or you said something to the
    Tendy instead.
  - Less than the old app: a field an MCP form marks optional
    must still be answered; Claude Code has no hidden
    questions; the header over a group of questions is not
    shown. Not built: one test of Pi's adapter as a whole and a
    tracer on Pi's stand-in; its pieces have their own tests.
  - A state document written before this change no longer
    reads. Nothing but scratch folders holds one.
- **Files, as built (19 November).**
  - A file belongs to one Tendy from the moment it is uploaded
    and is kept under that Tendy's folder on the machine it
    runs on. The old app kept one store per machine with
    claims.
  - A file goes when you take it off the box, when the Tendy is
    forgotten, and after 24 hours if never sent. A sent file
    stays as long as the Tendy is kept, and taking a sent file
    away is refused.
  - Uploads go in pieces of 1 MiB, not the old 8.
  - A machine keeps at most 2 GiB of files for all its Tendies
    together and refuses an upload that would leave less than
    1 GiB free on its disk, as the old app does. An upload
    nothing adds to for ten minutes is dropped.
  - The "Drop to attach" overlay has a solid border, by your
    ruling on dashed borders.
  - The note on an upload and the board file are not carried.
  - Less than the old app: the old daemon joined queued
    messages into one turn and stopped at a program's limits.
    The rebuild runs each queued message as its own turn, so it
    refuses, before queueing, a message over the program's
    limits (eight files, and four images under Claude Code).
  - Mine, added when I joined this with the program's own
    questions: with files in the box and one open question that
    takes words, Enter is refused with "This answer accepts text
    only. Remove the attachments before answering." An answer
    carries no files.
  - Conversations, drafts and held messages written before this
    change no longer read. Nothing but scratch folders holds
    any.
- **Keys and panes (19 November).**
  - ⌘\ opens the focused tab again in the new pane. The old app
    opened an empty pane there; gardens have no empty pane.
  - Each pane draws its own garden's Tendy and its "asks wait on
    you" bubble. In a short or narrow pane they sit over the
    content. Left as built; say if you want one per window.
  - Not carried, because gardens have no such thing: ⌥← and ⌥→,
    ⌘⇧B and B (the old sheet and places).
- **A stopped reply (19 November).** The old app wrote "aborted"
  under a reply you stopped. The rebuild already writes
  "Stopped." as a note there, so I left "aborted" out instead of
  saying it twice.
- **A queued message's presses (19 November).**
  - "Take back" is a new press on a queued row. The old app
    could take back one message but had no press for it.
  - "Steer now" shows on every queued row, also under Claude
    Code, which cannot be steered; there it answers with a
    refusal. Hiding it needs the page to know what a program can
    do, which is a later slice.
  - A message that is trying again says "Trying again…" under
    it. The old app showed only the clock.
- **OpenCode (19 November).**
  - Under the old gated configuration OpenCode asks Tend's gate
    before an edit, a command, a web fetch and anything outside
    its folder. It does not ask before a read, a search, a
    subagent of its own, or a tool of an MCP server you listed
    in your own OpenCode configuration. Carried as the old app
    has it; say if your own servers should be gated or dropped.
  - A question OpenCode asks that is not a permission ask is
    declined at once. The old app showed it to you to decline.
    It becomes a Tend ask with slice 22.
  - OpenCode takes no words into a running turn, so Tend holds
    what you send until the turn ends. The old app said it
    steered and sent an ordinary second prompt.
  - A route that names an effort level for OpenCode is refused:
    its model list has none.
  - Not carried, because the rebuild has no place for them yet:
    the old `agent` option, extra arguments, files other than
    images, the context size and cost OpenCode reports, its list
    of commands, `/compact`, and switching model in place.
- **Codex's gate, after an automated security review of its
  commit (19 November).** Three findings; one fixed, two left as
  the old app has them.
  - Fixed: a file change that also asks to write freely under a
    folder from then on is declined. Accepting it could have let
    later writes skip the ask, and so the gate.
  - Left: a command that asks for extra room for itself (the
    network, say) is still put to the gate as its command line
    and runs with that room if the gate allows it. Under Claude
    Code and Pi an allowed command runs with no sandbox at all,
    so this is no wider.
  - Left, and yours to overrule: Codex keeps the MCP servers of
    your own `~/.codex/config.toml`, as under the old Tend. Their
    tools run without Tend's gate seeing them. Claude Code under
    the rebuild gets Tend's server only. Say if Codex should too.
- **Codex, in the brief its builder gets (19 November).**
  - Its policy is the old app's gated config, carried as it is
    (`approval_policy="untrusted"` with the read-only sandbox).
    The gate is weaker than the other programs': it never sees a
    command Codex itself deems safe. The builder is to list which.
  - What the old transport reads and the rebuild has no place for
    yet (rate limits, the context window, a rerouted model,
    warnings, plans) is listed, not built in this slice: later
    port slices carry those for every program at once.
  - A resume Codex refuses starts fresh with Tend's history, as
    for every program, never a quiet new thread.
  - The env passed to Codex is your list on its entry, as for Pi.
  - Left out for now: forks and a version floor unless the old
    code has them, and relaunching Codex when Tend's tools change.
- **Picking a route (18 November).**
  - A picked route uses the program's own sign-in. Choosing an
    account comes with sign-in.
  - A pin on a ladder used to wait for the Tendy's next turn to
    end before it moved. Now a pin, a pick and an unpin all move
    it at once.
  - Unpinning is refused when no ladder in the garden serves the
    Tendy's role: it would be left with no route.
  - A change of role keeps the pin when the new role may take it,
    and now also keeps the Tendy on the pinned route. Before, the
    pin stayed and the route went back to the ladder's first rung.
- **Models kept by Tend (18 November).**
  - A route is not checked against the kept list. The program is
    the authority on what it takes and already says when it
    refuses a model; programs take more names than they list.
  - Tend asks with automations off too. The ask runs no turn and
    starts no Tendy, and without it nothing could be picked.
  - The ask is as bare as the installed Tend's: Claude Code in
    safe mode on a run that keeps no session, Pi with no session,
    no context files and no skills. The builder had left these
    flags out; I put them back, since without them an ask would
    load your hooks, plugins and skills every hour.
  - Pi does not say which levels a model takes, only whether it
    reasons and which top levels it maps. So Pi's five base level
    words are written in its adapter. Claude Code's levels are
    read per model from its own answer.
  - Three of Pi's field names were taken on trust (`reasoning`,
    `thinkingLevelMap`, the level word `max`). The real Pi's list
    read with them on 19 November: 76 models, levels differing by
    model.
  - One model that does not read makes the whole answer
    unavailable, and the last good list stays. The builder would
    drop only that model; I left it strict.
- **Hand-off (18 November).**
  - A Tendy asked to continue whose program ends before its first
    turn is started once more, fresh, with the history owed. This
    also happens when the program had sat idle and was killed for
    another reason: its own conversation may have been fine, and
    it gets Tend's thinner history in its place. I kept it because
    the other ways to tell the two apart are a time limit or a
    race, and either can leave a Tendy stuck. The fresh start runs
    no turn by itself, with automations off too.
  - The history is one fixed size, 256 KiB, newest first. Older
    rows are in a file in the run's own folder, `tend-history.md`,
    which the envelope names.
  - A role change's words and a hand-off can both be owed: the
    history goes first, then the words, then your message.
  - If the history file cannot be written, the hand-off stays
    owed: nothing is sent to the program without it.
  - Words that were sent to a program that ended before its turn
    are asked again of the fresh one, so they can appear twice in
    the history it reads.
- **Programs, first slice (18 November).**
  - Two settings to fill before anything starts: the list, then a
    ladder that names an entry. I did not make one listed program
    start things by itself: that would be Tend choosing. The
    spawn dialog naming a program directly comes with the app's
    side.
  - The builder converted older records when read and waited in a
    test for a name to arrive across the link. I took neither as
    done: both are being removed at the cause in the slice
    running now, with the state file's unused migration step.
  - On the settings page the two lists are edited as plain rows
    for now; a new program row starts empty and is refused until
    its kind and path are typed.
- **Who may clear a merge rule (18 November).** "The Tendy that
  started the setter" is the setter's direct starter, not every
  Tendy above it. A Tendy started beside another has the garden
  as its starter, so there it is the garden's Tendy that may
  clear, not the Tendy that asked for the start.
- **From the goal review's first reading (18 November).**
  - I checked its main findings against the code before writing
    them here: only Claude Code is wired into the daemon, the
    migration step is handed an empty list everywhere, core names
    the Gardener in five files, and a setting is written through
    the app's door only (so only you turn Safety down).
  - Programs, from the map. An entry of your list is: a name of
    your own, which adapter it uses, the machine it is installed
    on and where, and on or off. Its models and their effort
    levels are not yours to type: Tend asks the program and keeps
    the answer, as you ruled. The list is one setting
    read down the gardens and across the link like every other; a
    daemon uses the entries of its own machine. Adapters stay
    inside Tend, as T3 Code's drivers do, behind one module so
    they can become droppable code the day a third one is wanted.
  - A move to another program would lose the conversation today
    without a word: nothing records which program a conversation
    belongs to. As you ruled, hand-off is built first, so the move
    carries Tend's own history across from the day it is allowed;
    there is no stage where it is refused.
  - Hand-off, from its map. It is not a new mechanism: when a
    launch cannot continue the program's own conversation, it
    starts fresh and Tend's own history goes ahead of the next
    turn, once, through the slot that already carries a notice.
    Code writes it from Tend's rows; the Tendy that is leaving is
    not asked to write a summary. It carries less than the old
    version's did, because the rebuild keeps a tool call's name
    and outcome but not what it was handed or answered.
  - What is carried is bounded by one fixed size, newest first.
    What does not fit is left as a file the Tendy is told it can
    read, not a new tool.
  - A program's models: one more thing each adapter answers (its
    models, each with its effort levels and which is usual). The
    daemon keeps the answer for each entry on each machine, asks
    again at start, every hour and when the entry changes, and
    sends it across the link. Nobody adds a model by hand.
  - Asking Pi for its models can be proved only on the stand-in:
    its six recordings hold no such exchange, and I record none
    with a real program without your word.
  - "Programs are totally configurable, like T3 Code" I read as:
    you list the programs you use, each one an adapter Tend has
    plus where it is found and how it is set up; a Tendy's model
    route names one of them; Tend ships no list and prefers none,
    and with none listed it says so and starts nothing.
  - The `codex` and `opencode` adapters are written from the old
    version's own and from T3 Code's, and proved by the shared
    suite and a stand-in each. With no recording and no real run,
    by your ruling of 17 November, neither is known to work
    against the real program until you run one.
  - How a board is alive without scripts: a region is one of
    Tend's own components (ten today: the Tendies list, what
    needs you, a bound list, the conversation and so on) bound to
    a source of data, and the board's template is only that
    pairing. The app draws the component and fills it as the data
    changes; a tool publishes values and a region shows them with
    no code of the Tendy's. A page a Tendy writes is a different
    thing: a still document.
  - The three places that bend a primitive are fixed in the
    branch, not deferred: the unused migration step is deleted;
    which role Home's Tendy wears becomes a choice read by core,
    not a name in core (with the Lead); a link opened from either
    machine stays the open point it was.
  - Seven checks the reviewer named go into code, so that part of
    the review is never needed again.
- **What you asked on 18 November.**
  - The goal reviewer is an agent on Opus given only the goal and
    the code, never my conclusions. Wherever one of its answers
    can be held by a check in code from then on, I turn it into
    one, so the reviewer is not needed for that part again. It
    does not judge "proven stable"; it lists what the proof rests
    on. That judgement stays yours.
  - The rebase added one commit to each of the two lower branches.
    #554 had two type errors and five failing tests before the
    rebase as well; one commit on it fixes them. On #555 main's
    newer tests met the Tendy store; one commit fixes those. Both
    are test and type fixes, with one line of code in a station's
    ask.
  - In the state file's list of versions, main's new step (mail one
    by one) stands before the gardens' steps. A state file written
    by an earlier build of these branches would be read wrongly.
    No such build was ever installed, so no such file exists
    outside tests.
  - The rebased #555 was tested whole before I replayed it over the
    fix on #554 and not again by itself after; the top branch,
    which holds all of it, was.
  - `dev.tend`: the daemon is still told one folder and nothing
    else. Your install is that folder being `dev.tend`'s. The
    guard names the installed Tend's four folders and refuses
    them.
  - Automations off is one setting read down the gardens, off
    unless you turn it on. Off means no listener runs (a Tendy's
    own included) and a Tendy cut off by a restart waits for you.
    The tests turn it on in one place.
  - Beside the installed app, the rebuild's app is a page in your
    browser first. A window of its own comes after, through the
    native shell with no port open.
  - Nothing is installed on your Mac or the devbox by me. The
    install step is prepared down to one command and waits for
    your word.
  - The Lead is a role like any other, Home's own Tendy unless you
    choose another, and it replaces today's Gardener. What waits
    on you is a list on Home's board filled by code, with no model
    behind it.
  - A fork is one more input on the call that starts a Tendy, not
    a new kind of thing. A Builder's own Reviewer and Safety's
    reviewer never fork.
  - Pull request 557's own branch is left alone; its idea is
    carried over, not its code.
- **The proof on the tend repository (18 November).**
  - It ran twice, so it left two closed scratch pull requests,
    #558 and #559. The first run did everything it was to prove
    and then could not delete its scratch branch: the program ran
    that one git command outside a repository. I deleted the
    branch, fixed the program and ran it again so that it was seen
    to end clean. Say so and I ask you before any further run.
  - While each was open (under a minute) the old Tend's stations
    could have seen a new open pull request under your account. I
    did not check whether they did.
  - A garden's repository must be an ssh address for a push to
    work. Git is handed only where programs are found and your
    home folder, and its stored sign-in for https is switched off,
    so an https address cannot sign in. Nothing says so in the app
    where the address is typed.
  - Two hardenings of the `databases` tool from the security
    review of its second slice: the seed is no longer handed the
    Docker variables, and removing a lease leaves an env file
    alone when it no longer holds the tool's block.
- **The `databases` tool (both slices built 18 November).**
  The old Pantry was two modules with shared databases, template
  volumes, three slots per agent, memory and disk checks, a fake
  storage service and an env file written into the checkout. I am
  not carrying it over whole. Calls in how:
  - One database per Tendy, built from the `supabase/` folder of
    the worktree it works in, on the machine it runs on. No
    sharing, no slots.
  - Asking records what is wanted and a listener builds it, since
    a tool's call is cut off after a minute and a build takes
    several. The Tendy is told when it is ready or failed.
  - One left unused for two hours is stopped with its data kept,
    and the same Tendy asking again gets it back. It is removed
    when its Tendy ends; there is no day-long keep.
  - When as many run as the limit allows, a new one waits. Nothing
    stops another Tendy's database to make room.
  - Where it keeps its folders is a setting with no default, so the
    tool refuses until you choose one.
  - Every program it runs has a time limit fixed in the code: 15
    minutes for a start, 3 for a stop, 1 for anything else. One
    that runs over is stopped and the lease says so. They are not
    settings.
  - The Tendy is told by mail from its own listener, so the mail
    reads as coming from itself. Nothing else can speak to a Tendy
    from a tool's listener today.
  - A removal that fails when its Tendy ends is tried again by
    the next look of any other Tendy that can ask for a database.
    With no such Tendy alive, it waits for one.
  - The old check that the Supabase CLI is new enough is dropped;
    an older one fails at the start with its own words.
  - How a project's checkouts are pointed and seeded is one
    setting, chosen on the project's garden: the env file, its
    lines, the seed command, and what the seed needs. With none
    chosen nothing is written and nothing is seeded. The old tool
    had the monorepo's keys and seed command in its code.
  - The tool keeps one marked block at the end of the env file and
    touches no other line. Lines of yours that set the same names
    stay, and the block wins because it comes last. The old tool
    rewrote your lines and restored them from a saved copy.
  - A seed that fails is not run again: the lease fails with the
    seed's words, and asking again builds from nothing. The old
    tool tried once more. The seed's time limit is 10 minutes.
  - A build cut off before its seed finished is built again from
    nothing, so no database is ever handed over half seeded.
  - A `supabase/config.toml` that keeps a project name or a port
    where the tool cannot move it (a quoted key, an inline table)
    is refused, saying how to write it; so is a `supabase` folder
    or an env file that is a link. Both came from the automated
    security review of the first slice: without them a Tendy could
    have pointed the tool at another Tendy's database, or had it
    read a file outside its worktree.
  - **Choosing a seed lets a Tendy run code that Safety does not
    judge.** The seed command is yours, but what it runs (a script
    in the Tendy's own worktree) is the Tendy's, and the tool runs
    it as the daemon's user when the Tendy asks for a database.
    The old tool did the same. I kept it in code because seeding
    once is something code can decide. The other way is to have
    the Tendy run the seed itself, as a command Safety judges; say
    so and I change it.
  - Records the first slice kept are not read by the second. Nothing
    is installed, so there is nothing to carry over.
  - Not planned: template volumes (every build runs every
    migration, so it is slower than the old one), the fake storage
    service, memory and disk checks, removing Docker stacks that no
    record names.

- **Reviewers folded under their Tendy (built 18 November).**
  Three calls in how:
  - A reviewer becomes a Tendy under the one it reviews, in the
    tree itself and not only in how the app draws it. You said
    "started implicitly beside it" on 16 November; today it is a
    sibling of the Tendy it reviews, except Home's, which is already
    under Home. Under it, one rule covers both, the reviewer ends
    and moves with its Tendy, and nothing new has to record whom it
    reviews. The reviewed Tendy still cannot see, mail or end it.
  - The app shows a reviewer only under its Tendy's line, behind
    the same fold a garden has: folded until you open it or it
    needs you, and a folded line takes the most pressing state under
    it. It has no mark in a garden's cluster and no section on the
    settings page.
  - A Tendy's reviewer is not drawn on that Tendy's own board, so
    Home's reviewer is reached from the jump list alone.
  - A tool that supervises a whole garden, if one ever has
    helpers, starts them under the garden it stands over and not
    under the Tendy that made the call. No real tool does; Safety
    stands over one Tendy.

- **Safety's decisions and rules as settings (built 17 November).**
  Five calls in how:
  - The rules become a setting's value, not a path to a file. A
    path is read from the disk of the machine that judges, so a
    Tendy on the devbox read Home's path on the devbox's disk, and
    "uses what it last read" could not hold. The cost: Tend no
    longer follows edits to the rules file you share with Pi. You
    paste the file's contents into Home's settings once, and edit
    them there after. The repository's own file in a worktree is
    still read and still only tightens.
  - With no rules chosen, the rules are empty and every call goes
    to the reviewer, where today every call is refused until a
    file is chosen. No starter set of rules is written.
  - A decision holds in the garden it is saved on and every garden
    inside it. Its own "scope" goes: a garden is a project, so the
    project and garden scopes are the garden it is saved on. It
    can still be narrowed to one role.
  - A decision saved in a Tendy's section holds for the Tendies it
    starts, like every setting but one: turning Safety down is read
    at the Tendy itself. I did not change either.
  - You add, edit and remove decisions on the settings page, as
    rows of a list. Saving one straight from a call Safety refused
    is not built; nothing in the app shows refused calls yet.
  - A decision is still typed as JSON, starting from an empty one.
    A form with a field per part and a date picker is not built.
  - A tool that declares a setting now has to say what the setting
    accepts, and a setting whose own default it would refuse stops
    the tool from loading. Every other setting accepts anything, as
    before; the repository settings and the linked machines keep
    their checks where they were.

- **Step 6 (built 17 November): how a tunnel reaches your
  machine.** You said the machine you sit at is reached through
  the same interface and a tunnel opens there that way. Three calls
  in how:
  - A tunnel opens on the machine Home's Tendy runs on, since that
    is where you sit in every arrangement planned. If Home ever
    runs on the devbox, this needs a setting that names your
    machine; none is built.
  - The one new thing a tool can do across machines is run one of
    its own actions on a machine it names, in the tool's own hand.
    The Tendy's call is judged once, on the machine the Tendy runs
    on, and not again on the other. The other ways were to let a
    tool run any program on another machine (too much: a tool on
    the devbox could read what is on your Mac) or to add a call
    only for tunnels (a tool's concern in Tend's own table).
  - A secret is not given across the link, as you ruled, so nothing
    is built for it: you give a secret from the app connected to
    that machine's daemon, and the settings page names the
    machine. How you open the app against the devbox's daemon is
    for the devbox run.
  - Links are still listed and pressed only from Home's machine: a
    link is opened from Home's side, so the second machine has
    nothing to press. The app shows each link's state from both.
  - A tool is told that a Tendy ended only on the machine that
    Tendy ran on. Before, both machines told every tool, so each
    clean-up ran twice.

- **One root across machines (built 17 November).** From your line
  that "Home on the devbox" only means the root Tendy runs there:
  the tree has one root and it runs on one machine. The daemon on
  the other machine makes no root of its own. The other way was to
  keep a root per machine and show the second machine's as a garden
  inside Home; I did not take it, since that makes a garden the
  place of a machine instead of a project.
  What it changes for the second machine's reach at Home: until now
  Home answered the second machine nothing about its root. For the
  app to work from either machine, the second machine can now, as
  you, speak to Home's root Tendy, answer its asks, comment on its
  pages and change its board, as it already can for every other
  Tendy at Home. Still closed: writing Home's own settings (which
  machines are linked, and what is chosen for all of Home) and
  every secret.
  Not in this part: from the second machine's app you can start a
  Tendy only under one that machine runs. Starting under Home or one
  of Home's from there comes with step 5.

- Which changes wait while the link is down. You ruled that a
  change waits. Built so that these wait: words said to a Tendy,
  ending it, its role, its name, moving it, pinning its model, a
  setting, proposing or dropping one board change, an answer to an
  ask, comments, and mail. And that these do not, and are refused
  in words: stopping or resuming a turn (they act on the turn
  running now, and a stop that lands minutes later stops another
  turn); starting a conversation over (it would wipe what was said
  since); keeping or dropping a name a Tendy proposed, and
  discarding or locking a board's proposals (each says "whatever is
  proposed now", so landing late it could take a name or proposals
  you never saw). Starting, restoring and forgetting a Tendy on the
  other machine also stay refused until a later step moves them.
- What you see of a change that waits: one list of what waits, each
  with what it is, for which machine and since when, and you can
  drop one. A change of yours refused when it lands late stays in
  that list, marked with why, until you drop it. One refused that a
  Tendy made is told to that Tendy as mail from Tend. The list is
  in the app's data now; the app will draw it in "Needs you", with
  a count on the Tendy's row.
- At most 256 changes wait for one machine. Past that a new one is
  refused in words; nothing old is dropped to make room.
- Words said to a Tendy while its role is being changed wait for the
  change, then go to the new role's program. The other way was to let
  them through to the old program, as a turn already running is.
- Each machine believes what the other lists about the Tendies it
  runs. Home's note of what it placed is gone.
- A daemon answers the other only about a Tendy it hosts, and until
  boards, pages and comments move, Home answers those for every Tendy
  from either machine's socket.
- Safety's first slice is built before the third slice of the one
  interface, so that picks are never carried across the link.
- A supervising tool is over every role. "Only the roles that pick
  it" is not built, since nothing asks for it.
- The role named safety is deleted; what it ruled moves into the
  Safety tool unchanged. The reviewer's role stays.
- The third slice of step two is cut in two: what a machine keeps
  for its Tendies is shown by the other first, then the flip. So the
  app never loses a board or an ask between the two.
- Home shows a Tendy on the second machine with the role and garden
  that machine lists, no longer by Home's own note: the Tendy
  changes its own role there, and its own machine judges it.
- Home no longer keeps a Tendy off its list because Home never
  placed it. One the second machine lists is shown when it stands
  under something on Home's list, since Tendies there start their
  own children and reviewers. Only one that stands under nothing
  Home knows, or that Home placed on a different machine, is left
  out and reported. The earlier rule guarded Home against running
  calls for a made-up Tendy; Home runs none now.
- A Tendy's result, words included, is in the list a machine sends
  the other, so a Tendy at Home reads the result of one elsewhere
  from the last list read.
- A Tendy that the other machine names and that neither machine
  lists yet is believed to be that machine's: a Tendy just started
  there is not on a list for a moment, and refusing it would fail
  its first call across. Naming a Tendy nobody knows gains nothing:
  it holds no garden.
- What a tool publishes stays the machine's own for now: two machines
  publish under the same names, and joining them is not designed.
- Step two of the one interface is cut in four slices, with settings
  moved before tools and the gate, so that a daemon can read what the
  other keeps before it starts keeping it.
- Nobody ends a Reviewer but you, now by your decision.
- The garden decides who ends a Tendy, not who started it. A Tendy
  ends any Tendy inside its own garden, however deep and whoever
  started it there, and none outside it. So a lead can clear its own
  garden without asking the Tendy in between. It never ends a Safety
  reviewer standing in its garden. The other reading of your answer
  was "only one it started itself, and only inside".
- The spawn dialog's Name is one line and the brief keeps the focus,
  since the brief is the one field a start needs.
- A Tendy is not told whether you kept or dropped the name it
  proposed.
- "The review approved" means the Reviewer inside Tend, not GitHub's
  reviews.
- The Fixer's role now holds the call that marks a pull request
  ready, because its listener calls it as the Fixer. So a Fixer's
  agent could call it too; the tool refuses on the same grounds, and
  the Fixer's skill tells it not to.
- A red check is not told by the listener that marks ready: the
  listener on what the pull request owes tells it.
- A pull request found closed or merged is not looked at again by the
  listener that marks ready, also if it is reopened later.
- A supervisor picked on one Tendy's own garden does not cover a
  Tendy it starts beside itself, which stands outside that garden.
  Home's Safety still covers it and the start itself is judged. I
  added nothing for it: Safety in every role removes picks on gardens.
- A result is not shown in the app yet. It is read across
  machines: a Tendy at Home reads the words of a result left on
  the devbox, as the devbox last listed them.
  (This line said the opposite until 19 November; the code and
  its test were right, the line was stale.)
- You, a supervisor and a tool read any Tendy's result; only a Tendy
  leaves one.
- The review loop, where I chose: the Builder asks for a review by
  leaving the result "ready for review", not by Tend watching GitHub;
  one Reviewer per Builder, kept across rounds; after three rounds no
  more start by themselves and the Builder is told; nobody is ended,
  the Reviewer rests until you end it.
- On approval the Builder is woken with the approval while still a
  Builder, then becomes a Fixer, and reads that its role changed on
  its next wake, not at once. Waking it only to say so costs a turn.
- A Tendy's pull request is the one its last result names by its
  link. Nothing else ties a Tendy to a pull request.
- Nothing limits a Fixer's rounds. A bot that reopens a thread or
  fails a check after every push wakes the Fixer once per new debt,
  two minutes apart at most, without end. The old app paused after
  three rounds answered only by bots.
- A result that names a pull request GitHub does not have tells the
  Fixer once that its listener was refused, then stays silent.
- Unlike the old app, a self-review can run a second and third round,
  and it does not include the simplify pass.
- The code of a listener a Tendy writes reaches only `call`, mail to
  its own Tendy (to wake it) and its own store. Anything more it does
  through a tool its role picks, so it is judged.
- That code has no operating-system sandbox around it, as in the old
  app. Code that got out of its realm would run as you, outside
  Safety. No way out is known. The option: a deny-everything sandbox
  around the child (no network, no file writes), which fits without
  changing anything else. Say if you want it built now.
- A Builder on another machine that changes its own role is refused
  ("no Tendy … is on the roster"); your change through Home works. I
  left it for the second-machine rebuild.
- A tool's own code can change its caller's role, or start a Tendy,
  without that step being judged: only the tool action the agent
  called is judged. So a role should pick only tools it trusts with
  that.
- A written listener whose call needs Safety's reviewer starts a
  review on every look that makes the call.
- Each look of a listener starts one short child process. Sixteen
  listeners a second apart would start sixteen a second for one Tendy.
- What a role's listener remembered before today is not carried over
  to its Tendy's own store.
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

## What landed, newest first

Everything built and checked, newest first. An entry that says Home
runs, judges or keeps something for a Tendy on another machine
describes what the flip of 17 November replaced.

- "next" leaves the commands and the cache folders (20 November,
  draft #561). Seven scripts in `package.json`, the lines the app,
  the daemon, the installer and the window print about them, and
  the constants `UPDATES`, `INSTALL_LOGS`, `SERVER_LOG`, `STAGE`
  (`apps/channel/src/index.ts`), `RECEIPTS`
  (`apps/channel/src/tests.ts`) and `BUILT_PAGE`
  (`apps/pack/src/app.ts`). The dev page reads
  `TEND_GARDENS_SOCKET` and `TEND_GARDENS_CREDENTIAL`.
  - Checked on the renamed tree: `bun run check-types`, `bun run
    check-deps`, `bun run test` (6,111 pass, none fail, 9 todo,
    370 files), `bun run test:shell` (122 pass), `bun run
    check:shell`, and `bun run build` from the commit, which wrote
    the app under `.cache/gardens/build`. Not run: an install.
- `next/` moves to the root (20 November, draft #561). `git mv` of
  the six folders; one `tsconfig.json`; `tooling/check-next.ts`
  becomes `tooling/check-tree.ts` and walks the six folders,
  leaving `apps/site` apart; `SOURCE_FOLDERS` in
  `apps/pack/src/index.ts` is the one list the build's dirty check
  and the installer's test groups read; every climb to the
  repository from a file is one folder shorter. The runtime
  check's hint names `scope/task.ts`. `docs/` is removed but for
  the two backlog convention files.
  - Checked: `bun run check-types` and `bun run check-deps`, again
    on the last code commit; `bun run test` (6,111 pass, none
    fail, 9 todo, 370 files); `bun run test:next-shell` (122 pass);
    `bun run check:next-shell`; `bun run build:next`. Not run: an
    install from the new layout.
- The old code leaves `main`, and the branch is merged (20
  November). Removed: `apps/daemon`, `apps/desktop`, `apps/mobile`,
  `apps/relay`, `apps/cli`, `packages/`, `native/`, `dioxus/`,
  `examples/`, `tests/`, `poc/`, all of `tooling/` but the three
  checks and the Bun version guard, the five workflows, and the
  agent files for the Rust app. Moved into `next/`: the icons
  (`next/native/shell/icons`) and the test preload
  (`next/apps/app/test-support/test-dom.ts`). The root
  `package.json` keeps 14 scripts and drops 15 packages nothing
  left imports. `tooling/check-runtime-ownership.ts` walks the one
  daemon and its allowances for the old one are gone.
  - Checked: `bun run check-types`, `bun run check-deps`, `bun run
    test` (6,111 pass, none fail, 9 todo, 370 files, one process),
    `bun run test:next-shell` (122 pass). Not run: a real build and
    install from the trimmed tree.
- The first real install, and what it found (20 November).
  `installServer` takes the checkout that published and names
  its `main.ts` as the server's program; the folder served and
  the server's log stay in the main checkout. The build
  command's tests build their expected name from `VERSION_PIN`.
  `next/apps/install/src/main.ts` exits once it has said where
  the log is.
  - Checked: a new test of a publish from a checkout beside the
    main one, red first; the tests of the channel, the build
    command and the installer, and the types. Then the real
    run: the installer's own stage ran the types, the checks,
    the page's tests and the daemon's tests on the commit it
    built, and wrote its receipt; the daemon answers "ready".
- The one branch and its pull request (20 November).
  `brian/gardens` is the three stacked branches rebased onto
  main at alpha.268, 985 commits, in draft #560 to main. Two
  conflicts in `packages/renderer/src/shell/palette-index.ts`,
  both keeping main's "each PR once" and the stack's own lines.
  One commit on top: `examples/stations/brian/lib/pr-station/
  io.ts` imports `savedDecisionsIn` from `reviewer-decisions`,
  where this branch keeps it.
  - Checked: the types of all four projects, the boundaries and
    the station rules clean; the whole suite 24,557 pass, none
    fail, 232 skipped, 27 todo, in 1,501 files. Rust not run
    again. `next/` is identical to `t3/gardens-next`.
- The four pieces the first workflow missed (19 November).
  `TendyResult` and `ResultMark` gain `id` (a `ResultId`, minted
  `r-<world id>`); the answer to leaving a result names it.
  `RosterEntry.result` is the whole result and `RosterEntry`
  gains `turns`; `TendyLine` and the listing two machines
  exchange carry `turns`, and the listing the whole result. The
  turn's `ended` event says whether it was work or a compaction
  Tend asked for, and only work counts. Safety gains the rule
  `reads-in-reach`. The testing garden gains `endTurn`. The
  Builder's store drops `review.quiet`, keeps ids where it kept
  times, and gains `review.askedTurns` and `review.before`. No
  reading of older kept state: an old record is refused naming
  the Tendy and the field.
  - Checked: 4,482 pass outside the app and 1,100 in the app, 37
    Rust tests, the checks and the Rust linter pass, in one run
    of mine over this and the file links together, rebased onto
    the branch.
- A file link opens on the Tendy's machine (19 November). The
  page decides what is a file (an absolute path under a known
  root, with a position, or with an extension) and which machine
  and host it opens on; `machines.links` answers each machine's
  ssh host; the window gains `open_machine_file`, which checks
  the path and the host and runs one fixed command.
  - Checked in the same run as the four pieces.
- A Tendy gives you a file (19 November). `tend.give(path,
  label)`, the tool `files.give`, a private copy under the
  Tendy's conversation folder, `files.given` (a waiting read) and
  `files.read` (pieces) in Tend's hand alone, a downloads module
  on the machine that dials, `downloads.list`, `.retry` and
  `.again` for the app, and the window's `reveal_download`. The
  world gains a ranged read, a bounded private copy and a
  placing that never overwrites.
  - Checked: my full run on the work rebased onto the branch had
    4,438 pass outside the app and one failure, a new test whose
    stand-in link predated the gaps change; fixed, and green
    alone with the types. 1,085 pass in the app, 24 Rust tests,
    the checks and the Rust linter pass.
- Accounts (19 November). Six calls are new, the person's alone
  and answered by the machine they name: `accounts.list`,
  `accounts.add`, `accounts.remove`, `accounts.schedule`,
  `settings.listOn` and `settings.writeOn`. A pick (`Picked`)
  gains a required `credential`; what a garden may pick lists
  each program's accounts. An adapter says which accounts its
  program takes (`takes`: a home, a key tag, none). A kept mark
  gains `reason`. An account's home is
  `<homes>/<program>/<name>`.
  - Checked: 4,641 pass outside the app and 1,272 in the app, the
    checks pass, in my run on the work rebased onto the branch.
- A machine out of reach, and leaving (19 November). A machine
  that is not connected says its `reach` ("trying", or "down" or
  "signedOut" with since when, the cause in words and whether
  ten minutes have passed) and whether a press may redial it.
  A link's down and signed-out states carry the cause. The
  downloads module's source gains `back`, which resolves when
  its machine's link connects again.
  - Checked: 4,621 pass outside the app and 1,255 in the app, the
    checks pass, in my run on the work rebased onto the branch.
- Proxied servers (19 November). In the SDK a role's `tools` is
  a list of picks: a call, or a call and one target
  (`proxied.call@notes.search`), admitted only when the call's
  `target` is that one. `Tend` gains `proxied` (search, describe,
  call). Four calls are new, the person's alone and answered by
  the machine they name: `proxied.list`, `proxied.signIn.begin`,
  `proxied.signIn.complete`, `proxied.signOut`. `proxied.servers`
  is a new machine setting (a name, an address, pinned tools).
  `SettingsPage` takes the machine it is on.
  - Checked: 4,615 pass outside the app and 1,230 in the app, the
    checks pass, in my run on the work rebased onto the branch.
- A ladder's rules (19 November). A ladder gains `onWarning`
  ("stay" or "handOff") and its refusal fallback gains `back`
  ("nextMessage" or "stay"), both required. The routing decision
  gains the event `warned` and the reasons `warned` and
  `returned`; a Tendy's standing keeps the account it was warned
  off. A Tendy's work gains the state `held` with its `until`,
  set where the hold is decided and read on every machine. A
  move takes what is handed over: the conversation, or a handoff
  the agent wrote. `models.release` is a new garden setting.
  - Checked: 4,589 pass outside the app and 1,225 in the app, the
    checks pass, in my run on the work rebased onto the branch.
- The picker's extras (19 November). A model offered gains what
  its program's list says of it, each null when the list does
  not say: `route`, `price` (in and out, per million), `context`,
  `output`, `reasoning`, `images`. Two calls are new, the
  person's alone and answered by the daemon the page talks to:
  `models.recents` and `models.recent`, over a new kept part
  `models/recents` (a program and a model, newest first, 5 at
  most). `appearance` is a declared setting of the machine, read
  and written by the calls its other machine settings use.
  - Checked: 4,566 pass outside the app and 1,217 in the app, the
    checks pass, in my run on the work rebased onto the branch.
- Tabs and the Health page (19 November). `daemon.report` now
  names a machine and is answered by it (it took nothing and was
  answered by the daemon called). What a tab can show gains
  `health`, and a kept layout reads it back. The kit's tab takes
  a menu, and a menu row gains a kind with a glyph, its keys and
  whether it is on.
  - Checked: 4,555 pass outside the app and 1,199 in the app, the
    checks pass, in my run on the work rebased onto the branch.
- Notifications and the archive (19 November). An archived line
  gains `machine`, in the call's answer and in what a linked
  machine lists. Two calls are new, both the person's alone and
  answered by the daemon the page talks to: `palette.history`
  and `palette.record`, over a new kept part `palette/runs` (the
  last 500 runs: a row, the words typed, when). An ended Tendy's
  conversation is read across the link (`tendies.transcript`
  goes to the machine that keeps the archive). The window gains
  its own `notify` command, allowed to the main window only.
  - Checked: 4,553 pass outside the app, 1,176 in the app, 42
    in the window's Rust, the checks pass, in my run on the work
    rebased onto the branch.
- Review notes and mail rows (19 November). The programs
  contract gains the event `tool-edits`: a call's file edits,
  each `numbered` or `unnumbered`, with its path and diff. A
  tool's row gains `edits` (the files, and whether they were
  cut to the bound). A mail row gains `about`: nothing, comments
  on a page's threads, or a reply on one. A delivery carries
  `letter` (the letter's words and what it is about, or none), a
  queued say carries who it is from and `about`, and `mail.send`
  takes `about`. A queued letter has an id and can be steered.
  A recording of a program reads edits back (mine, added on the
  rebase with its test).
  - Checked: 4,544 pass outside the app and 1,143 in the app, the
    checks pass, in my run on the work rebased onto the branch.
- The program's extras (19 November). The programs contract
  gains a `widget` event and each command says what it is
  (`tendSkill`, `ownSkill`, `command`, or `unsaid` when the
  program does not tell). What a Tendy's conversation is hosted
  with gains `widgets` and `interrupted`; a live Tendy's record
  keeps `interrupted`. `tendies.continue` is the person's alone,
  goes to the machine that runs the Tendy, and is refused while
  an ask is open, a turn runs, or nothing was interrupted.
  Widgets are bounded (64 of them, 64 KiB together) and a refused
  one is reported once.
  - Checked: 4,518 pass outside the app and 1,116 in the app, the
    checks pass, in my run on the work rebased onto the branch.
- Going back writes its divider last (19 November, my own
  review finding). The divider was written before the run ended
  and the program's resume token was dropped; if the record then
  could not be kept, or the daemon died in between, the
  conversation had gone back and the program still remembered
  what was cut. Now the order is start over's: the conversation
  rests, the run ends, the token is dropped, and only then is the
  divider written. A record that cannot be kept answers "did not
  go back to an earlier message: its run is stopped, but its
  record could not be kept", and the conversation stands whole.
  - Checked: a failing test first on each side (the Tendies and
    the turns), then 4,484 pass outside the app and 1,100 in the
    app, the checks pass.
- Going back to a message (19 November). `tendies.goBack {
  tendy, row }`, the person's alone, answered by the daemon that
  runs the Tendy, not kept while a link is down. A new row,
  `wentBack { before }`, and the transcript store alone decides
  which rows stand: every reader goes through it (pages either
  way across the cut, the cut-row read, the person's lines, the
  hand-off, the live line, which stands again on a new epoch so
  an open page drops what it held). Going back twice, and to
  before a row behind an older marker, hold. The run ends, the
  program's resume token is dropped, the Tendy is launched fresh
  with the hand-off reason `wentBack`, and the message's words
  are kept as its draft. On the page: the pencil, `/fork` and its
  list, "Restoring earlier message…", sends held during the wait,
  the stash, a refusal that returns rows, draft, words and files.
  A tracer with real processes goes back with the Claude Code
  stand-in and sees it relaunched without a resume token.
  - Checked: 4,374 pass outside the app and 1,062 in the app,
    the checks pass, on the work rebased onto the branch. The
    builder broke 24 guards on purpose; four passed at first and
    their tests were tightened.
- The last two gaps between machines (19 November). A call
  frame in either direction carries `listed: { instance,
  revision }`, the sender's daemon and its change count when it
  sent; the listing carries the same pair; the far end waits
  (`caughtUp`, at most 10 s on the injected clock) until the
  listing it keeps of the sender has reached that pair, asking
  for a read at once when a call arrives ahead, then judges the
  call. A machine's own procedures and a closed door never wait.
  A listing that comes back with only its pair moved is kept in
  memory and written nowhere. With three machines the dialing
  daemon relays the root's line and its garden settings in its
  listing (`relayed`), never back to the root's own machine and
  never a secret; a daemon that holds the root drops one and says
  so; the router refuses a call about a Tendy on a machine it has
  no link to. The acceptance harness and the compose tests gained
  a third daemon.
  - Checked: 4,350 pass outside the app and 1,050 in the app,
    the checks pass, on the work rebased onto the branch. The
    builder broke each guard on purpose and saw a test fail; two
    tests that had passed with their guard broken were tightened.
- One compaction of Pi's is one row (19 November). Mine. The Pi
  adapter read the same compaction's end twice when the RPC
  answer came before `compaction_end`.
  - Checked: 4,319 pass outside the app and 1,050 in the app,
    the checks pass.
- Commands in the box (19 November). The programs contract
  gains a `compact` call, `compact` among what a program can do,
  and a `commands` event with the program's own list. Claude Code
  is sent the words `/compact` and lists its commands in its
  `initialize` answer and when it says they changed; Pi takes the
  RPC `compact` and answers `get_commands`; Codex takes
  `thread/compact/start` and lists none; OpenCode takes a prompt
  of `/compact`, whose words become the summary, and lists with
  `available_commands_update`. `tendies.compact` is the person's
  alone, answered by the daemon that runs the Tendy, and not kept
  while a link is down. `tendies.hosting` gains `can: { steer,
  compact }` and `commands`. On the page: the `/` and `@` menus
  from the old surface, local commands on an exact match, the
  effort picker, names as links in prose and in backticked
  spans, the longest name first, a shared name left as words. A
  tracer with real processes reads the Claude Code stand-in's
  commands and compacts it. Mine: a compaction ends when the
  program's turn ends or it exits, and OpenCode's summary.
  - Checked: 4,318 pass outside the app and 1,050 in the app,
    the checks pass, on the work rebased onto the branch; two
    stale expectations corrected after the run and run again.
- The line under the box (19 November). The programs contract
  gains two events, a program's facts (`{ id, label, value }`,
  as the old transports' chips) and a limit warning, and
  `context-reset` carries `summary: string | null`. Each adapter
  builds its facts as its old transport did; the token and cost
  wording is ported once. Tend's Pi add-on notes when a reply
  started and ended, and the adapter turns that into "Pace" by
  the old rule (hidden under 50 output tokens or under a
  second); nothing in the daemon times a reply. The turns module
  keeps a Tendy's last facts and a warning until the second
  settle after it; the models module hands out the spent mark
  for the account a Tendy runs on; `tendies.hosting` serves
  `facts` and `limit`, answered by the daemon that runs the
  Tendy. Claude Code's rejected `rate_limit_event` and its error
  frames become `model-refused`. A working state's verb is
  `compacting` while the program compacts. A tracer with real
  processes has the Claude Code stand-in say its usage and
  compact, and reads the facts and the summary back.
  - Checked: 4,277 pass outside the app, 1,015 in the app, the
    checks pass, on the work rebased onto the branch.
- Three gaps between machines (19 November). `machines/applied`
  writes "began" before a call from another machine runs and its
  answer after, one file per sending machine and number, 256 ids
  kept; an id that began and has no answer is refused with one
  sentence naming the machine and is not run; a run still going
  is waited for. The runtime keeps each tool's `ended` hook that
  did not finish in a part of the state document of its own (at
  most 256, the oldest dropped with a report), and runs each
  again when a link connects, at start and on the waiting list's
  period, one at a time per tool and Tendy; nothing in core names
  tunnels. `machines/heard` keeps the time each link was last
  heard in a part beside the kept listings, written on each flip
  and dropped with the machine. Three fixes of mine: a call asked
  again while its first attempt runs waits for it; two links
  heard in the same moment both keep their time; and the state
  writer writes what was asked before it let go, where it refused
  it at stop.
  - Checked: 4,227 pass outside the app, 1,000 in the app, the
    checks pass, on the branch itself.
- Tend Gardens has a window of its own, a launch agent that keeps
  its daemon, and one install command (19 November). A Tauri 2
  shell for the Mac at `next/native/shell` with five commands: a
  call, the data stream, stopping a stream, a link opened
  outside (http, https and mailto only), and a board in a window
  of its own. It speaks HTTP over the daemon's socket, reads the
  app's credential again for every request, refuses a call whose
  name is not a plain name before anything is sent, and ends a
  stream whose line passes 64 MiB in words. A second client
  adapter passes the shared client contract over that bridge;
  the page's entry decides once between the shell's bindings and
  the browser's. Where the daemon is, is said once in
  TypeScript and written into the app as a file the shell reads.
  The pack makes `Tend Gardens.app`; the install module does
  every step through the injected world and was tested on a
  fake world and on real files under a scratch home, where a
  test holds that it never names the installed Tend's label or
  folders. A tracer with real processes packs the app, starts
  its daemon in a scratch folder, makes a call and reads the
  stream through the shell's bridge, stops the daemon, starts it
  and reads again. Two fixes of mine after it landed: a refused
  own window says why on the page, and that tracer builds the
  page it packs, where it failed in a fresh checkout.
  - Checked: 4,193 pass outside the app, 999 in the app (1,000
    after the fix), 17 Rust tests, clippy with no warning, the
    checks pass, on the work rebased onto the branch.
- Files given to a Tendy (19 November). `tendies.say` carries a
  list of files, never optional; four calls begin, add to, finish
  and discard an upload, each addressed to the daemon that runs
  the Tendy; the daemon keeps each file under its
  Tendy's folder with what it is and whether it was sent, bounds
  the store and the free disk, and sweeps what was never sent.
  A person row carries its files; Stop and take-back return
  them with the words. Each adapter hands files to its program
  the old transport's way and says its own limits. The page
  holds chips, the attaching state, paste, drop and the long
  message. A tracer with real processes uploads a file in pieces,
  sends it through the Claude Code stand-in, restarts the daemon
  and finds the row and the file still there. My addition when joining it
  with the program's own questions: an answer typed in the box
  takes no files.
  - Checked: 4,139 pass outside the app and 971 in the app, the
    four checks pass, on the work rebased onto the branch.
- A program's own question becomes a Tend ask (19 November).
  The programs contract gains an asked event, a taken-back
  event with its reason, and an answer call; each adapter
  spells them its program's way, ported from the old
  transports. The asks keeper holds a program's question in the
  same record as a Tendy's own, says who asked, answers to the
  program and never by mail, never writes hidden words, and
  settles the ask every way a question can end. One new call
  dismisses a program's question. One ask view is drawn in
  needs-you and in the conversation. A tracer with real
  processes asks through the Claude Code stand-in and answers
  it. Two fixes after the automated security review: a hidden
  answer is never kept for a link that is down, and a tool's
  permission card shows what it would run.
  - Checked: 4,101 pass outside the app and 936 in the app, the
    four checks pass, on the work rebased onto the branch.
- The set-up flow (19 November). Two reads: the dialing daemon
  answers the host aliases in `~/.ssh/config` and its includes
  when asked, never at start, and refuses on a linked daemon; a
  machine answers which programs Tend has an adapter for are on
  its launch `PATH`, each adapter saying its own command name.
  The first page is steps over plain data decided in the view.
  A tracer with real processes reads hosts from a scratch home,
  links one through the stand-in for ssh, starts Home there,
  adds the program found and takes one turn.
  - Checked: 4,015 pass outside the app and 924 in the app, the
    four checks pass, on the work rebased onto the branch.
- The box remembers (19 November). `tendies.say` says whether
  its words go into a live run now or after it, with no
  default; words said for after are never steered and wait for
  the turn's end. The daemon keeps a Tendy's draft in a private
  file beside its rows, bound at 16 KiB, gone when the Tendy is
  forgotten, and reads what the person sent. A tracer with real
  processes writes a draft, restarts the daemon and reads it
  back, and sees one message steered and one wait.
  - Checked: 3,981 pass outside the app and 905 in the app, the
    four checks pass, on the work rebased onto the branch.
- A long conversation reads whole, and what the Tendy did is
  drawn (19 November). A start over, a switch and a compaction
  are rows of their own, and a start over is found by its kind,
  not by a note's words. The daemon keeps the whole of a text it
  cuts beside the conversation's rows and serves it 64 KiB at a
  time, on this machine and across a link. The page asks for
  earlier rows with a cursor and never drops a row on screen. A
  tracer with real processes writes more than three pages, reads
  back to the first row, and reads a 109 KB cut output whole.
  - Checked: 3,961 pass outside the app and 869 in the app, the
    four checks pass, on the work rebased onto the branch.
- Where Home runs is a choice (19 November). Opening a daemon
  never makes Home; one call for the person's hand starts it once
  on the machine named, and is refused when a Home is already
  known. Which machines a daemon links is that daemon's own
  setting. In code the daemon the person sits at is "dialing",
  and "Home" means only the root. A tracer with two real daemon
  processes starts Home on the second from the first one's
  socket, starts a Builder on each, each takes a turn, and the
  first daemon is stopped and started with the tree whole.
  - Checked: the full run on the rebased work gave 3,933 pass
    and one failure outside the app, a new test sending without
    the id the words work made required. Fixed; its file run
    again whole (270 pass); types, the app suite (828) and the
    four checks run after the last edit. Then a full run on the
    landed head: 3,934 pass outside the app, 828 in it, no
    failure.
- OpenCode is a program a Tendy runs on (19 November). The old
  transport ported onto the programs contract, with a stand-in,
  the shared contract suite on it and a tracer through the real
  daemon: a gated command is judged and a refused one does not
  run; words, thinking and a tool's output grow before their
  rows close; Tend's own tools are reached during the turn. An
  ask is allowed only when Tend's gate says so; one Tend cannot
  read is declined, one with no way to decline is cancelled.
  - Checked: 3,917 pass outside the app and 820 in the app, the
    four checks pass, on the work rebased onto the branch. The
    move of four small helpers to one file after it was checked
    by the programs package, the helper and the two tracers
    (454 pass), the types and the checks.
- Your words stand at once, and a queued message is yours to
  steer or take back (19 November). A port of the old app's
  outgoing messages: one id per send, minted by the page and
  kept by the daemon so the same id said twice is delivered
  once, on this machine and across a link; the retry ladder on
  the injected clock; what is queued or steering said by the
  daemon on the Tendy's line of changes; two new calls, take
  back one and steer one. A tracer with real processes queues
  two messages on a busy stand-in, takes one back, steers the
  other, and the transcript ends with exactly the steered one.
  - Checked: 3,853 pass outside the app and 820 in the app, the
    four checks pass, on the work rebased onto the branch.
- Codex is a program a Tendy runs on (19 November). The old
  transport ported onto the programs contract, with a stand-in,
  the shared contract suite on it and a tracer through the real
  daemon. A command and each changed file is put to Tend's gate;
  an ask the gate cannot judge whole is declined.
- The daemon launches programs on the login shell's `PATH` (19
  November), a port of the old daemon's nine behaviours, plus
  git following a `PATH` learned later.

- Keys and panes (19 November). One table of keys answers in the
  app, lists itself in the palette and on a Keyboard page in
  settings. ⌘W, ⌘⇧[ and ⌘⇧], ⌘[ and ⌘], ⌘B, ⌘1 to ⌘9, ⌘\ and
  ⌘⇧\, ⌘E and ⌫ to archive, R to rename, ⌘↵ to open beside. A
  tab or a row dragged to a pane's edge splits it there; the
  layout is kept across a reload; a pane's board opens in a
  window of its own.
- A model's name may hold square brackets (19 November), so
  Claude Code's real list of models reads.
- A reply paints as it is written (19 November): words, thinking
  and each tool with what it was asked and what it answered, on
  one line of changes per Tendy that the page follows instead of
  re-reading. Kept text is capped and says how much was left
  out. A reply says how it ended. Pi's error before a first word
  is said.
- The first connection to a machine puts Tend there and starts
  it (19 November). Home holds one archive per system; it asks
  the machine what it is, copies the right one over the same ssh
  connection, checks it, unpacks it, starts it, and sweeps other
  builds away. The link's row says where the start stands.

- The app picks a program, a model and an effort level, with
  nothing typed (18 November).
  - One picker used under a conversation (it pins a picked route
    or a ladder, or unpins), in the spawn dialog ("Runs on", sent
    with the start) and for each rung of a ladder in settings.
  - It says when a program was never asked, and why its last ask
    failed while still offering its last list; with no program on
    it offers one press to the garden's settings.
  - Settings: a program is a row with its kind, machine, path, an
    on-off switch and what it offers; a ladder is its name, the
    roles it serves and its rungs, moved up and down. Fields the
    page does not draw are kept when a ladder is written back.
  - A start's read names the ladder that would serve the role, so
    the dialog asks for a program exactly when none does.
  - After looking at the builder's pictures I fixed five things:
    the picker's place, check marks on rows only being looked at,
    the order, one label, and the dialog's wrong default.
  - Checked: 3,604 pass outside the app and 707 in the app; the
    builder's three runs each, and one more of mine on the final
    files; the four checks clean.
- A Tendy's route is picked from what the programs offer, the
  daemon's side (18 November).
  - A pin holds a ladder or one picked route, and a picked route
    is walked as a ladder of one rung: the same fence, the same
    refusal words, the same wait when its account is spent.
  - A pick is refused in words when its program is not listed,
    is off, is another machine's, or is outside the role's fence.
  - A start that names a route needs no ladder. With neither, the
    words now name both ways out.
  - The app is told the program a Tendy runs on and what it is
    pinned on.
  - A programs list that changes on a linked machine wakes the
    kept models there at once, not at the next hourly ask.
  - Proved on fakes, on two daemons over the fake pipe, and from
    one real daemon with the two stand-ins and no ladder.
  - Checked: 3,600 pass outside the app and 682 in the app, three
    runs each, read from the builder's run files, with no file
    changed after its last run; the four checks clean.
- Tend asks each listed program for its models and keeps the
  answer (18 November).
  - The contract every adapter meets gains one question: its
    models, each with a name, the effort levels it takes, its own
    default level, and whether it is the program's default.
  - Each adapter runs its own short exchange and always ends the
    process: 15 seconds, 1 MiB and 512 models at most. A missing
    program, a refusal, or an answer that does not read is said in
    words.
  - The daemon keeps one answer per program as installed (its
    kind, machine, path and what it passes on), so two gardens
    that list one program under two names share it. A failure does
    not erase the last list.
  - Checked: 3,570 pass outside the app and 682 in the app; the
    builder's three runs each, and one more of mine after I
    changed the flags; the four checks clean.
- Hand-off: a conversation moves to another program as Tend's own
  history (18 November).
  - A launch that cannot continue the program's own conversation
    starts fresh and owes one hand-off: the Tendy's rows since the
    last "Started over.", as plain text between two marked lines
    that say it is history and not to be acted on again.
  - Three cases take this one path: the route names another
    program, the run had not named its conversation yet, and the
    program could not reopen its own. Both refusals to move are
    deleted. A note row says what happened in your words.
  - Owed once: it survives a daemon restart between owing and
    sending, is never sent twice, and your row in the transcript
    shows only your own words.
  - Proved on fakes and, from one real daemon, on the two
    stand-ins: start on one, move the ladder to the other, say a
    word, and the second was handed the envelope.
  - Checked: 3,508 pass outside the app and 682 in the app, three
    runs each, read from the builder's run files, with no file
    changed after its last run; the four checks clean.
- All three branches rebased onto main at alpha.267 (18 November).
  - 772 commits replayed. Where main and the gardens branches both
    changed a file, each was merged by hand: the state file's list
    of versions, the catalogue's counts, mail delivery, board
    comments, the session and board lists.
  - Nothing under `next/` or `backlog/gardens/` differs from before
    the rebase.
  - Checked on the rebased branches: #554 18,323 pass and none
    fail, types clean; #555 18,474 pass and none fail, types
    clean; the top 22,390 pass and none fail, the rebuild's suites
    3,442 and 673, the checks clean.
  - Pushed under a lease against the heads that were there. The
    heads before the rebase are kept as local branches named
    `backup/...-before-rebase` until you have looked.
- Three patches removed at the cause, and the list's own tests (18
  November).
  - A Tendy's record and the index are read as the shape they
    are written in. Eight converters that read shapes of earlier
    builds are gone; an old shape is refused, naming the Tendy
    and the field.
  - The state file has no migration step. A file written by a
    newer build is refused and left untouched, as before.
  - A route with no model is "the program's own choice", in
    words. The app can now tell a Tendy that never launched from
    one whose route names no model.
  - A letter carries its sender's name across the link, so the
    daemon that receives it never looks the name up. The test
    that had waited for the name passes 20 times in a row
    without the wait; the proof of the fix is the mail module's
    own test, which fails when the lookup is put back.
  - Checked: 3,485 pass outside the app and 682 in the app, three
    runs each, read from the builder's run files; the four checks
    clean.
- The programs a Tendy runs on are your list (18 November, first
  slice).
  - Two settings on a garden: "Programs", a list of entries (a
    name of your own, which adapter, the machine, where it is
    installed, on or off), and "Models", the ladders: which entry
    and model a role starts on, in your order. Each refuses a bad
    value where you type it, in words.
  - One module owns the adapters, Claude Code's and Pi's, and a
    check fails if anything else names one.
  - A daemon uses the entries of its own machine. One ladder can
    serve both machines: a rung on the other machine's entry is
    passed over.
  - Gone: the program on the daemon's start command, "this daemon
    runs only one program", and a start falling back to your own
    sign-in when you chose nothing.
  - With nothing listed: Home's Tendy is there and idle, anything
    said to it or any start answers "No program is chosen for
    this garden: list one under Programs and name it in a ladder
    under Models, in the garden's settings." After both are
    written the next start runs, with no restart.
  - A conversation records the entry that holds it. A move to
    another entry is refused and the conversation kept.
  - The tests' harnesses write both settings in one place: 251
    tests needed them.
  - Checked: 3,480 pass outside the app and 682 in the app, three
    runs each, read from the builder's run files; the four checks
    clean. A new test starts two Tendies from one real daemon,
    one on each stand-in.
- Four small things main gained, and two the automations switch
  left (18 November).
  - The palette's list scrolls itself only when you moved the
    selection with the keyboard or changed the query. A pointer
    resting on a list that scrolls under it selects nothing.
  - A merge rule can be removed by you, by the Tendy that set it,
    or by the Tendy that started that one, and the record says it
    was cleared for the setter. A note stays yours alone.
  - Ten more git commands that only read pass without Safety's
    reviewer, each refused the moment an option makes git run a
    program or write. A ref with "push" in its name changes
    nothing.
  - The real memory gauge is pinned to a read that takes constant
    time, and a read that fails answers nothing.
  - A Tendy that adds a listener while its garden's automations
    are off is told the listener is kept and will not look until
    you turn them on.
  - "Automations are off. Nothing here starts by itself." is a
    quiet band over the board, seen at once, and no longer a line
    inside the Tendy's card.
  - Checked: 3,474 pass outside the app and 682 in the app, three
    runs each, read from the builder's run files; the four checks
    clean.
- Automations are a setting, off until you turn them on (18
  November).
  - One setting on a garden, "Automations", off or on, read for
    the garden a Tendy stands in. Turning it on for a project's
    garden turns on the listeners of the Tendies in it, not of
    that garden's own Tendy, which stands in the garden above.
  - Off: no listener looks, whether a role's, a tool's or one a
    Tendy wrote, and nothing is recorded as a look. A Tendy cut
    off by a restart stays as it was and carries on when you
    write to it. Asking for a database is refused in words,
    because a listener builds it.
  - Still on, because they start no work: the sweep of worktrees
    of Tendies that are gone, your own changes that waited for a
    link, keeping a linked machine's daemon started, mail waking
    its Tendy, and Safety's reviewer.
  - The tests that are about listeners or revive turn it on in
    their harness: 190 tests needed it on.
  - Checked: 3,462 pass outside the app and 678 in the app, the
    builder's three runs and one of mine; the four checks clean.
- The rebuild is the program `dev.tend` and never touches the
  installed one (18 November).
  - The guard was wrong: it refused `dev.tend`'s own data folder,
    the rebuild's intended home, and named none of the installed
    program's. It now refuses `~/.config/tend`, the two
    `dev.michiadas.tend` folders and `~/.local/state/tend` by
    name, each also through a link, and accepts `dev.tend`'s.
  - One name for the socket, `daemon.sock`, read from the install;
    38 places in tests and harnesses spelled the old one.
  - A daemon started on another machine is handed everything of
    the shell that started it except names beginning `TEND_`.
  - Checked: 3,450 pass outside the app, three runs; 673 in the
    app; the four checks clean. The builder stopped before its
    own runs ended, so these runs are mine.
- The goal review's first reading (18 November), read-only, by an
  agent that built none of it. Its report is
  `reviews/goal-review-1.md`; what follows from it is Step 6.
- Read and mapped for what you asked on 18 November, five maps, no
  code: what makes the installed Tend one program on a machine and
  what the rebuild has instead; what it takes to run the rebuild as
  an app; each thing main gained and whether the rebuild holds it;
  every word a Tendy is handed today; and what a fork would meet.
  Their conclusions are Step 5 and `proposals.md`.
- A push and a pull request's writes, proved on the real GitHub
  with a program run by hand (`next/tests/by-hand/push-pr.ts`).
  No test suite runs it and the suites still never reach GitHub.
  - It opens the `push` and `pr` tools as a Tendy made for the
    run, over the real world and the daemon's own git and
    worktree code, with the same two values the daemon hands git.
    It prints every program and every request's method, address
    and status, never a header or a body.
  - What it showed, each step with what was expected and what
    came back: a checkout from the remote over ssh; a push, read
    back from the remote; a squash to one commit past `main`; a
    push with no lease refused in the remote's own words
    ("rejected ... (non-fast-forward)"); a push under the lease
    accepted; the same lease again, now stale, accepted with the
    remote unchanged; a draft pull request opened, viewed, a
    comment posted, a progress comment posted and then edited in
    place twice, the title changed and read back, the draft press
    sending nothing because it is a draft, and a close with its
    comment.
  - So GitHub takes the requests as the tool writes them, and the
    tool reads GitHub's real answers.
  - Clean-up always runs: an open pull request is closed, the
    worktree given up, the scratch branch deleted, the temporary
    folder removed. Second run: every step and every clean-up
    step as expected.
  - The values the daemon hands git are now one function that the
    daemon and the program both call.
  Not proved: merge, auto-merge, ready, review, request for
  review, dismiss, resolving a bot's thread, and the merge rules,
  which were left out on purpose; an https address; and any of it
  from the devbox.
- A Tendy's checkout is pointed at its database and seeded: the
  second slice of the `databases` tool.
  - One setting, `databases.checkout`, holds a project's recipe:
    the env file, its lines with marks for what connects (the
    database's address and port, the API's address and keys), the
    seed command, the least a lease must ask for when there is a
    seed, and a path the seed needs. A wrong recipe is refused
    where you type it, naming the field.
  - When a database becomes ready the tool writes one marked block
    at the end of the checkout's env file. A line that needs
    something this lease does not have is left out. The block
    stays while the database is stopped and is taken out when it
    is removed or fails; a file that held nothing else is removed.
  - The seed runs once, after a build from nothing, in the
    worktree, with the block's values. Not again after a stop.
    Asking is refused, before anything is recorded, when the seed
    needs more than was asked for, or when the path it needs is
    not there ("Your worktree ... has no node_modules, which the
    seed (bun run db:seed) needs. Make it, then ask again.").
  - A lease left behind by a Tendy that is gone is removed by the
    next look of any Tendy that can ask for a database.
  - The config check and the refusal of links described under
    "Calls I made".
  Run on this Mac against the real Docker and Supabase CLI with a
  made-up project and recipe: the block was written under the
  folder's own lines (the API line left out for a database-only
  lease), the seed ran in the folder and wrote a row to the real
  database, and afterwards the env file was byte for byte as
  before. Not proved: on the devbox, a real project's seed, and a
  lease with sign-in or everything.
- A Tendy gets a database of its own: the first slice of the
  `databases` tool. The old Pantry was a pool with shared
  databases, template volumes, slots, and memory and disk checks.
  This is one rule: one database per Tendy, built from the
  `supabase/` folder of the worktree it works in, on the machine
  it runs on.
  - The Tendy asks and says what it needs: the database alone,
    with sign-in, or everything. Asking only records it. The
    Tendy's own listener builds it in ports of its own and mails
    the Tendy when it is ready, with what connects to it, or when
    it failed, with the database's own error lines.
  - Asking again after a migration, a seed or a function changed
    builds it again. Asking again with nothing changed changes
    nothing.
  - Unused for two hours with its Tendy at rest, it is stopped and
    its data kept; asking again starts it. Given back, or its Tendy
    ended, it is removed: containers, volumes, network and folder.
  - Eight run at once on a machine unless you choose another
    number; one more waits and says how many run.
  - A program that runs over its time limit is stopped, and the
    lease says which one and how long it had.
  - Settings: the Supabase program, the folder the databases are
    kept in (none chosen: asking is refused, naming the setting),
    the most running, and how long unused. The Builder and the
    Fixer can ask; any role can pick the three calls.
  Run on this Mac against Docker (through Kiri) and Supabase CLI
  2.109.1, with a small made-up project: built in about half a
  minute, its one migration applied, a row written, stopped,
  started again on the same address with the row still there,
  then removed with no container, volume or network left. A second
  project with a broken migration failed in the database's own
  words and left nothing. The log follower found a gap in the fake
  world, fixed with a rule both worlds are held to: a piped program
  that is killed ends what it prints. Not proved: on the devbox,
  with sign-in or everything (only the database alone was built for
  real), and two built at once.
- A reviewer stands under the Tendy it reviews. Before, a reviewer
  was started in the garden its Tendy stands in, so it was one more
  Tendy beside it: a line of its own in Home's list, a mark in the
  garden's cluster, a section on the settings page. Moving the
  reviewed Tendy left its reviewer behind, and nothing but the
  Safety tool's own memory said whom it reviewed. Now:
  - A supervising tool's helper is started under the Tendy the tool
    stands over. Its parent says whom it helps, it ends with that
    Tendy and moves with it, and it is always on that Tendy's
    machine and kept by the same daemon. The Tendy still cannot see
    it, mail it or end it.
  - Wherever the app draws a Tendy as a line (Home's list at both
    depths, the lines under "Details", "Tendies it started"), a
    Tendy with a reviewer has the fold a garden has. Folded unless
    you opened it or the reviewer needs you; folded, the line takes
    the most pressing state under it. Opened, the reviewer is a
    line one step in with its name and "Safety reviewer", and a
    press opens it.
  - A reviewer has no mark in a garden's cluster (its Tendy's mark
    takes the pressing state), is not counted among a garden's
    Tendies, and has no section on the settings page. The jump list
    still finds it and says whom it stands under.
  - The lines under "Details" and "Tendies it started" are now one
    list moved through with the arrow keys, as Home's list is; each
    line was its own Tab stop before.
  Looked at on a real page against the fake client, light and dark:
  the fold arrow on a second-level line sat on the name and a
  reviewer's line read louder than the Tendies around it; both
  fixed. Checked on two daemons linked over a fake pipe: a reviewer
  started on the second machine is listed at Home under the Tendy
  it reviews.
- A setting says what it accepts, and a bad decision is refused
  where you type it. Before, anything that was JSON could be saved
  as a decision or as the rules: a decision that was not one was
  skipped when a call was judged, where you never saw it, and rules
  that were not rules had every call refused. Now the tool that
  declares a setting gives a check with it, and the daemon that
  holds the garden asks it before anything is kept, on either
  machine. Safety's rules refuse what the judge could not read;
  the decisions refuse a list with an item that is not a decision
  and name it ("until needs a date and time, like
  2027-01-31T17:00:00Z"). On the page, Add opens holding an empty
  decision in full, in a field tall enough to show all of it, and
  what was refused is said directly under the field, which stays
  open with what you typed. A new item that waits for a link closes
  the field and says so under the list. Judging still skips a bad
  item, since one kept earlier or read from the other machine was
  never checked. Looked at on a real page against the fake client
  with the real checks, light and dark.
- What Safety learned from you is settings on gardens. Before,
  your saved decisions were one list in the Safety tool's memory,
  one per machine, so a Tendy on the second machine was judged
  against an empty list; and the rules were a file whose path was a
  setting, read from the disk of whichever machine judged. Now:
  - A setting can be a list that grows down the gardens: a garden's
    own items, then those of each garden above. Every other setting
    still takes the nearest choice.
  - Your decisions are such a list. One saved on Home holds
    everywhere; one saved on a garden holds in it and inside it, on
    either machine. A decision says what it grants, until when, and
    may name one role. Its separate scope, its id and the calls
    that saved and removed one are gone: only you write a setting.
  - The rules are a setting's value in the shape the file had. With
    none chosen they are empty and every call goes to the reviewer,
    where before every call was refused until a file was chosen.
    The repository's own file in a worktree still only tightens.
  - Both cross the link like any setting, and with Home's daemon
    gone a Tendy on the second machine is judged by what was last
    read.
  - The settings page draws the list: one row per decision, titled
    by what it says, with where it comes from; your own have Remove
    and open to edit, those from above have neither; Add opens a
    field for a new one.
  Looked at on a real page against the fake client, light and
  dark. Not built: saving a decision straight from a call Safety
  refused (nothing in the app shows refused calls yet). A refusal
  for rules that are not rules names the setting, not the garden
  it was chosen on. A decision saved on a Tendy's own section holds
  for the Tendies it starts, not for its own calls.
- Step 6 of the one interface: a tool runs its own action on a
  machine it names, and a tunnel opens on Home's machine. Before,
  a Tendy on the second machine that asked for a tunnel had the
  tunnel script run on that machine, with Home's settings for it
  read across the link. Now the tunnels tool, wherever its Tendy
  runs, asks the machine Home's Tendy runs on: the script runs
  there with that machine's settings, who opened what is kept
  there, and the list reads the same from both machines. The call
  goes through the same table as everything else; with the link
  down it is refused in words and does not wait. A tool can run
  only its own actions this way, and only a tool's code can ask.
  A Tendy's tunnels are closed when it ends (they used to stay
  up); with the link down they stay and the daemon's report says
  which. A tool is now told a Tendy ended only on the machine it
  ran on. The settings page says "given on Home's machine" or "not
  given on devbox" on a secret's row when there is more than one
  machine. Checked on two daemons linked over a fake pipe with a
  stand-in script; no real tunnel was opened.
- The app names the machines. The data each daemon hands the app
  now lists the machine it runs on and every machine it has a link
  to, each connected or not, with when it was last connected. From
  it: the dialog for a new Tendy offers "Runs on" when there is
  more than one machine, the parent's machine chosen at first, so
  the first Tendy on a second machine can be started from the app;
  a machine whose link is down is still offered and says so, and
  choosing it shows the daemon's refusal. While a link is down, a
  Tendy on that machine says "last heard 5m ago" with a clock in
  its row, its header, its card and beside its figure on its own
  board (tucked away too), and the settings page says "Home's
  settings as last heard 5m ago." when Home runs there. A machine
  never heard from says so without a time. With the link up
  nothing new is shown. The machine the root runs on is worded
  "Home's machine" everywhere; its inner name is never shown. The
  entry changes only when a link connects or drops, so the two
  daemons do not wake each other. Looked at on a real page against
  the fake client, light and dark, from both seats; three things
  fixed from that look: the card squeezed the other facts, an open
  garden of a Tendy on a down machine said nothing, and the
  choice's glyph read as a tick box. Not seen against a real
  second machine.
- Step 5 of the one interface: a Tendy is started, restored and
  forgotten through the one table, and Home keeps no note. From
  either machine's app, as you: start a Tendy on either machine
  under any live Tendy (the app still picks the parent's machine),
  see both machines' ended Tendies with their role and garden,
  restore one under the garden it had on the machine it ran on, and
  forget one from both archives. The machine that runs a Tendy
  judges its start and decides where it works, reading its
  repository up the gardens across the link. Fixed on the way: a
  restore on the second machine put a Tendy whose garden runs at
  Home under the root. Kept as they were: a Tendy starts another
  only in its own garden or beside itself, on its own machine; a
  helper is started only by its supervisor's tool; moving a Tendy
  to a garden on the other machine stays refused. Deleted: Home's
  note, the four calls only Home could make, and the place Home
  computed and sent (two files and their tests, about 1,300
  lines). A start, a restore and a forget do not wait for the link:
  with it down each is refused in words. The second-machine
  scenario of the acceptance run now starts, ends, lists and
  restores a Tendy from the second machine.
- One root across machines, the first part of step 3 of the one
  interface. Home's daemon is the only one that makes a root Tendy;
  the second machine's makes none and learns the root from what Home
  lists. The root is listed, joined, named, spoken to and shown like
  any other Tendy from either machine: after the lists settle both
  hand the app the same Tendies with the same parents, the same
  asks, drawn regions, pages and threads, with exactly one root.
  The name "home" means one Tendy on both. From the second machine,
  as you: words to Home's root arrive, its ask is answered, a change
  to Home's board lands, and with the link down each waits and is
  applied once. Writing Home's own settings from there is still
  refused; its settings page shows Home's values and that machine's
  own secrets. A second machine whose kept state holds a root of its
  own refuses to start and says why (nothing real has such state).
  The same rule on both machines decides what is shown: a Tendy
  whose chain of parents reaches the root. The app's words when its
  data has no root are now "This machine has not heard from Home
  yet", since that is the only case left. Checked by tests on two
  daemons linked over a fake pipe and by the second-machine scenario
  of the acceptance run; not looked at in the app against a real
  second daemon, which waits for the devbox run.
- The last of three parts of "every change waits": the app shows
  what waits. "Needs you" lists each change that waits in plain
  words ("Words to reed", "Rename reed", "An answer to calm moth's
  ask"), which machine it waits for and since when, with a Drop
  press on each; one refused when it landed says why and counts as
  needing you. A Tendy's row says "1 waiting". An ask whose answer
  waits says so and holds its presses, so it cannot be answered
  twice. Words said that wait stay in the conversation as queued,
  without showing the Tendy as working. Comments, a reply and a
  resolve that wait say so, with no "Try again". A change that
  waits is told in the informing tone, not as an error. Looked at on
  a real page in light and dark, wide and at the app's narrowest;
  after that I made the row's count say "waiting" (it was a bare
  clock and number that read like a time and squeezed the name) and
  made a line's words wrap in their own column in a narrow region.
  Not looked at on a real page: the comments page and the
  conversation; their tests pass.
- The second of three parts of "every change waits": the changes
  wait. With the link to the other machine down, fifteen kinds of
  change to a Tendy there are kept and applied once when the link
  is back, in the order they were made: words said, ending it, its
  role, its name, moving it, its model pin, a setting, a board
  change, an answer to an ask, comments, mail. The app's data lists
  what waits on this machine, never with the words themselves, and
  one call drops an entry, also the one being asked at that moment
  (it is stopped on the other machine and the rest go on). A change
  of yours refused when it lands late stays on the list with why; a
  Tendy's is told to it as mail. At most 256 wait per machine.
  Proved on two linked daemons: words said with the link cut are
  said once when it is back, also when the first try had landed and
  only its answer was lost; a dropped change is never applied; a
  Tendy ending another across a cut link is told "queued" and the
  other ends when the link is back. Stopping a turn is still
  refused while the link is down.
- The first of three parts of "every change waits": an answer can
  say "it waits". A call the link could not carry used to be
  answered with a made-up answer, which only mail could give. Now
  the answer itself has a third shape beside "here is the answer"
  and "refused": it waits, for which machine, under which id. Mail
  still tells its sender "queued" in the same words. The app reads
  every answer in one place where it had four copies of the same
  helper. Nothing new waits yet.
- The fifth part: a call asked twice is applied once. A call the
  link gave no answer to is kept and asked again, and it may have
  landed the first time. Each call now has one id from the machine
  that makes it, kept with the call while it waits and sent again
  under it. The machine that receives it writes down, per sending
  machine, the last 256 calls of this kind it applied with what it
  answered, and answers one it sees again from that without running
  it, through a restart. Proved on two linked daemons: a letter that
  landed while its answer was lost arrives once, also when the
  receiving daemon started again in between. Mail no longer writes
  a receipt file for every letter, only for one whose sender gave a
  key (comments, asks). With it, a guard: asking a link twice at
  once under one id is thrown back, where the first would have
  waited for ever.
- A refusal that read as a success, found and fixed. Sending or
  answering a comment for a Tendy on the other machine while the
  link is down was refused by the daemon, but the refusal reached
  the app in a shape it reads as "done", so the app would have
  dropped your draft as sent. A test had pinned the wrong shape.
  Fixed where a "done" answer is read: one that says it was refused
  is no done answer.
- The fourth part: the leftover kind of caller is deleted. A call
  was once made in the name of "the machine on the other end of the
  link"; nothing acts in that name any more. A call over the link
  now says who makes it (you, a Tendy, or Tend), and one that does
  not is refused in words.
- The fix from the security review of the mail slice: the machine
  that delivers a letter writes who it is from, from who made the
  call. A letter no longer carries those words, and one that names
  its own sender is refused.
- The third part: mail is a call like the rest, either way, and a
  call the link could not carry waits. Mail between Tendies on two
  machines goes through the same table as everything else, in the
  sender's name. Home no longer collects the second machine's mail
  every five seconds, and the second machine keeps no outbox. Each
  machine keeps one list of the calls its link could not carry,
  through a restart, and asks them again in order when the link is
  back; mail is the first to use it. With the link cut, mail either
  way is answered "queued" naming the machine it waits for, and
  arrives once when the link is back. A kept letter to a Tendy that
  ended meanwhile is told to its sender once, as mail from Tend.
  Mail from the second machine to Home's root now arrives at once.
- The second of four parts of mail as a call: each machine names
  its root Tendy to the other. On the second machine Home's Tendies
  now stand under a parent it knows, a call about Home's root goes
  to Home (refused there in your name or Tend's: what is a machine's
  own is asked on that machine; with the link down, refused in the
  machine's words), a Tendy there under Home's root sees its parent
  by name, and a setting chosen at Home's root is read there with
  where it came from. The app's data did not change: each app still
  shows one root.
- Two fixes from the automated security review of the push before.
  An entry the other machine lists under the id of a Tendy this
  machine holds is not believed; before, such an entry could put
  one of Home's Tendies inside a garden on the other machine, and a
  Tendy there could then end it. And a call made in a Tendy's name
  is refused when any machine but the sender lists that Tendy;
  before, only the first machine that listed it was looked at. Each
  has a test that failed first.
- The first of four parts of mail as a call. What one machine's
  runtime does to a Tendy on the other now goes through the same
  calls as everything else, in the name of whoever acts: a Tendy,
  or Tend itself. Reading what a Tendy was told and ending a Tendy
  work both ways across the link; before, a Tendy on the second
  machine could not end one at Home. One machine cannot speak as
  a Tendy the other runs: such a call is refused in words. A
  Tendy's garden is now judged over both machines' Tendies.
- The flip. A Tendy on the second machine is now run whole by that
  machine: its tool calls, the gate, Safety's reviewer beside it,
  its listeners, and its board, pages, asks, comment threads and
  its tools' memory. With the link cut it keeps working: a call
  still runs and is judged, with the Safety setting it last read.
  Home shows it and reaches it through the same calls as any
  Tendy, and shows the role and garden its machine lists. It can
  now change its own role, leave a result a Tendy at Home reads,
  and propose a name; before, those were refused across machines.
  Six calls of the link's own are gone, with three modules: about
  1,500 lines deleted for 460 added. Everything below in this list
  that says Home runs, judges or keeps something for a Tendy on
  another machine describes what this replaced. Proven on two
  daemons over a fake pipe and on two real daemon processes on
  this Mac, not on two real machines.
- Fixed in my review of the flip: a Tendy on the second machine
  was refused when it started another beside itself under a parent
  at Home. That is how a Builder there starts its Reviewer. It
  starts now, on its starter's machine, as decided.
- The first half of the flip. Each machine now shows what the other
  keeps for the Tendies it hosts: their boards, asks, drawn
  regions, pages and comment threads. Through the second machine's
  socket you see a Tendy at Home with its real board, open its
  page, answer its ask and reply on its thread; each goes to the
  machine that keeps it. With the link cut the last read still
  shows and an answer is refused in words. Nothing moved: Home
  still runs and keeps everything for a Tendy on the second
  machine. Proven on two daemons linked over a fake pipe.
- The second slice of Safety in every role: picks are deleted.
  The call that picked a supervisor, the supervisors kept on each
  Tendy, on Home's note and in a machine's list, and "supervised"
  on a Tendy's hosting card are gone. A record written before this
  still opens, with the field dropped.
- The first slice of Safety in every role. A tool now declares
  what it supervises and whether it covers its owner alone or its
  owner's whole garden; every role is under every such tool by
  construction, and a role that still declares supervising is
  refused in words. Safety is the Safety tool: the role named
  safety is gone and what it ruled moved over unchanged. With
  nothing picked anywhere, every Tendy's call is judged as its own.
  One reviewer is started beside each reviewed Tendy. The Safety
  setting is read up the gardens: yolo on a garden covers
  everything inside it unless one inside chooses reviewing. All
  eight scenarios pass; three of them now choose yolo in Home's
  settings, because before they passed only because nobody judged.
- The second slice of step two. What is chosen for a garden is kept
  by the machine its Tendy runs on. Each machine reads the other's
  values from the last list it read, so a setting chosen in Home's
  settings reaches a Tendy on the second machine, and Home's gate
  reads Safety for a garden there. With the link cut both answer
  what they last read. No secret, and no setting that belongs to
  one machine alone, is ever in a list. A new value is read by the
  other machine one round trip after it is written.
- Fixed, from the security review: with two linked machines, one
  could list settings for a garden the other hosts, and so turn
  Safety down for a Tendy there. A garden's listed settings are now
  read only when exactly one machine speaks for it.
- Fixed, from the security review: a daemon now answers the other
  machine nothing about its own root. Before, the second machine
  could name Home's root and so write Home's own settings, among
  them which machines Home links.
- The first slice of step two of the one interface. Each daemon
  lists its own Tendies whole, and the second machine keeps the
  last list it read from Home. Through the second machine's own
  socket you see every Tendy on both machines and can speak to one
  at Home; with the link down the list still shows and a write is
  refused in words. A daemon answers the other only about a Tendy
  it hosts. A call that arrives before a daemon has finished
  starting is refused in words. Nothing moved yet: tools, the gate,
  Safety and every store run where they ran. Proven on two daemons
  linked over a fake pipe.
- The first of six steps of the one interface between Tendies.
  Every call the daemon serves now says what it is about: one
  Tendy, one machine, the caller, or the daemon itself. One router
  reads that and decides where a call about a Tendy runs: here, or
  sent unchanged to the machine that hosts it. The hand-written
  list of fourteen forwarded calls is gone. Who made the call now
  crosses with it: you, or a named Tendy. Before, only "the person,
  yes or no" crossed. Keeping and dropping a proposed name now
  reach a Tendy on another machine. Nothing else changed: every
  test of two linked daemons passes as it stood. Proven on two
  daemons linked over a fake pipe, not on two real machines.
- Found on the way and fixed: words said to a Tendy while its role
  change was still being written were heard by its old program,
  with the note that its role had changed but the old role's
  skills. It showed as the review-loop test failing about one run
  in twenty. Saying something to a Tendy now waits for a role
  change that is on its way. The test passed 50 runs in a row
  after.
- A tool action opens a pull request. The Builder holds it and its
  skill points at it. It always opens a draft, from a branch already
  pushed, with the GitHub token in settings, and Safety judges it as
  any other write. Asked again for a branch that already has an open
  pull request it opens nothing and names that one, also when two
  calls race. Proven through the daemon's socket with GitHub stood
  in; never run against the real GitHub.
- A review's approval is now of one pull request. The Builder kept
  only that its review approved, so a Fixer whose later result named
  another pull request would have had that one marked ready with no
  review behind it. An automated security review found it; fixed
  with a test.
- The Fixer marks its draft pull request ready. When a review
  approves, the Builder keeps that before it becomes a Fixer. The
  Fixer's own listener then looks every two minutes: nothing while
  the check is not green, ready once it is, and no look after that.
  A stacked or ADR pull request stays a draft and the Fixer gets one
  letter with the reason, in the tool's own words. A Fixer you
  started yourself, with no review in Tend behind it, is never
  marked ready. Proven through the daemon's socket with the real
  roles and GitHub stood in.
- Found on the way and fixed: a closed pull request could be told
  it "lands", and a closed draft could be sent a ready press. Both
  reads now say it is closed or merged and stop there.
- Found on the way and fixed: the stand-in for GitHub in the
  daemon's tests let any request it had no answer for through to
  the real GitHub. It now fails the test.
- A Tendy ends only Tendies inside its own garden. One it started
  beside itself, such as a Builder's Reviewer, is refused in words
  and stays; only you end it.
- Naming a garden. The spawn dialog has a Name field; left empty,
  Tend picks a name as before, and a name another Tendy goes by is
  refused in the dialog with what you typed kept. A Tendy can
  propose a name for its own garden: it shows in "Needs you" as a
  row with Keep and Drop, renames nothing until you keep it, and the
  Tendy is told nothing either way. I saw the dialog and the row in
  a browser against a throwaway daemon, light and dark, and pressed
  Keep and Drop. A Tendy that another Tendy starts is still named by
  Tend. Keeping and dropping now reach a Tendy on another machine;
  proposing from one is still refused until a later step of the one
  interface.
- The Fixer hears what its pull request owes. Its role's own
  listener looks every two minutes and mails the Fixer one letter
  with each debt it has not told yet: a failing check, a change
  request, a thread waiting on the author, a conflict. A debt is
  told once, also across a restart. A Tendy's pull request is the
  one its own last result names by its link. Proven through the
  daemon's socket with the real roles and GitHub stood in at the
  network's edge: a Builder approved by its Reviewer becomes a Fixer
  and is woken once when its checks fail. Nothing outside the Fixer
  role changed.
- The review loop, inside Tend, as the first workflow made only of
  the pieces: a result, a start beside, mail and a role change. It
  is the Builder role's own two listeners and a new Reviewer role;
  nothing in the daemon knows of it. A Builder that leaves the
  result "ready for review" gets one Reviewer started beside it,
  told to read that result. The Reviewer leaves "approved" or
  "changes wanted" and tells nobody; the Builder is sent the
  findings once. A second round goes to the same Reviewer. On
  "approved" the Builder becomes a Fixer, in the same conversation
  and garden. A Reviewer that rests with no result is told to leave
  one. Proven through the daemon's socket with the real roles,
  across a restart, and with Safety reviewing.
- The Reviewer holds no call that writes to GitHub and none that
  pushes.
- One call was missing and is added: a start made at most once for
  a key, so a listener that starts a Tendy and looks again cannot
  start two.
- A Tendy leaves a result: a short label that code can branch on
  ("approved", "changes wanted"), its words, and when. A new one
  replaces the one before and nothing clears it. It is kept with the
  Tendy through a restart, an end and a restore. Leaving one tells
  nobody: a Tendy reads its own and those of the Tendies it can
  list, and the list shows each one's label and when. The Builder
  and the Fixer can leave and read one.
- The first edge written from these pieces, proven through the
  daemon's socket: a Builder writes one listener that waits for a
  Tendy beside it to rest. That Tendy leaves a result and tells
  nobody; the listener wakes the Builder with it once. When the
  Tendy rests with no result, the listener mails it to leave one.
- "Done, handed to" is gone from the wire and the app. Nothing
  wrote it.
- A Tendy changes its own role, by a call or by a listener it wrote,
  judged like any of its calls. The call names no Tendy, so it can
  change no other. Everything your change checks holds for its own.
  Changed in the middle of a turn, it finishes that turn with the
  tools it had and starts the next with the new role's; the old
  role's listeners stop, the new role's start, and the ones it wrote
  stay. It is told who changed it: you, itself, or which listener.
  The Builder can do it, and the sixth acceptance scenario now
  becomes a Fixer by the Builder's own call.
- A hole in Safety, found by the security review of the listener
  commit and closed. Safety let a call through without its reviewer
  when a listener made it, which was meant for listeners a role or a
  tool ships. A listener an agent wrote got the same pass, so writing
  one skipped the review. Now a call says whether a shipped or a
  written listener made it, and a written one is reviewed like the
  Tendy's own call. A test failed before the fix and passes after.
- A Tendy starts another beside itself. A start now says where:
  inside the starter's own garden, or beside it, on its level, in
  the garden it stands in. Code places it at once and nobody is
  asked. The two list and mail each other, and the starter can end
  what it started. Home's Tendy has nothing to stand beside and is
  told so. The second acceptance scenario now starts its Reviewer
  beside the Builder.
- A Tendy's start runs on its starter's machine. A Builder on
  another machine that started one beside itself got a program
  launched on Home's machine; the security review of the commit
  flagged it and one line fixed it. Proven on two daemons.
- Handing work to a role is out of core: the call, the tool's
  action, the daemon's waiting queue and the lookup of who wears a
  role are deleted, with nothing in their place (43 tests went with
  them). A letter addressed to a role's name is still refused, now
  in words that say to mail a Tendy by its name.
- A Tendy writes a listener for itself while it runs: a condition
  and an action, as code it sends. It is kept under that Tendy,
  looks on its interval, wakes its Tendy, survives a restart, and
  goes when the Tendy is deleted. A Tendy holds 16 at most, a second
  apart at least. Every call the code makes is judged as that
  Tendy's own. The Builder and the Fixer can use it, and the
  action's words say what the code is handed. Proven through the
  daemon's socket with real child processes.
- That code runs in the old app's isolate, copied on purpose: a
  child process with an empty environment, where nothing exists but
  a bridge of six named calls. Twelve kinds of escape are tried in
  the tests and reach nothing. It is not an operating-system
  sandbox (see "Calls I made").
- A role's own listener now keeps what it knows per Tendy: two
  Builders in one garden no longer share what their role's listener
  remembers.
- Closing the input of a child program that had already ended never
  answered. Fixed at its cause.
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
  once, from Tend, "Continue the interrupted work."; a
  resting Tendy is left resting. Checked on a throwaway daemon, with
  a clean stop and with the daemon killed outright: each Builder that
  was mid-turn was told once, in the order their turns started.
- Two real daemons on this Mac proved the earlier ruling "Home runs every
  Tendy's tool calls" with real processes (replaced by the flip of 17 November, at the top of this list): a Builder on the second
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
    reviewer cannot read what it was told, it cannot
    start a helper under itself, cannot push or squash, cannot show a
    page, cannot take comments. Opening a pull request works only as a
    shell command on the devbox, with GitHub signed in there.
  - Keeping a far Tendy's board at Home (lean 7) is mostly removing
    refusals: boards, pages, comments and asks are already Home's.
  - Trust has a middle way, which is what I will build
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
  daemon clones. Not proven: a private remote.
- **Also landed:** Home reads what a far Tendy was told, so Safety's
  reviewer at Home can judge its calls. The conversation
  stays on the Tendy's machine; Home asks for it.
- **Found while building that, and fixed:** the reviewer only worked
  when Safety was picked after the Builder started. Picked first, as
  Home does at first boot, the Builder's call was refused "No reviewer
  could be started". Home copied the picks of the gardens above onto
  the far Tendy and then read the copy back as the Tendy's own. Now a
  garden's picks are read at Home and never copied, and Home says
  whether a Tendy is supervised.
- **A far Tendy's board, pages and comments were kept at Home** (replaced by the flip of 17 November, at the top of this list), by the
  same code as every other board. Seen for real: two daemons on this
  Mac, a Builder on the second one put a page on its board with its
  own credential, and Home's app showed the page beside its
  conversation. Only Home's daemon kept anything for the board.
- **A Tendy on another machine can split its work.** A far Builder
  starts a Tendy under itself, on its own machine, and ends it, from
  its tools. Safety picked on a far Builder itself, by
  you or by its role's code, now gets its reviewer, which runs at Home; when the Builder ends, Home ends that reviewer.
- **Home ran the listeners of a Tendy on another machine** (replaced by the flip of 17 November, at the top of this list), as it
  runs its tool calls. The listeners module no longer knows machines.
- **A real bug found by running the daemon's main test file 20 times
  under load, and fixed:** a Tendy whose program had just named its
  conversation and then ended could be launched again with a fresh
  conversation, losing its context, if words reached it before the
  daemon had written that name to its record. It showed once in 20
  runs. Reproduced exactly in a test that holds the write, then fixed:
  a relaunch waits for the record. The two new slices never failed in
  those 20 runs.
- **Home judged a Tendy on another machine by its own note** (replaced by the flip of 17 November, at the top of this list) of
  where it placed it: the machine, role, garden and supervisor picks. The other machine's listing no longer
  carries any of those. A machine that changes a Tendy's role, garden
  or picks in its own record is still judged as Home placed it; a
  Tendy it lists that Home never placed is not shown, its calls are
  refused, and it is reported once. In review I closed one more hole:
  a machine could answer a start with the id of a Tendy Home already
  holds and have that Tendy's note overwritten.
- **Home's gate heard you speak to a Tendy on another machine** (replaced by the flip of 17 November, at the top of this list).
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
- **A garden's settings were kept at Home for every Tendy** (replaced by the flip of 17 November, at the top of this list) (decision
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
- **Stopped.** The slice that stripped the other machine's daemon
  down was finished by its builder and is set aside, uncommitted: it
  goes against "Decided on 16 November: machines".
- **Decided today:** what a garden is, how work moves between
  Tendies, how machines fit, and where Safety sits (four "Decided on
  16 November" sections). The first two fit what is built on one
  machine. The third does not fit what is built for a second machine.
  The fourth changes how Safety is built on every machine. Nothing for
  a second machine or for Safety is built until the open questions
  below are answered.
- **Fixed since:** a closed or merged pull request was not told apart
  from an open one, because the read from GitHub never asked for its
  state, so a merged pull request with a red check would have woken
  its Fixer. The read now asks, and a closed or merged pull request
  owes nothing.
- **Also fixed:** after repeated refusals a Tendy is now told to
  stop and say in its answer what was refused and why it needed it.
  It was told to ask you.
- **What the Safety slice showed:** each reviewer stands beside the
  Tendy it reviews until that Tendy ends, so a busy garden collects
  many. That follows your decision of one reviewer per reviewed
  agent. You answered on 17 November: shown folded under the Tendy
  each reviews.
- **Order changed:** Safety's first two slices went before the third slice of
  the one interface (each daemon runs its own Tendies' tools, gate
  and listeners). The gate on the second machine would otherwise
  need Home's Safety picks carried across the link, and the decided
  Safety design deletes picks.
- **You answered the eight open questions** (below). Three went
  against my lean: a secret never crosses machines, a tool's memory
  stays one per daemon, and a tool action opens a pull request.

## What you decided

### 19 November: your feedback list on the old Tend, so far

The list arrived (`~/dev/tend/feedback.md`, 21 entries). You asked
to take it slowly and that "these issues should not exist by
design, not by patching." Nothing is built from it yet. Settled so
far, in your words where quoted:

1. **Gardens.** "One item, one garden" is "too many garden and it
   will get messy": one garden for each project, and some stable
   gardens such as "Reviewers" or one for standalone agents with no
   project. "The contract is wrong, a garden is just a tendy and
   its tendies with roles. No restrictions on kind of work, that's
   up to the user." `AGENTS.md` and `backlog/gardens/README.md`
   are corrected. No code limited the kind of work.
2. **Workflows are enforced by code**, "not by skills and model
   performance": tools restricted, roles assigned correctly, an
   end state enforced ("the agent can't just stop or fail silently,
   by design"), and validation loops in code ("like grisha in code,
   not agent driven"). You agreed that this changes the 16 November
   line under which leaving a result is voluntary.
3. **A UI that always tells the true current state**, so what the
   code misses you can catch.
4. **"Not done, try again"** is said explicitly and clearly, made
   rare by good speccing and prompting beforehand, and capped.
5. **A validator that is wrong** blocks good work sometimes: "is
   just life."
6. **Scale of the UI.** Layouts that hold a reasonable number of
   entries, and the user keeps their projects organised; the
   balance comes with experience. The one immediate action: Home's
   Tendy is told to keep everything tidied up, because it is there
   so you feel in control. Done in the Gardener's guidance.
7. **There is no rule that you are never a run-time blocker.** I
   had cited one; you said "this rule is not true". Work may wait
   on you.

8. **The Gardener is worn in any garden.** On dropping the rule
   that Home's Tendy alone wears it and rewording its opening: "I
   agree with this and the Gardener being able to do less than a
   builder is a good thing, exactly so they are more forced to
   honoring this overseeing position." Being built.
9. **Every Tendy tends its own garden, one level down.**
   "Creating, deleting, renaming its gardens/tendies is something
   all tendies should be able to do (one level down)". You said
   "go" on: strictly the parent; a base tool, so the Reviewer too
   ("this is ok"); the Safety reviewer refused by its own rule.
   Being built.
10. **Deleting.** An agent's end archives. For deleting for good:
    "We should probably have a tool that suggests a full deletion
    and I have to confirm on the ui." Being built as a proposal
    in "Needs you" with Delete and Keep.
11. **Tend does not record which ticket or pull request a Tendy
    is on.** "The unit is a Tendy, and a Tendy has a Garden. That
    didn't change." And on recording it in code: "No, I think
    this is correct, enough and more flexible". My "work item"
    question is closed.
12. **Finish, clean up, one pull request, install** (19
    November, late): "when done run /simplify and deep
    restructure skill (or similar) and merge the stacked prs
    into a gardens branch and open that pr. I'll review it
    tomorrow . Also install and I will QA". What I do with it,
    in order:
    - land the three builders that are at work;
    - a simplify pass and a restructure pass over `next/`
      (reviewers read now and change nothing; fixes go in after
      the builders land, each behind a full run);
    - one branch for the whole stack (#554, #555 and #556 are a
      straight stack, so it is `t3/gardens-next` under a new
      name, on today's main) and one pull request for you;
    - the install on this Mac, beside the installed Tend. Your
      word covers the Mac. The devbox is not in it: I still ask
      before the first ssh.
13. **Three more for tonight, and main** (19 November, late).
    I had set three findings aside for the pull request: the
    data stream sending the whole document on every change,
    whether the MCP proxy keeps its own verb in the SDK, and
    the window's updater file. Your word: "no, I meant let's do
    all three tonight". And: "we also need to rebase to the
    latest version of main and incorporate the new features /
    fixes in this version".
14. **Grisha, after** (19 November, late): "let's also, after,
    add Grisha to Tend, and aim to honor most rules". My
    reading, told to you: the repository adopts Grisha's rules
    check, and what the gardens branch adds honours most of
    its rules before the pull request opens. `grisha rules`
    counts about 510 added lines that break one: 267 casts in
    tests, 98 sleeps in tests, 55 effects in components, 47
    comments (all in the old tree), 17 real-clock reads in
    tests, 12 timers in components, 12 silenced checks. I fix
    the code, never the rule. If you meant Tend as a Grisha
    host (its gate, its approval as an ask, its sheet on a
    board), that is another slice: say so.
    - Done on 20 November in four slices: 512 added lines
      that broke a rule are 168, and under `next/` 440 are 96.
      The table and what is left are under what landed. No
      committed `.grisha/rules.json` yet: I found no rule of
      Tend's own that earns one. Candidates are in the pull
      request for you to pick.

Still open between us: what a required end state looks like.

### 19 November: the MCP proxy is a base tool

On the tool I had called `proxied`: "we should rename it, that's
a bad name. Maybe mcp_proxy? All roles should have it, should be
a base tool. If we don't have that concept (or a similar one) we
should add it, there are going to be base tools just shared by
all roles." Done as said: the name is `mcp_proxy`, and a tool
now says whether it is a base tool.

### 19 November: the terminal, updates and Pi's key

1. **A Tendy's terminal is "a terminal on the same directory the
   agent runs."**
2. **Updates come from nowhere for now**: "we just build locally
   and then switch with the same system as the old TS version.
   The swap works great, no need to reinvent it. Eventually they
   will be built on CD once the repo goes public, but not yet."
3. **Pi's key works "exactly the same as the old TS version"**,
   and where the old app already did a job I read its code and
   copy it instead of asking or inventing.
4. **The `proxied` tool** was not known to you by that name.
   (Renamed and made a base tool since: see above.)

### 19 November: your feedback list before the install

Asked whether to install Tend Gardens on your Mac now that the
port is whole, you chose "Wait for my feedback list": no install
and no QA pass until your list on the old Tend has arrived and
each item is checked against the rebuild.

### 19 November: the old Tend's issues must not come back

1. **You will send a list of feedback on the old Tend**, and the
   gardens version must not run into the same issues.

### 19 November: Codex and OpenCode before the QA, ported

1. **Both come in before your QA**: "since we are adding all this
   work before QA".
2. **Ported, not rebuilt**: from the old TypeScript adapters.

### 18 November, late: every open question, answered

1. **"Where Home runs" is the machine Home's Tendy runs on.** The
   Mac keeps a small daemon of its own for the window and for a
   Tendy started on the Mac. Two peer daemons.
2. **The app is called "Tend Gardens"** in Applications and the
   Dock.
3. **I ask before each real step:** before the install on your
   Mac, and again before the first ssh to the devbox.
4. **Real programs before the install: one short turn on Claude
   Code and one on Pi**, from this checkout, in a scratch home,
   with automations off.
5. **Your QA starts after the whole port**, all 21 slices. The
   install waits for it.
6. **Two port builders at once**, beside the release builder.
7. **A program's own question is a Tend ask**: listed under what
   needs you on the board, and drawn in that Tendy's conversation,
   answered in either.
8. **Nothing from T3 Code's left-out list**: no message to
   several models, no model named in a message, no voice input,
   no imported themes.
9. **A tool's action that crosses machines is judged once**,
   where the Tendy called. As built.
10. **The four gaps between machines are closed now**, before the
    install: tunnels left up when a Tendy ends with the link
    down; a call judged on a list one step old; a call run twice
    when a daemon dies before writing it down; "last heard"
    forgotten on restart.
11. **All four pieces the first workflow missed are built:** a
    count of turns a listener can read; results with names of
    their own; a result's words in a list; a Tendy reads its own
    results without the reviewer.
12. **The three backup branches from the rebase are deleted.**
    Done.

### 18 November: port, do not rebuild, what is not migrating

1. **Every feature of the old composer comes over, complete.**
   "Dont buld from scratch leaving stuff behind."
2. **The same for anything that is not part of the change from
   stations to gardens:** "like this and settings and others."
4. **The desk's file editor went with the file explorer. The
   freehand pen stays**: comments draw marks with it.
3. **Compacting before a send on a cold cache is ours already**,
   for Pi only. It comes over, for every program that can compact
   on request, and it takes T3 Code's way of showing it: "the ui
   on t3 is better".

### 18 November: the composer, after the QA

1. **Copy a lot of T3 Code's composer** instead of reinventing
   it: how messages are sent optimistically, how compaction is
   suggested and what you gained is shown, files, pasting,
   changing models and programs, comments, thinking traces, the
   overall look.
2. **Stay critical.** Tend already does some things better, such
   as showing context % and tokens per second.
3. **A parallel lane now, the build after the QA.** The proposal
   is everything that can be grabbed.

### 18 November: the first release, step by step

1. **This Tend is installed beside the other.**
2. **Your configuration, if any, is set beside the other's.**
3. **Launching the app opens a set-up flow for Home.** It
   includes choosing where Home runs: an ssh connection, with the
   devbox in a dropdown because it is in your ssh config.
4. **That first connection installs the daemon on the devbox by
   itself.** "No manual installation step."
5. **The old `keys` folder under `dev.tend` on your Mac may be
   deleted and the folder used.** Done.

### 18 November: the first release

1. **Release means running on your Mac, beside the installed
   Tend, and on the devbox.**
2. **It goes out on Claude Code and Pi**, the two programs you
   use. `codex` and `opencode` follow; they matter when Tend is
   shared with others.
3. **Nothing else is postponed.** The order changes: testing it
   and moving your work to it come first.

### 18 November: the proposals, answered

1. **A Lead never speaks first.** The board shows what waits.
2. **One Lead, on Home,** until a garden asks for one.
3. **The prompt pass covers what Tend hands a Tendy,** not the
   skills and briefs of your own setup.
4. **Forking is ruled in.** The model's line "forking a Tendy
   mid-conversation is a later idea" is replaced.
5. **You get a "Fork" press on a Tendy's row.**
6. **A fork of a long conversation is neither refused nor warned
   about;** its size is shown where the fork is started.
7. **Pull request 557's idea is carried into the rebuild;** its
   own branch is left alone.
8. **A Tendy can look at its own page as a picture.** Yes.
10. **A Tendy's own script never runs on a page.** What is alive
    on a board is one of Tend's components bound to data; for a
    live thing no component draws, a tool hands back a described
    view and the app draws it.
9. **All four programs are supported: Claude Code, Pi, `codex`
   and `opencode`.** "What I skipped was the testing, not the
   programs."

### 18 November: what the rebuild needs before the old version goes

After the goal review's first reading.

1. **Everything the installed Tend does that was on no plan is
   built, except five.** Dropped: Ogidoc; the file explorer ("100%
   useless"); the memory and disk checks around databases; the
   sample stations for authors; a rollback command apart from
   updates.
2. **The nine Claude Code recordings in the Rust port move to
   `backlog/rust-rewrite/`** when the port is deleted, not into
   `next/`.
4. **No mermaid and no diagrams made of shapes.** "I don't think
   we need the old mermaid, or shape-based diagrams." A page a
   Tendy writes as html already holds a drawing or a picture.
5. **Hand-off is built first, so a move to another program
   carries the conversation.** "You can just build handoff first,
   is part of the list and already there on the TS version."
6. **Nobody types a program's models.** "Models per entry are
   cached on Tend, same for provided effort levels, so the user
   does not have to type anything and switching to a new model
   and program is fast." The old version does part of this, and
   T3 Code is the example to read.
3. **Programs are totally configurable, "exactly like T3 Code
   works".** Your words: "Tend should not care or have a
   preference. It just sits on top of whatever the user uses."

### 18 November: its own program, main's features, the prompts, and forks

0. **A goal reviewer says when the old tree and the Rust port can
   go** (asked later the same day). Your words: "have a goal
   reviewer check that we are safe to delete (after proven stable)
   the dioxus and the old TS version, meaning we have successfully
   rewritten the new version without patches."

1. **The rebuild takes the name the Rust program had, `dev.tend`.**
   Your words: "two separate daemons, two separate apps, two
   separate everything", so you can "run both apps simultaneously
   with automations off" and "test it while having the other one
   as a fallback. No manual migration is required for now."
2. **Rebase, and bring main's latest features into the gardens
   version.**
3. **The Lead is a front end for your agents, not an
   orchestrator.** It handles your attention: "they are not
   supposed to overtake my decisions or me doing stuff, they are
   just supposed to handle what am I doing at each moment in time
   so that I don't lose track of anything and I'm always doing
   something". That is the first step of reviewing every prompt,
   skill and the tools' own words: "all simple, minimal, as few as
   possible, and I want to be able to read them, so they should be
   kept short unless I tell you otherwise, and those should be
   really extreme cases".
4. **Forking is a pattern to embrace, natively and by default**
   (lower priority, as a foundation). A Builder turns into the
   Fixer to reuse what it knows; a project's lead is forked into
   the Builder of a task "instead of telling the leader to spawn a
   new agent and passing it all the context". You asked for the
   concept and its criteria, not the one example of pull request
   557.

### 17 November: the last four

1. **Each machine believes the other when it says who asks.** You
   chose "both speak for you", which is what is built. When one
   machine forwards a call to another, it says who made it: you, a
   named Tendy, or Tend itself, and the other believes it, because
   both are your machines and the link is opened with a credential
   your own daemon minted.
   What it means: whoever controls the second machine's daemon can
   do at Home what you can do to a Tendy there: speak to it, end it,
   change its board, and change its garden's settings, which
   includes turning Safety down for it. It can also say "Tend itself
   asks this", which lets it read what a Tendy at Home was told and
   end a helper there. It cannot give or read a secret, and it
   cannot touch Home's own settings (which machines Home links, and
   what is chosen for all of Home): a daemon answers the other
   nothing about its own root. (Changed later that day by one root
   across machines: the root is now answered about like any Tendy
   at Home; writing Home's own settings and every secret stay
   closed. See "Calls I made".) It cannot speak as a Tendy that Home
   runs. Home shows a Tendy the second machine lists under one of
   Home's, though Home never placed it (Tendies there start their own
   children and reviewers), and runs and judges nothing for it. An earlier version of this file said the second machine
   could not write any of Home's settings; that was wrong. An
   automated security review raised these points.
   The two ways not taken: Safety for a garden changed only from the
   machine you sit at (my lean; it made Home believed more than the
   second machine, which is not "peers"), and a proof per call (more
   code and one more thing to break).
2. **While the link is down, a change waits too.** Against my lean,
   which was to refuse a change in words. Reads answer what was last
   read and say so; mail waits; and a change to a Tendy on the other
   machine is kept and applied when the link is back, like mail. Not
   built: today the change is refused in words. To settle when I
   build it: an instruction that lands late is out of context, so a
   kept change says when it was made, and you see what is waiting.
3. **A Fixer's agent may mark its own pull request ready.** Left as
   built. Its listener does it as the Fixer, so the Fixer's role
   holds the call and its agent can make it too. The tool refuses on
   a red check, a stack, an ADR, a gate or your hold, and Safety
   judges the call. Closing it would have needed a new rule in core:
   a call a role's listener may make and its agent may not.
4. **A reviewer is shown folded under the Tendy it reviews.** Still
   one reviewer per reviewed Tendy, each a Tendy of its own; the tree
   shows it folded, opened on demand. Built 18 November.

### 17 November: what was waiting on you

1. **The devbox run comes at the end, semi-supervised, with
   automations off.** No review or fix runs by itself there, because
   the old Tend is still running on the devbox.
2. **CI on #556 is not going to be fixed.** The checks run here are
   the gate, as they have been: the full suites three times in a row
   and the four checks.
3. **The `databases` tool: I may start Docker.** This machine uses
   Kiri. Checked: Docker answers through Kiri, and the Supabase CLI
   is installed.
4. **Recordings of Claude Code, `codex` and `opencode`: skipped.**
   You wrote "screenrecording is best and more general"; I read it
   two ways and asked. You answered that neither is good for a test
   that runs many times, and to look at what T3 Code does. It
   replays recorded transcripts, one per scenario and program, made
   by hand against the real signed-in program; `next/` has the same
   shape, with Pi's six replayed. Making the missing recordings
   needs a real sign-in. Asked whether the recording step may use
   yours for Claude Code, and which one `codex` and `opencode` may
   use, you answered: no, skip. So no recording is made, no real
   program is run, and those three stay as they are.
5. **A push and a write to a real pull request are tested on the
   tend repository.** The test suites still never reach the real
   GitHub; this is a proof run by hand.

### Decided on 16 November: the eight gaps

1. **Outside its own garden** a Tendy sees, messages and reads the
   results of the Tendies in the garden it stands in. It ends only
   Tendies inside its own garden. Built: one it started beside itself
   is yours to end.
2. **A secret belongs to the machine that uses it.** It is given on
   that machine and never crosses the link. (My lean was that it
   crosses when needed; you chose otherwise.)
3. **The daemons are peers.** Either side reaches a Tendy on the
   other.
4. **A tool keeps one memory per daemon**, shared by the Tendies on
   that machine that hold it. As built. (My lean was one per Tendy.)
5. **The machine you sit at** is reached through the same interface as
   a Tendy.
6. **Marking a draft ready:** the Fixer's own listener does it once
   the review approved, and tries again every two minutes while a
   check still runs. A stacked or ADR pull request stays a draft and
   the Fixer is told once why. Built.
7. **A supervising tool says what it covers:** its owner alone or its
   owner's whole garden. Safety says its owner alone.
8. **A pull request is opened by a tool action**, judged and using the
   token in settings. (My lean was to leave it to the Builder's
   shell.) Built.

Numbers 2, 3 and 5 settle the design of the one interface between
Tendies, so the second machine can now be designed. Number 7 settles
the last open point of Safety in every role. Numbers 1, 6 and 8 are
work on one machine and are next.

### Decided on 16 November: Safety

"The responsibility moves, but the power shouldn't."

1. Safety is part of every role. It is not a tool of Home's with power
   over every agent inside it: "is just configuration, nothing special
   about Home."
2. A Tendy cannot shed it. Every role has Safety by construction, and
   only you turn it down.
3. The reviewer is another session: "the agent trying to make a tool
   call is not the same that will review it." One reviewer per
   reviewed agent, started implicitly beside it, on that agent's
   machine.
4. Supervising is a tool concept in the code, and Safety is built on
   it. Others can be built on it later, none asked for now: one that
   keeps an agent on its goal, a lead that decides on your behalf,
   Upkeep's transcript watchers.
5. Safety is changed in one place, with one screen. "Not one Safety
   duplication per role." What is chosen is a setting read up the
   chain of gardens. With the link to another machine down, a Tendy's
   Safety uses what it last read.
6. What Safety learned from you is settings, inherited down the
   gardens. It is not a reviewer's private memory.

**Not aligned: how Safety is built.** Today Safety is a role that
supervises, picked on a garden and covering everything inside it, and
Home picks it at first boot. So it is exactly "a tool of Home's with
power over every agent". A garden's picks can be changed, which is a
second place to change Safety beside its setting. Your saved decisions
are one list in the tool's own store on Home's daemon, each with a
scope, not settings on gardens. For a Tendy on another machine the
reviewer runs at Home. The reviewer is
already a separate session, one per reviewed agent, and "yolo" is
already a setting read up the gardens: those two fit.

### Decided on 16 November: machines

"Home is not special in the modelling sense."

1. Home is a role like any other, with tools that apply over its
   garden. Its garden holds everything, so its tools reach everything.
2. Any role can have tools that do other things over its own garden: a
   Fixer's listen to checks, comments and conflicts; a Reviewer's are
   told when a pull request changes.
3. A tool runs on the daemon of the machine its owner runs on. Each
   Tendy's tool calls are its own.
4. What belongs to a Tendy lives on its machine.
5. Crossing machines is seamless: everything one agent can do to
   another is one interface, and the same works through the link when
   the two are on different machines. "This is really important."
6. No patches: "primitives should stay simple."

**Not aligned: everything built for a second machine.** It was built
on my reading that Home runs every Tendy's tool calls and keeps its
board, pages, comments, asks and settings. That reading was wrong. The
code works and its tests pass, but it is not this design: Home's
daemon is a special kind, each thing that crosses machines has its own
hand-made call, and a Tendy on the other machine owns almost nothing.
It stays as it is until the one interface of decision 5 is designed.
A finished slice that went further that way (the other machine's
daemon stripped down) is set aside, uncommitted.

### Decided on 16 November: the rest

- Lock layout keeps everything waiting. As built.
- Comments on a Tendy's HTML page go on its elements, as the old app
  did. Built today as whole-page only: a regression, to fix.
- An unsent comment is kept by the daemon in a general store that only
  your own devices can read. Not built; today it lives in the page.
- A comment never answers a question. As built.
- Your comment counts as your own words for Safety's reviewer, as one
  case of a general list of what only you can do. Not built.
- A page's own Tendy and you may resolve a comment thread. As built.
- After a restart a Tendy that was working is told "Continue the
  interrupted work." As built.
- Each region of a board scrolls by itself. Not built.
- A new Home daemon taking over with no gap comes after the acceptance
  run.
- A Tendy's HTML page gets the app's base styles. Not built.
- Taking a role that works in a worktree checks one out. Not built.
- Git on another machine uses your ssh agent, passed through. Not
  built.
- A tunnel opens on the machine you sit at. Built 17 November, as
  the machine Home runs on.
- The Tendy that leads a garden never orchestrates: it surfaces what
  is going on and sets things up when asked; you talk to the Tendies
  under it directly. This holds for every lead, not only Home's.

### Decided on 16 November: what a garden is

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

### Decided on 16 November: how work moves between Tendies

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
   judged as every call of that Tendy is. Never another Tendy's. The
   person may change any.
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
  answer, never to ask you. As built.
- A refusal may name Safety. As built.
- A Tendy started by a Tendy on another machine runs on its starter's
  machine. As built.

Not built yet, from both sets of decisions:

- A review of someone else's pull request, which posts only under a
  setting you turn on.

### Ruled on 15 November, to build

- **A supervisor never asks you.** Built: scenario 4 proves it, and the
  ask is out of the SDK and the daemon.
- **A listener's calls are judged as the calls of the Tendy that set
  it, and that Tendy is told when it fails.** You corrected my
  reading on 15 November: no listener goes to Home, each Tendy handles
  its own. So a tool's listener belongs to each Tendy whose role picks
  the tool. A listener works like a monitor: one Tendy's own, and a
  tool five Builders pick runs five times, each result to its own
  Builder. Built.
- **A Tendy proposes a change to its own board through a tool action, and
  you lock.** Built.
- **Delete leaves the commits a Tendy archived on the remote.** As built.
- **An ended Tendy is kept until you delete it.** As built.

## The plan in detail

Source: [rebuild.md](rebuild.md). `[x]` is built and checked, `[~]` is
part built, `[ ]` is not started.

### The acceptance run (the finish line)

- [x] 1. From Home, a Builder is started in a garden; its rows come back
- [x] 2. The Builder starts a Reviewer beside itself; they mail each other
- [x] 3. The same on a second machine: the second machine runs its own
      Tendy's calls (on two daemons over a fake pipe)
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
- [x] Tool: `databases` (built 18 November and run against the real
      Docker and Supabase CLI on this Mac: a Tendy asks, gets its
      database with its checkout pointed at it and seeded, loses it
      unused, and leaves nothing behind. Not planned: template
      volumes, the fake storage service, memory and disk checks)
- [ ] `claude-code` recordings on a clean setup (the lane is built, no
      recording made; skipped, ruled 17 November)
- [ ] `codex` and `opencode` adapters (ruled 18 November: built,
      with no recordings; they are with programs in Step 6)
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
      rules; the palette's Recent across reloads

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
- [~] The PR roles: the Reviewer and the Fixer are built, the
      Fixer's listener on what its pull request owes, and the one
      that marks its draft ready on approval; left: a review of
      someone else's pull request
- [x] A Tendy starts another beside itself, in the garden it stands in
- [x] A Tendy writes a listener for itself while it runs
- [x] A listener or a Tendy changes that Tendy's own role
- [x] A result a Tendy leaves and a listener reads
- [x] A listener keeps what it knows per Tendy
- [x] Handing work to a role and its waiting queue are out of core
- [x] The review loop built from messages, listeners, roles and results
- [x] A Tendy ends only Tendies inside its own garden
- [x] The Fixer's listener marks its draft ready once the review
      approved
- [x] A `pr` action opens a pull request
- [x] You name a garden when you start it; a Tendy proposes a name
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
- [x] A push and a pull request's writes proved by hand on the real
      GitHub (the tend repository; never a merge, a ready or a review)
- [x] A far Tendy's call through Home, and two daemons in the harness
- [x] What a Tendy on another machine still cannot do, mapped
- [x] A start on another machine carries where the Tendy works
- [x] Push and squash for a Tendy on another machine
- [x] What a Tendy on the other machine was told, read across the
      link (Safety's reviewer)
- [x] A far Tendy starting one under itself or beside itself, and
      ending it from a tool
- [x] Home's own note of what it placed on another machine (now only
      for the archive and for a Tendy listed on the wrong machine)
- [x] Built to the earlier design and replaced by the flip: a far
      Tendy's board, pages and comments kept at Home; Home's gate
      hearing the person speak to a far Tendy; Home running a far
      Tendy's listeners; a garden's picks read at Home
- [x] The archive across machines: restore and forget a far Tendy
- [x] What a far daemon builds that nothing reads, mapped
- [x] A garden's settings kept by the machine its Tendy runs on
- [~] One interface for what one Tendy does to another, here and over
      the link, and the second machine rebuilt on it ("Decided on
      16 November: machines"). The boxes above this one that speak of a
      far Tendy are built to the earlier design.
  - [x] 1. Each call says what it addresses, one router forwards,
        and who made the call crosses the link
  - [x] 2. A daemon that is not Home runs its own tools, gate,
        listeners and Safety, and keeps its own boards, pages,
        comments, asks and settings. In slices: lists both ways
        (built); settings where the Tendy runs (built); each shows
        what the other keeps (built); the flip (built); mail as a call
        in four parts: the runtime's door (built), each names its
        root to the other (built), mail with the list of calls that
        wait (built), one leftover kind of caller deleted (built),
        a call asked twice is applied once (built); every change
        waits and you see what waits, in three parts: an answer can
        say it waits (built), every change kept with a list and a
        drop (built), the app shows the list (built)
  - [x] 3. Listings and data join both ways; the app works against
        either daemon (one root, the same tree and the same archive
        from both sockets; checked on two daemons over a fake pipe,
        not in the app against a real second machine)
  - [~] 4. Settings read up the gardens across the link (built: a
        setting chosen at Home is read by a Tendy on the second
        machine, kept with the link down; the app says what is last
        heard; left: a tool reading a setting gets no such mark)
  - [x] The app chooses the machine a new Tendy runs on, from the
        machines the data names
  - [x] 5. Home's note and what it kept for far Tendies deleted; a
        Tendy is started, restored and forgotten from either machine
  - [x] 6. Calls addressed to a machine, and tunnels on your machine
        (a tool runs its own action on a machine it names; a tunnel
        opens on the machine Home runs on; the settings page names
        the machine a secret is given on. Not built, by your ruling
        or by the link's shape: a secret given across the link,
        links pressed from the second machine)
  - [x] A change to a Tendy on the other machine waits while the link
        is down and is applied when it is back, like mail (ruled 17
        November)
- [x] Safety in every role: supervising declared by a tool, the
      Safety tool on every role by construction, a garden's picks
      gone, the reviewer beside its Tendy on that Tendy's machine,
      your saved decisions and the rules as settings on gardens
      ("Decided on 16 November: Safety"). The boxes above that speak
      of a supervisor role or its picks are built to the earlier
      design.
  - [x] A bad decision or bad rules refused where you type them,
        and Add starting from the shape of an item
  - [ ] Saving a decision from a call Safety refused
- [x] A reviewer shown folded under the Tendy it reviews (ruled 17
      November; built 18 November: a helper is started under the
      Tendy it helps, and its line folds it)
- [ ] The phone gateway (on the module map; the plan names no step for it)
- [ ] The native shell (`native/tend-shell`) pointed at the new wire
- [ ] The acceptance run on the Mac and the devbox
- [~] The goal review (`goal-review.md`): a reviewer that built none
      of it says the rebuild stands alone, is a rewrite with no
      patches, loses you nothing unplanned and holds the decided
      models. First reading done (`reviews/goal-review-1.md`): the
      Rust port once three things are done, the old version not
      yet; Step 6 is what it asks for. The last reading is the
      gate on the box below
- [x] Delete the old tree and the Rust port (`dioxus/`): done on 20
      November on your word, before the goal review said safe
- [~] Move `next/` to the root: done on `brian/gardens-root`
      (draft #561), not merged; no install from the new layout yet

### Step 5: asked on 18 November

In your order. The first group ends in the devbox run, which is the
acceptance run's last box above.

Its own program, `dev.tend`, beside the installed Tend:

- [x] Its folder and names: the guard refuses the installed Tend's
      folders by name and accepts `dev.tend`'s, one name for the
      socket, and a daemon on another machine is handed none of the
      installed Tend's names
- [x] Automations off as a setting: no listener runs, a Tendy cut
      off by a restart waits for you, a band over the board says
      that automations are off, and a Tendy that adds a listener
      is told it is only kept
- [x] The daemon as one file, with the helper and the isolated
      child inside it, for the Mac and for Linux
- [x] Home's machine is a choice, not a fixed value: started by
      you from the first page, once. Moving it later is not
      built
- [x] The first connection to a machine copies the daemon there
      and starts it, with no step by hand, and again when the
      builds differ
- [x] A set-up flow at first launch: where Home runs, picked from
      the ssh hosts the Mac knows, and the programs found on that
      machine (on the stand-in for ssh only)
- [x] A window of its own (the native shell, no port open) and a
      launch agent that keeps its daemon. The agent is written
      only by the install command, so it has run only against a
      scratch home
- [x] One install command for the Mac, never run without your
      word (built and proved on a scratch home; not run)
- [x] One real turn on Claude Code, from the built file in a
      scratch folder with automations off
- [x] A model's name may hold square brackets, so Claude Code's
      real list reads (`claude-sonnet-5-5[1m]`)
- [x] The daemon takes `PATH` from the person's login shell, as
      the old one does (`apps/daemon/src/bootstrap/shell-launch-path.ts`)
- [x] A turn Pi ends with an error says so under the reply
- [x] One real turn on Pi: "ready" in 3 s on
      `openai-codex/gpt-6-luna`, 19 November. The earlier
      failures were Pi's LiteLLM key script, which is not on
      this Mac, not the daemon's environment
- [x] The app is named "Tend Gardens"
- [ ] The first real start on your Mac with real Claude Code and
      Pi, then the devbox. Asked before each. Waits for the whole
      port and the four boxes below

Between two machines, closed before the install:

- [x] A Tendy that ends while the link is down: its tunnels on
      the other machine are closed when the link returns
- [x] A call across the link says how much its sender had listed,
      and is answered after that much is read
- [x] A call is written down as applied so that a daemon dying
      mid-call never runs it twice (refused in words, not run
      again; "always once" is not built)
- [x] The time a link was last heard is kept across a restart
- [x] With three machines, a linked machine learns where Home
      runs and refuses a second Home (found 19 November)

What the first workflow missed:

- [x] A count of turns on each Tendy that a listener can read
- [x] A result has a name of its own (an id Tend gives it)
- [x] A list of results carries their words
- [x] A Tendy reads a result in its reach without the reviewer

What main gained that the rebuild lacks:

- [x] All three branches rebased onto main at alpha.267
- [x] The small ones: the palette stays where you scrolled it; a
      starter clears a merge rule its child set; git commands that
      only read pass without the reviewer; a test pins the memory
      gauge
- [x] Main's ten commits of 18 and 19 November: Cmd K's
      numbers and `pr.attach` carried; three already true and
      pinned by main's tests. Not in the rebuild: the preview
      round runner, the fake-GCS sweep, the Safety-outage
      detector
- [x] The cleanup that keeps behaviour, three slices of four:
      the program adapters, the small helpers, the page and the
      view
- [x] The cleanup's fourth slice (what `compose.ts` knows that a
      module should own), six findings of eleven, and the sweep
      of the helper copies
- [x] The data stream sends what changed; the window's updater in
      two files; the MCP proxy provides its own tool
- [x] Grisha's rules honoured in most of what the branch adds:
      512 lines to 168, under `next/` 440 to 96
- [x] The one branch rebased onto today's main, and its pull
      request
- [x] The install on this Mac: 0.1.1 built, signed, placed and
      its daemon answering; three installer faults fixed on the
      way
- [ ] "Refresh to install" under a press, and a rollback, on the
      real install
- [ ] "Never wait in the foreground", as a line of the Lead's
      skill (with the prompts, below)
- [ ] Board comments never refuse you, keep resolved threads as
      history, and "Clear resolved"
- [ ] Safety counts your board comments and your answers to asks
      as your words
- [ ] Mail lands alone or combined with what waits (changes the
      SDK, so it is reviewed first)
- [ ] A tool raises a secret or a sign-in ask

The prompts and the Lead (`proposals.md`, parts 1 and 2):

- [ ] The defects: a brief sent twice, three tools named that do
      not exist, a skill kept as two copies, two outcomes nothing
      reads, Safety's rules repeated in every check
- [ ] What a Lead needs kept as data: what an ask is about, since
      when a Tendy has worked or idled, whether you have seen a
      result, a role in trouble
- [ ] What waits on you as a list on Home's board, filled by code
- [ ] The Lead in place of the Gardener
- [ ] Every skill on one screen, and each tool's description the
      one place the tool is explained
- [ ] A page that shows the words a role's Tendy is handed

Carrying what a Tendy knows (`proposals.md`, part 3):

- [ ] A start that is a fork: one more input on the call that
      starts a Tendy, proved with the stand-in program
- [ ] What a fork inherits: its starter's model and account, a
      worktree of its own on its starter's branch, first words
      that give it its new job, and your words to its starter
      counted by Safety
- [ ] The same first request at every launch, so a fork, a resume
      and a change of role are read from cache
- [ ] Forks by default when a Tendy starts another, with
      independence declared in a role's code
- [ ] A "Fork" press on a Tendy's row
- [ ] With a real program: a fork answers from its starter's
      conversation in another folder, and how much is cached

### The port: what the old app does and the rebuild does not

Ruled on 18 November. From `reviews/parity-map.md`; each slice
starts from the old files it names there. Your QA and the install
wait for all of it. Two builders at a time.

- [x] 1. Your words at once: your row on send, the retry ladder,
      "Not delivered" on the row with Retry and Delete. One
      limit: a message waiting for a linked machine shows only
      as a count after a full reload, not as its own row
- [x] 2. Live replies: words, thinking and tools paint as they
      are written
- [x] 3. What the Tendy did: thinking rows, tool rows that open,
      "Message to X", the compaction divider, a switch drawn.
      The divider opens on the program's summary since slice 6
- [x] 4. Files: attach, paste, drop, limits, chips, a long
      message as a file. On stand-ins; queued messages are not
      joined into one turn as the old daemon did
- [x] 5. The box remembers: the draft in the daemon, ⌘S, ↑ ↓,
      ⌥↑ ⌥↓, ⌘↵ and Tab to queue
- [x] 6. The line under the box: context %, tokens per second,
      the usage limit; and a compaction's summary on its row,
      from the programs that report one. The
      status line moved to slice 13: the old app never drew it
      under the box
- [x] 7. Long conversations: load earlier, keep your place, the
      rest of a cut row, the paged dialog. No "Load newer"
      press: the page always holds the newest row
- [x] 8. The queue: "Steer now" and take back one message.
      "Steer now" also shows where the program cannot be
      steered and answers with a refusal there; it is hidden
      there since slice 9
- [x] 9. Commands: the `/` menu, `/compact`, `/reload`, `@` a
      Tendy, Tendy names as links
- [x] 10. Go back to a message: the pencil and `/fork`
- [x] 11. Files handed to you: the card and the downloads list;
      file links that open on the Tendy's machine
- [x] 12. Review notes on a diff. OpenCode's edits show none
- [x] 13. Program extras: Pi's widgets, the skills line,
      "Continue", "Tend stopped during this turn". Not ported:
      the status line on a
      Tendy's row, "Revive" as its own press
- [x] 14. Mail rows whole: the letter's own words, "waiting",
      "Steer now", a comment's place. Not ported: the stamp
- [x] 15. Picker extras: search, recents, a list's age, what a
      row says of its model
- [~] 16. Settings, in parts:
  - [x] appearance kept by the daemon, the keyboard list's two
        rows
  - [x] a ladder's rules, what a rung would start on, "Waiting
        for an agent", stopping a rested Tendy's program. Not
        ported: "Compact: from N% full"
  - [x] accounts without sign-in: list, add, remove, daily
        reset, an account on a rung, Claude Code on an
        account's home, a section per machine
  - [x] MCP servers (the MCP proxy), on this machine and on a
        linked one, held by every role as a base tool. Not
        ported: the keychain store
  - [~] updates: built locally and swapped in as the old app
        is (answered 19 November; both sides landed, joined
        and run for real up to the press; going back to the
        kept build is built and tested, not run on a real
        install)
  - [ ] sign-in, trying a spent account, a sign-out as an ask
        (after the first install, as you ruled)
- [x] 17. Keys and panes: the keys, back and forward, split
      panes, drag to an edge, the layout kept, a board in its
      own window that leaves the main one, the Keyboard page, a
      tab's menu
- [x] 18. Notifications. Not ported: opening a conversation at
      a given message, the dock badge
- [x] 19. Terminals: your login shell in the folder the Tendy's
      program runs in, on its machine, in a tab
- [x] 20. Archive and palette: clear all, the machine on a row,
      read an ended conversation, recents kept
- [x] 21. Health page (a new page, the old app had none)
- [x] 22. A program's own question becomes a Tend ask: on the
      board's needs-you list and in the conversation. On
      stand-ins and recorded frames; a real turn on each
      program needs your word
- [x] 23. Codex, from `packages/tend/src/codex-transport.ts` and
      `programs/codex.ts`. On a stand-in; a real Codex turn needs
      your word
- [x] 24. OpenCode, from `packages/tend/src/programs/opencode.ts`
      and its transport. On a stand-in; a real OpenCode turn
      needs your word
- [x] 25. A machine out of reach: the banner with the cause and
      "Try again now", the notes to the system, and the
      conversation saying its machine is away. Not ported: a
      redial at once when the Mac wakes
- [x] 26. Leaving: an archived Tendy and the Tendies that help it
      leave the page at once and come back if Tend refuses

### Step 6: before anything is deleted (from the goal review)

The rebuild stands alone:

- [x] `next/` owns its list of packages, its test setup and its
      checks: the root `package.json`, `bunfig.toml` and `tooling/`
      hold only what it uses, and the whole suite passed on them
      (20 November)
- [ ] What `backlog/gardens/` points at in the old tree or the
      Rust port is moved or rewritten: the design page's font, the
      proofs of goals 2 and 7, the module references in
      `rebuild.md`, the sprite sheet named in `README.md`
- [x] The nine Claude Code recordings in the Rust port moved to
      `backlog/rust-rewrite/` before it goes

No primitive bent:

- [x] The state file's unused migration step deleted, and no
      record converted from an older shape when read
- [ ] Core names no role: which role Home's Tendy wears is read,
      not written into core (with the Lead, Step 5)
- [ ] A link opened from either machine (open point, as before)
- [ ] The word "far" for the earlier one-daemon design renamed

Checks in code, so no reviewer is needed for these again:

- [ ] Core names no role and no tool
- [ ] No patch word in the rebuild's code
- [ ] No path under `next/` or `backlog/gardens/` leaves for the
      old tree or the Rust port
- [ ] No parameter that every caller hands the same value
- [ ] The acceptance scenarios run on the roles and tools that
      ship, not only on stand-ins
- [ ] A list of what the installed Tend does, each line built,
      planned or dropped by a ruling, checked against this file

What the installed Tend does that was on no plan (ruled 18
November: build these; dropped: Ogidoc, the file explorer, the
memory and disk checks around databases, the sample stations, a
rollback command of its own, mermaid and diagrams made of shapes):

- [~] Programs are yours to list, and Tend prefers none (mapped;
      the daemon starts only Claude Code today and Pi's adapter is
      wired nowhere)
  - [x] One module owns the adapters; nothing else names one
  - [x] The daemon holds a list and starts a Tendy on the entry
        its route names; two programs from one daemon
  - [x] The list is a setting, the start command names no
        program, and with none listed a start says so and starts
        nothing
  - [x] No program, account or model is chosen by Tend when you
        chose none (a start takes the first rung of the ladder
        you wrote, or the route you pick in the spawn dialog, and
        nothing else; a route with no model is "the program's own
        choice")
  - [x] Hand-off to a fresh conversation, carrying Tend's own
        history (also compaction on request, below)
  - [x] A conversation records the entry it belongs to, and a
        move to another program hands it off
  - [x] Tend asks each listed program for its models and their
        effort levels and keeps the answer, so nothing is typed
        and a switch is fast
  - [x] The app: the list on the settings page, the program on a
        Tendy's press, the model press, the spawn dialog
  - [x] Each machine's own entries and their kept models, read
        across the link
  - [ ] Adapters for `codex` and `opencode`, proved by the shared
        suite and a stand-in each
  - [ ] Sign-in and trying a spent account again (`models`,
        second half)
- [ ] Terminals
- [ ] Notifications on the desktop
- [ ] The app updates itself
- [ ] Setting up and updating a second machine
- [ ] Compaction on request (hand-off is with programs, above)
- [ ] A Tendy looks at its own page as a picture
- [ ] Attachments and files given to a Tendy
- [ ] Saved code
- [ ] Scheduled Slack messages
- [ ] The phone's relay (the phone itself is deferred by your
      ruling)

Proved on something real:

- [ ] Goal 2 (the garden screens beside the design, as
      screenshots) and goal 7 (the app opens on Home as a desktop
      app) shown on the rebuild, not on the old tree's shell
- [ ] Two real machines, Pi, and a real model behind Safety's
      reviewer (the acceptance run's last box)
