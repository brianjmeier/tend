# EFF-06 — An Effect-native pi client: the child as an acquired resource

ID: EFF-06
Status: wontfix
Type: task
Priority: unprioritized
Created: 2026-09-11
Blocked by: none
Spec: [Effect runtime direction](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

`apps/daemon/src/conversations/pi-rpc-client.ts` takes a `DaemonScope` and
forks two fibers into it (the kill escalation and, since CS-08, the process
group's retirement), but the child itself is still held by hand: six
`Promise.withResolvers` (`acquired`, `death`, `closed`, `killRequested`,
`retired`, one per request), a `stopping` flag beside `scope.accepting`, two
hand-rolled stream readers, and a `beforeDrain` callback that is the only
thing guaranteeing "spawned ⇒ exit awaited ⇒ group retired". That guarantee
holds by convention — the drain runs for every acquired child, including one
acquired while the scope was already closing — not by the code's shape. A
future edit can spawn without it. The file carries two `Effect.promise`
allowances in `tooling/check-runtime-ownership.ts` and is one of the five
owners EFF-04 names for the EFF-05.1 adapter unification.

## Outcome

The pi child is a resource: acquired and released in one bracket, so that a
spawn without its retirement is unrepresentable. Its stdout is a stream, its
requests are correlated through Effect primitives, and every wait in the file
is interruptible and testable on `TestClock`. Behaviour is unchanged: the
same refusals, the same drain bound, the same custody of the observed exit,
the same 27 tests passing against the real fixture child.

## Acceptance criteria

- [ ] `Effect.acquireRelease` around the spawn: the release is the group's
  retirement (`process-groups.ts`) joined with the observed exit under the
  drain bound; the closing-during-acquire race (the "root retirement during
  the foreign spawn call" test) is handled by the bracket, not by an
  `if (!scope.accepting) beginShutdown()` after the fact.
- [ ] stdout/stderr as `Stream` with the LF-only splitter and the 32 MiB
  line bound preserved; reader cancellation is fiber interruption, joined
  under the existing bound with the same failure precedence.
- [ ] Request correlation and the exit via `Deferred`/`Queue`; the per-request
  timeout via `Effect.timeout`; `stopping` retired in favour of the scope.
- [ ] The kill escalation, the drain bound and the group's grace run on
  `TestClock` in tests — no real seconds waited.
- [ ] The file's rows in `tooling/check-runtime-ownership.ts` (`Effect.promise`
  ×2) are removed, not ratcheted; `bun run check-deps` is green.
- [ ] `PiRpcClient`'s public shape and `conversation-host.ts`'s use of it are
  unchanged, or the change is one reviewed commit of its own.

## Open questions / prerequisites

- Does the bracket live in the client, or does `conversation-host.ts`'s
  `standUpChild` become the acquiring scope and the client a pure adapter?
  The host already owns `childScope`; the answer decides where the ledger
  note is written.
- CS-08's follow-ups that touch the same seam: a systemd transient scope on
  Linux (a launch-argv prefix, no client change) and the Rust shell's PTY
  attachments (`native/tend-shell/src/desktop/attachment.rs`, separate).

## Comments

2026-09-11 — Opened from CS-08. That ticket made the group's retirement an
owned, interruptible fiber and moved the retirement wait off a promise loop;
it stopped short of restructuring the spawn because the file's 27 tests pin
the current shape and the change is its own review. Brian's direction: lean
on Effect (and Rust where the shell owns the process) for cleanup guarantees
rather than promise callbacks.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#52 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Concurrency-sensitive rewrite of a process-lifecycle/resource-acquisition file with 27 pinned tests and TestClock requirements — squarely daemon runtime/Effect concurrency work per the rubric.

Definition gaps:

- The 'Open questions' section leaves an actual architectural fork undecided (bracket lives in the client vs. conversation-host.ts's standUpChild becomes the acquiring scope) — this is a real design decision, not a nit, and should probably be resolved before an agent starts rather than left as an in-flight open question.

Proposed acceptance criteria:

- [ ] Resolve the bracket-ownership question (client vs. conversation-host) as a short ADR-style note before implementation, since it decides which file the acquireRelease lives in and where the ledger note goes.

Needs Brian:

- The bracket-ownership question is engineering judgment, not a Brian-only decision, but is real enough ambiguity that whoever picks this up should decide it explicitly rather than drift into it mid-implementation.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

**4 Dec 2026, his ruling**: "prune effect then". Effect is removed from the daemon; this migration is not done.
