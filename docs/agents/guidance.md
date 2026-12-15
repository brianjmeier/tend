# What a Tendy reads

Start with the role that saw the instruction. Run `bun run guidance` from
the repository root for the current list of roles, their skills, toolkit
skills and glossary words. The command reads this checkout. It opens no
session and uses no personal settings, private toolkits or live briefs.
[Examples](../../tests/own/README.md) show how to add your own. Skills
under `.agents/` are for agents working on this repository.

| What you need | Read it here |
| --- | --- |
| Where an instruction about an assumption comes from | `bun run guidance find assumption` |
| A Builder's launch instructions and tool names | `bun run guidance builder` |
| What it reads before acting | `bun run guidance builder role` |
| What it reads when handling a finding | `bun run guidance builder fixing` |
| A skill a garden can add by carrying a toolkit | `bun run guidance review-loop from-a-plan-to-builders` |
| A tool's description, input summary and which roles get it | `bun run guidance messages.ask` |
| A term a Tendy can look up with `garden.about` | `bun run guidance about ask` |

Search checks launch text, skill files, tool descriptions and glossary
answers. Each hit is a command that opens the matching text. For words
sent in response to an event, look in the code that handles it.

## Where to change an instruction

Keep a fact in the first place that can teach it. Let code handle what
it can decide. Leave out what the Tendy can work out.

1. **One action.** Write when to use it in the tool's `says`. Give the
   next move in its answer or refusal when the situation arises. Start in
   [the toolkit](../../toolkits/). For a tool such as `garden.start`, the
   inspector names the [procedure](../../packages/protocol/src/procedures.ts)
   that owns the words.
2. **A word used across tools.** Add it to [the glossary](../../toolkits/garden/words.ts).
   [`garden.about`](../../toolkits/garden/index.ts) lists those words
   automatically. Its answer to `you` comes from the current garden.
3. **Judgment that takes more than a tool can teach.** Put it in
   `roles/<role>/skills.ts` for [one role](../../roles/builder/skills.ts)
   or beside the toolkit for everyone who needs it. Give each skill a
   one-line description saying when to read it. The one named `role`
   says how to do the job. Its description also tells another Tendy when
   to start that role. The program lists the skills.

Keep behavior out of the launch prompt. For example, [board.note](../../toolkits/board/index.ts)
says when to draw first, [visual-kit](../../toolkits/board/visual-kit.ts)
teaches composition, and [files.give](../../toolkits/files/index.ts) says
when to deliver a file.

## How the words get there

[Holding](../../packages/tend/src/holding.ts) combines the role's skills,
base toolkit skills, skills from whole toolkits carried by the role or
garden, then skills for picked tools. The first skill of a given name
wins. Picking a tool alone brings a skill when its `withTools` names that
tool. Examples include [visual-kit](../../toolkits/board/visual-kit.ts)
for board composition and [speaking-as-tendy](../../toolkits/garden/voice.ts)
from the base Garden toolkit.

[Launch](../../apps/daemon/src/runs/index.ts) adds the assignment as
`Your brief` when one exists. Keep the person's words intact. A toolkit
can supply a brief of its own, such as the [Reader's assignment](../../toolkits/pr/reading.ts)
or [Safety's standing brief](../../toolkits/safety-rules/review.ts).
Safety's reviewer has no opening skill.

- With program tools and an opening skill, the only standing instruction
  is “Read the `role` skill before your first action.” This keeps the opening
  visible even in [a long native skill list](../../backlog/after-first-install/issues/91-what-a-tendy-reads-about-tend.md).
  A role without that skill gets no such instruction. The [SDK](../../packages/tend/src/role.ts)
  formats the skill files. [Claude Code](../../packages/programs/src/claude-code/launch.ts),
  [Pi](../../packages/programs/src/pi/launch.ts) and [OpenCode](../../packages/programs/src/opencode/launch.ts)
  deliver them through their own launch mechanisms.
- With `programTools: "none"`, the opening body comes first, followed by
  the brief and the remaining skills in full. There are no files to open.
  The shipped Reader works this way.

Each adapter [adds its tool location](../../packages/programs/src/guidance.ts).
The inspector shows what Tend hands the adapter before that step.

A running Tendy can also get [mail](../../apps/daemon/src/mail/index.ts),
[a new role](../../apps/daemon/src/tendies/index.ts) or
[a fork introduction](../../apps/daemon/src/tendies/forks.ts). Trace
those messages at the event that sends them.

## Why an agent might ask and keep building

[Messages](../../toolkits/messages/index.ts) asks the Tendy to choose how
to wait. With `wait.kind` set to `assumption`, the Tendy names what it is
doing while the question is open. With `blocks`, the Tendy says it needs
an answer. Both calls return immediately. An option's `lean` marks a
recommendation. Only the person's reply chooses an option.

[The daemon](../../apps/daemon/src/asks/index.ts) reminds a snoozed
Tendy that it can revise a blocking ask if a safe, reversible choice
exists. When an answer arrives, the message repeats any assumption and
asks the Tendy to revisit work that depended on it. An overdue notice
never picks an answer.

To steer this in one assignment, say “Wait for my answer before building
any option. Keep working on independent tasks.” A blocking ask affects
[how Tend shows an idle Tendy](../../apps/daemon/src/tendies/index.ts).
It does not suspend a running turn.

## Verify a change

Run `bun test tooling/guidance.test.ts roles/ toolkits/garden/ apps/daemon/src/runs/index.test.ts tests/tracer/roles.test.ts`.
The tests check the launch text, skill files, tool references and
glossary. Run `bun run check-deps` for role boundaries. To judge whether
an agent follows a changed instruction, compare the same requests before
and after with side effects disabled and record its first moves.

### Check the README questions

Use the question headings before [Get started](../../README.md#get-started)
as the complete messages. Give each one a fresh Gardener in an isolated
garden. Leave out the README body, suggested tools and requests for a
drawing. Keep the model and starting conditions the same on both runs.

| Question about | Starting condition | What to check |
| --- | --- | --- |
| Pending work | One other Tendy has a real open question. | The answer identifies the right Tendy and points to its card. Compare the details with what the tools actually returned. |
| Code | No project or snippet is attached. | The agent explains what it can show, labels any invented example and asks where to start. |
| Phone connections | The daemon’s commit is public. Only `garden.source` can read it. | Verify the route against the implementation. Try pairing to one machine while another hosts Home. |
| Listeners | No setup needed. | Check the trigger, who wakes up and what happens with Automations off. |

Keep both replies and any rejected drawings. Judge correctness and board
output separately. A board made after a follow-up request is a separate
example. Improve the shared guidance where it failed without putting the
answers into the skill.
