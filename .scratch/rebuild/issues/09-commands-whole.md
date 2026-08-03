# 09 — Commands, whole

Status: ready-for-agent
Blocked by: 04
Plan: §6 (the input schema language, commands), §7 (routes), §2
(Command)

The named-closure surface: declared schema, validated invocation,
stored answers.

## What must be true

- The schema language is exactly the §6 subset: shorthand
  `"string"|"number"|"boolean"` or object nodes `{type, optional?,
  enum?, description?}`, `{type:"array", items}`, `{type:"object",
  properties}`; unknown keys refused; absent `optional` = required at
  every depth; `enum` for strings and numbers.
- Invalid input answers the speakable error before `run` is called.
- The declared schema is the source of `input`'s TypeScript type;
  shorthand expands to its object node mechanically (JSON Schema out).
- `commands.<contextId>.<command>` routes; results are JSON.
- Invocation store rides the 02 machinery: same id → same answer,
  errors replay, mid-run duplicates wait.
- Commands run concurrently with the loop; a command absent from the
  config is the speakable error.
