ID: FRAME-28
Status: in-review
Type: task
Created: 2026-11-28
Spec: [The app drawn from the kit](../spec.md)

# The foot is too big, and its presses may belong inside the board

**Why**: Brian, 28 Nov, asked where a split pane without focus should show its Tendy's standing: "I think the foot is too big, we need to think about this and maybe remove it and move the actions somewhere else, probably inside the board, just like we are doing with the chat." The look of the head strip measured the phone's foot at about 150 px when the Tendy's name is long.

**What**: First a page of three or four drawn options for him to pick from, like `backlog/kit-frame/garden-layout/prototype.html`: where Tend, Start a Tendy, Stop, the Tendy's picture, the standing of a pane, and the place the conversation folds to live when the foot shrinks or goes. Each option is drawn at 1440 px, in two 640 px panes and at 390 px. Nothing is built before his pick.

**How it is proved**: He picks an option, or says what is missing from all of them. The pick becomes this ticket's Ruled line.

**Ref**: `apps/app/src/shipped/frame.ts` and the foot's part; FRAME-23 (the canvas folds the conversation into today's foot until this is ruled); FD-R100; his ruling of 27 Nov that what acts on a garden lives in that garden's foot, which this reopens.

**Ruled (28 Nov)**: "A ter", with "One bubble", "Bottom-right", "Free drag, plus the step press" and "Only the Tendy" (FD-R135). The foot goes. The garden's Tendy stands in the canvas's bottom-right corner, and the bubble that comes out of it is the whole conversation: what was said above, the one composer below, with Tend, Start a Tendy and Stop in it. Its size is his: a grip on the free corner and edges, a press that steps through the sizes, and pressing the Tendy to fold and open. Folded, only the Tendy shows, with the dot when something waits. The picture is the "A ter" entry of `backlog/kit-frame/foot/prototype.html` with "One bubble" and "Bottom-right" chosen: two panes, the phone (the composer alone, half the screen, the whole screen) and Home are drawn there.

**Ruled (28 Nov, the composer's row)**: one row of glyphs under the field, no words: attach, the program and model, then Tend, Start a Tendy, Stop (while it works) and Send, the one filled press (FD-R136). "that works! Make sure to icnlude tooltips on the icons and the tooltips should include the keybind. Careful with keybinds and typing conflicts!" (FD-R137). So:

- Every glyph press has a tooltip that says the whole action and then its key, and the same words are its accessible name. The tooltip shows on hover and on keyboard focus, so nothing lives only in a hover.
- The key in a tooltip is read from the one keys table (`printedFor` in `apps/app/src/shell/keys.ts`), never written into the part: a tooltip cannot name a key the app does not act on.
- No key is invented here. Send says ↵, Stop says Esc, Tend says T, Start a Tendy says C, the Tendy itself says S (folded) and Esc (open). Attach and the program press have no key today and say only their words.
- A letter key never acts while the caret is in a field, the bubble's field included. Proved by a page test: typing t, c, s, r, k, l, [ and / into the bubble's field writes those characters and starts nothing; after Esc leaves the field, T and C act.
- The builder checks, and reports with what it found: Tab in the field (it queues a message behind a live run today) must still let the keyboard reach the row's presses when no run is live; Esc with a run live stops the run first and folds the bubble only on the next press, as today's "Stop the run, put talk away, or step out".
- Asked of Brian, not blocking: whether Tend and Start a Tendy get a chord that acts while he types. ⌥ with a letter types a character on a Mac (⌥T is †, ⌥C is ç), so those are out; ⌘T and ⌘N are free in Tend's window today.

## Comments
2026-11-28: Brian chose "Prototype of options first". The canvas is built meanwhile against today's foot.
2026-11-28: the options are drawn: `backlog/kit-frame/foot/prototype.html` (today, then A the Tendy stands on the board, B the presses join the strip, C the conversation carries them, D a thin foot in each pane; each wide, folded, in two panes, on a phone and on Home; a last question on where Tend goes). Shots: `/Users/brianmeier/dev/tend-worktrees/night-shots/foot-A.png` to `foot-D.png`.
2026-11-28: Brian, on the page: "Abis Let's make A show just the Tendy sprite with actions like a bubble, like me talking to Tendy. Try that." Tend stays "With the garden's presses" (FD-R133). A bis is being drawn on the same page, in two variants.
2026-11-28: A bis is on the page in two ways. Brian: "let's explore a bit 2 further, and combine the bubble to make it the full composer. It is "talking to tend" after all. I also want more resizing on the chat, not only collapse and expand." (FD-R134). "A ter" is being drawn: the bubble is the composer, the conversation takes sizes.
2026-11-28: Brian picked on the page: "One bubble", "Bottom-right", "Free drag, plus the step press", "Only the Tendy". Status set to ready-for-agent. It is built with FRAME-23, whose floating conversation it replaces.
2026-11-28: Brian, on the bubble's composer: "we should clean up this the two lines of bottoms are weird. We should lean more on icons and remove words" (FD-R136). Redrawn on the page as one row of glyphs: attach, the program and model, then Tend, Start a Tendy, Stop and Send, each with a title that says the whole action and its key; Send is the one filled press.
2026-11-28: Brian, on the row of glyphs: "that works! Make sure to icnlude tooltips on the icons and the tooltips should include the keybind. Careful with keybinds and typing conflicts!" (FD-R137). The second "Ruled" paragraph above is what the builder follows; the page's titles carry the keys.
2026-11-28, night: built on brian/night-canvas. The foot and the floating talk panel are gone. The garden's Tendy stands in the canvas's bottom-right corner, Home's too, with the one dot when something waits on him. Its bubble is the standing line, the transcript and the composer, whose row is one row of glyphs with tooltips that carry the keys. The steps, grips and phone sizes are the page's. The fold and size are kept per garden as shares under `tend.bubble.<tendy>` through a `Stored` port; this branch has no AFTER-41 store yet, so the root hands it one kept in the window until that lands. Status set to in-review. Report: `night-bubble-REPORT.md`.
2026-11-29: Third look's fixes on brian/canvas-line (LOOKFIX3). The Send line and a draft are on the bar's neutral surface. The "/" menu opens when "/" is typed, not when the bubble opens on a draft that holds it. A sent comment's row names the card ("1 comment on Shopping"), in plain type. Report: `canvas-line-LOOKFIX3-REPORT.md`.
