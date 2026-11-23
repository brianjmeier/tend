ID: PHN-02
Status: needs-info
Type: task
Created: 2026-11-23
Spec: [The phone and the iPad reach Tend Gardens](../spec.md), built by [the plan](../plan.md)

# A daemon answers a paired phone on a sealed line

**Why**: A phone must reach the same daemon the app reaches, as you, with nothing new to keep in step: no phone-only dialect.

**What**: The daemon dials the relay and answers sealed requests through its one front door. A phone pairs with a short code, is kept as a device and can be revoked. Settings shows the phone under a machine: on or off, the code as a QR and a link, the devices.

**How**: Blocks PHONE-3, PHONE-4 and PHONE-5. A line out to the network is added to `packages/world`. Decisions 1 and 6 of the spec change PHONE-4.

**Ref**: `apps/daemon/src/serve/index.ts`, `packages/world/src/index.ts`; `apps/daemon/src/phone` on `backup/main-before-gardens`.

## Comments

- 2026-11-23: PHONE-3, PHONE-4 and PHONE-5 are built, reviewed for security by an agent that did not build them, fixed, and on `main`. A daemon with the phone turned on dials the relay and answers a paired phone on a sealed line; a phone pairs by a code shown in that machine's settings and is revoked there. Looked at with a relay on this Mac, and the QR code read back by Apple's QR reader. Left: its demo, and a phone's camera reading the code.
