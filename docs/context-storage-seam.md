# Context state: one directory per name

**Status: proposed, simplified per Brian 2026-07-28. Not built.**

This replaces the area-vocabulary design reviewed on 2026-07-27. The full attack
history — two adversarial passes, a removal test, two validator bugs caught by
running them — is in the git history of this file (`55c94b84`). What survived is
recorded here; what didn't is in the refusals section with the reason it didn't.

Brian's constraint, verbatim, which governs everything below:

> We want context config to be as simple and general as possible, no particular
> cases later. […] Instead of thinking I want to save "what did I already decide"
> or "how far have I already read", we just need a primitive to save state,
> general state. And each context can do whatever with that state.

## The problem, in two sentences

The daemon is told all four of its paths (`--socket-path`, `--contexts-directory`,
`--repository-path`, `--registry-path`) and never computes one, which is why one
binary runs on macOS and Linux. Contexts are told nothing, so eleven sites across
five contexts and three non-context files hardcode
`join(homedir(), "Library", "Application Support", "dev.michiadas.tend", …)` —
macOS-only, silently wrong on Linux, and the concrete blocker on running any of
those contexts on a remote home.

## The interface

The entire context-facing surface is one function:

```ts
// src/context.ts

export interface ContextEnvironment {
  /**
   * The absolute path of the directory Tend reserves for `name` —
   * `<stateRoot>/<name>`. Pure path arithmetic: no I/O, nothing is created,
   * nothing is watched, nothing is cleaned up. The caller owns everything at
   * and below the returned path; Tend never looks inside it.
   *
   * `name` must be a single clean path component (see rule below); anything
   * else throws synchronously, naming the offender.
   */
  readonly stateDirectory: (name: string) => string
}

export type ContextDefinitionFactory = (
  tend: ContextEnvironment,
) => ContextDefinition

export const defineContext = (
  definition: ContextDefinition | ContextDefinitionFactory,
): ContextDefinition | ContextDefinitionFactory => definition
```

The static object form stays legal — `board-agent`, which needs no paths, does
not change a byte. A context that needs a place wraps its definition in a
function and closes over `tend`:

```ts
export default defineContext((tend) => {
  const dir = tend.stateDirectory("pr-medics")
  return createPrMedicsContextDefinition({
    repository: "brianjmeier/michiadas",
    stateDirectory: dir,
  })
})
```

### Semantics, precisely

- **Returns a path, does nothing else.** Contexts already `mkdir` recursively
  before every write (`pr-medics.ts:573`, `pr-babysitters.ts:256`, both
  workspace provisioners); the SDK adding I/O would duplicate that and give the
  call a failure channel it doesn't need.
- **No structure below the name.** No areas, no segments, no per-session
  variant. What used to be `workspaces/workers/<uuid>` becomes whatever the
  workers context decides — e.g. `state/workers/workspaces/<uuid>` — laid out
  by its own code. The 2026-07-27 design's `"contexts" | "workspaces" |
  "sessions"` vocabulary was Tend deciding which kinds of state exist; a sixth
  context with a new kind would have needed an enum widened. Gone.
- **Any name, including another context's.** `pr-babysitters` reads the workers
  context's workspace manifest — that is its actual job (it babysits PRs that
  worker sessions produced, so it must map PR → worker session → clone). Under
  this interface that is `tend.stateDirectory("workers")` — the same call with
  a different argument, visible at the definition's front door instead of
  buried in a `defaultWorkersManifestPath()` three hundred lines down. The
  *relative* layout inside `state/workers` (that the manifest is at
  `workspaces/manifest.json`) is a contract between those two contexts, in
  their code, where it belongs. The SDK does not know it exists.
- **The name rule** (the whole validation, replacing last design's path
  grammar): non-empty, ≤ 128 chars, equal to its own `trim()`, not `.` or
  `..`, and containing no `/`, no `\`, and no character in `U+0000–U+001F` or
  `U+007F` — the class `context.ts:20` (`boundedTrimmedString`) already uses,
  plus the two separators. Everything past the returned directory is the
  author joining paths in their own trusted code, exactly as they do today.
  (Both prior attempts at a richer rule were wrong when actually executed —
  one rejected every hyphenated context id, the corrected one still admitted
  `".."` as a segment. A one-component rule is small enough to be run against
  every real name in the repo, and was.)

### Where the root comes from

```
stateRoot = join(dirname(registryPath), "state")
```

No new daemon flag. `dirname(registryPath)` is already the daemon's derivation
root — `daemon.ts:103` computes `join(dirname(registryPath), "agent-capabilities")`
and `daemon.ts:53` computes `${registryPath}.artifacts.json` today. Concretely:

| where | registryPath | stateRoot |
|---|---|---|
| macOS (local app) | `~/Library/Application Support/dev.michiadas.tend/session-registry.json` (`lib.rs:128`) | `~/Library/Application Support/dev.michiadas.tend/state` |
| Linux (local) | `~/.local/share/dev.michiadas.tend/session-registry.json` | `~/.local/share/dev.michiadas.tend/state` |
| remote home | `~/.tend/session-registry.json` (`provision.rs:17`) | `~/.tend/state` |

A fifth flag was rejected with evidence, not preference: the remote daemon
binary is pushed independently of the app and `start-daemon` is lock-guarded
and never kills anything, so a new script passing ten args to an old binary
dies on the hard `arguments_.length !== 8` check (`daemon-sidecar.ts:30`) — a
live tunnel, a refused probe, a healthy daemon reported as a corpse. Derivation
cannot skew because it changes no argv.

Putting everything under `state/` (rather than directly under the root) is
load-bearing, not cosmetic. The root's other children are
`agent-capabilities/` — per-session `randomBytes(32)` bearer tokens, written
`0600` in a `0700` directory (`agent-bridge.ts:171,186,245`) — plus
`session-registry.json`, `tend.sock`, `homes/`, and remotely `bin/tend-daemon`
itself. `stateDirectory` can only name children of `state/`, so none of those
are reachable through the blessed API, and no vocabulary rule has to say so.

### Wiring

```ts
// src/runtime.ts — StartTendRuntimeOptions
readonly stateRoot: string   // REQUIRED, no default

