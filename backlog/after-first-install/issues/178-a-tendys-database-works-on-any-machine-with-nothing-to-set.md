ID: AFTER-178
Status: in-review
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy's database works on any machine with nothing to set

**Why**: 1 Dec (FD-R352). A Fixer on a far machine needed a database for two tests, asked Tend and was refused: "no folder is chosen for the databases on this machine". A Tendy cannot give that setting, so it edited the repository's local database config to take a project id and ports of its own, started a whole stack by hand and seeded it. His words: "They are just now aware of how databases are shared" and "this is basically recreating what pantry/database service does". The database service exists so that no Tendy does that; it was unusable there for want of one setting nobody knew to give.

**What**: On a machine where nothing was ever set, a Tendy that asks for a database gets one of its own, in a folder the machine's daemon derives beside the Tendies' worktrees. A database built under a folder chosen earlier is still reached. When a machine truly lacks something (a container runtime, the database program, room), the refusal names the thing and the machine and sends the Tendy to the person, and the person can see it in the Databases region without a Tendy relaying it. The database tools' sentences and the texts of the roles that hold them say: a database is asked of Tend, it is yours alone and built from your worktree, and no stack is started, stopped or reconfigured by hand, nor is the repository's shared one used.

**How**: Lane `brian/databases-ready`. A map first (what the setting was for, how a far machine learned it, what else a machine needs). The folder is a required value bound where the daemon is composed, no default in a signature. Texts tried with a fresh reader and six weak-model runs of two tasks: a seeded database is needed and the repository has a local stack config (at least five of six ask Tend and start nothing); the database was refused for no container runtime (at least five of six ask the person). Written up, not built: the Safety row that would send a hand-started stack to review.

## Comments

2026-12-01: built on `brian/databases-ready`, with one fix round after review.
- Each toolkit's code now has a folder of its own on its machine (`Tend.folder`, bound in compose as `<under>/toolkits`; SDK_INTERFACE stays 4, as it counts runtime exports only). Databases are kept in `<under>/toolkits/databases/<tendy>` with nothing set, a far machine included.
- `databases.folder` is gone. A lease built under an old chosen folder keeps its own path.
- When a machine lacks the program, the container runtime, the runtime's permission or disk room (any letter case), the words name the thing and the machine, and the Tendy is sent to the person. The Databases row shows the same words.
- The one copy of the rule is `databases.lease`'s description, scoped to a worktree with a `supabase/config.toml`. Without one, Tend builds none, and the Tendy follows the repository's own instructions and asks before starting anything shared. The Builder, the Fixer and the Reviewer each point at it, and the Reviewer now holds lease, held and release.
- Haiku trial: 6/6 on each of three tasks.

Left over:
- Two toolkit ids that differ only in letter case share a folder on a Mac.
- A real build on a Mac under a path with a space has not been tried.
