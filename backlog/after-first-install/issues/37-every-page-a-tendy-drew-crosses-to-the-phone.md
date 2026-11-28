ID: AFTER-37
Status: ready-for-agent
Type: feature
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# A page a Tendy drew shows as an empty place on the phone

**Why**: A drawn page does not cross to the phone, so a board that is mostly drawings is mostly empty there. Brian, 28 Nov: "All pages cross".

**What**: Slice 1: words pages (no script) cross and draw on the phone. Slice 2, only after a check in the phone's real web view that a scripted page cannot reach the network (WebRTC escapes the page's policy on a desktop web view; the seal bed shows how to prove it): scripted pages cross, and their calls back to the Tendy (`tend.tell`) cross too. If the check fails, slice 2 stops and the finding goes to him.

**How it is proved**: The phone's tests draw a words page that came over the link; the simulator shows it; for slice 2 the written check from a real web view and a tracer for a call back.

**Ref**: Question 8; FD-R109; AFTER-10; `bun run test:seal`; `packages/view/src/phone.ts`.

## Comments
2026-11-28: **Ruled (28 Nov)**: "All pages cross".
2026-11-28: a build for a real phone: "Not yet" (FD-R129). Slice 1 (words pages) can be built; slice 2 (scripted pages) waits for a real phone.
