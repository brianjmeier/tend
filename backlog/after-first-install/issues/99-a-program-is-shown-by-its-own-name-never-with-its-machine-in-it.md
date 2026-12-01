ID: AFTER-99
Status: done
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A program is shown by its own name, never with its machine in it

**Why**: On 30 Nov, with 0.1.22 installed on two machines, he read `claude-code-dev-brian` on cards, pickers and messages: "Improve that I have to read the machine on the program, is redundant...I already know what machine a garden is at (or should know) but claude-code-dev-brian is bad." And of the maps a first run and an old list leave behind: "improve the names of main and main-everything, they are bad." The kept name of a program is a key (it must differ across machines, and an account's folder is filed under it); it was never meant to be read.

**What**: Every surface a person reads shows a program by the proper name of its kind ("Claude Code", "Pi"); only when one machine holds two programs of one kind does it show the kept name, which is then the only thing that tells them apart. The kept name stays the key everywhere it is one. A surface that lists programs of more than one machine groups them under the machine's name; the machine is never part of a row's name. Tend's own sentences about a move or a refusal use the same names, and a model's label, not its id. The first run's maps are named "Standard"; an old list that is read as two maps names the second in plain words. An account kept in a folder of its own says, while it is signed out, how to sign it in on its machine, with a press that copies the command.

**How it is proved**: Tests at the owner of program entries for the shown name (one of a kind on a machine; two of a kind; the same kind on two machines). Tests of the move and refusal sentences. In a browser on a scratch daemon with two programs: Settings (Programs, Accounts, Fallbacks), the route picker and a move message, with no kept name on any of them.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/fallbacks-READ.md`, answers 9 and 10. FD-R225, FD-R226.

## Comments
- 2026-11-30: built on brian/fb-names. A program reads by its kind's name (Claude Code, Pi) everywhere a person reads it, and by its kept name only when its machine holds two of that kind; one rule in packages/programs/src/entries.ts, applied by the daemon and handed to the app on the hosting, picks and accounts reads. Settings › Programs groups rows under each machine; moves, refusals, card words and the hand-off note use the same names and a model's label. A first run's maps are named Standard; an old list's second half is named "<name> for every other role". A signed-out Claude Code account says how to sign it in on its machine, with a copy press.
- 2026-11-30: on brian/sign-in: a program's mark and name never split in Settings › Programs, the switch and Remove go to the next line; the composer's model press is never cut ("default" where the whole phrase does not fit, the whole sentence kept in its name and tip; a date stamp leaves a model's name); the Fallbacks page says Reading its name… while programs are read.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
