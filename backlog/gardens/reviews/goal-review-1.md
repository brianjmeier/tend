# Goal review 1: can the Rust port and the old version be deleted?

This is the first reading, on branch `t3/gardens-next` at commit
`ddf9f77951f138a79bb276a5fa6bba4afa3910c7`. It answers the five questions
in `backlog/gardens/goal-review.md`.

I read files and ran `git grep`, `rg`, `git log`, `ls` and `wc`. I built
nothing, ran no tests and started no program, so I report no test counts.
The counts in `status.md` are that file's claim, not mine. In the paths
below, "old tree" means the root outside `next/` and `dioxus/`.

---

## Whole verdict

- **The Rust port (`dioxus/`):** safe to delete once three small things
  are done. Nothing under `next/` imports from it, reads it or names it.
  It does still hold the only copy of some reference material (Q1.3 and
  Q3.3).
- **The old version:** not safe. `next/` does not stand alone: it has no
  manifest, its test preload is in the old tree, and its checks live in
  `tooling/`. Features the person uses every day are not built and are
  on no plan. Two goals are proved only in the old tree.

The shortest path to deleting **the Rust port**:

1. Decide what happens to the nine Claude Code recordings
   (`dioxus/recordings/claude-code/*.json`). They were kept out of
   `next/` on purpose (`backlog/gardens/rebuild.md:1218`), so deleting
   `dioxus/` destroys the only copy.
2. Rewrite `backlog/gardens/rebuild.md:232-235`. It sends builders to
   "the crate under `dioxus/crates/`" as the reference for each module.
   Modules still unbuilt have that crate as their only reference:
   `tend-phone`, `tend-update`, `tend-monitors`, and the tools `plan`,
   `ogidoc`, `hours`, `knit` and `overseer`.
3. Fix the reference in `backlog/gardens/README.md:582-584` to the
   sprite sheets under `dioxus/crates/tend-app/assets`. The seven colours
   are already copied to `next/apps/app/src/face/assets`; `tendy-berry.png`
   is not, but `backlog/tendy-companion/animation-sprites/bundle` still
   holds it.

The shortest path to deleting **the old version**, in the order the items
block:

1. Give every feature listed as "not built and on no plan" in Q3 a box in
   `status.md` or a ruling that drops it. The ones the person meets every
   day come first: Pi as the program, terminals, app updates,
   notifications, scheduled Slack messages.
2. Make `next/` own what it borrows: a manifest, its test preload and its
   checks (Q1).
3. Remove Home's special case from core, or record a ruling that keeps
   it (Q2.1).
4. Carry or re-prove goals 2 and 7 inside `next/` (Q4).
5. Run the acceptance run on two real machines, and run it on the
   shipped roles and tools, not only the acceptance stand-ins (Q5).

---

## 1. Does the rebuild stand alone?

**Verdict: safe for deleting `dioxus/`. For the old version, safe once
the listed things are done.**

### 1.1 What breaks in `next/` if `dioxus/` is deleted

Nothing.

- I resolved every relative import under `next/`. The only path that
  leaves the folder is `next/apps/app/vite.config.ts:14`, which goes to
  the repository root, not to `dioxus/`.
- `git grep 'dioxus|rust-rewrite' -- next` finds nothing.
- What came from `dioxus/` was copied in: the Pi recordings
  (`next/packages/programs/fixtures/pi/*.json`), the sprite sheets
  (`next/apps/app/src/face/assets/*.png`) and the fonts
  (`next/apps/app/public/fonts/*.woff2`).

### 1.2 What breaks in `next/` if the old version is deleted

