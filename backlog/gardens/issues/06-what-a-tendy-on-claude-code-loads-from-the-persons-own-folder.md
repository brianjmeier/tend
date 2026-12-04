ID: GDN-06
Status: in-review
Status was: todo
Type: bug
Created: 2026-11-30
Project: gardens
Spec: [Gardens](../README.md)

# A Tendy loads the person's own set-up as it is, and Tend only adds what it needs to know Tend

**Ruled**: Brian, 4 Dec: "Dropping my mcp servers and other config from pi or cc is a tragic bug. Tend should use my setup as it is and add everything necessary for my setup to know tend. If tend colides with the user's setup, that's on the user to clean up. We dont touch the user setup." So a Tendy loads the person's set-up whole, on Claude Code and on Pi, and Tend only adds what the set-up needs to know Tend. The options below, and the joined What of AFTER-116 (a Tendy gets the sign-in and nothing else), are overruled and kept as the record.

**Why**: In the trial a Tendy on Claude Code started with the person's own instruction files, 185 skills, 29 agent types (one of them named `builder`) and a hook that changes its style of reply, beside Tend's five sentences and its tools. With Safety skipped nothing refuses the program's own subagents. On 30 Nov he said there are two levels: "how I expect agents to work inside tend. All agents, even other people's. Then my workflowspecific behavior. We need to see where we draw the line on that tomorrow." This is where that line is drawn in practice: today everything of his reaches every Tendy, whatever its role.

**What**: His to rule, with the options laid out: a Tendy loads the person's set-up whole (today); a Tendy loads none of it and reads only what Tend and its role give it; or a role says which of the person's skills and instructions it takes. What each costs: the first makes Tend's words a small voice among many; the second loses his own review and routing rules unless they move into his folder of roles and toolkits; the third needs a field on a role.

**How it is proved**: A start on Claude Code under each ruling, read from its session file: what it was given beside Tend's words.

**Ref**: `night-aware-TRIAL-REPORT.md`, defect 4. `packages/programs/src/claude-code/launch.ts`. AFTER-91.

## Joined from AFTER-116: The person's own Claude Code setup reaches every Tendy

**Why**: In the trial each Tendy on Claude Code was shown the person's whole own setup: about 185 skills in about 30,000 characters, of which four are Tend's; one reply ended with a box from the person's own output style, and one standing used his name, which nothing Tend sent contains. A Tend skill sometimes lost its description in that list. The trial keeps the person's own `~/.claude` in place because that is where the sign-in lives. Not checked: whether the installed app does the same for an account with a home of its own, and for "the machine's own sign-in".

**What**: Read first what a Tendy on Claude Code really loads on his installed setup, for each kind of account. Then a Tendy gets the sign-in and nothing else of the person's own setup: no skills, no output style, no instructions that are not Tend's or the repository's, unless he says a garden should have them.

**How it is proved**: From a launch's own arguments and first turn: the skills listed are Tend's and the repository's; the count of characters before the first act.

**Ref**: FD-R251. Related: the spend tickets (mail-woken turns).

## Comments

- 4 Dec: joined from AFTER-116, whose items are carried above. Brian, 4 Dec: "Merge the 16 into 9."
- 4 Dec: being built in another lane: Claude Code no longer drops his MCP servers, and Pi no longer drops APPEND_SYSTEM.md.
