ID: PHN-03
Status: needs-info
Type: task
Created: 2026-11-23
Spec: [The phone and the iPad reach Tend Gardens](../spec.md), built by [the plan](../plan.md)

# The app works on a phone and an iPad, over the relay

**Why**: The page has a floor of 720px and a shell built around panes. The marks for a phone exist in the design system and nothing sets them.

**What**: A client over the relay, as one more adapter of `packages/client`, that comes back whole after the line drops. On a phone: pairing, the list of Tendies, one conversation with its composer, answering an ask. On a tablet: the list beside the conversation.

**How**: Blocks PHONE-6 and PHONE-7. Decision 5 of the spec sets what the client checks before it reads.

**Ref**: `packages/client/src/index.ts`, `apps/app/src/design-system.css`, `apps/app/src/shell`; `packages/kit/src/screen.ts` on `backup/main-before-gardens`.

## Comments
