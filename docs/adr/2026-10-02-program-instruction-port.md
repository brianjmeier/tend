# One instruction route for agent programs

Status: adopted, 2026-10-02.

Supersedes the instruction-distribution mechanism in
[Selectable program guidance through immutable launch files](2026-09-05-program-guidance-sources.md).
The copy-owned sources and session pinning guarantees remain.

## Decision

Standing instructions are skills. There is one public type:
`Skills = Readonly<Record<string, string>>`, mapping a skill's name to its
`SKILL.md` source. The frontmatter names that same skill and describes when
to read it.

- `AgentProgram.skills` declares a program's skills.
- `withSkills(program, skills)` adds station instructions without changing
  the program's launch or transport.
- `conversation.skills` on `sessions.spawn` supplies instructions belonging
  to that conversation. It does not select a program or send a message.

The daemon owns source custody, preparation and integrity. Program sources
are pinned when a program takes a conversation; conversation sources survive
revive, fork and program switch. A switch uses the target program's own
skills beside the carried conversation skills. A name collision is refused,
never resolved by overwriting a source. An explicitly empty set is pinned
empty, not interpreted as an older record that needs migration.

Both kinds become one `LaunchSkills` value, handed through
`AgentProgram.command` and `ConversationTransport.encode`. Each program
adapter alone knows how its program reads the prepared skills. The daemon,
Workers and Day do not enumerate providers or know instruction flags.

## Adapter ownership

`packages/tend/src/programs/` contains one adapter per program. The shipped
catalog in `agents.ts` is the one registration list. A new program implements
`AgentProgram` and registers there; station consumers need no change.

| Adapter | Native instruction route |
| --- | --- |
| pi | Skill folders passed with `--skill`. |
| Claude Code | A session-owned skill plugin passed with `--plugin-dir`. |
| Codex | An extra skill root registered through its app-server protocol. |
| OpenCode | A skill root added to the captured configuration's `skills.paths`. |

These are implementation facts, not cases that callers switch on. A program
version that changes one route changes that adapter, not the SDK or stations.
The shared native layout is `<stateDir>/tend-skills/skills/<name>/SKILL.md`;
its sources are verified before reuse.

## Instruction content

Tend's board practices and pairing preferences are skills too. CLI programs
also carry `tend-cli`, explaining the authenticated command. Only a short
presence paragraph stays in their system/developer instructions: the agent
is in Tend, `tend` is the command, and `tend-cli` explains it. It carries no
station policy or workflow brief.

Workers attaches the same skill map to every offered program. Its previous
pi-only flag wrappers and flattened Markdown route are deleted. Day's
assistant attaches its own brief at spawn and remains switchable like any
worker. Workers alone opts into its Google Cloud tool extension at composition;
other stations receive no additional tools. The generic dev-shell wrapper
calls the program's existing command;
it never reimplements pi's session, extension or skill flags.

A skill being registered does not guarantee a model reads it. This is the
chosen skill behavior, not an always-on policy flag. Skills confer no Tend
authority; session scopes and grants continue to enforce that separately.

## Compatibility and verification

Previously pinned flat launch sources remain intact. Earlier CLI callers
may still import the copy-owned guidance constants and pass plain Markdown;
that input is normalized into an authored skill, never restored as a second
system-prompt delivery path. Legacy skill name lists
are bounded and safely migrated to source manifests; missing or changed
pinned sources refuse rather than silently losing instructions. Older
installed daemons do not accept the new source map. A station using it must
wait for the matching daemon build before being mirrored or reloaded.

The program contract is exercised for every shipped adapter and for an
unfamiliar fifth program attached to Workers. Real registration was also
checked without a model turn: Claude Code 2.1.288 in bare mode, Codex 0.157.1
through `skills/list`, and OpenCode 1.18.33 through `debug skill`. Lifecycle
regressions cover pinning, empty sets, source integrity, collisions, revive,
fork and switch.

## Superseding amendment — 2026-10-05

The original instruction-content paragraph above described Tend CLI and board
skills. That guidance is superseded: each shipped program carries exactly one
general `tend` skill, which directs the agent to use Tend only through its
session-scoped MCP server and live catalogue. Optional authored station or
conversation skills are additive. Tend presence remains in the program's
instructions. No Tend CLI commands or direct-wire instructions are supplied to
agents. The shell CLI remains available to people and development scripts; see
[`docs/cli.md`](../cli.md). The copy-ownership, pinning, adapter-specific
skill route, and no-model-read guarantee above remain in force.
