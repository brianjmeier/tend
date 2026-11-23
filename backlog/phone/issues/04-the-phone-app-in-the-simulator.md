ID: PHN-04
Status: needs-info
Type: task
Created: 2026-11-23
Spec: [The phone and the iPad reach Tend Gardens](../spec.md), built by [the plan](../plan.md)

# The phone app builds and is proved end to end in the simulator

**Why**: Brian asked for the phone and the iPad app, tested through the simulator.

**What**: A Tauri shell for iOS and Android named "Tend Gardens", with an id of its own, that opens a pairing link. A script that builds it for the iOS simulator. A scenario, written down, in which the app pairs with a throwaway daemon through a relay on this Mac, reads Home, sends words and answers an ask.

**How**: Blocks PHONE-8 and PHONE-9. New dependencies need Brian's word. Decisions 2, 4 and 7 of the spec.

**Ref**: `native/shell`; `native/tend-shell`, `apps/mobile` on `backup/main-before-gardens`.

## Comments

- 2026-11-23: PHONE-8 is built for iOS, reviewed by an agent that did not build it, fixed, and on `main`: one command builds the phone app, another starts it in an iPhone or iPad simulator of Tend Gardens' own, and no dependency was added. Left: the page's pairing screen (PHONE-7), the run end to end (PHONE-9), and Android.
