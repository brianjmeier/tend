# 11 — Lightweight ad-hoc contexts

Type: task
Status: open
Blocked by: 10

## Question

Make a one-off context a ~15-minute act: a real starter to copy, editor types
in the installed dir, sanctioned shared plumbing, and a quick path in the
Context Builder.

## Spec

- **Starter context `examples/contexts/starter/`** — three files, repo
  conventions (README + entry + test), entry ≤ ~90 commented lines: one
  `defineContextCommand`, one presentation button whose action creates a plain
  shell session (`/usr/bin/env bash -l`), comments pointing at the
  profiles-import root and `supervisedLoop` (hence blocked by 10). Install =
  copy the directory (scaffold *forms* are forbidden by core-direction:166-167;
  copying is the act). Test: `buildContextModule` + `loadContextModule` +
  `decodeContextDefinition` + recording-toolkit setup assertion (board-agent
  test pattern).
- **Editor types:** new `scripts/install-context-types.ts` writing to the
  *parent* `~/.config/tend/` (`--root` overridable): a marker-guarded
  `tsconfig.json` (strict, Bundler resolution, `types: ["bun"]`, includes
  `contexts/**` + `profiles/**`; first line a "Written by Tend — delete this
  line to take ownership" marker) and a types-only vendored `node_modules/`
  (marker file `.tend-vendored`): `tend` package **generated** via programmatic
  tsc declaration-emit rooted at `src/context-surface.ts` (imports keep
  `"effect"` specifiers, resolving against the vendored sibling); `effect` +
  `@types/bun`/`bun-types` + `@types/node`/`undici-types` copied from repo
  node_modules. Idempotent; refuses to delete an unmarked `node_modules`.
  Discovery/fingerprinter verified blind to everything outside context dirs
  (`runtime.ts:784-813`, `context-module.ts:251+`). A script, not
  daemon-on-start — the compiled sidecar embeds no assets; the writer module
  stays reusable for that future.
- **Shared plumbing: docs only.** `~/.config/tend/profiles/` is the sanctioned
  import root for launch plumbing shared across contexts (it already works —
  installed reviewers imports `../../profiles/...`); vendoring a copy into the
  context dir is the self-contained alternative. **No mechanism, and no launch
  helpers in the `tend` surface** (sessions are program-agnostic; Pi must not
  enter core).
- **Context Builder prompt** (`src/context-builder.ts:67-122`): add the quick
  path ("small/one-off → copy `examples/contexts/starter`, rename identity and
  title, wire the one command or button, ≤3 questions, no companion/board") and
  the profiles + `supervisedLoop` paragraphs. Extend context-builder.test.ts in
  its existing style; check the existing negative assertions don't trip.

## Tests

starter build/setup tests · install-context-types: generated tree typechecks a
sample context (imports `tend`, `effect`, `node:path`, uses `Bun`) with zero
diagnostics via programmatic tsc; marker-respect; rerun idempotence ·
context-builder prompt assertions.

Manual: fresh copy of starter into `~/.config/tend/contexts/` + run the types
script → editor autocompletes `tend` imports; context appears live without
daemon restart.
