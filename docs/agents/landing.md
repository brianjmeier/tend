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
4. Run the checks on that exact commit. In Tend these are
   `bun run check-types`, `bun run check-deps` and `bun run test`. A window
   change also needs `bun run test:shell`. Run `bun run test:seal` when
   window policy, navigation or framing changes. If a check fails,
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
