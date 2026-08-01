# 04 — Say it: README, code strings, docs

Type: task
Status: resolved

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

## Answer

Shipped in `c27e30e4`; this resolution and the 05 handoff follow it in the next
`docs(tend):` commit. Gates: 814 bun pass / 0 fail, `check-types` clean, and — because
`Cargo.toml` was touched — `cargo test` 97 passed / 0 failed. No test needed
changing: the context-builder suite asserts on structure ("interview", the
directory, `tend.context.ts`, `stable declared identity`, `board-agent`,
`boardAgentBasePrompt`/`boardAgentSkills`, and `not.toMatch(/ssh/i)`), never
on the opening sentence, so the new one passed as written.

**The framing everything now shares** — prop 1 first, doctrine in the same
breath:

> Tend is a UI for the workflows its user writes: contexts hold the sessions
> they control, sessions move between them, and the work stays visible and
> takeable. It is also the surface where the agents inside those sessions and
> the person watching them see each other. Tend renders the workflow; it never
> defines one.

Second-person ("the workflows **you** write") in outward-facing strings,
third-person ("its user writes") in agent- and doc-facing ones.

**Key strings, verbatim.**

- `src/context-builder.ts` — "You are Tend's Context Builder. Tend is a UI for
  the workflows its user writes: contexts hold the sessions they control,
  sessions move between them, and the agents inside those sessions write back
  to the person watching. Tend renders the workflow; it never defines one, so
  the workflow you are about to write down is entirely theirs."
- `tend/package.json` — "A UI for the workflows you write, and the surface your
  agents write back on."
- `tend/site/package.json` — "Landing page for Tend — a UI for the workflows
  you write, and the surface your agents write back on."
- root `package.json` — "Personal monorepo — tend (a UI for the workflows you
  write, and the surface your agents write back on), biome, pi, registro,
  sonora, localspend."
- `tauri.conf.json` `bundle.shortDescription` — "A UI for the workflows you
  write." `longDescription` — "Tend gives the workflows you write a place on
  screen: contexts hold the sessions they control, sessions move between them,
  and the work stays visible, takeable, and there when you come back. The
  agents inside those sessions write back — a status in their own hand, a board
  they draw on when a sentence isn't enough. Tend renders your workflow; it
  never defines one."
- `Cargo.toml` — "Window and daemon-lifecycle shell for Tend, a UI for the
  workflows you write."

**Beyond the spec, deliberately:** two more stale claims in `AGENTS.md` fell in
the same pass — the `bun test --pass-with-no-tests` scaffold note (the script
has said plain `bun test` for a long time) and the second "production tree is
intentionally empty" sentence under Changes and coordination.

**Open questions for Brian** are recorded in
`tend/tmp/handoff-two-props-05-landing.md` §Open questions — the monorepo-root
description, the README's hardcoded test counts, and `design-qa.md`'s
two-voices revision line.

## Comments

**2026-08-01, Brian's veto round (all three open questions decided, `62413297`
+ doctrine fix):**

1. Root `package.json` description removed — Tend's one-liner lives in
   `tend/package.json`; the monorepo manifest stays quiet.
2. README test counts removed — "It builds, installs, and runs." No numbers.
3. "Three voices" framing REJECTED as confusing. The taxonomy is **two design
   languages encoding dynamic vs static**: alive/communicating surfaces (the
   shared canvas both parties draw on, agent statuses, living stamps) are
   sketchy/handwritten; static chrome and machine receipts print firm.
   Authorship on the canvas reads by texture — detail inside the dynamic
   language, never a third voice. `design-qa.md` rewritten (07-16 line restored
   verbatim, 2026-08-01 revision replaces the three-voices one); ticket 05's
   subagent corrected mid-flight.
