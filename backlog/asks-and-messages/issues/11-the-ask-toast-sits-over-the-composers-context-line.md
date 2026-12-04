ID: ASK-11
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-28
Project: asks-and-messages
Blocked by: Brian saying where the toast goes
Spec: [Asks and messages](../spec.md)

# The ask toast sits over the composer's context line

**Why**: While an ask waits in another garden, its toast stands at the bottom right of the window, over the composer's context line ("context 1k / 200k … cache 10%") of whichever garden is open. It stays there for as long as the ask waits.

**What**: The toast covers nothing a person reads or presses, at every width the frame tests draw.

**How**: Two places were tried on the night of 28 November and neither is free:
- Bottom right, as today: over the composer's context line.
- Top centre: clear of the composer and the foot, but on Home at 1440 px it partly covers the "Open settings" press. Built, then left out of the join for that reason.

The only place that covers nothing is in the flow of the frame, which takes room, and the test "takes no room from the frame" rules that out on purpose. So this waits for Brian: either the toast may take room, or it goes to a place he names, or the sidebar's mark and "Needs you" are enough and the toast goes.

Since that night a toast already leaves once its Tendy's garden is open, so the one left standing is always about another garden.

**How it is proved**: The frame test that draws a waiting ask at 1440, 1000 and 380 px with a conversation open, and finds no press and no line of text under the toast.

**Ref**: `brian/night-eye` commits 969d3340af and 6f41a40608 (the top-centre placement, not on main); the look by eye in `/Users/brianmeier/dev/tend-worktrees/eye1-REPORT.md` (shots 15, 17, 28).

## Comments

**30 Nov (FD-R300)**: two commits on main carry this ticket's number without settling it. The notice now shows the whole question, bounded to two fifths of its pane with the question scrolling. Where it stands is still open, and a long one covers the Tendy's press in the corner while it stands.
