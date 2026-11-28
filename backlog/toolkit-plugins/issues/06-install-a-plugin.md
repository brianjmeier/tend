ID: PLUG-06
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: PLUG-03, PLUG-05
Spec: [Sharing toolkits as plugins](../plan.md)

# Install a plugin from a git address, on your press

**Why**: PL-2. Ruled: "Say what it can do, you press" and "Only your press; a Tendy may propose" (FD-R35).

**What**: In Settings › This machine, under the folder's line: give a git address or pick a folder. Before anything is written the person sees its name and version, every file, the ids it brings, what of theirs already has one, and that the code runs with everything they can do. One press places the files and writes the lock. A plugin that brings an id already in the folder is refused, naming both, before anything is placed. A Tendy can raise an ask naming a plugin.

**How it is proved**: A page test of the whole press; a refused install writes nothing.

**Ref**: `backlog/toolkit-plugins/plan.md`.

## Comments

2026-11-28: built on `brian/night-plug`. Settings › This machine, under your folder's lines: a field for a git address or a folder's whole path and "Look at it", which shows the plugin's name and version, where it came from, every file it places, the ids it brings, that none of yours has them, and that its code runs with everything you can do; "Install" places exactly what was shown (its hash is checked again) and writes the lock line. Every refusal (an id already held, a file of yours where it would land, a link in the plugin or in your folder, node_modules, a newer interface, a git commit other than the one shown) writes nothing. The daemon provides a Plugins toolkit: an agent looks and proposes on its board; only the person's press installs. Git runs through the process port at a whole commit.
