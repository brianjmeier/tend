# 09 — Commands, whole

Status: resolved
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

## Answer

Landed as `src/tend/command-schema.ts` (the §6 grammar with three
readers: declaration gate, invocation gate, JSON Schema expansion — 13
tests), `defineContext` now validating every command's schema at
activation, `ContextHost.invokeCommand` (validated input → the
activation's own handle + fresh props → JSON-normalized result), and the
wire: `startDaemonServer` gained `resolveProcedure` so
`commands.<contextId>.<command>` arms resolve at call time (both names
dot-free by the §6 rules — three segments are the whole grammar). The
walking-skeleton suite now proves §7's "complete integration": a raw
POST to `/v1/rpc/commands.workers.hello` over the unix socket answers
the JSON result, a repeated invocationId replays the stored answer, and
invalid input answers the speakable 400 before `run` is called.

Builder decisions:

- Commands run whenever called, mid-loop included — no queue; verbs
  serialize at the writer (§6 verbatim).
- Results are normalized by the same `toJsonPaint` walk a draw takes
  (re-exported the moment it grew a second caller); undefined → `{}`.
- `InferCommandInput<Schema>` ships as the declared-schema-to-TS-type
  derivation; authors annotate `run`'s input with it (checked
  bivariantly). Full automatic inference through defineContext's
  generics conflicts with the plan's explicit `<Region, Card>` call
  shape (TS has no partial type-argument inference) — flagged for Brian
  if he wants a deeper cut later; the runtime validates every
  invocation regardless.
- Invocation idempotency rides 02's store untouched — commands got it
  for free.

Gates: 318 bun / 0 fail · tsc clean · both builds · cargo untouched.
