ID: AFTER-285
Status: ready-for-agent
Type: feature
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# Folders nobody owns are listed with a way to remove them

**Why**: Since AFTER-279 the sweep gives up a worktree only on a record that its Tendy ended. A worktree or reading folder whose owner the roster does not know, and a forgotten Tendy's worktree whose release was refused, now stay for good; before, the sweep archived a forgotten Tendy's unpushed work and removed it. Each is reported every hour as a trouble and nothing in Tend clears it.

**What**: One place lists them with what each holds (clean, unpushed commits, uncommitted changes), and each has a press and a tool to archive what is unpushed and remove it. Nothing is removed without that press.

**How**: The sweep already knows the list; Settings' machine page or Upkeep's board is where it shows.

**How it is proved**: A stranger worktree with unpushed commits is listed, removed by the press, and its commits are on the archive ref.

- 3 Dec, 20:55 (FD-R548): filed from the review of AFTER-279.
- 4 Dec: this ticket is also the one place to see and clear work a Tendy left behind when it ended (Brian's wish, carried from AFTER-98 when it closed as landed). What AFTER-98 left: `garden.end` over uncommitted changes or unpushed commits is not refused until the caller says to end it anyway in a required field; the answer does not say how many commits were archived; the board does not keep showing an ended Tendy's unsaved work until the person drops it; and a `done` result left over uncommitted work does not say so on the card.
