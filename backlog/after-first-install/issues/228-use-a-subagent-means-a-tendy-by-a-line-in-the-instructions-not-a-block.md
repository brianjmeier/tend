ID: AFTER-228
Status: done
Type: improvement
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# "Use a subagent" means a Tendy, by a line in the instructions and not by a block

**Why**

The owner, 2 Dec: "when I tell a claude tendie to "use a subagent" it
should use a tendy not an internal agent. We had a similar check on
stations." Later the same day: "I take back that being a hard blocker.
Make it part (if not already) of the claude.md file and maybe mention
the relevant skill, not a blocker. There are cases (like running
simplify) where a proper claude subagent is useful".

**What**

A Tendy told to use a subagent starts a Tendy, so the work is on the
board. A program's own agents stay available for helpers that live and
end inside one task, such as the review agents `/simplify` launches.
Nothing in Tend takes the program's tool away.

**How**

One line in his global instructions for Claude Code, in his set-up
repository. `garden.start` and `garden.fork` already say it in their
own words. The lane that removed the tool at launch
(`brian/own-agents`) is cancelled and was never landed.

**How it is proved**

A trial on a weak model, three runs an ask: a subagent asked for by
name goes to `garden.start`, one that needs the conversation to
`garden.fork`, the review agents of `/simplify` to the program's own
tool. Without the line the last went to `garden.start` twice in three.

- 2 Dec (FD-R440): the line is in his set-up repository (753712fc4b).
  Open, his to rule: the Safety rule that denies a program's subagents
  when Safety is on (`toolkits/safety-rules/rules.ts`) is the same hard
  block he withdrew here.
