# Review of 4 December 2026: modernize, simplify, architecture, verification

Asked while he was away: review, modernize and test the tree; run simplify in
chunks over all of it; follow the pstack principles and
improve-codebase-architecture, deciding by debate instead of asking him; find
where formal and informal verification would pay. Everything here was done
on the branch `claude/modernize-test-repo-h730s3`, cut from `778123d` (tend
0.1.50). Nothing was installed or published, and nothing reached main.

## What changed, in the order it landed

**Simplify, in eleven chunks.** One agent per chunk in its own worktree, each
under `rules.md`, each read by the lead before it was picked onto the branch:
the daemon (two chunks), the app (three), `packages/tend` with `world`, the
wire packages (`protocol`, `client`, `pipe`, `repo`), `programs` with `view`
and `kit`, the toolkits with the roles, the small apps with `tooling` and the
tests' support code, and the window's Rust. 194 files, +1,033 / −1,571. What
it did is mostly copies made one (a byte join, a refused-stream reader, field
readers across the four program adapters, launch refusals, `isRecord` where a
record was checked by hand, the press latch and loader glyph, the folded
line, part keys from `partKey` not a cast), unused code removed (the never
mounted `CommentsList`, `HOME_GARDEN_ID`, `startsIn`, unused imports and
exports), nested ternaries and `continue` named away, and 25 `as unknown as
Json` casts the types already satisfy. Behaviour was kept: no assertion was
weakened. Two small, deliberate exceptions: a version with leading zeros now
gets the general mismatch words in the app's updates, and a launch reason
longer than twelve lines is cut like every other.

One commit was left out on purpose: a shared `serially()` queue (REV-02),
because who owns queues, Effect or plain TypeScript, is his call.

**Architecture, by debate.** A fresh agent walked the tree for deepening
candidates ([evidence/architecture-candidates.md](evidence/architecture-candidates.md)).
An advocate and a skeptic argued them against `rules.md`, then rebutted each
other ([advocate](evidence/debate-advocate.md), [skeptic](evidence/debate-skeptic.md));
the lead judged ([verdict](evidence/debate-verdict.md)).

- Built: who may ask a Tendy-only verb is decided once, in `openTend`
  (`packages/tend/src/tend.ts`). Both hosts stop re-checking; each `Host` verb
  a Tendy alone may ask takes the Tendy `openTend` resolved. The debate found
  a drift no test caught: the fake garden recorded a supervisor's push and
  answered `pushed` where the daemon refused. A contract case now runs on
  both hosts, and a table test calls every Tendy-only verb as a supervisor,
  a toolkit and the person with a host that throws if reached.
- Built, narrowed as the skeptic conceded: one tool-run step, `settleTool` in
  `packages/tend/src/run.ts`, for the daemon and the SDK and fake garden:
  input decoding, the invalid and deadline words, a throw becoming
  `unreachable`, opening and ending the Tend; and one `heldToolFor` for which
  tool answers a call. A watch is `unwatched` or `watched` (signal, span,
  report). Each keeps the microtask timing its side always had: unifying it
  made two tickets tests answer differently, so it was backed out, under the
  stop condition the debate set. The whole call pipeline was not merged: its
  differences (Safety's pending, admission, recording) are deliberate.
- Tickets: an indexed roster view (REV-01, measure first, FD-R552), the serial
  queue (REV-02), Continue decided once (REV-03), the fake's call
  suggestions (REV-04).
- Dropped: a single module for Home's move (its claimed import cycle is not
  there) and shrinking `Tendies` as one change.

**Verification.** A scout ranked fifteen places
([evidence/verification-opportunities.md](evidence/verification-opportunities.md)),
probing as it went. Each property below is a plain `bun test` under two
seconds; where it found a bug the test went red first.

| Where | Property | Technique | Result |
| --- | --- | --- | --- |
| `toolkits/safety-rules` | a denied command stays denied inside any program that runs it | 2,000 seeded lines nesting 19 wrappers, separators and reserved words, plus every wrapper form exhaustively | **Bug, fixed.** `find . -exec rm -rf ~ \;` and `watch -n1 rm -rf ~` were *allowed* under an absolute deny when find or watch was allowed; so were fd, setsid, ionice, taskset, flock, parallel. Over-strictness the fix first brought (stacked wrappers, `fd -tx`) was found by an isolated review run old against new, and fixed. |
| `apps/relay/src/core.ts` | a closed socket is never sent to and stays retired; pipe ids rise; pipe and byte bounds hold; a woken relay equals the one that slept | seeded random walk, 300 seeds × 60 steps, invariants after every step | **Three bugs, fixed.** A replaced endpoint's session never ended: a late ping got a pong after close and the old socket came back from retired. A claimed daemon closed for a bad text kept its route. A daemon closed before claiming was never retired. The session is now one union: challenged, verifying, claimed, ended. |
| `apps/daemon/src/state` | a power cut at any step of a commit, a restore or a newer build's first open reopens the old or the new revision, every named part reads | every crash point enumerated on `memFiles().cut()` | Safety held. **Two bugs, fixed:** part files no document names leaked forever (the opening now sweeps them under the lock, only when every document read); a cut between placing the before-slot and removing the older one left two slots, which `rollback:local` refuses. |
| `packages/protocol/src/health.ts` | TypeScript and the window's Rust agree on which version is newer | 35 shared cases in `version-order-cases.json` read by both sides, plus order laws over 4,000 drawn versions | **Bug, fixed.** TypeScript took versions semver refuses and lost precision past 2^53. Builds still order by their version part, as the BuildId grammar admits digests semver would not. |
| `apps/daemon/src/runtime/stores.ts` | a store key's part name round-trips and no two keys share one | seeded keys with every UTF-16 shape | **Bug, fixed.** `"\ud800"` and `"\udfff"` were the same part and read back as neither. Every other key is spelled as before. |
| `data-line`, `seal`, `transcript` reader, `kit/merge` | apply∘diff = id; sealed frames open as sealed and land in their size bucket; the reader's answer is the same at every chunk size; merge is idempotent and composes when nothing is pruned | seeded properties | Held. |

