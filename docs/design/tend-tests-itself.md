# Tend tests and improves Tend

Two loops share one part, a **Tend in development**: a Tend made from a
checkout, with its own data, socket, ports and page, that never touches an
installed one.

```
 main moves ──▶ Upkeep runs a journey ──▶ fails twice ──▶ report with pictures
     ▲              (a Tend in development)                      │
     │                                                           ▼
   lands ◀── review ◀── Builder changes code, sees it ◀──── ticket
                        (a Tend in development that reloads)
```

## Questions to answer

| #   | Question                                              | Recommendation                                                                                                                                                 |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Turn on journeys in the Upkeep garden?                | Yes, on the Mac, once 0.0.25 is on main. Each commit costs about 10 seconds a journey.                                                                         |
| 2   | Does a failing journey stop a release?                | No. It files a report. Decide again once ten journeys have run for a week without a false failure.                                                             |
| 3   | May computer use operate a development Tend's window? | Yes, only a window with a development label. The installed Tend stays closed to it.                                                                            |
| 4   | Who approves a feature Upkeep builds?                 | As today: a ticket with no product decision lands after review. One that changes what the person sees waits for them, with pictures from the development Tend. |
| 5   | Which agent program runs in a development Tend?       | Journeys use the stand-in, so they are free and repeatable. A feature Builder may use the machine's own sign-in, as `bun run dev` does now.                    |

## What works now

- `bun run dev` starts one Tend in development and Ctrl+C stops it. An edit to
  the page shows at once. An edit to the daemon replaces the daemon in under a
  second and the page stays open.
- `bun run test journeys first-run` starts that Tend for a person who does not
  exist, uses it in a WebKit page, and keeps pictures, text, log and result.
- An Upkeep toolkit can run it: a listener picks the journey, runs it on main,
  files a failure, and closes the report when the journey passes.

## The QA plan

The cheapest way that would show the fault wins:

- **T** a unit or acceptance test, no process
- **D** a real daemon with the stand-in program (`tests/tracer`)
- **P** a page: a Tend in development in WebKit (`tests/journeys`)
- **W** a real window, with computer use

"Covered" names what exists today. Most of Tend has T and D. What is missing
is P: a person's path through the real page and real daemon together.

| Area            | Journey                      | Steps                                             | Must be seen                                   | Way             | Covered today             |
| --------------- | ---------------------------- | ------------------------------------------------- | ---------------------------------------------- | --------------- | ------------------------- |
| First run       | Meet Tendy                   | Open, greet, say something, reopen                | Home starts by itself, an answer, still there  | P               | **Yes, new**              |
| First run       | Choose a program             | Two programs installed; pick one                  | Both offered; Home runs the picked one         | P               | T                         |
| First run       | No program                   | None installed; install; try again                | Says so; then goes on                          | P               | T                         |
| Chats           | Send while it works          | Say two things; stop                              | Second waits its turn; stop ends it            | P               | D                         |
| Chats           | Go back                      | Go back to an earlier message; say another        | The later turn is gone                         | P               | D                         |
| Chats           | Long chat                    | Open a chat of 2,000 turns; scroll; leave; return | Opens where it was left, never blank           | P               | T                         |
| Chats           | Daemon restarts              | Say something; restart; say more                  | Same page answers, nothing lost                | P               | D                         |
| Chats           | Attach a file                | Attach; send; reopen                              | The file is in the message                     | P               | T                         |
| Boards          | A Tendy draws                | Ask for a card; press it                          | Card appears; the press reaches the Tendy      | P               | D                         |
| Boards          | Drag and zoom                | Drag a card; zoom; reload                         | It stays where it was put                      | P               | T                         |
| Asks            | Answer an ask                | A Tendy asks; answer from the board               | It leaves Needs you; the Tendy goes on         | P               | D                         |
| Asks            | Answer after a restart       | Ask; restart; answer                              | The ask is still there and is answered once    | P               | D                         |
| Asks            | Propose a setting            | A Tendy proposes; press Change                    | The setting changed once, by the person        | P               | T                         |
| Gardens         | Start a Tendy                | New Tendy; brief it; see it work                  | It is in the tree with its state               | P               | D                         |
| Gardens         | Snooze, archive, restore     | Do each on one garden                             | Leaves and returns whole                       | P               | D                         |
| Gardens         | Start one with a repository  | Choose a local repository; start a Builder        | Its worktree exists; the checkout is unchanged | P               | D                         |
| Settings        | Change and reopen            | Change model, theme, a toolkit; reopen            | Each one kept                                  | P               | T                         |
| Settings        | A broken folder of one's own | Load a toolkit that does not compile              | Named, the rest still works                    | P               | D                         |
| Accounts        | Sign in, out, limit reached  | Stand-in accounts; use one up                     | The next account is used; the person is told   | P               | T                         |
| Linked machines | Link, work, lose, return     | Stand-in ssh; start a Tendy there; cut; reconnect | Shown away, then back; no turn lost            | D + P           | D                         |
| Linked machines | A real second machine        | Link to a Linux container                         | Installs and answers                           | D               | Release checks            |
| Pull requests   | Follow one to merged         | Stand-in GitHub; checks fail, pass, merge         | Each state on the board                        | P               | T                         |
| Pull requests   | A review goes back           | Review asks for changes; Builder answers          | Round two starts by itself                     | P               | D                         |
| Resources       | Lease and release            | Lease a server; end the Tendy                     | Shown, then gone; nothing left running         | P               | D                         |
| Resources       | Restart with a lease         | Lease; restart                                    | Still held, still shown                        | P               | D                         |
| Phone           | Pair and answer              | Relay on this machine; pair; answer an ask        | Answer arrives; survives losing the relay      | P at phone size | By hand, in the simulator |
| Phone           | On the simulator             | The same, in the built app                        | Keyboard and safe areas do not cover it        | W               | By hand                   |
| Updates         | From the last release        | Install it; make data; update                     | Same gardens, chats and settings               | D               | Release checks            |
| Updates         | Go back                      | Update; go back                                   | Refused or whole, never half                   | D               | D                         |
| Updates         | Update in the window         | Press Update in the last release                  | Window returns by itself, on the new one       | W               | By hand                   |
| Window          | Native parts                 | Move, full screen, quit, reopen, ⌘ keys, menu     | Each does what the Mac does                    | W               | T, seal                   |
| Window          | Permissions and notices      | Refuse and allow; get a notice; click it          | Right words; opens the right garden            | W               | No                        |
| Overlay         | Home over other apps         | Turn on; open; answer                             | On top, takes no focus until asked             | W               | T, seal                   |

