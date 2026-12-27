# Landing a change

These are example rules for a repository you control. Set permissions for
that repository before enabling any automatic landing.

1. Start on a separate branch based on the current main commit. Reproduce
   the behaviour with a failing test, then make the change.
2. Have another reviewer check the patch. Check that the tests exercise the
   requested behaviour and that unrelated work, credentials, and local
   configuration are left alone.
3. Rebase on current main. Review how the change interacts with new work
   even when Git can combine it automatically.
4. Run the checks on that exact commit. In Tend, run `bun run verify`. It
   finds the pinned Bun, runs `bun run check` (types, lint, format and
   architecture), then every test, then the shell, seal and Computer Use
   tests that the change since `origin/main` touches. It keeps each step's
   log under `.cache/tend/verify/latest/` and reports `HEAD`, `END` and the
   state of the tree.
   When the commit changes shipped code in `roles/` or `toolkits/`, it also
   runs `check words`, which asks Opus, through a signed-in `claude`,
   whether a line added since `origin/main` names a real person, a login or
   a private repository.
   It sends only the added shipping lines selected from committed changes
   to an unsaved Claude Code session with no tools. A missing or malformed
   verdict fails the check, and so does an answer from another model. It uses
   the sign-in `claude` has on the machine. An agent program can replace that
   sign-in in the shells it starts, so an agent runs the check in a clean
   environment:

       env -i HOME="$HOME" USER="$USER" PATH="$PATH" bun run check words

   An agent whose `claude` is still not signed in stops there: it does not
   count the check as passed or leave it out, and it does not copy a key out
   of the person's settings. It names the commit and asks the person to run
   `bun run check words` on it, from a terminal where `claude` is signed in.
   While editing, use `bun run check`, `bun run verify --changed` or
   `bun run verify --fast`. If a check fails,
   reproduce and fix the cause, then repeat the checks.

5. Push the branch and hand the tested commit to the reviewer. Resolve
   findings on the same branch. Record the accepted commit in the ticket
   and update the index after review.
6. A configured, authorized owner may land the reviewed work. If the base
   moved, return to step 3. Keep publishing and installing separate.

For changes involving credentials, push permissions, critical settings,
automations, or actions on another repository, have an independent
reviewer check the relevant boundaries before landing. For visible
changes also check wide and narrow layouts in both themes.

## Closing a ticket

After approval, the Builder adds one commit directly after the tested fix.
Change only the ticket and its row in `backlog/README.md`. Set the ticket
to `Status: done` and write the approved fix's commit ID on its `Landed:`
line. If main moves, repeat the checks on the new
base and get a new review for any changed patch. Never force a push.

## Closing a report

End a commit that fixes a trouble an agent reported with one line for each
report, giving at least the first 12 characters of the report's key:

    Fixes-report: 0123456789ab

A toolkit that collects reports can then close them once the Tend it runs
in was built with that commit. Write the line only for a fix the commit
holds, or that main already holds.
