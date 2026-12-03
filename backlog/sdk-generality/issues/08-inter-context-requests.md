# SDK-08 — A durable request from one context to another

ID: SDK-08
Status: done
Created: 2026-09-20
Type: task
Priority: unprioritized
Blocked by: none
Spec: [SDK generality](../spec.md)
Difficulty: L
Model: Opus 5.5
Effort: high

## Problem

A context cannot ask another context for anything. Brian's setup built the
verb itself: `examples/contexts/brian/lib/requests.ts` (133 lines) is an
on-disk request queue per context (its code calls it an "inbox"; it is not
the removed Inbox surface) under `$XDG_STATE_HOME/tend/requests/<to>/`, with
`open`/`pending`/`opened`/`status`/`settle`, drained by the receiver's loop;
three protocols stand on it — `delegate-requests.ts` (Backlog asks Workers
for a builder), `babysit.ts` (a Worker hands its PR session to PRs), the
asks' delivery. Where one process-wide resource must be shared across
per-context bundles the setup reaches for `globalThis` instead
(`github-service.ts:225-228`, `github-budget.ts:97-100`): per-context
bundling makes lib module state per-context, and the daemon holds nothing a
context can hand another.

## Outcome

One catalogued SDK request surface and one queue:
`tend.requests.open({ to, kind, input })`
returns a request id; the receiver's loop reads `ctx.requests` (pending,
in order) and calls `tend.requests.settle({ id, result })` or
`tend.requests.settle({ id, refusal })`.
Durable at the daemon's commit, delivered on the receiver's next loop.
Ordinary authored protocols read answers from `ctx.asked` on their next loop;
the synchronous GitHub runner in the separate follow-up reads `requests.list`
while it waits for PRs' answer. Generic: no `kind` vocabulary in core; the
input is opaque JSON the receiver decodes. The setup's `requests.ts`
becomes an adapter over the verb and is deleted when every protocol has
moved. A stacked follow-up removes the `globalThis` gates by making PRs
answer other contexts' `github` requests.

## Acceptance criteria

- [x] A request survives a daemon restart between open and settle.
- [x] `delegate-requests.ts` and `babysit.ts` run unchanged on the adapter;
      then directly.
- [x] No `globalThis` in `examples/contexts/brian/lib`.
- [x] Glossary and ADR: "request" added to the glossary in `docs/rebuild-plan.md`; ADR for the
      routing boundary (a context may address only contexts on the same
      daemon).

## Comments

- 2026-09-20 — filed from the architecture round over Brian's setup (§4.1,
  §4.5). Open ruling for Brian: is the receiver the loop (as today) or a new
  `arrival`-shaped section?

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **needs-triage**.
Ranked **#50 (P2)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — New cross-context routing primitive with durability-across-restart requirements and a security-relevant scoping rule ('a context may address only contexts on the same daemon') — protocol/security-adjacent design; an agent (opus) can draft the ADR and a design for both receiver shapes for Brian to rule on, then implement.

Definition gaps:

- Acceptance criteria are checkable but thin on failure/ordering semantics (e.g. what happens to a pending request if the receiving context is deleted or fails to load; whether requests are FIFO per sender or per receiver) — worth adding before an agent starts.

Superseded proposals from that review (the adopted behavior is recorded in
the rebuild plan and the landed note below):

- A request to a context that no longer loads would be refused. The adopted
  rule instead keeps it pending while the context merely fails to load, and
  refuses it when that context leaves the document.
- Ordering would be per sender and receiver. The adopted rule gives each
  receiver one total commit order for concurrent opens.

Question resolved by Brian on 2026-09-23:

- The receiver reads pending requests through the ordinary loop; there is no
  new `arrival` section.

Ranking: the historical 2026-09-22 prioritization placed this at #50 (P2).

2026-09-23 — Brian ruled: see decisions.md (2026-09-23, more rulings).

### 2026-09-24 — #351 integration after Day A2a

The local refs `origin/main@53cfb0050` and
`origin/claude/sdk08-durable-requests-on-main@ff7198f65` do not merge
cleanly. `git merge-tree` identifies content conflicts in Day's `context.ts`
and `start.ts`; main's new `proposal.ts` also imports `lib/requests.ts`,
which SDK-08 removes. GitHub PR state was not rechecked in this session.

Next: replay #351 onto current main as a **new linear branch**, without
merging main into #351 or rewriting its pushed history. Keep Day A2a's
proposal, approval, scope and view behavior alongside SDK-08's request
loop and legacy-queue carry-over. Route the proposal's `file-ticket`
through `tend.requests.open`; consume and forget its outcome only after
the updated Day state is durable. Test a failed save after the request
commits so a retry cannot file a second ticket. Re-run the Day, SDK and
cross-station suites and provide before/after proof. The GitHub-budget
`globalThis` removal remains a separate stacked follow-up under Brian's
2026-09-24 ruling in decisions.md.

### 2026-09-24 — landed

[#354](https://github.com/brianjmeier/tend/pull/354) replayed SDK-08 linearly
onto Day A2a and merged at `396fbd78`; #351 was closed as superseded. Its
real-daemon acceptance test passed across an open, restart and settle. Day's
proposal-ticket press opens before saving, and a settled answer survives an
interrupted save until a repeated press consumes the same request. The Day,
Backlog and request-owner affected suite passed 645 tests locally; types,
dependency checks and desktop/mobile web/sidecar builds passed. Broader local
tests exposed Mac sandbox and baseline native failures, recorded on the PR.

The separate [#356](https://github.com/brianjmeier/tend/pull/356) removed the
two `globalThis` gates from Brian's `lib` and merged at `e4269c2b`. Brian chose
the two concrete Workers reads: PR view for babysitting and PR checks for
monitors. PRs accepts only daemon-stamped Workers context requests and exact
read-only commands in its configured repository. Its synchronous caller waits
through `requests.list`; this is an authored adapter, not core delivery or a
new SDK verb. Its new-base examples shard passed 2020 tests with five skips;
types and dependency checks passed. Generic GitHub writes remain outside this
protocol because a successful external write cannot be retried exactly once
after an uncertain settlement.

The 2026-09-22 proposed criteria above were not adopted verbatim: the rebuild
plan keeps requests pending while a receiver merely fails to load, refuses
them when that context leaves the document, and defines one commit order for
concurrent opens. The request-owner tests cover those cases.

### Historical planning-branch notes carried from 242d0cac4

Proposed acceptance criteria:

- [ ] A request to a context that no longer loads is refused speakably, not silently dropped, and the sender can observe the refusal via `settle`'s result.
- [ ] Ordering: requests from the same sender to the same receiver settle in the order opened, verified by a test with two concurrent opens.

Needs Brian:

- Whether the receiver reads pending requests through the ordinary loop (as today's userland version does) or a new `arrival`-shaped section — the ticket states this ruling is Brian's to make and blocks the interface's final shape.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
