# 03 — defineContext and the tend handle

Status: ready-for-agent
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
