# How a change reaches main

For the Upkeep garden's keeper and its Builders. Everyone else pushes only
their own branch (`AGENTS.md`, Changes and coordination).

## What he ruled

Ruled again one by one on 28 Nov (FD-R130), carrying his 21 Oct rulings:
"Yes, one keeper", "Yes, as it was", "Yes, it lands", "Installs yours, three
Builders".

- One keeper writes the backlog. It folds duplicate reports, asks the
  reporting agent for facts, and asks him only product decisions.
- A ticket with no product decision is built, reviewed and lands on main by
  itself. No pull request: "just push to main, no need for pr" (2 Oct).
- Installs are his. Nobody else installs.
- At most three Builders at once.

## The steps

1. Build on a branch in your own worktree, cut from `origin/main`.
2. An isolated review first: a reviewer who did not build it reads the
   change cold. Fix what it finds in the branch, root causes included
   (`rules.md`, Code).
3. Rebase on `origin/main`. Never merge main into the branch.
4. Run the whole suite on the rebased head, all green:
   - `bun run test:landed`, which runs `bun run check-types`,
     `bun run check-deps` and `bun run test` on a clean tree and, when all
     three pass, leaves a receipt for the head (below, After a landing)
   - `bun run test:shell` when the change touches `native/shell`
   - `bun run test:seal` when the change touches the window's policy, its
     navigation rule or `native/shell/src/frames.js`
5. Close the ticket in one commit after the fix (below).
6. Land, fast-forward only. A Builder of Upkeep lands with `upkeep.land`,
   called with nothing: it lands its worktree's head when that head closes
   the ticket on top of the fix its Reviewer approved, and otherwise says
   what to do. The keeper, and anyone else here, pushes:
   `git push origin HEAD:main`.
7. Build (below). A Builder does not: its brief says so.

Never force push. Never `git reset --hard`. Never `git stash`: the stash is
shared by every worktree. Set work aside with a commit on your branch.

## Slow suites

- `tests/tracer/window.test.ts` packs the whole app; run it alone, with a
  limit near five minutes.
- `tests/tracer` as one command takes longer than five minutes; run it in
  chunks of about twelve files.
- The seal's layout bed (`bun run test:seal`) has run past its limit in
  whole-suite runs since 30 Nov. Run it alone before calling it red
  ("Tests that fail now and then on timing", TEST-01).
- Run app tests from the repository root. From `apps/app` the DOM preload
  is skipped and input events never fire.

A timeout is a slow test, never load: time it alone, then make it fast.
Never raise its limit (`rules.md`, Tests).

## When not to land or push

- Never while an install runs: this is for the keeper and the person, as a
  Builder cannot tell; a Builder's landing during an install only means
  that build does not carry it.
- Never while another landing's suite runs. Its result is for the head it
  ran on.
- Never run a rebase, checkout or `--exec` walk in a worktree where a suite
  is running: it changes the files under the suite.

## When main moved

`git fetch`, rebase on the new `origin/main`, and run the whole suite again
on the new head. A green run on an older head does not count. If the
rebase conflicts, resolve it in the branch; if the resolution changes what
the review read, the reviewer reads it again.

A Builder then writes its ticket's `Landed:` line again, as the rebased fix
has a new name, and lands again. `upkeep.land` lands a rebase that kept the
approved patch with no new review, and refuses one that changed it: take
the closing commit off, hand in the fix with `upkeep.handIn`, and close
the ticket again once it is approved.

## Who must review

Every change gets an isolated review. These also need an independent
reviewer, one who did not build it and did not review it while it was
built, before they land:

- anything that posts on or merges his work's pull requests;
- anything that handles a credential;
- anything that gates a critical setting;
- anything that changes what may be pushed;
- anything that changes what wakes a Tendy.

A change a person sees gets a design look at its pictures before it lands:
a separate agent opens the kit page (`bun run dev:kit <port>`) headless,
dark and light, wide, a narrow pane and a phone, measures broken words,
overlap, overflow, cut text, small presses and contrast, and looks at every
shot. His words, 30 Nov: "there should be another design reviewer agent
that should check the kit with computer use / playwright" (FD-R258).

Two review rounds with the same kind of finding: stop patching. Rethink
the shape, name the invariant that makes the whole kind impossible, and
judge later findings against it.

## Closing a ticket

In one commit that follows the fix, in the same landing (it changes only
`backlog/`, so the suite is not run again for it):

- `Status: done` on the ticket;
- a `Landed: <commit>` line under its header, naming the commit that
  holds the fix. If main moved and you rebased, the fix has a new name:
  write the line again before you land;
- its row in `backlog/README.md` brought level.

`in-review` means the work is handed in and a reviewer is on it. A ticket
never stays `in-review` with no Tendy on it.

## After a landing

Build, without asking: `bun run install:local` from the install checkout.
His words, 2 Dec (FD-R412): "do build always, no need to wait for my word.
Just wait for installing proper, not building. Remember to delete old builds
to save storage, only keep the previous one in case we need to rollback".

- Build from main only: "Make sure that we always build from main, not from
  unmerged branches" (15 Oct).
- The build runs no tests for a head that `bun run test:landed` passed.
  The receipt is `.cache/tend/landed/<commit>.json` in the main checkout,
  which every worktree shares, so the install checkout finds the one the
  lane left. It is taken when the build's head is that commit, or its
  release commit, which moves only the version pins; the build's notes
  then say tested. Any other change on top, a commit after the run
  included, and the build runs its changed groups as before. So run
  `test:landed` on the very head you push to main. `--full` still runs
  every group.
- One build at a time, never beside a landing suite.
- Keep the installed build and the newest. Remove the rest.
- Never install. "Refresh to install" is his press.

## What a Builder never touches

- The installed app and its data in `~/Library/Application Support/dev.tend`.
- The devbox, beyond reading (`rules.md`, His work and his data).
- His set-up repository.
- Another Builder's worktree or branch.
- Real data from his work: no names, repositories, tickets, people or
  content of it in code, tests, tickets, briefs or commits. Use invented
  names.
