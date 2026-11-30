ID: AFTER-91
Status: in-review
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# What a Tendy reads about Tend: first words, a glossary tool, tools that explain themselves, fewer skills

**Why**: On 30 Nov he asked that every agent inside Tend understand Tend and behave well in it: "Home and the other Gardeners should be self aware and understand how Tend works"; "Chat should be minimal, board should be rich and up to date. Gardeners … are not orchestrators, are frontends for their Tendies … not a messenger, messages go directly to the agent that needs them, no agent borocracy"; "Skills should be simple"; "if something can be a self-documented MCP tool instead of skill, that's even better". A map of main found that a fresh Tendy is told neither its name, its role nor its garden, is told to use `code.save` and `code.run`, which no toolkit has, and that Tend has no glossary an agent can read.

**What**: 1. A Tendy's first words name it, its role and where it stands, and say that the person follows the boards more than the chat. 2. `garden.about` explains each word of Tend (27 words, in one file beside it) and answers where a Tendy stands. 3. Tools say what skills used to: `garden.start`, `messages.mail`, `messages.ask`, `tendy.standing`, `pr.leave` and others; the refusal for an unknown role lists the roles; the refusal for a program's own subagents names `garden.start`. 4. `asking` and `delegating` go; `gardening` says a Gardener is the person's way in, not a manager or a messenger; the other skills are cut to judgement, each with its operative sentence in its description. 5. The gardener can ask the person.

**How it is proved**: A test fails when any text names a tool no shipped toolkit has. A start's first words name the Tendy, its role and where it stands. `garden.about` answers a word, answers `you`, and refuses an unknown word with the list. Then, on real work: the first move of Home and of a project's Gardener on Claude Code, read in the PRs test.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/aware-SPEC.md` (the texts), `aware-MAP-REPORT.md`, `skills-MERGED.md`, `skills-ROUND3-challenge.md`, `skills-ROUND3-audit.md`. FD-R206, FD-R207.

## Comments
2026-11-30, 01:05: both lanes are built, each green on its own checks: the first words, `garden.about` with its glossary and `you`, the role refusal that lists the roles, the tools' own words, the Gardener's asks, `asking` and `delegating` gone and the other skills cut. A fresh challenger on Fable then read every text against main and found faults: the glossary named tools most roles do not hold, two of its words collided with words Tend already uses (`place`, `your folder`), three tools' words prompted acts nobody asked for, and `gardening`'s ending rule asked for a check a Gardener cannot make. All twelve of its changes are taken (FD-R210); one fixer joins the lanes and applies them. The glossary goes from 27 words to 21.
2026-11-30, 01:58: on main at `5dd5b1a5cb` (30 commits), after a whole suite green on main's head (daemon 2939, shared 3930, app 2720, the tracer's six parts, the seal bed). An isolated reviewer on Opus read the code and each sentence against it: one defect (a Tendy whose parent is on the other machine read that parent's raw id in its first words; fixed, test first), one false sentence in two places (an ended Tendy's pull request is handed on only while the garden's Automations are on; both now say so), one list written twice (now once). Left: the `files.give` line follows the role's own tools, not a toolkit the person adds to a role in a garden's settings; no shipped role is affected, and knowing it at a start needs a new read. The glossary has 21 words; the skills go from 2,566 words to 1,183. Not yet installed, and not yet read by a real agent on a cheap model: both are next.
