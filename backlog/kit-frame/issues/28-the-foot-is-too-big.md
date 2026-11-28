ID: FRAME-28
Status: ready-for-agent
Type: task
Created: 2026-11-28
Spec: [The app drawn from the kit](../spec.md)

# The foot is too big, and its presses may belong inside the board

**Why**: Brian, 28 Nov, asked where a split pane without focus should show its Tendy's standing: "I think the foot is too big, we need to think about this and maybe remove it and move the actions somewhere else, probably inside the board, just like we are doing with the chat." The look of the head strip measured the phone's foot at about 150 px when the Tendy's name is long.

**What**: First a page of three or four drawn options for him to pick from, like `backlog/kit-frame/garden-layout/prototype.html`: where Tend, Start a Tendy, Stop, the Tendy's picture, the standing of a pane, and the place the conversation folds to live when the foot shrinks or goes. Each option is drawn at 1440 px, in two 640 px panes and at 390 px. Nothing is built before his pick.

**How it is proved**: He picks an option, or says what is missing from all of them. The pick becomes this ticket's Ruled line.

**Ref**: `apps/app/src/shipped/frame.ts` and the foot's part; FRAME-23 (the canvas folds the conversation into today's foot until this is ruled); FD-R100; his ruling of 27 Nov that what acts on a garden lives in that garden's foot, which this reopens.

**Ruled (28 Nov)**: "A ter", with "One bubble", "Bottom-right", "Free drag, plus the step press" and "Only the Tendy" (FD-R135). The foot goes. The garden's Tendy stands in the canvas's bottom-right corner, and the bubble that comes out of it is the whole conversation: what was said above, the one composer below, with Tend, Start a Tendy and Stop in it. Its size is his: a grip on the free corner and edges, a press that steps through the sizes, and pressing the Tendy to fold and open. Folded, only the Tendy shows, with the dot when something waits. The picture is the "A ter" entry of `backlog/kit-frame/foot/prototype.html` with "One bubble" and "Bottom-right" chosen: two panes, the phone (the composer alone, half the screen, the whole screen) and Home are drawn there.

## Comments
2026-11-28: Brian chose "Prototype of options first". The canvas is built meanwhile against today's foot.
2026-11-28: the options are drawn: `backlog/kit-frame/foot/prototype.html` (today, then A the Tendy stands on the board, B the presses join the strip, C the conversation carries them, D a thin foot in each pane; each wide, folded, in two panes, on a phone and on Home; a last question on where Tend goes). Shots: `/Users/brianmeier/dev/tend-worktrees/night-shots/foot-A.png` to `foot-D.png`.
2026-11-28: Brian, on the page: "Abis Let's make A show just the Tendy sprite with actions like a bubble, like me talking to Tendy. Try that." Tend stays "With the garden's presses" (FD-R133). A bis is being drawn on the same page, in two variants.
2026-11-28: A bis is on the page in two ways. Brian: "let's explore a bit 2 further, and combine the bubble to make it the full composer. It is "talking to tend" after all. I also want more resizing on the chat, not only collapse and expand." (FD-R134). "A ter" is being drawn: the bubble is the composer, the conversation takes sizes.
2026-11-28: Brian picked on the page: "One bubble", "Bottom-right", "Free drag, plus the step press", "Only the Tendy". Status set to ready-for-agent. It is built with FRAME-23, whose floating conversation it replaces.
2026-11-28: Brian, on the bubble's composer: "we should clean up this the two lines of bottoms are weird. We should lean more on icons and remove words" (FD-R136). Redrawn on the page as one row of glyphs: attach, the program and model, then Tend, Start a Tendy, Stop and Send, each with a title that says the whole action and its key; Send is the one filled press.
