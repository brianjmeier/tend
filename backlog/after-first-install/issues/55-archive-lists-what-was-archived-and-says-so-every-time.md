ID: AFTER-55
Status: done
Landed: 59356a0570
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# Archive lists what was archived, and archiving says so every time

**Why**: On a scratch daemon of the canvas line, archiving a Tendy while on it showed the toast "Sassafras is archived. Restore"; archiving another from the sidebar while in a third garden showed no toast; afterwards the Archive tab listed nothing. Not yet checked on main or on the installed app.

**What**: The Archive tab lists every archived Tendy with its Restore. Archiving says so with its Restore wherever it was pressed from. First find whether main has it too (AFTER-43 changed what the pane shows after Archive).

**How it is proved**: A test archives one Tendy from its own tab and one from the sidebar while another garden is in view, and reads the notice both times and both rows in Archive.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK-REPORT.md`, finding 16, shots `70`, `72`, `73`, `74-archived-read-1440-light.png`.

## Comments
2026-11-29: filed from the first look by eye at the canvas line on a scratch daemon.
2026-11-29: does not reproduce in a test on the canvas line: archiving from the sidebar while another garden is in view says so with its Restore, and Archive lists both (the test is on `brian/canvas-line`). A daemon on a copy of the look's state answered the archived list with all three Tendies at once; in the look the Archive tab was still loading, so the answer never reached the page. Unconfirmed lead: the dev page's long-lived streams may use up the browser's six connections to one host, which the installed window does not have. Left open until Archive is looked at in the installed window.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 59356a0570; it would not happen again; that commit is the test that shows it.
