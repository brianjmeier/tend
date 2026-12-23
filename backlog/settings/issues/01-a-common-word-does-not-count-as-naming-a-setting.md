ID: SET-1
Status: done
Landed: 05e8fee34
Type: bug
Created: 2026-12-23
Project: settings

# A common word does not count as naming a setting

**Why**: A Tendy that mails the one proposing settings is told what became of the
proposal only if its mail names a setting. The match takes any whole word, so
a mail about "safety" or "programs" counts, and its sender is told what is
proposed. The one that asked in other words hears that its mail named none.

**What**: Everyone who asked hears that something was proposed. What it says is
shown only to one that named the setting by its id or by a label of several
words.

**How to verify**: mail with "for the safety of the build" is not shown a proposed Safety
setting. A request in other words is told that a proposal waits.
