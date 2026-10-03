/**
 * What a CLI program — Claude Code, Codex, OpenCode — is handed in a Tend
 * conversation: one always-on paragraph saying it is in Tend and that the
 * `tend` command is how Tend is reached, and the skills that say how —
 * `tend-cli`, the commands; `tend-board`, the board practices read through
 * the CLI. Each program's adapter takes the paragraph and the skills its own
 * way, through that one process's launch (C3) — never a hook, never an MCP
 * server, never a file in the program's home.
 *
 * Editable default sources, under the same deal as the pi skills.
 */

import { TEND_BOARD_SKILL, TEND_PAIRING_SKILL } from "./agent-guidance"

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

/** A skill's body without its frontmatter. */
const bodyOf = (skill: string): string => skill.replace(FRONTMATTER, "").trim()

/** A skill's frontmatter lines, to carry its name and description over. */
const frontmatterOf = (skill: string): string => FRONTMATTER.exec(skill)?.[1] ?? ""

/** The presence paragraph: this is Tend, and this skill says how to reach it. */
export const TEND_CLI_PRESENCE = `# Tend

You are running inside a Tend conversation. Tend is the workspace the person
is watching you from: a board of sessions, a card for this conversation, a
whiteboard the two of you share, and a mailbox. You reach every one of them
through the \`tend\` command on your PATH. Read the \`tend-cli\` skill before
your first \`tend\` call.
`

export const TEND_CLI_SKILL_NAME = "tend-cli"

/** How Tend is reached from a shell: the credential and the commands. */
export const TEND_CLI_SKILL = `---
name: ${TEND_CLI_SKILL_NAME}
description: How to reach Tend — its board, this conversation's card, the whiteboard and the mailbox — through the \`tend\` command. Read before your first \`tend\` call in a conversation.
---

# Reaching Tend

Your shell already carries the credential (\`TEND_SOCKET\` and
\`TEND_SESSION_TOKEN\`); do not print, move or change those variables. Every
call is stamped as yours and scoped to what this conversation may do — an
operation outside that scope is refused with a sentence, which you should
relay rather than work around.

## The commands

- \`tend tools\` — the catalogue: every operation you may call, with a one-line
  description. \`tend tools <name>\` prints one operation's input schema. Read
  the catalogue before your first call in a conversation; it is the source of
  truth, and it differs from station to station.
- \`tend call <name> --input '<json>'\` — call any operation with a JSON
  input. The answer is JSON on stdout. Exit status 1 means the daemon refused
  and said why on stderr; 64 means the input was malformed.
- \`tend board\` — one snapshot of the whole board (every station and
  session), when you need to see what else is going on.
- \`tend sessions\` — every session, flat, with its state.
- \`tend send <session> --delivery queue|steer <words…>\` — mail to any
  session on this daemon; delivery is required. Mail is durable and delivered
  by Tend itself: a running agent hears it at the end of its turn (or now,
  steered), a resting one is revived to hear it. The recipient reads one
  header line Tend writes from who sent it — never put headers in the words.
- \`tend prompt <session> <message…>\` — a prompt into another conversation.

Prefer \`tend call\` with an exact input over the shorthands when the schema
matters. Never guess an operation's name: read \`tend tools\`.
`

/** The board practices, read through the CLI: the pi skill's own words,
 *  with how its tool calls read in a shell. */
export const TEND_CLI_BOARD_SKILL = `---
${frontmatterOf(TEND_BOARD_SKILL)}
---

## Where these practices say "call \`tend\`"

The board practices below were written for an agent whose one tool is
\`tend {command, input}\`. In your shell that reads:

    tend call <command> --input '<input as JSON>'

so \`{"command": "board.read", "input": {"board": "plan"}}\` is
\`tend call board.read --input '{"board":"plan"}'\`. Quote the JSON for the
shell; a heredoc is fine for a large patch.

${bodyOf(TEND_BOARD_SKILL)}
`

/** @deprecated Copy-owned legacy source exports. They are data only;
 *  CLI guidance selections are normalized into native skills. */
export const TEND_CLI_GUIDANCE = `${bodyOf(TEND_CLI_SKILL)}\n\n${bodyOf(TEND_CLI_BOARD_SKILL)}`
export const TEND_CLI_PAIRING = bodyOf(TEND_PAIRING_SKILL)
