ID: AFTER-79
Status: done
Status was: in-progress
Landed: 538fadb59c
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# What the first look at the installed canvas found

**Why**: The canvas was installed as 0.1.19 on 29 Nov and looked at in the real window with computer use: a Tendy started on the Mac, its card kept, a comment on the whole card and one on a line sent, read and resolved, a turn on the linked machine, Settings and Health. It works end to end. These are the things that were wrong on the way.

**What**:
1. In Start a Tendy, with a role that asks for a repository and none chosen, Start is dim and nothing says why.
2. After the person sends a message, the bubble's conversation does not follow to the newest row; the answer arrives out of view.
3. The time beside a Tendy's state counts from when the Tendy was started: a Tendy that answered a minute ago read "Idle · 2d".
4. "Nothing is drawn on this board yet." stands above a proposal that waits on that board.
5. Fit puts a lone card in the middle of the pane, under the open bubble.
6. The "1 comment not sent" bar covers the top edge of a card that stands at the top of the canvas.
7. The program press in the bubble shows the program's name in Home's bubble and a glyph alone in a garden's.
9. Brian's own note on a screenshot of 0.1.19: "There's a padding issue here, this is too close to the top bar", on the garden's head (the row with the way back, the garden's name, its role and its repository), which sits tight under the tabs.
8. A card whose page could not be read says "the link to dev-brian is down, so boards.page got no answer", and Health says "so files.given got no answer": a procedure's name in words a person reads (the Upkeep ticket on Home's machine's words removes it from the fault sentence).

**How it is proved**: A test per item at the fastest seam that shows it, and the next look in the real window.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-qa19-BUILD.md` (items 1 to 4). Items 5 and 6 wait for the second line to join, which changes Fit and the comment files. Item 7 is not started.

## Comments
2026-11-29: filed from the lead's look at the installed 0.1.19. Items 1 to 4 are being built on `brian/night-qa19` from main.
2026-11-29: item 9 added from Brian's marked screenshot; it is his concern, so it is fixed with the first four.
2026-11-29: ruled with the ask tool. Item 3: "Time in that state". Item 7: "Glyph alone in both", the program's mark with a tooltip naming the program and model. Items 7 and 9 are being built on `brian/night-frame19` from main with the focus ring (AFTER-76).
2026-11-29: items 1, 2 and 4 are built on `brian/night-qa19` and in review. Item 3 was not built: the daemon fills the time it sends with when the Tendy started; the fix is the daemon keeping when each Tendy's state last changed, with no new field on the wire. It goes into this lane's fix round.
2026-11-29: built and reviewed on `brian/night-frame19`; nothing blocks. A short fix round is running (FD-R197).
2026-11-29: the fix round on `brian/night-frame19` is done and rebased onto main; the whole suite is next.
2026-11-29: items 1 to 4 are on main (538fadb59c) after a green whole suite: the empty-board sentence, follow under zoom, time in state, Start by keyboard. The saved turn gained `since`, so the phone build goes with the install that carries it. Items 7 and 9 follow with the focus-ring lane. Not yet looked at by eye.
2026-11-29: items 7 and 9 are on main (eb0bd0ff7b): the program press is the mark alone with the tooltip "Choose the program and model. Runs on <program> · <model>.", and a garden's head has 20 px above it. Not yet looked at by eye.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 538fadb59c; with eb0bd0ff7b.
