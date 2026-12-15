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

## The Upkeep example

The [example toolkit](../../tests/own/README.md#upkeep-trouble-reported-from-any-machine-and-the-backlog-a-repository-keeps)
reads tickets from the selected repository's main branch. Run it only
where you have permission to maintain that backlog. Copying the source
does not start a keeper or grant permission to push. Keep personal reports
and identifying details out of public tickets.

One keeper groups reports by cause and maintains the ticket files and
`backlog/README.md`. A change confined to the backlog can follow the
repository's documentation review process. Link a report to its ticket
after it lands. Leave implementation and review to separate roles.

For changes involving credentials, push permissions, critical settings,
automations, or actions on another repository, have an independent
reviewer check the relevant boundaries before landing. For visible
changes also check wide and narrow layouts in both themes.

## Closing a ticket

After approval, the Builder adds one commit directly after the tested fix.
Change only the ticket and its row in `backlog/README.md`. Set the ticket
to `Status: done` and write the approved fix's commit ID on its `Landed:`
line. The example's `upkeep.land` checks the patch and closing commit
before requesting a fast-forward of main. Use it only if the project
authorizes this workflow. If main moves, repeat the checks on the new
base and get a new review for any changed patch. Never force a push.
