# 11 — Lightweight ad-hoc contexts

Type: task
Status: resolved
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

## Answer

Done, in three pieces that barely touch each other — `ff5bc865` (starter),
`43e22363` (types script), `89ce5c4b` (Context Builder). Gates **885 bun / 0
fail** (was 871), types clean across all three projects. No Rust touched.

**The starter** is `examples/contexts/starter/` — README, a 93-line entry, and a
test. One `defineContextCommand` (`open-shell`, a bounded name, creates the
shell and names it) and one presentation button whose action creates the same
plain login shell, `/usr/bin/env bash -l`. The same act on two rails is the
thing worth showing twice; the launch is one shared value so an author changing
the program changes it once. Install is `cp -R`, per the README, and the ticket's
scaffold ban. The profiles import root and `supervisedLoop` are comments in the
entry and sections in the README, including the shape 10 removed and why not to
put it back.

**The types script** is `scripts/install-context-types.ts` (`bun run
install-context-types [--root <dir>]`, default `~/.config/tend`). It writes a
marker-guarded `tsconfig.json` mirroring the repo's own authoring settings and a
types-only `node_modules/` carrying `.tend-vendored`: `tend` **generated** by
declaration emit rooted at `src/context-surface.ts` (12 files; the emitted `.d.ts`
keep their `"effect"` specifiers and resolve against the vendored sibling), and
`effect` / `@types/bun` / `bun-types` / `@types/node` / `undici-types` copied
declarations-only — 707 files, ~14 MB, about a second. The whole promise is one
test: it reads the generated `tsconfig.json` the way a language service does and
builds that program, over a sample context *and a verbatim copy of the starter*,
and asserts zero diagnostics. Removing `effect` from the vendored list fails it
by name, which was checked rather than assumed. Discovery and the fingerprinter
are proven blind: everything written is a sibling of `contexts/`, the contexts
subtree is byte-identical across an install, and a context's fingerprint does not
move.

**The Context Builder** decides size before it designs: a small or one-off
context is a copy of `examples/contexts/starter`, three questions at most,
neither companion nor board — and the test pins that the starter is named
*before* the board agent is. Two paragraphs follow, one for the profiles import
root (relative path, no registry, no manifest, no launch helpers on the `tend`
surface) and one sending anything on a timer to `supervisedLoop` with a labelled
`toolkit.run`. The existing negative assertions (`/ssh/i`, `/sessionExecution/`)
do not trip.

Three judgment calls inside the spec, none of them new decisions:

1. **The starter's presentation is a button and a status, with no `canvas`.**
   The spec asks for one button and caps the entry at ~90 lines; the drawn line
   the other examples pair with a button costs 22 of them. A comment and the
   README point at `examples/contexts/workers` for the pairing.
2. **`package.json` gained `install-context-types`**, beside `build:sidecar`,
   because the README tells an author to run it and `bun run
   scripts/...` is not the sentence this repo writes.
3. **The script's tests carry a 300 s ceiling.** The first run on a machine that
   had never read `node_modules/effect` took 150 s in the filesystem alone;
   warm it is under a second. The ceiling catches a hang and forgives a cold
   disk.

Still owed, and only doable live: the manual smoke — copy the starter into the
real `~/.config/tend/contexts/`, run the script against the real
`~/.config/tend`, confirm the editor autocompletes and the context appears with
no daemon restart.
