# Chat port: what the stations chat had that the gardens chat lost

Status: needs-triage
Project: chat-port

## Why every row says "command"

Two things throw the tool away:

1. Every adapter turns a tool call that is not one of Tend's own into
   `{ kind: "command", line }`. Bash, Read, Edit, Skill, WebFetch, `mcp__*` and
   `mcp__codemode__run` all become that, and the program's tool name is gone:
   `packages/programs/src/claude-code/translate.ts:97-103`,
   `packages/programs/src/pi/translate.ts:59-63`,
   `packages/programs/src/opencode/translate.ts:69-70`.
2. The daemon then names the row the literal word `"command"`
   (`apps/daemon/src/turns/assembler.ts:30`). `ToolHeading`
   (`apps/app/src/transcript/trace.tsx:39`) draws a wrench and that name, with
   no gist.

The per-tool table (icon, verb, gist, `+N −M`) last lived in the old app before
commit `2eeaae7a18`, at
`git show 2eeaae7a18^:packages/renderer/src/sessions/Transcript.tsx` (lines
24-122, 210-241). Port it from there and trim it.

## Bring back, in order

| # | What | Old | Size |
|---|---|---|---|
| 1 | The program's tool name travels on the item and the transcript row (a `call` item with `tool` + `line`, not the bare `command`) | adapters above; `protocol/src/transcript.ts:91` | M |
| 2 | One heading table per tool: icon (terminal, file, pencil, external, package, wrench), verb, gist (command line, path, pattern, query, url) | old `Transcript.tsx` before `2eeaae7a18`: 42-75, 210-213 | S |
| 3 | Skill reads: "Reading skill <name>", folded, package icon. Covers Claude Code's `Skill` tool and pi's skill reads | old `packages/kit/src/conversation.tsx:83-97`; CH-07 | S |
| 4 | MCP calls: "server · tool" plus the first string args as the gist | old `Transcript.tsx` before `2eeaae7a18`: 66-71 | S |
| 5 | Edit rows show `+N −M` in place of "done" | old `Transcript.tsx` before `2eeaae7a18`: 100-117, 222-225 | S |
| 6 | Bodies per tool in place of raw JSON: bash shows Command and Output, read shows the path and its text, grep shows Pattern and Matches | old `conversation-tools.tsx:95-137` | M |
| 7 | Messages: "Message to …" also while the call runs; the party is a chip that opens that Tendy; mail sent from inside codemode is still recognised | old `Transcript.tsx:25-31, 153-168, 308-310` | S–M |
| 8 | Codemode: its own row with the code (streamed in), the output, the time taken, and the calls inside it ("pr.reply ×3"); needs the adapters to report the run and its inner calls | old `packages/kit/src/code-mode.tsx:13-84` | L |
| 9 | A running tool shows only its last 16 lines of output (60 once done) | old `Transcript.tsx` before `2eeaae7a18`: 119-122 | S |

## Leave for later or drop (your call)

- Provenance line on mail ("via X · tags · message N"): M, adds noise.
- Opening a letter from elsewhere scrolls to it (`data-mail-revision`): M.
- Sub-Tendies shown inside the conversation: the garden sidebar and board
  already show them; drop unless missed.
- "Open original call / result" links: covered when output was cut.

## Not regressions (the old app lacked them too)

Grouping a run of tools into one "N commands" row, plan rows, special
subagent rows. Grouping is worth its own ticket after 1–2: a screen of
"command done" is the loudest symptom, and even with names, twenty reads in a
row want folding.

## Already done in this branch

The model name in the composer no longer wraps ("gemini-4-" / "neon"). It
stays whole on one line, and the account label beside it ("key tag
theo-backup") is cut first (`apps/app/src/composer/composer.tsx:256-261`).
