ID: AFTER-121
Status: done
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A design reviewer walks the kit, by eye and by measure

**Why**: 30 Nov, with a shot of the part Regions on the kit page drawn one letter wide: "there should be another design reviewer agent that should check the kit with computer use / playwright...there are some cases where we are falling short...veryshort". Lanes had a builder and a code reviewer; nobody looked at what was drawn.

**What**: Every part on the kit page is looked at headless, dark and light, in a wide window, in the narrowest pane Tend makes and on a phone. A script flags what can be measured: words broken inside, text boxes that overlap, overflow, cut text, presses under 40 px on touch, low contrast, a sample that draws nothing. Every shot is also judged by eye against the UI rulings. Each finding says whether the part or its sample on the kit page is wrong. Then each cause is fixed, the part Regions first. The script stays as a check; a lane that changes what a person sees gets this reviewer before it lands.

**How it is proved**: The script flags Regions as it stands on main and nothing after the fix; the report's table shows every part in every setting.

**Ref**: FD-R258. `apps/app/kit-dev/`, `apps/app/src/kit-page/kit-page.tsx`, `packages/kit/src/parts/regions/regions.ts`.

## Comments

**30 Nov (FD-R299)**: the kit-samples batch is on main. The touch-sizes batch is not: it turns one row of the real-webview bed red (on a phone, a selected words page's card drew no Comment press), and a builder is on the cause.

**Landed**: 30 Nov (FD-R299, FD-R301), kit samples and touch sizes both. What they leave: AFTER-147, AFTER-148, AFTER-151.
- 2026-12-01: the audit of unlanded work found one piece of this ticket on a branch only: the dev page's phone-screen watcher and bounded frame (`apps/app/kit-dev/frame.tsx` and its test). A dev tool; not on main.
- 2026-12-01: the parts batch (brian/design-fix-parts, never landed) is rebased onto main: a region card fills its place, up to 720 px and never past its room; a board in a parent with no height settles; a line for a missing question, garden or Tendy says it in words with no id; a narrow head lies on two rows with the repository and Open terminal behind its More, Answered after them. Main had already fixed the code line's break, so that commit is dropped, and main sets the board column's width, so the lane's 720 px column is dropped too. It has not been reviewed yet.
- 2026-12-01: the parts batch is on main at 41eb2997b3, the whole suite green, reviewed by an agent that did not build it. The dev page's phone frame stays off main (FD-R380).
