ID: PLUG-24
Status: ready-for-agent
Type: feature
Created: 2026-12-06
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Foundation first"

# A listener runs its Tendy's commands, judged like a turn

**Why**: A listener reaches every Tend tool its Tendy holds, but not the program's own tools: shell, file edits, web. When a listener needs one, the workaround is to mail its Tendy and wake the agent to run it, which costs a turn. Brian, 6 Dec: "A listener should be able to run any tool or sequence of tools … the tendy can run. It should not be restricted."

**What**: A Tend tool that runs a command in the Tendy's worktree, and a second that fetches a web address. A listener reaches them with `tend.call`, as any other call. They hold only for a role whose `programTools` are `"all"`. Safety judges each command and fetch as it would the same one in a turn: a command the rules leave to judgment goes to review for a listener too, and nothing is allowed because a listener asked. A role with `programTools: "all"` writes through its commands as in a turn; no separate file-edit tool is added. The program's own MCP servers stay out unless listed in the MCP proxy.

**How**: It is a new Tend capability, not a plain toolkit tool. Today `sharedRuling` (`toolkits/safety-rules/judging.ts:66-69`) allows outright a listener's call the shared rules leave to judgment, except `pr.keepRules` (`:62`); these two must be reviewed as in a turn, for `listener` and `written` alike. A listener's call takes the gate's `direct` path (`apps/daemon/src/gate/index.ts:422`); a review that runs past 45 s ends the run as a failure (PLUG-26). `judgeOwn` (`apps/daemon/src/runtime/index.ts:635-652`) is internal and stamps `madeBy: caller`; a toolkit tool would be judged as a tool call and pass `programToolRefusal` (`packages/tend/src/holding.ts:219-240`) for a role that holds no program tools (Reader, `roles/reader/index.ts:14`). Judge once, as a command, not twice: the tools are held by the base `tendy` toolkit for listeners only, not listed to the agent beside its own shell, and `through` (`runtime/index.ts:297`) gates them as the command or fetch they carry instead of as a tool call. A command is refused when nothing supervises the Tendy (`runtime/index.ts:251`); keep that. Run it through `world.processes` with the worktree as its folder (`world.processes` is how toolkits already run commands, `toolkits/memory/index.ts:144`), and the web fetch through `world.http` (`packages/world/src/index.ts:322-324`), gated as a program call of `callKind: "web"`.

**How it is proved**: On the daemon's bench, a listener of a Builder runs a command in the Builder's worktree and reads its output; the same listener of a Reader is refused in words; a command Safety refuses is refused to the listener as it would be in a turn; a command the rules leave to judgment goes to review for a listener, as in a turn.

## Comments

- 2026-12-06: filed from the flows spec's foundation (Brian: "Yes, judged like a turn").
