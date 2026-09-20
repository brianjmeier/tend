# SDK-08 — A durable request from one context to another

ID: SDK-08
Status: needs-triage
Type: task
Priority: unprioritized
Blocked by: none
Spec: [SDK generality](../spec.md)

## Problem

A context cannot ask another context for anything. Brian's setup built the
verb itself: `examples/contexts/brian/lib/requests.ts` (133 lines) is an
on-disk inbox per context under `$XDG_STATE_HOME/tend/requests/<to>/`, with
`open`/`pending`/`opened`/`status`/`settle`, drained by the receiver's loop;
three protocols stand on it — `delegate-requests.ts` (Backlog asks Workers
for a builder), `babysit.ts` (a Worker hands its PR session to PRs), the
asks' delivery. Where one process-wide resource must be shared across
per-context bundles the setup reaches for `globalThis` instead
(`github-service.ts:225-228`, `github-budget.ts:97-100`): per-context
bundling makes lib module state per-context, and the daemon holds nothing a
context can hand another.

## Outcome

One SDK verb and one inbox: `tend.contexts.request(to, kind, input)` returns
a request id; the receiver's loop reads `ctx.requests` (pending, in order)
and `tend.requests.settle(id, { result } | { refusal })`. Durable at the
daemon's commit, delivered on the receiver's next loop, never polled by the
sender. Generic: no `kind` vocabulary in core; the input is opaque JSON the
receiver decodes. The setup's `requests.ts` becomes an adapter over the verb
and is deleted when every protocol has moved; the `globalThis` gates become
one context (PRs) answering others' `github` requests.

## Acceptance criteria

- [ ] A request survives a daemon restart between open and settle.
- [ ] `delegate-requests.ts` and `babysit.ts` run unchanged on the adapter;
      then directly.
- [ ] No `globalThis` in `examples/contexts/brian/lib`.
- [ ] Glossary and ADR: "request" added to `docs/glossary.md`; ADR for the
      routing boundary (a context may address only contexts on the same
      daemon).

## Comments

- 2026-09-20 — filed from the architecture round over Brian's setup (§4.1,
  §4.5). Open ruling for Brian: is the receiver the loop (as today) or a new
  `arrival`-shaped section?
