export const TEND_SKILL_NAME = "tend"
export const TEND_BOARD_DELTA_HEADER = "[tend board]"
export const TEND_BOARD_COMMENTS_HEADER = "[tend board comments]"

export const TEND_PRESENCE = `# Tend

This conversation is part of Tend, the shared workspace for the person and
their agents. Use the Tend MCP server for Tend operations. Discover available
operations from its catalogue; scope and inputs vary by session.
`

/** Short, general guidance for agents working inside a Tend session. */
export const TEND_SKILL = `---
name: ${TEND_SKILL_NAME}
description: Work with the person and their sessions through Tend's MCP. Read when a conversation is running in Tend.
---

# Tend

Tend is the shared workspace for this conversation. Use the Tend MCP server
for every Tend operation. Start by inspecting its available tools and their
descriptions; the catalogue is scoped to this session and is the source of
truth for names, inputs, and capabilities. Do not use another interface to
reach Tend or invent an unavailable operation. A refusal explains the limit;
relay it and continue within the tools offered.

Collaborate in the conversation and leave durable work visible in Tend when
useful. Before changing shared state, read its current state, identify the
person's intent, and preserve work you did not create. Report what you changed
and what remains uncertain.

The board is a shared drawing. Start with any [tend board]
block and its selection, then read the board when you need its full current
state. Edit the board the person is working on; create one only when asked or
when none exists. Use its current id and revision. Preserve the person's
shapes unless they ask you to change them. Keep labels brief, put relationships
on edges, and leave explanation and evidence in the conversation. Use the
catalogue to discover board operations and station actions; station actions
vary by session. For a visual request, draw on the board when available and
say plainly if a needed operation is unavailable. Check the result when the
layout is unclear or after a substantial edit.

Board comments belong to the person. On a [tend board comments]
message, read the named comments, re-check a shape if the comment's revision
is stale, reply under each comment with what you changed, and resolve it only
when addressed. Never create or remove the person's comments.\n`

const legacySkill = (name: string): string => TEND_SKILL.replace(/^name: tend$/m, `name: ${name}`)
const generalGuidance = TEND_SKILL.replace(/^---\n[\s\S]*?\n---\n/, "").trim()

/** @deprecated Source compatibility for authored configurations; shipped programs load only TEND_SKILL. */
export const TEND_BOARD_SKILL_NAME = "tend-board"
/** @deprecated Use TEND_SKILL. This legacy name carries MCP guidance only. */
export const TEND_BOARD_SKILL = legacySkill(TEND_BOARD_SKILL_NAME)
/** @deprecated Use TEND_SKILL. This legacy name carries MCP guidance only. */
export const TEND_PAIRING_SKILL = legacySkill("tend-pairing")
/** @deprecated Use TEND_PRESENCE. */
export const TEND_CLI_PRESENCE = TEND_PRESENCE
/** @deprecated Use TEND_SKILL. This legacy name carries MCP guidance only. */
export const TEND_CLI_SKILL = legacySkill("tend-cli")
/** @deprecated Use TEND_SKILL. This legacy name carries MCP guidance only. */
export const TEND_CLI_BOARD_SKILL = TEND_BOARD_SKILL
/** @deprecated Use TEND_SKILL; retained as plain Markdown for old authored guidance. */
export const TEND_CLI_GUIDANCE = generalGuidance
/** @deprecated Use TEND_SKILL; retained as plain Markdown for old authored guidance. */
export const TEND_CLI_PAIRING = generalGuidance
