ID: AFTER-290
Status: in-review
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
