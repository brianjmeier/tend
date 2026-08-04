# Amendment 02 — explicit reload, symlinks followed, the two timeouts

Status: APPROVED (Brian, 2026-08-03)
Origin: Brian's arc-C gate rulings (2026-08-03): "We should have an
explicit reload so I can change the code and improve the contexts while
the old version keeps running" (supersedes the M8 freeze proposal);
"symlinks make a lot of sense in context and we should allow that"
(reverses the M5 refusal proposal); timeouts approved as proposed (S1).

## 1. Explicit reload (amends §6, §7)

**The rule.** A change to a running context no longer activates by
itself. Discovery still watches, still rebuilds, still validates — but a
passing build now STANDS READY beside the running version instead of
replacing it. The old version keeps running whole: loops, commands,
arrivals, its view, its dispatch — the user improves the code while the
context works. Activation happens on the user's explicit reload, and the
new code and view swap in together, one pair, atomically.

- A FAILED build narrates `reload-failing` exactly as today; a passing
  build replaces that frame with the ready fact. Ready-then-edited:
  the newest passing build is what stands ready.
- View-only changes wait for the same explicit reload — uniform rule,
  no code/view mismatch seam can exist.
- Boot and restore are untouched: a starting daemon activates the
  current disk state (explicit reload governs only a RUNNING
  activation being replaced under the user).
- Remote contexts: sync still ships bytes on change; `host.activate`
  fires on the explicit reload (§10 unchanged otherwise).
- The M8 question dissolves: dispatch keeps working against the old
  (still-active) code until reload. The held stale-dispatch test is
  rewritten to pin: the old version runs and dispatches until the
  explicit reload; after it, the new pair stands whole. The proposed
  "waiting for its updated code" sentence is retired: the reload must
  not create a seam where old controls dispatch against new code.

**The snapshot carries the fact** (amends §7's document): a context
entry gains `"pendingVersion": null | {"fingerprint": "..."}` — null
when nothing newer stands ready. Strict decode grows this one key.

**The wire grows one hosting procedure** (amends §7's namespace):
`host.reload`, strict procedure body `{contextId, expectedFingerprint}` —
activates only that standing build; if that fingerprint is already active,
replay answers its exact active pair without consuming a newer ready pair. A
missing pending version answers
`The context "<contextId>" has no update ready to reload.` It carries
hosting, changes no session, draws nothing — a procedure, not a verb.
`uds.rs` gets its arm.

**The affordance (approved words and scope).** The app shows one global
reload action when at least one context has a non-null `pendingVersion`.
It iterates those contexts and calls the per-context `host.reload`
procedure; there is no bulk wire procedure and no per-region control.
The one new chrome element uses the existing global-action idiom:
- visible text / aria-label / tooltip: `Reload all contexts`
- the frame stays failure-only; readiness is chrome, not narration.

## 2. Symlinks are followed (amends §6 discovery)

A symbolic link inside a context directory is a normal citizen, not a
refusal. The fingerprint walk reads THROUGH links: a linked file is
hashed by its target's content, a linked directory is walked; a cycle
is walked once (visited real paths cut the walk, silently). An edit to
a link's target changes the fingerprint and stands ready like any other
change. A dangling link is skipped like a missing file (the build names
it if the code imports it).

## 3. The two timeouts (S1 — approved 2026-08-03)

- Context top-level evaluation: 30 seconds, then the activation fails
  with `The context did not finish loading within 30 seconds.`
  (a failed activation keeps the last working version, §6).
- Terminal adapter calls: 5 seconds, then the call fails with
  `The terminal adapter did not answer within 5 seconds.` — narrated
  like any adapter failure.

## Also ruled 2026-08-03

The five defensive sentences from the gate repair and the later console
prefix `[tend] a retired adapter call failed:` are approved as written.
The plan-file §5 verb-count correction (six → nine, ratcheted) made by
the other model stands.

## 4. Retirable terminal spawn operations (approved 2026-08-04)

The five-second terminal-call bound also owns process creation across timeout
and daemon shutdown. `Terminal.spawn` returns a `RetirableTerminalSpawn`
synchronously, with `result: Promise<TerminalSessionId>` and an idempotent
`retire(): Promise<void>`.

Calling `retire()` synchronously closes the operation's admission to begin new
process materialization. Its promise reports cleanup of work already admitted;
fulfillment means that operation can never later create or reveal a live
terminal process. Rejection or non-settlement is an adapter contract failure,
bounded and diagnosed through the already approved terminal timeout and
retired-adapter console prefixes.

The daemon owns each spawn and revive operation until its session fact is
durably committed. Acceptance detaches in the persistence boundary before
publication, so accepted sessions survive daemon shutdown. Timeout, refused
commit, and shutdown retire all operations still owned. A revealed process
identity moves into the exact adapter-instance orphan ledger for its bounded
retry schedule and final shutdown pass. Shutdown closes new spawn/revive
admission first; a conforming operation therefore cannot materialize a process
after shutdown returns. The shipped zellij and tmux adapters implement this
law without a private hook.

## 5. Final-review invariant clarifications (2026-08-04)

These are implementation consequences of the approved laws, not new product
surface or copy:

- A shipped adapter's retirement fulfills only after its terminal tool has
  explicitly proved the session absent. zellij accepts a successful listing
  that omits the identity or its exact no-active-sessions outcome; a listed
  exited corpse is still a resurrectable remnant, not absence. tmux accepts
  only `has-session` exit 1 as absence. Cleanup rejection may be recovered by
  that proof, but permission,
  transport, executable, configuration, and other verification failures fail
  closed under the existing five-second host bound.
- The authored view's actual Bun-resolved logical/physical graph participates
  in `whole`, including external transitives reached through file or directory
  links. It never participates in `activation`; only the context-entry graph
  can reactivate context code.
- Each logical `host.reload` carries one client-minted invocation id. An
  ambiguous post-write bridge outcome reconnects, resnapshots, and replays that
  same per-context call until the invocation store returns its exact receipt or
  refusal. The affected interior remains inert through recovery and the
  existing revision/fingerprint/presentation barrier; a strict daemon 400 is a
  definitive refusal and may release it.
- The generic invocation envelope retains a reload answer until the client
  acknowledges that same id after exact decode. Retained answers are exempt
  from the ordinary 512-answer pruning window; a lost acknowledgement keeps
  safety rather than forcing a second activation. A retained successful reload
  persists its exact fingerprint/revision answer and retain lease in the same
  StateWriter decision and revision that promotes the whole code/view pair.
  The later generic answer-store step is an exact no-op and cannot create a
  second revision. Persistence or activation preparation failure therefore
  commits neither pair nor success answer; retained refusals, which have no
  activation to join, continue through the generic durable answer path. These
  are RPC mechanics, not a new route, verb, user-visible action, or product
  sentence.
- Hosting closes admission synchronously when `stop()` begins. Already-admitted
  reconciliation/publication work drains; later reconciliation is a no-op and
  later reload, command, or arrival work uses the existing not-running refusal.
