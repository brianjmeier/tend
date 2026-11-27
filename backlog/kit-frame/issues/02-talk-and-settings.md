ID: FRAME-02
Status: done
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-01

# Talk as a kit part, kept whole

**Why**: The owner ruled on 18 November that what is not redesigned is ported, and a gap is a defect.

**What**: The app's `Talk` (transcript, composer, files, mentions, commands, stop, go back) sits whole in the `Tendy` part's overlay. Settings moved to FRAME-07: it is rebuilt, not wrapped.

**How**: The app fills the talk seat with `Talk`. Tests: the rendered frame with the real `Talk` against the fake client.

**Ref**: `apps/app/src/conversation/conversation.tsx`.

## Comments
- 2026-11-27: Built in 582f294f83 (and the seat in dcefc51020). The app seats its `Talk` whole in the panel and a Stop beside the bar's Tendy that is the conversation's own (queued words come back to that Tendy's box). The Tendy is 66 px. Inside a Shell narrower than 720 px the Sidebar starts folded. The test of the frame drawing the real `Talk` against the fake client comes with FRAME-03, where the frame first reaches the app.
