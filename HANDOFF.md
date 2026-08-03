# Tend handoff — 2026-08-02

## Where the tree is

**The architecture was re-founded on 2026-08-02.** The law is
[`docs/five-verbs.md`](docs/five-verbs.md): five verbs, one SDK held by humans
and agents alike, framework-calls-you, shadcn-style droppable components, plain
`async`/`await` on the authoring surface, and Tend interpreting nothing it is
handed. Read it before anything else.

Before the rebuild came a **demolition** — Brian: *"demolish everything just
keep the ui."* That is done. The tree is now bedrock plus the UI:

- **`ui/`** stands whole: the renderer, `tend-ui.tsx` and every component (the
  shadcn source the rebuild draws from), styles, client decoders, the tauri
  client, the visual fixtures and harness, and its tests.
- **`src-tauri/`** stands whole: window shell, attachment terminal (PTY /
  zellij attach), settings, daemon ensure/probe/retirement, the cross-language
  wire-vocabulary ratchets.
- **`src/`** is four files. `wire-vocabulary.ts` and `context-view-surface.ts`
  are vocabulary the renderer imports and the Rust shell reads at compile time;
  `build-identity-cases.json` is the cross-language build-identity table;
  `daemon-sidecar.ts` is a **stub daemon** marked `// fresh-canvas shim`.
- Everything else — the TypeScript core, the examples, the historical docs — is
  deleted. Git is the archive: the full pre-demolition tree is
  `claude/two-props-daily-driver` at `da96f33b`.

The stub answers `/v1/health` (so the shell's probe finds a well-shaped daemon
of this build and joins it instead of trying to retire it) and
`/v1/canvas/stream` (so the renderer decodes a snapshot with no contexts).
Every other route 404s. **The app builds, opens, and shows an empty canvas —
and does nothing else.** That is the intended state, not a defect to fix before
the rebuild starts.

## What comes next

The rebuild starts **in a fresh session**, from `docs/five-verbs.md` and the
clean tree alone — deliberately not this one, so it is not distracted by what
was just deleted. It writes the new daemon and the SDK from the law. What is
still open is listed in the law's own "Not decided" section (SDK signatures,
the card-draw payload shape, one-file authoring vs. the two-file seam, which
components ship droppable first).

The demolition is charted in
[`.scratch/fresh-canvas/map.md`](.scratch/fresh-canvas/map.md) — tickets 01 and
07, both resolved, with every decision Brian closed along the way.

## The install (unchanged since 2026-07-31, and deliberately so)

The live app is the **0.1.7 build** made from the pre-demolition tree, still
daily-driving Brian's work with three contexts active. **Nothing in the
demolition touched it**, and nothing should: `~/.config/tend/` is out of bounds
and there are no installs until the rebuild has something worth installing.

## Gates

From `tend/`:

```sh
bun test                  # 332 pass / 0 fail across 17 files (all ui)
bun run check-types       # root project + ui
bun run build:sidecar && bun run build
cd src-tauri && cargo test    # 67 pass / 0 fail
```

The bun count dropped from 898 because the tests of the deleted code left with
it. **Judge by `0 fail`, not by the total.** The visual harness needs no
daemon: `bun run dev`, then `visual.html?state=<name>` against the states in
`ui/src/visual-fixtures.ts`.

## Rules that outlived the code they were learned on

- **A new daemon route isn't done until `src-tauri/src/uds.rs` has its arm.**
  The webview reaches the daemon through that bridge, which allowlists every
  path; a route without an arm is refused as `bridge-invalid-request`, and
  daemon-rpc wears any invoke rejection as *daemon-unavailable* — so the
  symptom points at a dead daemon that is perfectly fine. Nothing structural
  enforces this. The bridge also caps POST bodies at 64 KiB
  (`MAX_REQUEST_BYTES`) and responses at 1 MiB.
- **Tend's Zellij universe is private:** `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`.
  A bare `zellij` in a terminal addresses the DEFAULT namespace and will swear a
  tend session does not exist. Export the socket dir before touching Tend's
  sessions from a shell.
- **The wire vocabulary is pinned across two languages.** `TEND_BUILD_ID` in
  `src/wire-vocabulary.ts`, the version in `src-tauri/Cargo.toml`, and the one
  in `src-tauri/tauri.conf.json` must agree, and `src-tauri/src/wire_vocabulary.rs`
  reads the TypeScript at compile time to say so. Bump them together.

## How to work this (unchanged, Brian-endorsed)

Orchestrate, don't implement — subagents per lane, each gated in isolation, the
integrator runs full gates. Absolute paths everywhere (a zoxide `cd` shim
hijacks bare `cd` and resets cwd, and it eats stdin pipes to nested
`claude -p` — pass prompts as argv). Gates run from `tend/`; grep the failing
names rather than tailing them away. Never push. Never `rm -rf` (hook-blocked —
`git rm -r` is how a directory goes). Distrust green: run validators on real
bytes, and don't probe React state synchronously after dispatching events.
