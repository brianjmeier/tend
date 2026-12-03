ID: AFTER-97
Status: needs-triage
Status was: todo
Type: decision
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy on Claude Code reads the person's whole own set-up: their instructions, skills, agent types and hooks

**Why**: In the trial a Tendy on Claude Code started with the person's own instruction files, 185 skills, 29 agent types (one of them named `builder`) and a hook that changes its style of reply, beside Tend's five sentences and its tools. With Safety skipped nothing refuses the program's own subagents. On 30 Nov he said there are two levels: "how I expect agents to work inside tend. All agents, even other people's. Then my workflowspecific behavior. We need to see where we draw the line on that tomorrow." This is where that line is drawn in practice: today everything of his reaches every Tendy, whatever its role.

**What**: His to rule, with the options laid out: a Tendy loads the person's set-up whole (today); a Tendy loads none of it and reads only what Tend and its role give it; or a role says which of the person's skills and instructions it takes. What each costs: the first makes Tend's words a small voice among many; the second loses his own review and routing rules unless they move into his folder of roles and toolkits; the third needs a field on a role.

**How it is proved**: A start on Claude Code under each ruling, read from its session file: what it was given beside Tend's words.

**Ref**: `night-aware-TRIAL-REPORT.md`, defect 4. `packages/programs/src/claude-code/launch.ts`. AFTER-91.

## Comments
