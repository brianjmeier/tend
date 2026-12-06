ID: PLUG-24
Status: ready-for-agent
Type: feature
Created: 2026-12-06
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Foundation first"

# A listener runs its Tendy's commands, judged like a turn

**Why**: A listener reaches every Tend tool its Tendy holds, but not the program's own tools: shell, file edits, web. When a listener needs one, the workaround is to mail its Tendy and wake the agent to run it, which costs a turn. Brian, 6 Dec: "A listener should be able to run any tool or sequence of tools … the tendy can run. It should not be restricted."

**What**: A Tend tool that runs a command in the Tendy's worktree, and a second that fetches a web address. A listener reaches them with `tend.call`, as any other call. They hold only for a role whose `programTools` are `"all"`, refuse writing when its `worksIn` is reading-only, and Safety judges each command as the Tendy's own command, with the listener's own `madeBy`. The program's own MCP servers stay out unless listed in the MCP proxy.

**How**: It is a new Tend capability, not a plain toolkit tool. `judgeOwn` (`apps/daemon/src/runtime/index.ts:635-652`) is internal and stamps `madeBy: caller`; a toolkit tool would be judged as a tool call and pass `programToolRefusal` (`packages/tend/src/holding.ts:219-240`) for a role that holds no program tools (Reader, `roles/reader/index.ts:14`). Judge once, as a command, not twice. A command is refused when nothing supervises the Tendy (`runtime/index.ts:251`); keep that. Run it through `world.processes` with the worktree as its folder (`world.processes` is how toolkits already run commands, `toolkits/memory/index.ts:144`), and the web fetch through `world.network`.

**How it is proved**: On the daemon's bench, a listener of a Builder runs a command in the Builder's worktree and reads its output; the same listener of a Reader is refused in words; a command Safety refuses is refused to the listener as it would be in a turn; a reading-only worktree refuses a write.

## Comments

- 2026-12-06: filed from the flows spec's foundation (Brian: "Yes, judged like a turn").
