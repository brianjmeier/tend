ID: SIDE-01
Status: in-review
Type: feature
Created: 2026-12-09
Project: sidebar
Spec: [The sidebar](../spec.md)

# The sidebar's leaf says what each Tendy is doing

**Why**: Brian, 9 Dec: the sidebar is seen all day, so the state of each Tendy should show in the leaf itself. A working Tendy's leaf moves slightly, one that needs you looks different without the red dot at the end of the row, and an idle one is quieter. The role colours stay as they are.

**What**: the leaf has four looks, in this order of precedence.

| Look | When | How it is drawn |
| --- | --- | --- |
| Waits on you | the row is one the T key reaches (`callingRows`, from `waitersIn`) | both leaves raised ±20°, filled in the role's colour, on a halo of that colour (lightened in light, darkened in dark, so the leaf keeps 3:1 against it); the row keeps the sidebar's ground. Home's house draws a heavier stroke |
| Working | a turn is running | one shared 7 s breeze, a small sway then a smaller echo; the right leaf follows the left a beat later. Every breeze is placed on the page's own animation timeline, so all working rows move together, also after the Mac sleeps or the sidebar was hidden |
| Not moving | stalled, held, stopped by a restart, or a message heard and not yet answered | full strength, still |
| Resting | anything else | the role's colour at 75 % (light) or 60 % (dark); Increase Contrast lifts it to full and draws a leaf that is not moving heavier, so the two still differ |

- A folded garden shows the look of what it hides, and says it: "waits on you, and inside: Maple", "working inside", "not moving inside".
- The look changes with a little hysteresis: a leaf brightens after 1 s and dims after 2 s, so a short pause between tool calls does not flicker.
- A gust already under way finishes before the leaf stops; one that has not started stops at once.
- Reduced motion holds a still lean in place of the breeze. Forced colours draw the waiting leaves in the system highlight (Mark read 1.07:1 on a light Canvas).
- Going into a garden unfolds the gardens above it and scrolls it into view. It never folds a garden the person unfolded by hand, and keeps every fold made elsewhere.
- A waiting row's hover darkens in light and lifts in dark, a step about the size of a plain row's.

**Decided on the lean** (bring back if wrong):

- The chosen row shows waits by the leaf's pose and halo on the selected ground. The row itself is never tinted: Brian ruled the pink row wash out on 9 Dec and picked the halo from three drawn options (an ink dot at the row's end, the halo, a thin ring around the leaf).
- Home keeps its house and never sways (SIDE-04 holds the question).
- No setting to hold the leaves still beyond reduced motion (SIDE-04).
- A resting leaf in light reads 2.1–2.4:1 against its row, below the 3:1 of the other looks, because it was asked to be "more subtle". Raising `--leaf-rest` is the knob.

**How it is proved**: `apps/app/src/kit/leaf.test.tsx` (the page's timeline, gust release, a breeze the browser restarts), `apps/app/src/motion.test.tsx` (each look's strength, fill, pose and delays, reduced motion, Increase Contrast in both appearances, forced colours), `apps/app/src/chrome-ground.test.tsx` (contrast of every look in both appearances), `apps/app/src/descriptions/parts/gardens/gardens.test.tsx` (folded descriptions, auto-unfold, hand folds kept, the caret), `packages/view/src/index.test.ts` (which states are "not moving"). Screenshots before and after, light and dark. A separate design reviewer looked at the kit page and a four-looks preview, wide, narrow and phone, with Increase Contrast and reduced motion.
