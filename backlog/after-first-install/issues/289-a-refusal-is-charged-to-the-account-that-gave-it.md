ID: AFTER-289
Status: in-review
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A refusal is charged to the account that gave it

**Why**: "fallbacks are not working". A map of four accounts in a chain; the first reached its limit; each message the person then sent came back with the first account's words, and after three of them all four accounts carried the same mark, so nothing was free and the Tendy waited for hours. Two of the four are keys of another program that never says those words.

**What**: Whatever a run reports, a refusal or a success, belongs to the account that run ran on, never to the route the Tendy stands on when it is read. While a move is under way a further refusal starts no second move, and a move under way ends. A person's pick of a marked account is tried, and refused there it stops, as ruled. A turn that succeeds on an account clears that account's own known limits; a limit tied to one model, a budget, a spend limit and a sign-out stay. An account whose home holds no sign-in is signed out: marked the first time a launch finds it, the map moves on, and the words say to sign in again.

**How**: The conversation opened for a run carries that run's route, and the event names who it is from. Branch `brian/charged-right`.

**How it is proved**: The four-account scene ends with one mark on the first account, the Tendy on the second and one note; a test that is red when the route stood on is charged again.

- 3 Dec, 23:02 (FD-R554): built, reviewed once: may land after a test that fails without the naming; the reviewer's doubt is that the cause does not produce the machine's record on the bench. Read since, names only: the second account's home on the devbox holds no sign-in, which the builder now tests. The two false marks left lapse at their time.
