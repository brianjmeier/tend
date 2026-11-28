ID: AFTER-10
Status: needs-triage
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: Brian's word
Spec: [After the first install](../spec.md)

# On the phone, a page a Tendy drew reads "This is done on the Mac."

**Why**: On 0.1.10 (28 November), paired through a relay, the phone opened a garden whose board held a page (a drawing its Tendy made with `board.page`). Where the page belongs the phone showed "This is done on the Mac." in red with a Try again press. The phone's own check list says such a line should not be drawn at all.

**What**: The phone shows the page, or, if a page cannot cross to a phone yet, draws nothing there and says nothing that looks like an error.

**How it is proved**: A shot of that garden on the phone with the drawing in it.

**Ref**: `tmp/frame-shots/install-0110-phone-garden.png`; `tests/by-hand/phone-in-the-simulator.md` (its last paragraph).

## Comments
