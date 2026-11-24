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
- 2026-11-24: the scenario is written (`tests/by-hand/phone-in-the-simulator.md`) and was run on the iPhone and the iPad upright: pairing, Home, words and an answer, an ask answered, put away, ended, the relay dropped and back, forget, light and dark. Not seen: the link past iOS's own prompt, a second link while paired, the iPad on its side; each needs a person at the Simulator. Five defects found go into the follow-ups.
