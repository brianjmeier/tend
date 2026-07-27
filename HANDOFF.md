# Tend handoff — 2026-07-27

Every numbered queue item from the last handoff, §0 through §8, is merged. What
remains was **found today**, not carried in.

Gates, run from `tend/` (never the repo root, and use absolute paths — a zoxide
`cd` shim hijacks bare relative `cd`): **798 bun / 97 cargo / 0 fail**,
`bun run check-types` covers three projects. Local main, nothing pushed.

`cargo test` needs **both** `bun run build:sidecar` and `bun run build` — the
Tauri proc-macro panics on a missing `ui/dist`, and the sidecar alone is not
enough. (The old handoff named only the sidecar.)

## How to work this

The strategy that produced today's 32 merges, and which Brian wants kept:

- **Orchestrate, don't implement.** Lead spreads work across subagents and
  integrates. **Opus implements, Fable reviews** — by role, not by who drives.
- **Gate on a detached worktree pinned to the sha**, never on a live agent's
  checkout. Measuring a branch while its agent edits it produced three different
  counts from one tree today.
- **The gate command must grep for `(fail)`.** Two of us lost a failure's name to
  `tail -n` on the one command where it mattered, having just said so out loud.
  The habit has to be in the command, not in the intention.
- **Give independent workstreams their own git worktree**, symlink
  `tend/node_modules`, point `CARGO_TARGET_DIR` at the main clone's warm target.
  `git merge-tree --write-tree` gives conflict shape before you pick an order.
- **Close with a simplification + `improve-codebase-architecture` pass**, and let
  **the agents pick the modules and seams**. Today that produced 4 cuts and 5
  refusals, and the refusals were the better half.
- **UI is not done without captures.** Light and dark at 2160×1350 from
  `ui/visual.html`, filed under `docs/ui-audit-<date>-<topic>/` with a README —
  and read the PNGs back yourself.

**Agent messages cross constantly.** Every agent reported "done" before a review
landed, and several went idle without picking up an assignment already sent. The
durable state is the branch, not the mailbox — but read it with `git log
--oneline -3 <branch>`, not `git rev-list --count main..<branch>`, which is 0
both before work starts *and after you merge it*. That misreading cost five
messages and one double-assignment.

## The one lesson under all the others

**A reference point that isn't where you think it is.** It caught four people
today, in seven forms:

- `main` that has moved since the number in your brief
- `HEAD` that never held the work — `git checkout -- <file>` to undo a mutation
  test destroys it (**mutation-test only after committing**)
- a branch state read at assignment time, stale by construction
- a regex matching the first of two sentinels in one file
- a suite run against a worktree the agent was still editing
- a test seam modelling a listing that was *never* true, where the real race is a
  listing that **was** true when read and stopped being true before it was walked

The error never announces itself as that class. It just looks like a wrong answer.

**A correction, kept because it is the best specimen in the file.** An earlier
version of this handoff said `-t` isolation *manufactures* failures in
`daemon.test.ts` — that the instrument lies. It does not. Extracting the test to
a standalone file with **no filter anywhere** hung it 3 times in 4. Running a test
without its siblings genuinely raises the odds of a real race, and the sibling
that appeared to fix it was only changing the timing. `-t` was the messenger.

The true observation was that a `-t` result differs from an unfiltered one; the
false generalisation was that the tool is untrustworthy — which would have taught
the next reader to distrust a working instrument. What survives is ordinary care:
**a `-t` result wants confirming unfiltered**, because `-t` changes what has
already run and therefore changes probabilities. That is not a trap.

Both the claim and its correction came from the same agent, who went and checked
an instrument it had already condemned.

## And its twin

The reference-point family has a sibling, and they are the same mistake in
different clothes:

- **The reference point that is not where you think it is** — a `main` that has
  moved, a `HEAD` that never held the work, a branch state read at assignment
  time, a regex that matched the first of two sentinels.
- **The instrument that changes the thing it measures** — a listing injected to
  model a race that was never the race, a `-t` filter, a mutation test run before
  committing, a suite measured against a worktree still being written.

> Both announce themselves as a wrong answer rather than as a wrong method, which
> is why they cost so much, and why they were caught only by going back to check
> something already believed.

That last clause is the whole method. **Every finding tonight came from someone
re-examining something they already believed** — a merged fix, a passing guard, a
working instrument, their own commit from two hours earlier.

## What a guard is worth

Nine tests were found today named for behaviour they don't assert. That is not a
run of bad luck; it is the dominant defect mode in this codebase, and every
branch hit it independently. The variants, because they are not the same bug:

