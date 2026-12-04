ID: AFTER-83
Status: done
Landed: 6392f6d7f7
Type: feature
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A new Tendy's garden opens in a new tab, and ⌘N and ⌘T act while typing

**Why**: Seen in the installed 0.1.19: a Tendy started from Home opened in the tab in view and replaced Home. And neither Start a Tendy nor a new tab has a key that acts while the caret is in a field. Brian picked, 29 Nov: "In a new tab" and "⌘N starts a Tendy, ⌘T opens a tab".

**What**: 1. Starting a Tendy opens its garden in a new tab beside the one in view and brings it into view; the tab the person was on stays as it was. 2. ⌘N opens Start a Tendy from anywhere, also with the caret in a field. 3. ⌘T opens a new tab on Home, also with the caret in a field. Each press that has a key says it in its tooltip.

**How it is proved**: Tests through the window's tabs on the fake: a start adds a tab and leaves the first as it was; each chord acts with the caret in a field. A look in the real window.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-nav19-BUILD.md`. FD-R189, FD-R191.

## Comments
2026-11-29: ruled with the ask tool and started on `brian/night-nav19` from main.
2026-11-29: the fix round is done and rebased onto main. A second round is running for ⌃ chords on a Mac (FD-R198).
2026-11-30: on main (6392f6d7f7) after three fix rounds and a whole suite green: a new Tendy's garden opens in a new tab, ⌘N starts one, ⌘T shows Home in a tab, ⌃ with a letter is no chord on a Mac, and the platform is read once and handed down as a required value. The join with the phone's words found the keys table read as a sentence saying "Mac"; the platform is now told by "Macintosh" in the browser's name (FD-R204). Not yet looked at in the installed window.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 6392f6d7f7.