| # | What breaks | Where | What has to move or be rewritten |
|---|---|---|---|
| a | `next/` has no `package.json`. Every package it imports is installed by the root manifest, which serves the old tree: `react`, `react-dom`, `@base-ui/react`, `lucide-react`, `effect`, `happy-dom`, `@testing-library/react`, `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`. `check-next` accepts any import the root manifest installs. | `tooling/check-next.ts:73-74`, `:95` | Give `next/` its own manifest and lockfile, or keep a trimmed root manifest when `next/` moves to the root. Point `check-next` at that manifest. |
| b | The root `bunfig.toml` preloads two old-tree files for every `bun test`: `tooling/bun-version-guard.ts` and `packages/renderer/test-support/test-dom.ts`. `next/` has no `bunfig.toml`. `next/apps/app/test-support/dom.ts:4` sets up its own DOM only when no `document` exists. Whether the app suite passes on that DOM alone cannot be settled by reading (the memory note says the app tests run from the root for this reason). | `bunfig.toml:2` | Give `next/` its own bunfig and preload, then prove the app suite passes on it. |
| c | `check-types:next`, `check-next` and `dev:next-app` are root scripts. `check-deps` and `check-types` call them. | `package.json:34`, `:38`, `:43-45` | Move them into `next/`'s own manifest. |
| d | The checks themselves live in the old tree's `tooling/`: `check-next.ts` (which imports `importsOf` from `tooling/check-boundaries.ts:6`), the runtime-ownership rule that names `next/apps/daemon/src/scope/`, and the test-shard list that names `next/`. | `tooling/check-next.ts:6`; `tooling/check-runtime-ownership.ts:10`, `:63`; `tooling/test-shards.ts:22` | Copy these into `next/` as kept things, each with its tests (`tooling/check-next.test.ts`, `tooling/check-runtime-ownership.test.ts`, `tooling/test-shards.test.ts`). |
| e | The Vite config puts its cache in `<repo>/.cache/vite/next-app` and allows `<repo>/node_modules`. Both are paths relative to the root. | `next/apps/app/vite.config.ts:14`, `:67`, `:76` | Works after the move only if `node_modules` sits beside the moved `next/`. Re-point it when it moves. |
| f | `next/tsconfig.json` is self-contained (paths `./packages/tend/...`). | `next/tsconfig.json:14-21` | Nothing to change. |

Searched and not found under `next/` code: any path naming
`packages/renderer`, `packages/kit`, `packages/gardens`, `apps/daemon`,
`apps/desktop`, `apps/mobile`, `examples/stations`, `native/tend-shell`,
`tooling/` or `docs/`. The search was `git grep` on those strings. It hits
only `.config/tend` guard strings, such as
`next/apps/daemon/src/compose.ts:120`, and these words inside the Pi
recordings.

### 1.3 What `backlog/gardens/` points at that goes away

- `backlog/gardens/design/gardens.html:8` loads
  `../../../packages/renderer/public/fonts/geist-latin.woff2`, which is
  old tree. Lines 14-22 load sprites from
  `../../tendy-companion/animation-sprites/bundle` (`backlog/`), which
  stays.
- `backlog/gardens/README.md`, "Where the build stands" (`:425-433`), and
  most of "Left open by the shell" describe the old tree's garden shell
  and cite old-tree files as proof. Examples:
  `packages/protocol/src/garden-template.ts`,
  `packages/gardens/src/board.test.tsx`,
  `tests/acceptance/gardens.test.ts` and `TEND_SHELL=gardens`. Every one
  of those proofs disappears with the old tree (see Q4).
- `backlog/gardens/README.md:433` names
  `.cursor/skills/verify-tend/helpers/verify-tend` as the live proof of
  goal 7. That file is outside `next/`.
- `backlog/gardens/rebuild.md:232-235` names `dioxus/crates/` as the
  reference for each module.
- `backlog/gardens/rebuild.md:89-99` names old-tree files as the sources
  to copy. That is history once the copying is done, but the unbuilt rows
  still need them (Plan, Spec writer and Upkeep come from
  `examples/stations/brian/stations`).

---

## 2. Is it a rewrite, or the old one patched?

**Verdict: safe once the listed things are done.** The code is new
vocabulary throughout:

- No `station` (enforced by `tooling/check-next.ts:30-31`, `:102-104`).
- `session` appears only as program flags, such as
  `next/packages/programs/src/pi/launch.ts:165`.
- No `worker`, `lane`, `desk`, `pantry` or `backlog` concept in core.
  `lane` in `next/apps/helper/src/lane.ts` is the pipe's lane, a new
  concept.

The findings below are places where a primitive bends. The most blocking
comes first.

