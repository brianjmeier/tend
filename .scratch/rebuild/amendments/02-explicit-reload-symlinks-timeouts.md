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
`host.reload`, body `{contextId}` — activates the standing build; a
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
