ID: AFTER-70
Status: done
Landed: 321bed599d
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A window left open across an install says to reload, not which part is missing

**Why**: When an install adds a part to the data the page draws from, a desktop window that was left open keeps the older page and reads "names a part, appearances, that the document does not have" (or the like for any new part). Every new part has caused this since descriptions came in; the phone already has an "outdated" screen for the same case.

**What**: A window whose page is older than the daemon it talks to says so in one sentence a person can act on, with the press that reloads it, the way the phone says it is outdated. It never shows the name of a part.

**How it is proved**: A page test on the fake: the data names a part the page does not know; the window shows the sentence and the press, and the press reloads.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-theme-VERDICTS.md`, the question for the owner.

## Comments
2026-11-29: filed from the review of the live theme (AFTER-59), which adds one such part.
2026-11-29: built: a data line that names a part the page does not know is refused as an unknown part; the window then says "This window is older than Tend on this machine. Reload it to go on." with a Reload press bound to the window's own reload, on the not-reachable page or in the line under a kept board, and stops dialling; every other refusal reads as before.
2026-11-29: built instead of the sentence and the Reload press: the page is built into the app, so a reload loads the same older page and the sentence would come back. A data line naming a part the page does not know now makes the window ask the daemon its build again, and when the builds differ the existing builds check says "This app runs Tend X; the daemon it reached runs Y. Update this app, then open it again." in place of the garden. With the builds equal (a browser on a dev page) the refusal reads and retries as before. Board windows other than the main one still have no builds check: they are handed no updates port, and the check rides on it.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 321bed599d.
