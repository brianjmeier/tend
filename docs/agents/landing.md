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
4. Run the checks on that exact commit. In Tend, run `bun run verify`
   (or `bun run verify --auto` to also include `test:shell`, `test:seal` or
   `test:computer` when those paths changed; pass `--seal` or `--shell`
   explicitly when needed). `bun run verify` automatically resolves the pinned
   Bun and Rust toolchains, runs `check-types`, `check-deps` (which already
   covers `check-tree` and `check-runtime`), `check-lint` and `check-format`
   in parallel, runs the test suite with concise failure output, saves per-step
   logs under `.cache/tend/verify/`, and reports `HEAD`/`END` and tree status.
   When the commit changes shipped code in `roles/` or `toolkits/`, run
   `bun run verify --auto`: it also runs `check-words`, which asks a signed-in
   `claude` whether a line added since `origin/main` names a real person, a
   login or a private repository. It reads committed lines only, and it fails
   when `claude` cannot answer. An agent whose `claude` is not signed in stops
   there: it does not count the check as passed or leave it out. It names the
   commit and asks the person to run `bun run check-words` on it, from a
   terminal where `claude` is signed in.
   For fast iteration while editing, use `bun run check`,
   `bun run verify --changed`, or `bun run verify --fast`. If a check fails,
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
