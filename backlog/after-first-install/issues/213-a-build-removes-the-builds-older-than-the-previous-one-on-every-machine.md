ID: AFTER-213
Status: needs-triage
Status was: todo
Type: chore
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A build removes the builds older than the previous one, on every machine

**Why**

The owner, 2 Dec: "Remember to delete old builds to save storage, only
keep the previous one in case we need to rollback". That morning the Mac
held every build since 0.1.4 in three places (about 12 GB), removed by
hand. A rule that depends on someone remembering is a rule for code.
The other machine keeps every build it ever replaced itself with, and
nothing is changed there by hand.

**What**

- Publishing a build removes, on the machine that builds, every build
  folder, publish folder and update archive older than the previous
  version. The current and the previous stay.
- A machine that replaces itself with a new build removes the builds
  older than the one it just left.
- Never the installed app's data, and never a build a running daemon
  was started from.

**How**

In the channel's publish step for the building machine, and in the step
where a far daemon replaces itself for the other. The file system is a
port, as elsewhere. Not in this ticket: the Rust build cache of the
install worktree (67 GB on 2 Dec), which is a cache and not a build;
clearing it costs a full rebuild and is the owner's call.

**How it is proved**

On a scratch folder with five versions: after a publish, two remain, the
newest two. On two daemons: after the far one replaces itself twice, it
holds two builds and runs the newest.
