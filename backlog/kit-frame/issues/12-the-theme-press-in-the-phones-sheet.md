ID: FRAME-12
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: Brian's answer
Spec: [The app drawn from the kit](../spec.md)

# The Theme press in the phone's sheet is offered and refused

**Why**: The phone follows its own light and dark, so the press is refused when pressed. Waiting on Brian since 27 November.

**What**: Leave it out on the phone, or keep it: his call.

**How it is proved**: The phone's sheet shows no press that is always refused.

**Ref**: `backlog/decisions-2026-11-23.md`, "Waiting on you".

## Comments
- 2026-11-28 (night-phone, decided for Brian): the phone's sheet offers no Theme press; `frame.ts` already leaves Theme out where `keepAppearance` is not offered, and a test now opens the phone's sheet and finds none.