1. **A test whose scenario made its assertion unfalsifiable.** "Rejects source,
   unavailable and issue-bearing destinations" had three contexts, all
   ineligible — nowhere a drop could legally land. Nothing could have failed it.
2. **A test whose shape is the scar of the defect it appears to cover.** The
   companion test reached its companion by stashing `setup`'s toolkit in a
   module-level `let` — proving a closure works, never that a *command's* toolkit
   does, because the missing doorway forced the workaround that became the test.
3. **A guard satisfied by prose.** A text-matching ratchet is satisfied by a
   comment containing the string — and **documentation of a bug is the most
   likely place for that string to appear**, so the guard is most fragile exactly
   when someone does the right thing. Three instances, one of them inside a guard
   built that morning against the same class.
4. **A guard that punishes prose.** The inverse, caught before shipping: a scan
   for old version numbers went red on the doc correctly naming the version that
   *fails*. A matcher aimed at a file rather than at a meaning, both directions.
5. **`toContain` ratifying a downgrade**, because a degraded string still
   contains the good one. Where the whole sentence is the deliverable, `toBe`.
6. **`Object.isFrozen(undefined) === true`** — an assertion that passes when the
   thing it checks isn't there. 21 call sites, not the 6 first counted.
7. **A test that passed against broken code because its own setup precluded the
   thing under test** — a fingerprint computation between two writes takes longer
   than the millisecond the hazard needs, so the precondition never held.
8. **A test that only passes because of a sibling** (task 36, open).
9. **A guard proven by a red that landed on someone else's line.** Bun aborts at
   the first failed `expect`, so a coarse break red-lights the *earliest*
   assertion. **The attack must exercise the mechanism the guard is about** — a
   fixture that can't express the collision (`worker-10` under a dash separator
   is not a neighbour) makes a guard look proven when the attack never reached it.

And one that is not about tests: **a simplification that quietly retires the
property the thing exists for.** A generic `TEND_VALUE=` sentinel is tidier and
would have made the harness send a different remote command than `homes.rs`
sends — so the harness would stop being a harness, with every test green except
one built for an unrelated reason. Ratchets are not there to catch carelessness.
They are there to catch improvements that cost something invisible.

## Daemon homes could not have worked

Three separate defects had to be fixed before a remote home could function, and
all three passed every local gate through four implemented phases:

1. **The tunnel forwarded to a relative path.** `homes.rs` built
   `-L <local>:.tend/tend.sock`, and sshd resolves a relative remote socket path
   against **`/`**, not `$HOME`. The phase-1 brief asserted the opposite in so
   many words — **the code obeyed a doc**, and that sentence is now corrected in
   place. The local bind succeeds either way, so `ExitOnForwardFailure` never
   trips: a live tunnel, a refused probe, and a healthy daemon reported as a
   corpse.
2. **Remote homes were never set up when the local daemon was unavailable at
   bootstrap** — `setupRemoteHomes` ran after an early return. This rebuilt the
   single point of failure that decision 1 of 2026-07-17 rejected an architecture
   to avoid. The comment above the block already said their streams are
   independent; the placement contradicted it one screen up.
3. **Remote contexts were dropped whenever the local snapshot was absent** — and
   `localState.snapshot` is undefined *exactly* while no local snapshot has ever
   arrived, which is permanent for a daemon that cannot publish. So the build
   fingerprint, merged hours earlier as a fix, turned a momentary window into a
   session-long blackout of every healthy remote home.

None of these was visible from inside any single branch.

## The container is the reason we know

Brian proposed a Docker stand-in when `dev-brian` went unreachable. It was built
**deliberately unkind** — zellij at `~/.local/bin` and off the non-interactive
PATH, six live sessions in the default namespace, decoy `~/beehive` and `~/.pi` —
because a gentler remote than the real box is the fake-skips-the-codec habit
wearing a Dockerfile.

It found, in order: the tunnel path; a bug in the *fix* for the tunnel path
(`$HOME` read positionally out of a stream a chatty `.bashrc` also writes to);
a bug in its own harness; two filesystem-semantics bugs invisible on APFS
(`readdir` order in the **capability-file** test, `utimes(Date)` truncation); the
zellij version; and `detect-arch` blaming the CPU for a talkative dotfile.

`docs/devbox-container.md` has the runbook. Cold run: **9/9 in 57 seconds**. The
full suite passes on Linux at parity. **Two checklist lines genuinely failed
before they passed** — that is what licenses the other seven.

