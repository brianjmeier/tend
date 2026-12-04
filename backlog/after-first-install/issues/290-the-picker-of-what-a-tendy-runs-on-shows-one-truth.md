ID: AFTER-290
Status: done
Landed: cd11d56041
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# The picker of what a Tendy runs on shows one truth

**Why**: "the picker is really confusing. The old one on stations was better. I see two values selected". Two ticks stood in one list, and the second was false: it marked the map's start card, an account that machine cannot use, while the Tendy ran on another. Then, of the first rebuild: "I think we shoul do something closer to t3code".

**What**: T3 Code's layout with Tend's kit: a rail of marks (the fallbacks on top, then each program on an account), a searchable list of that program's models, a column of levels, and a footer that says what the Tendy runs on now and which limit holds it. The rail's bar, the model's tick and the level's tick always describe what it runs on; looking elsewhere moves a highlight, never a tick. A pick is made by choosing a level. The window is told the account a Tendy stands on, so the line can name it and the effort stepper pins on it.

**How**: One component, every call site. The layout and behaviour are taken, not the code (MIT, but built on that app's own components). Branch `brian/one-pick`.

**How it is proved**: Pictures of three states at 1440 light and dark and at a phone's width; a test that was red on the false tick.

- 3 Dec, 23:02 (FD-R554): two rounds built (one tick; the account told to the window, so the wire's mark moved again and a phone must match the next build); the third round, the layout, is being built. Not taken from T3 Code: favourites, the new badge, several models at once, the jump-by-number hints.
- 4 Dec, 03:59 (FD-R557): on main as cd11d56041, thirty commits, after seven rounds, the lead's look at each round's pictures, a separate design review in a browser and a whole landing suite. What it is now: a dropdown that hangs from the press that opened it (above the press at the foot of the window), nothing dimmed behind it, closed by a press outside, Escape or a Tab out. A rail with the fallbacks and one mark per program; the accounts of a program are headed sections in the list under their whole names, the head staying in view while its rows scroll; maps are headed sections the same way, the followed one checked. The one fill in the dropdown is the row under the pointer or the keys; a check alone marks what is chosen (FD-R559). Where the press already says what the Tendy runs on, the dropdown does not repeat it; the footer says only a limit. What crosses to the window changed (the route a Tendy runs on carries its account), so a phone must match this build.
- 4 Dec, 03:59: not built, recorded. A level change that keeps following the fallbacks (a level press pins the Tendy to that account today; his ruling). Dimming an account this machine cannot use, and another held card's own limit (neither fact reaches the window). Which map a Tendy follows when its garden has several (AFTER-293). Not checked: whether a phone's keyboard covers the levels while the search is focused; it needs a simulator. Left as they are: the search field's words over the map cards, the upper-case head of the levels column.
