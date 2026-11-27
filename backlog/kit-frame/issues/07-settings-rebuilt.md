ID: FRAME-07
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-09

# Settings rebuilt in the design, every setting kept

**Why**: "for settings in particular I dont want to keep the current screens, they suck. I want the builder to rebuild them to look like the design + migrating the missing settings and adding the other things I asked for like the graph fallback".

**What**: Settings as tabs in the prototype's look, drawn from kit parts, inside the frame, as Tend's own shipped page. Every setting and action of `kit-ALIGN-REVIEW.md` section 2B is kept, verified against the code first. The kit parts 2B finds missing are added (a list of records, a QR code, a duration, a program and model picker, and the rest it names). New: Send needs to the phone, with When (Always, When the Mac is asleep). No daily dollar cap. Fallbacks leave a seat for the map editor built on `brian/fallback-graph`, and show today's ladders editor until it lands. Programs carry `ProgramMark`, choices are pickers, the overlay switch and its keys sit under Keyboard. No caption explains a control or says who it is for. No Configuration page: a garden's program, model, effort, machine and repository stay on the composer, and the ⋯ menu keeps its actions.

**How**: 2B verified into `backlog/kit-frame/settings-inventory.md` first. Test: every setting in 2B can be read and set through the new tabs. The daemon's settings calls are unchanged.

**Ref**: `apps/app/src/settings/`, the daemon's declared settings, `backlog/fallback-graph/spec.md`.

## Comments
