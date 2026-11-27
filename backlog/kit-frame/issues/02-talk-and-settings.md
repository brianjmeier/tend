ID: FRAME-02
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-01

# Talk and Settings as kit parts, kept whole

**Why**: The owner ruled on 18 November that what is not redesigned is ported, and a gap is a defect.

**What**: The app's `Talk` (transcript, composer, files, mentions, commands, stop, go back) sits whole in the `Tendy` part's overlay. `SettingsPage` sits whole in the frame as Tend's own `Settings` part, internal and static, with every section it has today.

**How**: The app fills the talk seat with `Talk`; a `Settings` part's drawing is `SettingsPage` handed through the same seat pattern. Tests: the rendered frame with the real `Talk` against the fake client; every settings section still reachable.

**Ref**: `apps/app/src/conversation/conversation.tsx`, `apps/app/src/settings/settings-page.tsx`.

## Comments
