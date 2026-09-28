# LD-11 — One Durable Object per home on the Cloudflare relay

ID: LD-11
Status: ready-for-agent
Type: task
Priority: alpha
Created: 2026-09-23
Blocked by: none
Spec: [Launch decoupling](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [LD-03](03-relay-posture.md) acceptance criterion 5, "one Durable Object per home is a Later ticket" (closing proof row #11: "NOT DONE", never filed)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

The Cloudflare Worker relay (`apps/relay/worker.ts`) keeps every home's socket in one Durable
Object through the Hibernation API (`apps/relay/README.md`, "Cloudflare Workers"). One object is
then a shared limit and a shared failure for every home on the default relay: one isolate's CPU,
its request budget and its restarts. LD-03 stated the fact and promised "a Later ticket" for one
Durable Object per home, which was never filed
([closing proof](../../closing-proof-2026-09-23.md), LD-03 row #11).

## Outcome

Each home is served by its own Durable Object, addressed from the home's id. One home's load or
restart does not touch another's. The relay's wire and `relay-suite.ts` are unchanged.

## Acceptance criteria

- [x] Scheduled before the default relay carries multiple homes in the first
  public alpha. The 2026-09-26 alpha split requires multi-user isolation and
  independent availability at launch.
- [ ] The Worker routes each connection to a Durable Object named by the home's id. The
  unauthenticated-socket deadline (`worker-auth-deadline.ts`) and the enrollment fences hold per
  object.
- [ ] `worker.test.ts` and `worker-fenced.test.ts` pass (`runRelaySuite("cloudflare worker", …)`),
  plus a test that two homes land on two objects.
- [ ] `apps/relay/README.md`'s cost and limits paragraph is rewritten for per-home objects.

## Comments

- 2026-09-26 — Promoted from later to alpha because the default public relay
  will serve multiple homes, and one home's load or restart must not affect
  another. This is the availability half of the phone launch gate; LD-10
  separately owns pairing and authorization isolation.
