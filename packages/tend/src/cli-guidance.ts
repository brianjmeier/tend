/**
 * The guidance a CLI program — Claude Code, Codex, OpenCode — is handed in
 * a Tend conversation: how Tend's tools are reached from its shell, and the
 * board it can draw on. It reaches each program only through that one
 * process's launch (C3): Claude Code's `--append-system-prompt-file` from a
 * private launch file, Codex's `developerInstructions` at thread start,
 * OpenCode's `OPENCODE_CONFIG_CONTENT` instructions in its environment —
 * never a hook, never an MCP server, never a file in the program's home.
 * The credentialed `tend` CLI on PATH is the whole integration (Brian's
 * decision; MCP is a later refinement for discovery and schemas).
 *
 * Editable default source, under the same deal as the pi skills: copy it
 * into your configuration and pass your own through `claudeCode({ guidance })`,
 * `codex({ guidance })` or `opencode({ guidance })`.
 */

import { TEND_BOARD_SKILL, TEND_PAIRING_SKILL } from "./agent-guidance"

/** A pi skill's body without its frontmatter: the same practices, read as
 *  plain instructions. */
const bodyOf = (skill: string): string => skill.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "").trim()

export const TEND_CLI_GUIDANCE = `# Tend

You are running inside a Tend conversation. Tend is the workspace the person
is watching you from: a board of sessions, a card for this conversation, a
whiteboard the two of you share, and a mailbox. You reach every one of them
through the \`tend\` command on your PATH. Your shell already carries the
credential (\`TEND_SOCKET\` and \`TEND_SESSION_TOKEN\`); do not print, move or
change those variables. Every call is stamped as yours and scoped to what
this conversation may do — an operation outside that scope is refused with a
sentence, which you should relay rather than work around.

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

## Where this guidance says "call \`tend\`"

The board practices below were written for an agent whose one tool is
\`tend {command, input}\`. In your shell that reads:

    tend call <command> --input '<input as JSON>'

so \`{"command": "board.read", "input": {"board": "plan"}}\` is
\`tend call board.read --input '{"board":"plan"}'\`. Quote the JSON for the
shell; a heredoc is fine for a large patch.

${bodyOf(TEND_BOARD_SKILL)}
`

/** The default pairing preferences, as plain instructions. */
export const TEND_CLI_PAIRING = bodyOf(TEND_PAIRING_SKILL)
