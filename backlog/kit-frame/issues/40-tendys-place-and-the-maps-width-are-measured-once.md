ID: FRAME-40
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-29
Project: kit-frame
Spec: [The app drawn from the kit](../spec.md)

# Tendy's place and the map's width are measured once and never again

**Why**: The review of the seal bed's comment-line fix (AFTER-87) found two more places that read a size once for something that changes afterwards. `apps/app/src/tendy-alone.tsx:14-26` looks for the garden's strip and the line above the bubble once, when it is first drawn; when one of them appears or is replaced later it is never watched, and Tendy stands at the wrong height until the page is drawn anew. `apps/app/src/settings/map-canvas.tsx:315-320` (`useWidth`) reads the width after the first paint, so the map is first drawn with a width of 0.

**What**: Each reads its size before every paint and keeps watching what it measures, the way `useSizeOf` in `apps/app/src/transcript/scroll.ts` does since AFTER-87. Tendy stands at the right height when the strip or the line above the bubble comes or goes; the map's first paint has its real width.

**How it is proved**: A fast test per place that fails first: the strip appears after Tendy is drawn and Tendy's place follows in the same drawing; the map's first drawing has the width its seat reports. The seal bed stays green.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-sealrow-VERDICTS.md`, "Other places with the same fault". AFTER-87.

## Comments