Five rows need a real window. They wait for the new computer use. Every other
row runs without it.

## How Upkeep runs it

Code decides all of this. No agent chooses, remembers or routes.

1. **What and when.** A listener looks every five minutes. For each commit on
   main every journey runs once, one at a time. A failing one goes first, then
   one never run, then the longest unrun.
2. **Where.** In a checkout Upkeep keeps for this alone, not the keeper's.
3. **Failure.** A busy computer can fail a run, so the first failure is only
   run again, on that same commit even when main has moved. A second files a
   report. A journey that never ends counts as run, so the others go on.
4. **The same trouble.** A report is known by its journey and the step that
   failed. The same one again joins it and counts up.
5. **Evidence.** The keeper is handed what was expected, what happened, and the
   paths of the pictures, page text and log.
6. **From there it is today's flow.** Keeper, ticket, Builder, Reviewer, land.
7. **Closing.** The next commit runs the journey again. When it passes, the
   report closes by itself. No agent says that it is fixed.

A run that gives no result, such as a computer with no browser, is told as
the listener's own failure and never as a fault in Tend.

This part lives in the maintainer's folder beside the rest of Upkeep. The
journeys and the Tend in development are in this repository, for everyone.

## Building features

A Builder should see its change running before it hands it in. Today it can
only run tests. It gets one tool, `development.start`, that starts the Tend in
development of its own worktree, and answers the address. Tend ends it with
the Tendy.

What reloads in a Tend in development:

| Part                       | Today                                 | Gap                                                                                                    |
| -------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Page                       | At once, state kept                   | None                                                                                                   |
| Roles and toolkits         | Within a second, by the daemon itself | None                                                                                                   |
| Daemon and shared packages | Under a second, page stays open       | A turn that was running is cut, then picked up again as after any restart                              |
| Window (Rust)              | Built and opened by hand              | Open a window with a development label on the development page, and build again only when Rust changes |
| Phone apps                 | Built by hand                         | Leave it: use the page at phone size                                                                   |

**Kept apart from the installed Tend.** Its data folder, socket and gateway
port come from the checkout's path, so two worktrees never meet. It installs no
launch agent. A window needs the same: its own label, name and icon mark, and
no updater. The installed window's label is refused outright.

**One thing it does share** under `bun run dev`: the home folder, so agent
programs use the person's own sign-in. Journeys share nothing, as their home is
empty and is deleted afterwards.

## Order

The tickets are in [backlog/self-testing](../../backlog/self-testing/issues).
Each is useful without the next.
