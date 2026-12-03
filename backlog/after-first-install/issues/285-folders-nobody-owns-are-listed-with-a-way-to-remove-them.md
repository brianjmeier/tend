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
