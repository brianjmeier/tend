ID: AFTER-55
Status: ready-for-agent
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