1. **Home's role is a special case in core.** Core code names the
   `gardener` role and branches on it:
   - `next/packages/protocol/src/tendies.ts:6` defines `GARDENER`.
   - The registry refuses a code folder without it
     (`next/apps/daemon/src/registry/index.ts:90-91`) and puts it first
     with `pickable: false` (`:80-83`).
   - The Tendy roster plants it (`next/apps/daemon/src/tendies/index.ts:351-360`).
   - The roster refuses it on any start (`:486`), names it in a refusal
     (`:957`) and freezes the root's role (`:1003`).
   - The view gives it the `home` palette (`next/packages/view/src/fill.ts:158`).

   This was ruled on 14 November (`rebuild.md`, "Home's Tendy wears a role
   of its own, a special one"). It is bent by the later ruling of
   16 November, "Home is not special in the modelling sense. Home is a
   role like any other" (`README.md:295-298`), and by the brief's rule
   that core never names a role. Step 5 plans "The Lead in place of the
   Gardener" (`status.md:2152`), so the special case will have to move
   anyway.

2. **A migration mechanism kept after "no ladder" was ruled.**
   - `next/apps/daemon/src/state/index.ts:39-42`, `:68-72` and `:210-213`
     keep `Rung`, `migrate` and a climb through a version ladder. The
     commit says this was copied from
     `apps/daemon/src/state/state-document-version.ts`.
   - Every caller passes an empty ladder:
     `next/apps/daemon/src/compose.ts:295` and
     `next/apps/daemon/src/runtime/test-support/bench.ts:163`.
   - The plan says "no ladder" (`rebuild.md:90`) and "No ladder, no layout
     migration" (`rebuild.md:80`).

   This is code kept for a design a ruling replaced.

3. **The link is not symmetric, so the two daemons are not peers.**
   - `next/apps/daemon/src/machines/far.ts:72` says "Home serves no far
     ends: other machines are reached from Home, never the other way".
   - `HOME_MACHINE = "local"` is one fixed value
     (`next/packages/protocol/src/garden-home.ts:6`). It is branched on in
     `machines/far.ts:72`, `machines/linked.ts:25` and `machines/here.ts:14`.
   - The ruling says "The daemons on two machines are peers"
     (`README.md:312-314`).

   Calls do cross both ways once linked. Only linking itself is one-way,
   and `status.md:146-153` admits that difference. It is a place where
   "Home" has a code path.

4. **Names that carry a replaced design.**
   - The module `next/apps/daemon/src/machines/far.ts` and its neighbour
     `far-file.ts` keep the word "far". `rebuild.md:470-475` says that
     word described the earlier one-daemon design, which the 16 November
     ruling replaced.
   - `status.md:2032-2037` marks parts as "built to the earlier design
     and replaced by the flip".

   I did not trace whether every replaced path was deleted. A read finds
   no "courier" or "Home's note" left in core.

5. **Words that mark a patch:** none found in core. I searched non-test
   files under `next/apps`, `next/packages`, `next/tools` and `next/roles`
   for `for now`, `legacy`, `temporar`, `shortcut`, `workaround`, `hack`,
   `TODO`, `FIXME`, `compat` and `migrat`. The hits are domain words:
   Supabase migrations in `next/tools/databases`, a temp-path cleaner in
   `next/packages/programs/src/claude-code/clean.ts:9`, and a PR sign-off
   string in `next/tools/pr/progress.ts:40`.

6. **Core naming a tool:** none found. No core file names an authored
   tool's call (`"pr.*"`, `"databases.*"` and so on) except the guidance
   string in `next/apps/daemon/src/isolate/index.ts:28`, which tells a
   written listener to use `messages.mail`. The fixtures under
   `next/packages/protocol/fixtures` name tools as sample data. Supervision
   is generic: every tool with `supervises` applies to every role
   (`next/apps/daemon/src/registry/index.ts:96`,
   `next/apps/daemon/src/tendies/index.ts:489`).

7. **Reading or converting the old version's state or wire:** none
   found. The state writer reads only its own split-parts format. The
   daemon refuses `~/.config/tend` and the installed app's folder
   (`next/apps/daemon/src/compose.ts:120`).

8. **Files carried in with their old shape.** The commit log names more
   than 90 sources, from both the old tree and `dioxus/`; see
   `git log --format=%s -- next | grep "(from"`. I did not diff each copy
   against its source, so I cannot judge "old shape" file by file. The
   state ladder in item 2 is the one place where a copied shape outlived
   its ruling.

---

## 3. What does the person lose on the day the old one is deleted?

**Verdict: not safe.** Several features are not built and are on no plan.

### 3.1 Stations (`examples/stations/brian/stations`) and example stations

| Old | Rebuild |
|---|---|
| workers | **Does it.** `next/roles/builder/index.ts`. |
| fixers, reviewers | **Does it.** `next/roles/fixer`, `next/roles/reviewer`. A review of someone else's pull request is on the plan (`status.md:1974-1977`). |
| safety | **Does it another way.** The `safety-rules` tool supervises every role, and `next/roles/safety-reviewer` is the reviewer. Saving a decision from a refused call is on the plan (`status.md:2089`). |
| pantry | **Does it another way.** `next/tools/databases`. Memory and disk checks, template volumes and the fake storage service are "Not planned" (`status.md:1928-1929`), and no ruling drops them: **finding**. |
| tunnels | **Does it.** `next/tools/tunnels`. |
| backlog | **Not built, on the plan.** Plan and Spec writer (`status.md:2001`). The `tickets` tool exists. |
| upkeep | **Not built, on the plan** (`status.md:2001`). |
| retrospective | **Dropped by ruling** (`rebuild.md:321`, `:112`). |
| shells (terminals): `apps/daemon/src/sessions/terminal-runtime.ts`, `terminal-attachments.ts`, `@xterm/xterm` | **Not built and on no plan.** "Whether a shell is a run is open" (`rebuild.md:111`, `:1371`). No box in `status.md`. **Finding.** |
| workers/ogidoc (`examples/stations/brian/stations/workers/ogidoc/`) | **Not built and on no plan.** `git grep -i ogidoc -- next` finds nothing. **Finding.** |
| example stations `delivery-coordinator`, `delivery-workflow`, `files`, `planner`, `shells`, `station-builder`, `workers` | **Not built and on no plan**, and no ruling drops them. These are samples for authors; say whether they go. The `files` station is the file explorer (see 3.2). |

### 3.2 The daemon (`apps/daemon/src`)

| Old feature | Rebuild |
|---|---|
| Sessions → Tendies: start, rename, role, adopt, restore, archive | **Does it.** `next/apps/daemon/src/tendies`. |
| Conversations, transcript pages, mail, asks, board comments | **Does it.** Modules `turns`, `mail`, `asks` and `comments` in `next/apps/daemon/src`. Main's newer comment behaviour is on the plan (`status.md:2135-2141`). |
| Programs: **Pi** (`apps/daemon/src/agents/pi-extension.ts`, `pi-sign-in.ts`) | **Not built and on no plan.** The adapter exists (`next/packages/programs/src/pi`), but the daemon composes only Claude Code (`next/apps/daemon/src/main.ts:4`, `:157`). `status.md:1924` says "composed nowhere yet", and no box composes it. The person runs his agents on Pi. **Finding, the first blocker.** |
| Programs: codex, opencode | **Dropped by ruling, 17 November** (`status.md:1932`, `:1654-1663`). |
| Model sign-in, Pi's catalog, trying a spent account again | **Not built, on the plan** (`status.md:1934`, `:311`). |
| Compaction on request, hand-off (`conversations/conversation-handoff.ts`, `handoff-strategies.ts`) | **Not built and on no plan.** Named only as "left to" `models` in `rebuild.md:267`. No box. **Finding.** |
| Board images and page captures (`apps/daemon/src/boards/board-image.ts`, `page-captures.ts`), mermaid | **Not built and on no plan.** `git grep -i mermaid -- next` finds nothing. **Finding.** |
| Attachments, given files (`transport/attachment-routes.ts`, `sessions/given-files.ts`) | **Not built and on no plan.** `rebuild.md:1259` says "No attachments". **Finding.** |
| Saved code (`sessions/saved-code.ts`) | **Not built and on no plan.** **Finding.** |
| Second machine (`apps/daemon/src/machines`, 29,851 lines) | **Does it another way.** `next/apps/daemon/src/machines`, over the ssh pipe. Never run against a real machine (`status.md:1945`); the real run is on the plan (`status.md:2095`). Provisioning a machine (`machine-provisioner.ts`, `managed-*`) and updating it (`machine-update.ts`) are **not built and on no plan**. **Finding.** |
| Phone gateway and relay (`apps/daemon/src/phone`, `apps/relay`) | **Not built.** The gateway has a box with no step (`status.md:2093`); the relay has no box. "The phone comes later" (`README.md:121`). Treat the relay as deferred by ruling with no box. |
| Boot, handover, diagnostics | **Mostly does it.** Modules `boot` and `diagnostics`, and `machines/take-over.ts`. A new Home daemon taking over is on the plan (`status.md:2020`). A page that shows health and the log is on the plan (`status.md:2019`). |
| CLI (`apps/cli`: hook, mcp, rollback) | **Does it another way.** The hook and the MCP server are `next/apps/helper`. `rollback` is **not built and on no plan**. |
| Scheduled Slack messages (R-610, R-632) | **Not built and on no plan.** `rebuild.md:287` puts them on the `messages` tool, but `next/tools/messages/index.ts` holds only mail and asks. No box. **Finding.** |
| Sign-in asks, such as gcloud (`sessions/sign-in-asks.ts`) | **Not built, on the plan** (`status.md:2141`). |

### 3.3 Desktop, phone, native shell, install, update, notifications

| Old | Rebuild |
|---|---|
| Desktop app (`apps/desktop`, `native/tend-shell`) | **Not built, on the plan.** The native shell pointed at the new wire (`status.md:2094`) and a window of its own (`status.md:2123`). Today the app runs as a Vite page (`package.json:44`). |
| Install (`tooling/release/local-channel.ts`, the launch agent in `native/tend-shell/src/desktop/launch_agent.rs`) | **Not built, on the plan** (`status.md:2124`). |
| App updates: `native/tend-shell/src/desktop/updater.rs`, `update_stager.rs`, `update_checks.rs`, `update_hold.rs` | **Not built and on no plan.** **Finding.** |
| Desktop notifications (`tauri-plugin-notification`, `native/tend-shell/Cargo.toml:51`) | **Not built and on no plan.** **Finding.** |
| Phone app (`apps/mobile`) | **Deferred by ruling**, "The phone comes later" (`README.md:121`). It has no box. |

### 3.4 What in `dioxus/` is still the only copy

- **Nine Claude Code recordings** (`dioxus/recordings/claude-code/*.json`,
  recorded 30 October). They were kept out of `next/` on purpose because
  they carry a private setup (`rebuild.md:1218`). They are the only
  recordings of that program.
- **Crates that are the only reference for unbuilt modules**, per
  `rebuild.md:232-235`: `dioxus/crates/tend-phone`, `tend-update`,
  `tend-monitors`, and `dioxus/tools/plan`, `ogidoc`, `hours`, `knit`,
  `overseer`. The module map itself is in `backlog/rust-rewrite/`, which
  stays (`rebuild.md:322-324`).
- **The owners' cards** `dioxus/owners/K1.md` to `K13.md` and
  `integrator.md`. I did not check whether `backlog/rust-rewrite` has
  them too.
- **Assets:** `dioxus/crates/tend-app/assets/tendy-berry.png` is not in
  `next/`. A copy is in `backlog/tendy-companion/animation-sprites/bundle`.
  The fonts and the other seven sprite colours are in `next/`.

---

## 4. Do the decided models hold in the code?

**Verdict: safe once the listed things are done.**

### 4.1 Goals (`README.md:392-421`)

| Goal | In `next/` |
|---|---|
| 1. A board is data | **Met.** Adding a sidebar to Home is only a template edit (`next/apps/app/src/board/board.test.tsx:139-142`). An unknown component is refused with every component's name (`next/packages/protocol/src/garden-template.test.ts:31`). |
| 2. The garden screens are React, with screenshots in the visual harness | **Not met in `next/`.** The harness (`apps/desktop/gardens.html`, `tooling/visual/shot.mjs`) and the evidence (`backlog/gardens/evidence/react/`) are the old tree's shell. `next/apps/app` has component tests and fixtures (`next/apps/app/test-support/boards.tsx`) but no screenshot harness. |
| 3. Gardens are in the daemon | **Met.** `next/apps/daemon/src/tendies`. Acceptance scenarios 1 and 2 are in `next/tests/acceptance/scenarios/builder-in-a-garden.ts` and `reviewer-beside-it.ts`; restart is covered by `next/tests/tracer/restart.test.ts`. |
| 4. Roles from today's stations | **Met for Builder, Fixer, Reviewer and Safety.** `next/roles/*`. Plan, Spec writer and Upkeep are on the plan (`status.md:2001`). |
| 5. A layout can be proposed and locked | **Met.** `next/tests/acceptance/scenarios/board-changed-by-proposal.ts`. |
| 6. Gardens work across machines | **Met over the fake pipe only.** `next/tests/acceptance/acceptance.test.ts:139`, `scenarios/on-a-second-machine.ts`. Not proved on a real second machine. |
| 7. The app opens on Home, as the desktop app | **Not met.** No desktop build of `next/` exists. The proof cited at `README.md:433` is the old tree's `TEND_SHELL=gardens`. |

### 4.2 Rulings

| Ruling | In `next/` |
|---|---|
| A garden is a project of any size; any role in any garden (2026-11-16, 1-5) | **Met.** The placement rule never asks the parent's role. Read from the roster refusals at `next/apps/daemon/src/tendies/index.ts:486`; the only role named there is the Gardener. |
| Start inside or beside (16 Nov, 6) | **Met.** `tend.start` takes a required place (`rebuild.md:405-409`). Not re-checked line by line. |
| No core decides who receives work; handing work to a role leaves core (work rulings 3, 7) | **Met.** No `handOff`, "nearest" or "goes back" in core (`rg` over `next/apps` and `next/packages`). |
| A Tendy changes only its own role (work 4) | **Met.** `takeRole` acts on the caller (`next/apps/daemon/src/tendies/index.ts:989`). |
| No result means a reminder (work 5) | **Met in role code.** `next/roles/reviewer/index.ts:11-13` and the Builder's listeners. Core holds `leaveResult` and `resultOf` (`next/apps/daemon/src/tendies/index.ts:1166-1181`). |
| Home is not special (machines 1) | **Not met.** See Q2.1, the Gardener in core. |
| Peers (machines 7) | **Partly met.** See Q2.3, the link is one-way and `HOME_MACHINE` is fixed. |
| A secret never crosses the link (machines 8, 12) | **Not contradicted.** `rg secret` finds no secret in `next/apps/daemon/src/machines`. `status.md:1736-1740` says the same; I did not trace it further. |
| A tool has one memory per daemon (machines 9) | **Met as described.** `rebuild.md:484-487`, `toolStore`. Not re-read. |
| A pull request is opened by a tool action (machines 11) | **Met.** `next/tools/pr/open.ts`. |
| Safety is part of every role, by construction (Safety 1-2) | **Met.** Every supervising tool applies to every role (`next/apps/daemon/src/registry/index.ts:96`). |
| Only the person turns Safety down | **Met through the `gate.safety` setting** (`next/apps/daemon/src/compose.ts:86-90`). I did not check who may write that setting. |
| The reviewer is another session, beside its agent, on its machine (Safety 3) | **Met.** A helper is started for the Tendy it reviews (`next/apps/daemon/src/tendies/index.ts:489`). |
| The reviewer is folded under the Tendy it reviews (Safety 8) | **Met per `status.md:2090-2092`.** Not re-read in the app. |
| Role code hot-reloads | **Met.** `next/tests/acceptance/scenarios/role-code-reloads.ts`, `next/tests/tracer/reload.test.ts`. |
| No migration, no ladder | **Not met in the code's shape.** See Q2.2. |
| The Rust port is deleted and not kept in step | **Met.** `next/` reads nothing from `dioxus/` (Q1.1). |

---

## 5. What would "proven stable" rest on?

**Verdict: not safe.** The proof does not reach real machines, real
programs other than one by-hand Claude Code run, or the roles that ship.

### 5.1 The proof that exists

| Proof | What it covers | What it does not cover |
|---|---|---|
| 221 test files under `next/`, as `*.test.ts(x)` (counted with `git ls-files`) | Modules, through fakes and contract suites. | I did not run them. `status.md:20-24` claims 3,442 + 673 passing. |
| Acceptance, 8 scenarios (`next/tests/acceptance/scenarios/*`) | The real daemon on a fake world. Two daemons over a fake pipe. | Runs on **stand-in roles and tools** (`next/tests/acceptance/code/roles/*.ts`, `code/tools/{pantry,shelf,crew,safety-review}.ts`), not `next/roles` or `next/tools`. No real program, no real machine. The plan's box "All eight against two real daemons" is open (`status.md:1894`). |
| Tracer (`next/tests/tracer/*.test.ts`, 18 files) | Real processes: the daemon, the helper, the stand-in program and the socket. | The program is a stand-in (`next/tests/tracer/stand-in.ts`). |
| The shipped roles in a daemon | `next/apps/daemon/src/compose.test.ts:1090-1100` copies `next/roles` and `next/tools` into a code folder. | Only in that suite. |
| By hand | `next/tests/by-hand/push-pr.ts`: a push and a pull request's writes on the real GitHub (`status.md:45-54`). One real Claude Code launch (`rebuild.md:1190`). The databases tool against real Docker and the Supabase CLI (`status.md:1925-1929`). | Never a merge, a ready, a review, or a request for review. |
| Pi | Six replayed recordings (`next/packages/programs/fixtures/pi`). | Never composed into the daemon. |

### 5.2 Not proved anywhere real

- Two real machines, or the ssh pipe against a real host
  (`status.md:1945`).
- A real model behind the Safety reviewer (`status.md:89-93`).
- Pi running a Tendy.
- The desktop window, install, update, the phone, notifications.
- A long run under daily load: the two hangs at `status.md:179-183` and
  `:232-235` are not explained.

### 5.3 Checks that would hold these answers from now on

| Check | What it would fail on | Answers it holds |
|---|---|---|
| `check-next`, read against `next/`'s own manifest | An import of a package that is not in `next/package.json`. A preload, script or config under `next/` that names a path outside `next/`. | Q1 a–e |
| A core-names-no-role check | Any id declared under `next/roles/*` or `next/tools/*` appearing as a literal in `next/apps/**` or `next/packages/**`. That includes `gardener`, `builder`, `safety-rules` and `HOME_MACHINE` used as a branch. | Q2.1, Q2.3, Q2.6 |
| A patch-words check | `for now`, `legacy`, `temporary`, `workaround`, `TODO` or `compat` in non-test code under `next/`. | Q2.5 |
| An unused-parameter check, for the state writer | `openWriter` or any exported function whose parameter receives the same constant at every call site (today `[]`). Narrower: fail if `Rung` exists. | Q2.2 |
| Acceptance on the shipped code | Each scenario run a second time with the code folder built from `next/roles` and `next/tools`, as `compose.test.ts:1090` already does for one suite. | Q4 goals 3-5; Q5 |
| A feature-ledger check | A test that reads a list of the old version's features, each marked built, planned, or dropped with the ruling it cites. It fails when an entry has no status or cites a box that `status.md` does not have. | Q3, so no reviewer has to redo the walk |
| A backlog link check | Any relative path in `backlog/gardens/**/*.{md,html}` that does not resolve, or that resolves into `dioxus/` or the old tree. | Q1.3 |

---

## What I could not settle by reading

- Whether the `next/` suites pass, and whether the app suite passes
  without the root preload (`bunfig.toml:2`). Answering either means
  running tests, which this brief forbids.
- Whether each file copied into `next/` kept its old shape. I read the
  commit sources but did not diff the 90-plus copies against them.
- Whether every path built for the earlier machine design was deleted
  after the flip (`status.md:2032-2037`).
- Who may write the `gate.safety` setting.
- Whether `backlog/rust-rewrite` holds the owners' cards
  (`dioxus/owners/K*.md`).
- How much of the second-machine behaviour holds over a real link.