**Live-only residue, corrected down to three:** codex on Brian's subscription and
his eyes on the *rendering* (the driver asserts the data the pixels project, which
is a different claim); one sleep/wake over the real IAP tunnel at real latency;
and the real box's own facts — its sshd, its zellij, whether ~30 sessions behave
like six. The zellij mismatch was exactly that class and it bit inside a day.

**The container has drifted** from a clean `up` + `provision` + kit-install
(mutation testing left restored-but-not-byte-identical state). Re-run the cold
sequence before relying on it for evidence.

## Search versus position

A design rule the repo already contained and had never named, now in `ssh.rs`'s
module doc with the three options **ranked** rather than a warning attached:

> Recognise a shape if you can. Sentinel-and-prefix if the value has no shape.
> Exact-match the whole output only when you control the far side — which over
> ssh you never do.

`$HOME` and `uname -sm` were read **positionally**; `attachment.rs`'s session
listing **searches** for a line matching a shape and is immune. Search survives
an unrelated writer on the stream; position cannot. Exactly three instances, two
now closed, `uds.rs` excluded because HTTP framing has defined offsets.

## Next: a storage seam for contexts — **critique this before building it**

**Read this section as a proposal under suspicion, not a spec.** It was designed at
the very end of a long session with the lead's context nearly exhausted, from a
sample of exactly two contexts, and it has not been reviewed by anyone. Brian's
instruction was explicit: *the next session should criticise the implementation of
the idea.* Attack it first; build only what survives.

### The observation, which is solid

The daemon **never computes a path** — it is told all four (`--contexts-directory`,
`--registry-path`, `--repository-path`, `--socket-path`). That is precisely why one
binary runs correctly on macOS and Linux.

Contexts are told **nothing**, so they reverse-engineer the shell's layout by hand.
`worker-workspaces.ts` and `review-workspaces.ts` both contain:

```
join(homedir(), "Library", "Application Support", "dev.michiadas.tend",
     "workspaces", "workers")
```

`~/Library/Application Support` is macOS-only. On Linux it resolves to a writable
but meaningless path, so it fails *quietly* — the session's own favourite shape.
This is the concrete blocker on running those contexts on a remote home.

### The proposal, which is not

`toolkit.storage`, beside `sessions` and `companion`:

```
readonly directory: Effect<string, ContextStorageError>
readonly forSession: (sessionId: string) => Effect<string, ContextStorageError>
```

Both create on first ask. `directory` lives as long as the context; `forSession`
is removed when that session is cleaned up. Everything under `<state>/<contextId>/`,
so scoping needs no validation. Tend gives a *place*; `provisionWorkspace` and the
word "workspace" stay in userland, per the anti-coupling law.

### What to attack, in the order I'd attack it

1. **The fifth flag may be the wrong shape entirely.** The proposal adds
   `--state-directory`, which means `daemon-sidecar.ts`'s hard
   `arguments_.length !== 8`, `daemon.rs`, and `provision.rs`'s
   `START_DAEMON_SCRIPT` all change together — a cross-language argv change.
   **Deriving the root from an existing path** (a sibling of `registryPath`, say)
   costs nothing and was never seriously weighed. Weigh it.
2. **Auto-removal on cleanup may destroy evidence.** A failed session's workspace
   is exactly what someone wants to inspect afterwards. "Lifetime carried by the
   name, not a flag" is a tidy sentence and may be the wrong trade. Check what
   `onSessionCleanup` currently guarantees before believing the wiring is free.
3. **The sample is two contexts.** `pr-medics`, `board-agent` and `codex-smoke`
   were never checked for whether they want this at all. Two instances is where
   this session repeatedly mistook a coincidence for a class.
4. **`storage` may be the wrong home.** Toolkit namespace, or an injected value at
   definition time? `setBoard`/`setIntake` are flat verbs; `sessions`/`companion`
   are namespaces. The precedent is genuinely mixed.
5. **Verify by removal, not by reading**: delete the macOS path from one context
   and confirm what actually breaks, rather than trusting the analysis above.

### A separate gap — do not conflate it

`provision.rs`'s `START_DAEMON_SCRIPT` launches a remote daemon with
`--repository-path "$HOME"`. So a remote home's "repository" is just the home
directory, and `workers`/`reviewers` would have **nothing real to clone from** on
`dev-brian` even with storage fixed. Whether a remote home should get a real
repository — configured per home, cloned at provision, or neither — is its own
decision. `pr-babysitters` does not care, which is what makes it the honest first
context to move.

## Open