Already in the tree and worth copying: the Home move's exhaustive order
explorer (`apps/daemon/src/tendies/home-rule.test.ts`) and the routing oracle
(`apps/daemon/src/models/routing.oracle.test.ts`). Left for tickets: PR train
interleavings (REV-08), rollback fault injection (REV-09), TLA+ for the link
and the Home move's liveness (REV-19).

**Modernize.** The two open pull requests were weighed by the modernize
discipline, idea before branch ([evidence/pr-modernize.md](evidence/pr-modernize.md)):
both are CLOSE. #557's fork is on main as `garden.fork`; #550's phone was
rebuilt under F1 and F3. He said yes and both are closed (REV-13); what is worth keeping is
REV-12 and REV-14. Dependencies were not bumped: `AGENTS.md` forbids
installing them, and the lockfile installs clean.

## How it was checked

`bun run check-types` and `bun run check-deps` green on the branch's head.
`bun run test` run in chunks on a Linux container (the whole suite in one
process ran out of memory beside the agents): 12,735 pass, and the 12 that
fail are the same 12 that fail on `778123d` for the platform alone, listed in
REV-18. `tests/tracer` but `window.test.ts`, in chunks of twelve files: 212
pass, and its 13 failures (compiled macOS binaries, a Mac's tar and ssh) are
the same on `778123d`. The
window's Rust could not be built here (no GTK): two Rust lines are
unverified, REV-16. 
## Tickets

| Ticket | Type | Status |
| --- | --- | --- |
| [REV-01 — Roster reads go through one indexed view a pulse, once measured](issues/01-the-roster-is-read-through-one-view-a-pulse.md) | improvement | needs-triage |
| [REV-02 — One serial queue and keyed single flight for the daemon: Effect or plain TypeScript](issues/02-one-serial-queue-effect-or-plain.md) | question | ready-for-agent |
| [REV-03 — Whether Continue applies is decided once, by the daemon](issues/03-continue-is-decided-once.md) | improvement | needs-triage |
| [REV-04 — The fake garden suggests the closest calls the way the daemon does](issues/04-the-fake-garden-suggests-as-the-daemon-does.md) | bug | ready-for-agent |
| [REV-05 — The fake garden refuses what the daemon refuses: a push without a worktree, and ask, revise and listen by a supervisor](issues/05-the-fake-garden-refuses-what-the-daemon-refuses.md) | bug | ready-for-agent |
| [REV-06 — A plain deny under a reserved word or another shell stays a refusal](issues/06-a-deny-under-a-reserved-word.md) | question | needs-info |
| [REV-07 — What ssh, find's sh -c and parallel's arguments run is judged](issues/07-what-ssh-and-a-shell-line-run.md) | bug | needs-triage |
| [REV-08 — A PR train stays consistent under concurrent edits](issues/08-the-train-under-concurrent-edits.md) | bug | needs-triage |
| [REV-09 — Rollback prints every step it takes, so its last words are true](issues/09-rollback-prints-every-step-it-takes.md) | bug | ready-for-agent |
| [REV-10 — Claude Code refuses the root as a Tendy's folder, as the other programs do](issues/10-claude-codes-folder-is-never-the-root.md) | bug | ready-for-agent |
| [REV-11 — install's remove says what it did when the agent will not stop](issues/11-removing-says-what-it-did.md) | bug | ready-for-agent |
| [REV-12 — The phone asks again when the door says busy](issues/12-the-phone-asks-again-when-busy.md) | feature | needs-triage |
| [REV-13 — Close pull requests #550 and #557, which gardens replaced](issues/13-close-the-pull-requests-gardens-replaced.md) | task | done |
| [REV-14 — Does a forked Tendy reuse its starter's prompt cache](issues/14-does-a-fork-reuse-the-prompt-cache.md) | question | needs-info |
| [REV-15 — A durable write cut short leaves no draft behind](issues/15-a-durable-write-cut-short-leaves-no-draft.md) | bug | needs-triage |
| [REV-16 — Run the window's checks on the Mac for this review's Rust lines](issues/16-run-the-rust-checks-on-the-mac.md) | task | ready-for-human |
| [REV-17 — The relay's stop ends sessions still waiting to claim, and a woken relay counts bytes in flight](issues/17-the-relay-ends-what-stop-leaves.md) | bug | needs-triage |
| [REV-18 — Tests that need a Mac say so instead of failing elsewhere](issues/18-tests-that-only-pass-on-a-mac.md) | task | needs-triage |
| [REV-19 — Model the link's at-most-once calls and the Home move's liveness](issues/19-model-the-link-and-the-home-move.md) | improvement | needs-triage |
| [REV-20 — The link lets go of a wire it lost, and a served call that throws answers](issues/20-the-link-lets-a-lost-wire-go.md) | bug | needs-triage |
| [REV-21 — TypeScript and Rust order versions the same way](issues/21-one-version-order-on-both-sides.md) | bug | needs-triage |
| [REV-22 — Properties for the pure helpers that today have only examples](issues/22-properties-for-the-pure-helpers.md) | improvement | needs-triage |
| [REV-23 — The shell's updater holds one phase, not three flags](issues/23-the-updater-holds-one-phase.md) | improvement | needs-triage |