// src/daemon.ts — beside the agent-capabilities derivation it mirrors
stateRoot: join(dirname(registryPath), "state")
```

`stateRoot` is required with no default because a `homedir()` fallback would
rebuild the original bug inside the seam built to remove it. Discovery
(`discoverContexts` / the reload loop) gains one step: if a module's default
export is a function, call it with `{ stateDirectory }` — guarded the same way
`callContextHook` guards author code, so a throwing factory becomes a
`ContextDiscoveryError` with an author-facing sentence, not a daemon crash —
then decode the result exactly as today.

Why a factory argument and not something quieter — both alternatives fail
concretely, not aesthetically:

- **An ambient/global** (env var, module-level singleton): the `tend` module
  contexts import is synthesized off `globalThis[Symbol.for(…)]`
  (`context-module.ts:33`) — per-process — while tests run multiple runtimes
  with different roots in one process. An ambient root races in exactly the
  tests that would catch a regression.
- **"Resolve it later, inside hooks"**: there is no later. `SessionLaunchRequest`
  (`session.ts:168`) and `SessionCleanupRequest` (`session.ts:464`) carry no
  toolkit, and every `tend.context.ts` calls its factory at module scope, so
  defaulted path options evaluate before any runtime object exists.

Tests gain something real: a context entry file becomes a function you can call
with `{ stateDirectory: (n) => join(tmp, n) }` instead of code that can only be
exercised against the tester's actual home directory.

## Site-by-site migration

Every context already exposes its paths as options (`stateDirectory`,
`rootDirectory`, `sessionRoot`, `manifestPath`, `cursorPath`) because tests
forced those seams to exist. So each migration is the same three moves: delete
the hardcoded default, make the option required, pass it from the entry file.
The factories and their file formats do not change.

| site (today) | today's path | becomes |
|---|---|---|
| `pr-medics.ts:505` | `<root>/contexts/pr-medics/` | `stateDirectory("pr-medics")` |
| `pr-fleet.ts:328` | `<root>/contexts/pr-fleet/` | `stateDirectory("pr-fleet")` |
| `pr-babysitters.ts:76` (cursor) | `<root>/contexts/pr-babysitters/comments.json` | `join(stateDirectory("pr-babysitters"), "comments.json")` |
| `pr-babysitters.ts:67` (cross-context) | `<root>/workspaces/workers/manifest.json` | `join(stateDirectory("workers"), "workspaces", "manifest.json")` |
| `worker-workspaces.ts:80` | `<root>/workspaces/workers/` | `join(stateDirectory("workers"), "workspaces")` |
| `pi-program-adapter.ts:20` | `<root>/sessions/workers/` | `join(stateDirectory("workers"), "sessions")` |
| `review-workspaces.ts:40` | `<root>/workspaces/reviewers/` | `join(stateDirectory("reviewers"), "workspaces")` |
| `reviewers/tend.context.ts:12` | `<root>/sessions/reviewers/` | `join(stateDirectory("reviewers"), "sessions")` |
| `profile.ts:147` (context-builder) | `<root>/sessions/context-builder/` | told by `daemon-sidecar.ts` — see below |
| `codex-smoke.ts:121` (`repoPath`) | `~/.tend/test/michiadas` | `join(stateDirectory("codex-smoke"), "repo")` |
| `pi-extension.ts:844` (appearance) | `<config>/settings.json` | **stays** — see below |

Notes on the three that are not plain substitutions:

- **`profile.ts:147`** is not a context — it is the context-builder launch
  adapter, imported by the daemon's own entry (`daemon-sidecar.ts:4`). It
  becomes a factory told its root, and the sidecar composes it from the flag it
  already parses: `createPiPersonalSubscriptionContextBuilderAdapter({
  sessionRoot: join(dirname(options.registryPath), "state", "context-builder",
  "sessions") })`. Same derivation, same file that already knows the registry
  path.
- **`codex-smoke.ts:122` (`codexBin`)** does *not* move. `~/.tend/bin` is
  created by provisioning (`provision.rs:11`) and holds `tend-daemon`; that is
  install layout, owned by the provisioner, and a state seam that could name it
  would put the daemon binary in a blessed API's reach.
- **`pi-extension.ts:844`** reads `settings.json` (the *config* root — same
  directory as data on macOS, `~/.config/dev.michiadas.tend` on Linux) from
  inside pi, out of process, synchronously, at render time. No context seam can
  reach it and none should try. It gets a ten-line platform-aware path with a
  comment naming the macOS config/data coincidence, on its own schedule. Its
  `catch → "light"` already degrades correctly where no settings file exists.

**One-time disk migration** (local, my machine only — this layout was invented
by the contexts' hardcoded defaults, never promised by Tend):

```
cd "$HOME/Library/Application Support/dev.michiadas.tend"
mkdir -p state/workers state/reviewers
mv contexts/pr-medics        state/pr-medics
mv contexts/pr-fleet         state/pr-fleet
mv contexts/pr-babysitters   state/pr-babysitters
mv workspaces/workers        state/workers/workspaces
mv sessions/workers          state/workers/sessions
mv workspaces/reviewers      state/reviewers/workspaces
mv sessions/reviewers        state/reviewers/sessions
mv sessions/context-builder  state/context-builder/sessions   # after mkdir -p state/context-builder
rmdir contexts workspaces sessions 2>/dev/null
```

Skipping the `mv` is also survivable — contexts would start with empty state
(re-reading PR comments once, re-cloning workspaces) — but moving is cheap and
keeps the babysitter's cursor and the medics' dispatch ledger.

## What stays userland, permanently

The things the previous discussion kept naming — manifests, cursors, audit
logs, debounce ledgers — are files the example contexts invent for themselves.
They appear in this document only as evidence of *why* contexts need a durable
place:

- workers/reviewers keep a `manifest.json` mapping session id → clone
  directory, because clone dirs are named by UUID and something must make them
  attributable after a restart, and a `state: "preparing"` entry marks a clone
  that died mid-`git`.
- pr-babysitters keeps `comments.json`, a read cursor (PR → thread → last
  comment id) so polling doesn't reprocess every comment forever.
- pr-medics keeps `medics.json` (two-strikes debounce + PR → medic session, so
  one flaky CI blip doesn't dispatch an agent and no PR gets two medics) and
  `audit.jsonl`, one line per GitHub mutation made in Brian's name.

None of these words exists in the SDK. The SDK hands out a directory; these are
what five particular contexts chose to put in theirs.

## Refusals, recorded

1. **No area vocabulary** (`contexts|workspaces|sessions`) — it was Tend
   taxonomizing state kinds from a sample of five contexts; the general
   primitive makes it needless, and the exposure problem it existed to solve
   (bearer tokens, `bin/`) is solved structurally by the `state/` subdirectory.
2. **No fifth daemon flag** — argv contract + remote binary skew, above.
3. **No auto-removal, no lifecycle, no TTL** — the evidence forecloses riding
   the existing cleanup path (`isCleanupRequired` silently no-ops for contexts
   without a cleanup handler, `runtime.ts:1200`; a failed cleanup fails the
   whole archive, `session-service.ts:948`; `archiveTimeout` defaults to 5s
   against payloads that are git clones). A post-archive background sweep
   remains *possible* but is refused on different ground: a failed session's
   workspace is exactly what someone wants to read afterwards.
4. **No I/O helpers** (read/write/mkdir) — authors own bytes; the contexts'
   atomic-write code (`.tmp` + `rename`) is correct and theirs.
5. **No per-session sugar** — `sessionPath(sessionId)` would bake pi's `id-`
   encoding into the SDK: the first particular case.
6. **No placement on any toolkit** — `TendToolkit` is the wire surface
   (`daemon-client.ts` publishes exactly it, so nothing daemon-local may join
   it); `ContextRuntimeToolkit` never reaches module-eval time or the
   launch/cleanup hooks. The factory argument is the only door that is open
   before everything that needs the value.
7. **No `Effect` wrapper on `stateDirectory`** — pure sync path arithmetic; a
   bad name is an author bug and throws, like `compileBoardDocument`.
8. **No config root in the SDK** — the daemon's flags are all data-side, so a
   `configDirectory()` would be a promise the daemon cannot keep on Linux.

## The context-facing SDK, swept

The complete surface a context author touches today, one verdict each —
so this review can be repeated for the next "too particular" candidate.

**`ContextDefinition`** (`context.ts:269`): `id`, `title`, `commands?`,
`sessionExecution?`, `onSessionCreate?`, `onSessionCleanup?`,
`onSessionArrive?`, `setup?`.

| member | verdict |
|---|---|
| `id`, `title` | General. |
| `commands` | General — typed input/output schemas + `run`; the vocabulary is the author's. |
| `sessionExecution` | **Flagged.** `codex-smoke.ts:24` says this model "is being retired". Retire it or un-say it; a half-retired knob is where the next hardcode nests. |
| `onSessionCreate` / `onSessionCleanup` / `onSessionArrive` | General. But see `repositoryPath` below. |
| `setup` | General. |

**Toolkits** (`session.ts:359–418`, `context.ts:149–187`): `TendToolkit` =
`sessions` (archive/create/inspect/restore/sendInput/setDisplayName/transfer);
`ContextRuntimeToolkit` adds `companion`; `ContextToolkit` adds `run`,
`setPresentation`, `setBoard`, `setIntake`.

| member | verdict |
|---|---|
| `sessions.*` | General, wire-safe by design. |
| `companion` | General — runner/model/prompt are all author-supplied. |
| `run`, `setPresentation`, `setBoard`, `setIntake` | General — the board vocabulary is the shared authoring language, settled 2026-07-26. |

**Hook payloads**: `SessionLaunchRequest` / `SessionCleanupRequest` both carry
`repositoryPath`.

| member | verdict |
|---|---|
| `repositoryPath` | **Flagged — same genus as storage, one size larger.** It presumes *the one repository*: a single global path, `"$HOME"` on remote homes (`provision.rs:17`), so remote workers/reviewers have nothing real to clone even with storage fixed. Whether a home gets a real repository — per-home config, cloned at provision, or per-context — is the open Fork C, deliberately not solved here. |

**Sibling defaults that are the same disease, outside the context surface:**

| site | issue |
|---|---|
| `companion.ts:654` | Companion conversations — durable by design, "one conversation per `(sessionId, id)`" — default to `join(tmpdir(), "tend-companions")`: purged on reboot (macOS) or by tmpfiles (Linux). Should default to `join(stateRoot, …)` once `stateRoot` exists in `StartTendRuntimeOptions`. Cheap, same PR. |
| ~~`daemon-sidecar.ts:4`~~ | **Closed by ticket 13, 2026-08-01.** The daemon's entry hard-imported a userland example (`examples/profiles/…/profile.ts`) as the context-builder adapter. That program is now loaded from `<profiles>/context-builder/tend.builder.ts` — the sibling of the configured contexts directory — through the same bundler contexts use, and its absence is reported rather than defaulted. `src/core-imports.test.ts` pins that nothing under `src/`, `ui/src/` or `src-tauri/src/` imports from `examples/` again; the *test* half of the genus (`daemon.test.ts` reading the example wire client) is deliberately still allowed. |
| `profile.ts:61` | A fourth root: `~/.config/tend/profiles/…` resolves the pi extension file, at module-eval, hardcoded. It is *authoring* input (sibling of `~/.config/tend/contexts`, the default `--contexts-directory`), not state — if it ever generalizes, it derives from `dirname(contextsDirectory)` exactly as state derives from the registry. Not solved here; named so it isn't rediscovered. |
| `runtime.ts:1590` | `mkdtemp(tmpdir(), "tend-context-builds-")` — genuinely ephemeral build scratch; correct as is. Listed so the sweep is complete. |

**Known hazard for the implementation, inherited from the survey:** three tests
assert the macOS literal by rebuilding the source's own `join(homedir(),
"Library", …)` expression (`pi-program-adapter.test.ts:18,68`,
`pr-babysitters.test.ts:1772`) — platform-insensitive by construction, verified
by mutation: swapping the source path fails exactly these and nothing
functional. One of them pins the literal inside the same `toEqual` as a real
traversal-containment guard (`id-` + `encodeURIComponent`). Fix those tests
first and separately — assert the encoding and take the root from the option —
or the platform fix red-lights a security guard and tempts whoever sees it to
retarget the literal.