1. **One unexplained failure, seen once.** `the production daemon binds before
   initialization and recovers in place` failed at 257ms in a gate run, then three
   clean runs; the commit under test was whitespace and a moved comment. Four
   intermittents *were* closed that night — two mechanisms in `repeated edits`,
   the rename race, the daemon teardown — so by the standard the person who
   closed them set, **this is something new rather than one of the four**.
   `dec123` measured the same test at 0/8 in isolation, failing only inside a
   full-suite run, which is where to start. Do not fold it into the closed four.
   Its shape matches the one that *was* closed — fast failure, full-suite only,
   clean in isolation — which is suggestive and is exactly why it wants its own
   investigation rather than an inherited conclusion. **Method, earned the hard
   way tonight: check it without `-t`, in a standalone file, before believing
   anything about isolation.**

2. **The suite is ~4× slower under saturation** — measured at load average 219 on
   16 cores, with four agents competing. That alone no longer reddens it, but
   treat a slow run's failure as a finding rather than as noise, and **capture the
   name**. No poison cascades were ever found (`grep "test() inside another test"`
   was 0 throughout), so the documented bun gotcha is *not* what was happening.
3. **`discoverContexts` takes seven positional parameters, two of them mutated
   outputs**, and **the reload loop's interaction with `activeVersions` is
   unsurveyed** — deliberately, by the one person who knows the surrounding code
   best: *"a survey by someone who has spent the night inside the two functions
   upstream of it is the survey most likely to mistake familiarity for
   understanding."* It wants fresh eyes, not more familiar ones.
4. **The remaining live checks** — the three residues above.

**`Scope.extend` onto a *closing* scope hangs rather than failing.** That is
Effect's behaviour, not ours, and nothing else in the tree does it today — but
any handler extending a scope it does not own can be made to hang by closing that
scope underneath it, and the symptom is a timeout with **no error at all**. The
daemon-teardown bug was exactly this, and it read as load-dependence for a day.

## Known-ugly, deliberate

- **The structured interaction-delivery rail is NOT built, on purpose.** Nothing
  in pi's extension surface starts a turn from outside one, so the first question
  is whether pi can be woken out-of-band at all; if not, the honest outcome is
  the typed line *shrinks to a nudge*. `docs/context-tools-and-companions.md` §6.1.
- **The two example forks are now governed** — a ratchet pins the four
  byte-identical pure functions and names `classifyPullRequest` as the sanctioned
  divergence, *and asserts the exception is still an exception*. Bug 4's class,
  caught without forcing feature parity nobody wants.
- **Two wire-contract ratchets that look like duplication must stay two.** Each
  language's gate catches its own direction: whoever rewords a `.rs` runs cargo,
  whoever rewords a `.ts` runs bun. The duplication is the mechanism, not an
  accident of it. Written into both files.
- **`let _ = &health.status;` is load-bearing.** Serde consumes the field, and
  `deny_unknown_fields` is what turns a non-Tend socket answering plausible JSON
  into `Ambiguous` rather than `Connected`. No test would catch its removal —
  every fixture supplies a valid status. The reason is now in the code.
- **The attachment guard is better than it was and weaker than it reads.** The
  comment hole is closed by stripping, but the claim it enforces is only
  "*somewhere* in the renderer this sentence is spelled and matches Rust" — not
  "the comparison site still exists". **Deleting one of the two comparisons still
  passes.** Worth tightening if anyone is in that file; the format-string
  technique does not transfer, because the sentence is a bare `const`.
- `daemon.test.ts` imports the wire client from `examples/profiles/` — a core
  gate depending on a userland file authors are told to copy.
- Live-config drift: `~/.config/tend/{contexts,profiles}` are copies of
  `examples/`. Undecided: symlinks, or a deliberate copy step.

## Gotchas that cost real time

- **zellij silently drops unaddressed input on unwatched sessions (exit 0).**
  `sendInput` is pane-addressed; never trust an unaddressed write. Minimum
  version is **0.44.1**, measured — `--help` does not list `--layout-string` even
  on versions that accept it, so acceptance is the only honest probe.
- **The zoxide `cd` shim** hijacks bare relative `cd`. Absolute paths only.
- **A pushed binary does not run until the daemon restarts.** `start-daemon` is
  lock-guarded and never kills anything, so a live proof can silently test the
  *old* binary. TERM the old daemon at every install.
- **`COPYFILE_DISABLE=1` is load-bearing** when packing from macOS, or AppleDouble
  `._*` files are collected as test files: 744 tests across 96 files, 48 errors,
  all resource forks.
- **The container is shared mutable state** between agents. One agent's transient
  `.bashrc` edit landed inside another's provisioning run.
- An agent going idle without reporting may have written its report as plain text
  instead of sending it — **read `git log` before asking again.**
