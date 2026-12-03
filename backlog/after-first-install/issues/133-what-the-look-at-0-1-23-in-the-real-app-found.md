ID: AFTER-133
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# What the look at 0.1.23 in the real app found

**Why**: 30 Nov, the install test of 0.1.23 on his Mac and dev-brian (FD-R291) passed, and the look at the real window found seven small things no page test shows. None stands in the way of his sign-ins or of Home's move.

**What**:

1. After a send, the talk does not follow to the new message: the sent line and its answer land below the fold and the view stays where it was (seen once, in a garden's bubble with an older conversation above).
2. A Models map leaves an empty band, about a card tall, between "Applies to" and its first card.
3. Health lists a recovery under "What went wrong" ("Tend reads the files dev-brian gives again."), and names the machine twice ("the machine you sit at" beside "this machine").
4. Settings, Machines heads the person's machine "This machine" where every other surface says "the machine you sit at".
5. A card and a Models map show a model by a raw id beside its name ("Opus · claude-opus-5-5[1m]").
6. While dev-brian replaced its build, its row read "last heard 12h ago", a minute after it was in reach; it reads as a machine lost for half a day.
7. After Refresh to install the window comes back smaller than it was and behind the app in front.

**How it is proved**: A test per point at the surface it names; for 1, a conversation longer than the bubble where a send leaves the last line in view; for 7, the window's size and place kept across the restart.

**Ref**: FD-R291. `apps/app/src/settings/` (Machines, fallbacks), the Health page, the talk bubble's scroll, `native/shell` for the window's size.

## Comments
