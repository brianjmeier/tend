ID: UPD-2
Status: done
Landed: 0fbfad516
Type: bug
Created: 2026-12-23
Project: updates

# Tend's own tsconfig.json does not hold up an update

**Why**: Tend writes a `tsconfig.json` into a toolkit folder that has none. It
stays uncommitted, so when a new version needs an agent to port the folder,
Tend refuses because of a change the person never made, and the update waits.
Written between two looks, it also reads as the agent's edit.

**What**: A `tsconfig.json` that git does not know and that holds exactly what Tend
writes is nobody's edit. One the person changed still is.

**How to verify**: in a folder with only toolkits, committed, update to a version that needs
a port: the agent starts. Change the file by hand: Tend asks about it.
