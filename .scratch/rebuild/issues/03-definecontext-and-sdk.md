# 03 — defineContext and the tend handle

Status: resolved
Blocked by: 01
Plan: §4, §5 (the SDK), §6 (the context file), §10 (machine/terminal
values)

The authoring surface: `defineContext({...})` — the whole contract as
one parameter type — and the `tend` handle passed into every closure,
wired to the writer.

## What must be true

- `defineContext` refuses unknown keys; `id`, `title`, `machine`
  required; `loop`, `commands`, `arrival` optional; absence means the
  context does not have one.
- `every` parses `"<n>s"` / `"<n>m"` and nothing else.
- `machine: local({terminal})` / `ssh({host, terminal})` — values that
  carry their config; `Machine.id` derived ("local" now; ssh resolution
  is ticket 17). Terminal always written, never defaulted.
- `Tend<Region, Card>` interface exactly as §5, type params defaulting
  to `unknown`; `tend.draw` works end to end into the document;
  session verbs exist and answer honestly until sessions land (07–10).
- Draw payloads: the runtime's only demand is JSON-serializable,
  enforced with a speakable error.
- `ctx` props shape: `{id, title, sessions: {id, displayName,
  alive}[]}`.
- Errors are plain thrown `Error`s with speakable messages.

## Notes

Tool schemas as data beside the interface (§5's one list) are chartered
in 14; the interface lands here so the pin has its target.

## Answer

Landed as `src/tend/index.ts` (the authoring surface: `defineContext`,
`local`, `ssh`, the `Tend` / `Terminal` / `Launch` / `AttachCommand` /
`ContextProps` types) and `src/tend-handle.ts` (the daemon's handle:
`draw` end to end through the writer; session verbs behind a
`SessionVerbs` seam that answers "not built yet" until 07–10 install the
real one). 29 new tests.

Builder decisions (flagging the first two for Brian's veto since they
shape the authoring surface):

- **Command `description` is required.** It is served verbatim as the
  derived tool's description (§5); an absent one would need a default,
  and defaults are a smell. The plan's example carries one.
- **Ids and command names are dot-free**: `[A-Za-z0-9][A-Za-z0-9_-]{0,79}`.
  Mechanical, not aesthetic — `commands.<contextId>.<command>` cannot be
  parsed back off the wire if either part contains the separator.
- Draw payloads are copied-and-checked in one walk (`toJsonPaint`):
  functions / undefined / symbols / BigInt / non-finite numbers /
  cycles refuse with the path named; the document owns a fresh copy so
  the author's object is never frozen under them. `toJSON` (Date) is
  honored — the wire carries what JSON.stringify would.
- Machine declarations are `{transport: "local"|"ssh", host?, terminal}`,
  frozen at construction; §10's behavioral Machine interface
  (daemon()/attach()) lands where its callers land (07/11/17).
- The §6 input-schema grammar is validated shallowly here (must be an
  object); the full language is 09's.

Gates: 409 bun / 0 fail · tsc clean · both builds · cargo untouched
(67 green at 02).
