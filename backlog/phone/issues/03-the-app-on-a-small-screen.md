ID: PHN-03
Status: needs-info
Type: task
Created: 2026-11-23
Spec: [The phone and the iPad reach Tend Gardens](../spec.md), built by [the plan](../plan.md)

# The app works on a phone and an iPad, over the relay

**Why**: The page has a floor of 720px and a shell built around panes. The marks for a phone exist in the design system and nothing sets them.

**What**: A client over the relay, as one more adapter of `packages/client`, that comes back whole after the line drops. On a phone: pairing, the list of Tendies, one conversation with its composer, answering an ask. On a tablet: the list beside the conversation.

**How**: Blocks PHONE-6 and PHONE-7. Decision 5 of the spec sets what the client checks before it reads. What is a phone, a tablet or a desktop is one rule, in `apps/app/src/screen/screen.ts`: no touch is a desktop; with touch, up to 699px is a phone, and a tablet shows the list beside the conversation from 960px.

**Ref**: `packages/client/src/index.ts`, `apps/app/src/design-system.css`, `apps/app/src/shell`; `packages/kit/src/screen.ts` on `backup/main-before-gardens`.

## Comments

- 2026-11-23: the layout half of PHONE-7 is built, reviewed twice by an agent that did not build it, and on `main`: one pane on a phone, the list beside the conversation on a wide tablet, asks answered in place. Left: the pairing, unreachable and outdated screens (after PHONE-6), settings on a phone, and the device's own back. Demo owed.
- 2026-11-24: PHONE-6 and the rest of PHONE-7 are built, reviewed by agents that did not build them, fixed, and on `main`. The page on a phone pairs from a link, opens the garden over a sealed line through the relay, comes back whole when the line drops, and says which side is older when the wires differ. The first version reads, sends a message and answers asks; what needs more is not drawn. Left: a phone cannot remove itself from the Mac's list; the simulator (PHONE-9); the demo.
- 2026-11-24, later: a link never pairs by itself: every link is offered with the code the Mac shows and the relay's host, and pairs on a press. A phone removes itself from the Mac's list (`phone.unpair`), on Forget and when a pairing is replaced. The Mac's phone settings say how to run your own relay. Reviewed by an agent that did not build it, fixed, and on `main`.
