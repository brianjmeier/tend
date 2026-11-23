ID: PHN-01
Status: ready-for-agent
Type: task
Created: 2026-11-23
Spec: [The phone and the iPad reach Tend Gardens](../spec.md), built by [the plan](../plan.md)

# The relay and the seal come over from the old app

**Why**: Tend Gardens has no way for a phone to reach a daemon. The old relay and seal were the clean part of the old phone path: the relay keeps nothing, and the seal keeps it from reading anything.

**What**: The relay runs in process for tests, as a program on this Mac, and as a Cloudflare Worker. A daemon claims a route named by its own public key. The seal encrypts the line end to end, with its crypto and randomness taken from `packages/world`.

**How**: Blocks PHONE-1 and PHONE-2. Copied from `backup/main-before-gardens` and trimmed, with their tests. No file says "station".

**Ref**: `apps/relay`, `packages/protocol/src/route-relay-wire.ts`, `apps/daemon/src/phone/seal.ts` on `backup/main-before-gardens`.

## Comments
