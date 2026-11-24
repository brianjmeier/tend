ID: PHN-01
Status: done
Type: task
Created: 2026-11-23
Spec: [The phone and the iPad reach Tend Gardens](../spec.md), built by [the plan](../plan.md)

# The relay and the seal come over from the old app

**Why**: Tend Gardens has no way for a phone to reach a daemon. The old relay and seal were the clean part of the old phone path: the relay keeps nothing, and the seal keeps it from reading anything.

**What**: The relay runs in process for tests, as a program on this Mac, and as a Cloudflare Worker. A daemon claims a route named by its own public key. The seal encrypts the line end to end, with its crypto and randomness taken from `packages/world`.

**How**: Blocks PHONE-1 and PHONE-2. Copied from `backup/main-before-gardens` and trimmed, with their tests. No file says "station".

**Ref**: `apps/relay`, `packages/protocol/src/route-relay-wire.ts`, `apps/daemon/src/phone/seal.ts` on `backup/main-before-gardens`.

## Comments
- 2026-11-23: built as PHONE-1 and PHONE-2, reviewed by an agent that did not build it, and on `main`. The relay runs in process, as a program on this Mac and as a Worker; the Worker on Cloudflare itself is proved at PHONE-10. What changed from the old relay is under each block in the plan.
- 2026-11-24: RELAY-1 and RELAY-2 are built, reviewed by an agent that did not build them, fixed, and on `main`. A relay that records every address and every frame holds nothing that was said, what a daemon tells a relay is a closed list, and `apps/relay/README.md` says how to run a relay on a computer of your own, in a container or on Cloudflare. Frames are not padded yet: a frame's length can give away which call was made. Brian ruled on 24 November to pad them, as RELAY-3.
- 2026-11-24: RELAY-3 is built, reviewed by an agent that did not build it, fixed, and on `main`: a sealed frame is filled out to 256 bytes, 1 KiB, 4 KiB or the next 16 KiB, and the seal is version 2. A relay cannot tell one short call from another by size. A request carries at most 7 MiB.
