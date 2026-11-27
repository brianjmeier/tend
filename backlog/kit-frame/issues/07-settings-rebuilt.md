ID: FRAME-07
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-03

# Settings rebuilt in the design, every setting kept

**Why**: "for settings in particular I dont want to keep the current screens, they suck. I want the builder to rebuild them to look like the design + migrating the missing settings and adding the other things I asked for like the graph fallback".

**What**: An inventory of every setting and action today's Settings offers, section by section, each row naming the kit part that draws it and where it sits. Then the page rebuilt in the prototype's look from kit parts, inside the frame, as Tend's own shipped page. Fallbacks host the `fallback-graph` map editor once it lands and show today's ladders editor until then. Programs carry `ProgramMark`, choices are pickers, the overlay switch and its keys sit under Keyboard. No caption explains a control or says who it is for.

**How**: `backlog/kit-frame/settings-inventory.md` first. A test per section shows a person can read and change each setting. The daemon's settings calls are unchanged.

**Ref**: `apps/app/src/settings/`, the daemon's declared settings, `backlog/fallback-graph/spec.md`.

## Comments
