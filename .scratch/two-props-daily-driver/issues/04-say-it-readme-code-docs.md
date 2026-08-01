# 04 — Say it: README, code strings, docs

Type: task
Status: open

## Question

State the two value props in the README, the code, and the doctrine docs —
prop 1 first, reconciled with doctrine in the same breath (*Tend renders your
workflow; it never defines one*).

## Spec

- **`tend/README.md` — full rewrite of the top.** Currently titled "Tend Next",
  claims "production implementation is intentionally empty" (false: shipped
  app, 800+ tests). New shape: what Tend is (both props, prop 1 first), current
  status, read-order pointer (`CONTEXT.md` → `docs/core-direction.md` →
  `docs/rebuild-backlog.md`). Keep the engineering sections (remote execution,
  terminal gotchas, execution policy).
- **`tend/CONTEXT.md`** — short two-prop preamble above the vocabulary; the
  Session entry already contains prop 1's mechanic (one context at a time,
  transfer moves control) — name it as such.
- **`tend/docs/core-direction.md`** — a "why" paragraph above the Product
  thesis bullets.
- **`tend/AGENTS.md`** — replace the stale "production tree is intentionally
  empty" framing with a short what-Tend-is-for preamble.
- **Code strings:** `description` fields in `tend/package.json`, root
  `package.json`, `tend/site/package.json`; `src-tauri/tauri.conf.json` /
  `Cargo.toml` product description; top-of-file doc comment in
  `tend/src/index.ts`. Highest-leverage single string:
  **`src/context-builder.ts:68`** — "Tend is a personal canvas of contexts and
  sessions" → both props in one sentence (this is what every new user hears
  from the agent that builds their first context; keep its tests green).
- **Truth fixes:** `design-qa.md` "two voices" → three (user types too);
  `prototypes/shared-canvas/README.md` de-caveat ("sibling surface, not a board
  replacement" is stale — it became the main path); board-agent README's
  `~/.tend/contexts/` → `~/.config/tend/contexts/`.

Gates: `bun test`, `bun run check-types` (context-builder prompt tests assert
on the prompt string — update them deliberately, not mechanically).
