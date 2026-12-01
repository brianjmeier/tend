ID: AFTER-48
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A card that does not serve the map's model is refused in words that say so, not as the fence's refusal

**Why**: Starting a Builder whose Accounts card served only "the program's default" while the Models map asked for GPT-6 Luna was refused with "Every card of the Accounts map main is refused on this machine for the role builder: the role's fence refuses them. Change the map under Fallbacks, or the fence." The fence allowed everything. The person is sent to the wrong place.

**What**: A refusal names its real cause. When no card of the map serves the model the Models map asks for, the words say that, name the model and the cards, and point at "Models served" on the card. The fence is named only when the fence refused.

**How it is proved**: A test per cause (fence, no card serves the model, both) reads the whole sentence.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/night-forkreal-REPORT.md`, surprise 2, shot `pi-04-refused-fence-words.png`.

## Comments
2026-11-29: filed from the first real fork on Pi and on Claude Code (the check of AFTER-03).
2026-11-29: built on brian/night-settle: a start no card can take now says its cause: the fence only when the fence refused, no card serving the Models map's model (by its listed name, pointing at "Models served…" on the card or the Models map), or both, each naming its cards.
2026-11-29: review fixes: a card the fence refuses is named in the fence part even when it also serves no asked-for model, and the words then say the fence must change too; "tick it under Models served…" is said only as "if the card's program lists it", else add a card of a program that does or change the Models map; a model no kept catalog lists is named by its id with "which no program lists now".
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
