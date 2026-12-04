ID: AFTER-289
Status: done
Landed: 4c061ed13b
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
- 4 Dec, 04:16 (FD-R564): on main as 4c061ed13b, twenty-eight commits on the picker, after three passes by independent reviewers and a whole landing suite. What it holds now. A refusal or an answer belongs to the account its run ran on. A move counts as moving only once its launch starts, and a later decision drops one still waiting. A person's pick of a marked account is tried there. An answer ends the known five-hour, weekly and rate limits of its own account. A move onto an account whose home holds no sign-in is refused and marks that account signed out. Words for a Tendy standing on a signed-out account are not handed to its program: routing moves it along the map or holds it, the words go once where it lands, and a sign-in, the account's removal or a daemon start releases them; a Tendy the person stopped stays stopped. The hold reads "Waiting for a sign-in: moss is signed out on the machine you sit at. Settings › Accounts signs it in." (moss standing for the account). Words steered into a turn that is then refused are asked again with the words that started it, once. What crosses to the window changed (a hold until a sign-in names its account), so a phone must match this build.
- 4 Dec, 04:16: left as it is, for him to rule. Limits are tried, not held: a message to an account under a limit goes to its program and may come back refused, which is also how a lifted limit is found. A pick of a marked account costs one refusal per message (AFTER-294). An answer from a turn that began before a limit clears it (AFTER-295). A sign-in kept outside the account's home can be read as signed out (AFTER-296). With several marks on one account, the latest-ending one picks which lines of the map are followed. At a daemon start with no other card free, the woken program sits idle on the signed-out home until the sign-in.
