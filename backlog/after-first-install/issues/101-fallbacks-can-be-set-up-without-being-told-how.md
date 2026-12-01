ID: AFTER-101
Status: done
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Fallbacks can be set up without being told how

**Why**: 30 Nov, on 0.1.22: "I notice I dont have my fallbacks and models setup ... I'm asking you because it was not clear to me how to do it." He thinks of one chain per machine ("For the mac there are no fallbacks, just claude code. For the devbox we start at cc account: premium seat -> cc account: theo ultra -> pi on theo-base opus 5.5 mid -> pi on theo-backup opus 5.5 mid. If at any time cc comes back or pi key budget resets, we go back. If at any time we get security blocked we fallback to pi kimi k3.1 pro high."). Setting that up by hand took five things nobody could find out from the page: a chain on the second machine only goes back when a line leads to it from the first machine's card; Pi runs the security fallback model unless the Models map starts on Pi's own model; a plain chain needs a condition chosen for each line, of which the usual one was a word, "Any refusal", that says nothing ("idk what \"any reason\" means ... or we can delete it and allow ORs"); the panels that ask open below the canvas, out of view; and a card says "Serves X and 38 more" where he wants to read which model it runs. A map is also removed at one press with no way back.

**What**: In routing, each machine starts on the first of its own cards in the map's order and goes back along its own chain; no line between machines is needed, and one that exists is dropped. An account runs the first model it serves in the Models map's order; a "Security blocker" line is followed only after a security block. In Settings › Fallbacks an Accounts map is drawn as one chain per machine under the machine's name, each with its own start and its own "Add an account"; a card added to a chain is joined to the chain's last card; a line fires on the cases ticked for it and reads them joined by "or", with no catch-all choice; a card reads the model and effort it runs and, where a line says so, what a security block moves it to; a panel that asks something is brought into view; removing a map asks once more.

**How it is proved**: Tests at routing with two machines' cards in one map: the second machine starts on its first card, falls along its chain and goes back when the earlier account is free, with no line from the first machine; a Pi account picks its own model with a Claude Code model as the start. Tests of the map edits (add joins, cross-machine line dropped). In a browser on a scratch daemon: his set-up made from an empty map by presses alone.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/fallbacks-READ.md`. FD-R224, FD-R228.

## Comments
- 2026-11-30: the daemon half is built on brian/fb-routing: each machine walks the Accounts map from its own first card (start, going back, first route), lines between machines are never followed, and an account runs the wanted model then the Models map's cards in order, the security line only after a block; `modelRunBy`, `securityMoveOf` and `machineStartOf` in the protocol's fallback-maps.ts for the page. Stays todo until the editor half lands.
- 2026-11-30: the page half is built on brian/fb-editor: an Accounts map draws one chain per machine under its name, each with its own start, "Start here" and "Add an account" (which joins the chain's last card on every limit and error), lines between machines are dropped when read; one line per pair of cards fires on the ticked limits and errors joined by "or" ("Any limit or error" when all are ticked, kept as any-refusal); a card reads the model and effort it runs and what a security block moves it to; panels come into view and close on Escape; removing a map asks once more; a new Accounts map starts empty.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
