# A storage seam for contexts — redesign

Supersedes the proposal in `HANDOFF.md` ("Next: a storage seam for contexts"). That
one was designed from a sample of two contexts and reviewed by nobody; this one
starts from the exhaustive survey below. The observation it rested on survives.
Most of its design does not.

## What the survey actually found

Not two sites. **Eleven**, across five contexts and — the part nobody looked for —
**three of them outside contexts entirely.** (An earlier draft said "nine" over a
ten-row table and had missed the eleventh; the miscount is left recorded because the
habit of counting the table is the point.)

| where | root | subtree | purpose | shape |
|---|---|---|---|---|
| `pr-medics.ts:505` | data | `contexts/pr-medics` | `medics.json`, `audit.jsonl`, `programs/` | own, per-context |
| `pr-fleet.ts:328` | data | `contexts/pr-fleet` | `fleet.json`, `audit.jsonl` | own, per-context |
| `pr-babysitters.ts:76` | data | `contexts/pr-babysitters` | `comments.json` | own, per-context |
| `pr-babysitters.ts:67` | data | `workspaces/workers/manifest.json` | reads **workers'** manifest | **cross-context** |
| `worker-workspaces.ts:80` | data | `workspaces/workers` | git clones + manifest | own, per-session |
| `pi-program-adapter.ts:20` | data | `sessions/workers` | pi `--session-dir` | own, per-session |
| `review-workspaces.ts:40` | data | `workspaces/reviewers` | clones + manifest | own, per-session |
| `reviewers/tend.context.ts:12` | data | `sessions/reviewers` | pi session root | own, **module-eval time** |
| `profiles/…/profile.ts:147` | data | `sessions/context-builder` | context-builder session root | **not a context** |
| `profiles/…/pi-extension.ts:844` | **config** | `settings.json` | reads appearance | **not a context, other root** |
| `profiles/…/profile.ts:61` | **authoring** | `profiles/pi-personal-subscription/` | resolves the pi extension file | **fourth root, module-eval** |

`board-agent` needs nothing. `codex-smoke` uses `~/.tend/` — which turns out not to
be a third root at all; see below.

### `codex-smoke` is not a third root

It reads as one until you read its header. `codex-smoke.ts:23-25` says it "runs *on*
a remote home's daemon", and `provision.rs:17` launches that daemon with
`--registry-path ~/.tend/session-registry.json`. So on the machine `codex-smoke`
actually runs on, `dirname(registryPath)` **is** `~/.tend`. Its literals are this
seam's own remote answer, written by hand before the seam existed. Moving it on is
identity there; nothing on macOS relocates, because none of its state was ever there.

Its two paths do not move together, though:

- `repoPath` (`~/.tend/test/michiadas`) is a checkout the smoke test works in —
  storage-shaped, and belongs on the seam.
- `codexBin` (`~/.tend/bin/codex`) is a sibling of `tend-daemon` in a directory
  `provision.rs:11` creates (`mkdir -p ~/.tend/bin ~/.tend/contexts`) and the kit
  install populates. That is **install layout**, owned by provisioning. Pushing it
  through a *storage* seam would be the particular case, not the removal of one.

An earlier draft of this section drew the wrong conclusion from that split, and it is
recorded because the correction is the useful part. It observed that
`dirname(registryPath)` has three consumers — the daemon's own state, the install
layout, and context storage — and proposed that the areas should therefore name the
root's *actual on-disk layout*, so that `bin/` becomes an area and nothing is
excluded. Excluding things, it argued, is where particular cases come from.

That is exactly backwards. The root also holds `agent-capabilities/` — per-session
bearer tokens in a deliberately `0700` directory — and, remotely, `bin/tend-daemon`.
An area vocabulary that names the whole layout hands both to any context through a
blessed API. The exclusion **is** the safety property, not a wart on it. `codexBin`
stays off the seam not because it was overlooked but because install layout is
provisioning's, and the seam's refusal to name it is load-bearing.

Three consequences the old proposal could not have seen from two samples:

1. **`pr-babysitters` is not the honest first context to move.** It was named as the
   one that "does not care". It is the one whose need `<state>/<contextId>/` scoping
   — "so scoping needs no validation" — **forbids by construction**. Its default
   `manifestPath` (`:67`, defaulted at `:428`, read at `:355`) reaches into the
   workers context. `pr-medics` or `pr-fleet` is the honest first mover: pure
   per-context state, no clone, no cross-context read.
2. **The daemon does compute a path, transitively.** `daemon-sidecar.ts:4` imports
   `piPersonalSubscriptionContextBuilderAdapter`, whose `profile.ts:147` hardcodes
   the macOS root. The founding observation — "the daemon never computes a path" —
   is true of its four flags and false of its imports.
3. **There is no single local root.** See below. This is the one that matters most.

## The local root is two roots, and macOS hides it

Verified against `tauri-2.11.5/src/path/desktop.rs`, not from memory:

| | `app_config_dir()` | `app_local_data_dir()` |
|---|---|---|
| macOS | `~/Library/Application Support/<id>` | `~/Library/Application Support/<id>` |
| Linux | `~/.config/<id>` | `~/.local/share/<id>` |

`lib.rs:119-128` uses **both**: `settings.json` goes to config, while
`session-registry.json`, `tend.sock` and `homes/` go to data. On macOS these are the
same directory, so the split is invisible on the only machine anyone develops on.

**This is a trap inside the fix.** `pi-extension.ts:844` reads `settings.json` through
the data-shaped literal. It is correct on macOS by coincidence. A one-root seam
derived from `registryPath` would keep it correct on macOS and leave it broken on
Linux — the original bug, reproduced through its own remedy, in the shape this
codebase keeps producing: quietly.

Any seam that offers contexts "the root" is therefore wrong. It must either name
which root, or not traffic in that path at all.

## The fourth root, and why the area vocabulary must stay closed

There is a root beyond the three: `profile.ts:61` resolves the pi extension out of
`~/.config/tend/profiles/pi-personal-subscription/`. That is neither Tauri root
(`~/.config/dev.michiadas.tend`, `~/.local/share/dev.michiadas.tend`) nor `~/.tend`.
It is the **authoring** root — the sibling of `~/.config/tend/contexts`, which is the
default `--contexts-directory` (`settings.rs:53`). Authored source on one side,
durable state on the other. It is consumed at module-eval time by
`reviewers/tend.context.ts:10` and `workers/pi-program-adapter.ts:41`, and on a
remote home `~/.config/tend/profiles/` **does not exist at all**.

So the two derivations are symmetric, and both come from flags the daemon already
has: state from `dirname(registryPath)`, authoring from `dirname(contextsDirectory)`.
Deriving *state* location from `contextsDirectory` would be wrong — it is
user-configurable, and data should not move when someone repoints a checkout. But
deriving *profiles* from it is right for exactly the same reason: profiles are
authored source, and they should travel with the contexts they belong to.

**And the state root must never be handed out whole.** It contains, verified:

- `agent-capabilities/` — per-session capability files holding `randomBytes(32)`
  bearer tokens, written `0600` inside a `0700` directory whose modes are checked on
  read (`agent-bridge.ts:171,186,210,245`). The daemon computes this directory as
  `join(dirname(registryPath), "agent-capabilities")` (`daemon.ts:103`).
- `session-registry.json` and its sidecar `${registryPath}.artifacts.json`
  (`daemon.ts:53`), `tend.sock`, `homes/`, and on macOS — through the config/data
  coincidence above — `settings.json`.
- Remotely, `bin/tend-daemon` itself (`provision.rs:11`).

A containment-only rule ("stay under the root") therefore puts minted bearer tokens
and the daemon binary inside a *blessed* API's reach. Contexts are trusted in-process
code that could `join` its way anywhere regardless, so this is a guardrail rather
than a wall — but the codebase already treats the `id-` encoding as a guard worth
having, and by that standard "stay under the root **and** inside a known area" is
the boundary. The three-literal area vocabulary is not a stingy enumeration to be
widened later. **It is the entire safety property**, and every proposal to add an
area is a proposal to move that line.

## What is settled by evidence

**No fifth flag.** `registryPath` is `app_local_data_dir()/session-registry.json`
(`lib.rs:128`), so `dirname(registryPath)` **is** the data root — byte-identical to
what all nine sites hardcode today, and `sessions/`, `workspaces/`, `contexts/`
already sit beside it on disk. Remotely it yields `~/.tend`, where `contexts/`,
`bin/` and `tend.sock` already live (`provision.rs:17`). Zero migration, both ends.

Derive from `registryPath` and nothing else. `contextsDirectory` and
`repositoryPath` are user-configurable (`settings.rs:43-44`, with a test at `:338`
for a custom contexts directory); pinning data location to where context *source*
lives would move every context's data when a user repoints their checkout.

A flag would also skew. The remote daemon binary is pushed independently and
`start-daemon` is lock-guarded and never kills anything, so a new
`START_DAEMON_SCRIPT` passing ten arguments to an older `~/.tend/bin/tend-daemon`
trips `arguments_.length !== 8` (`daemon-sidecar.ts:30`) and dies at startup: a live
tunnel, a refused probe, a healthy daemon reported as a corpse. For the third time.

**No auto-removal on cleanup.** Checked rather than assumed:

- `isCleanupRequired` is `definition?.onSessionCleanup !== undefined`
  (`runtime.ts:1200`) and gates whether `cleanupContextId` is ever set
  (`session-service.ts:443`). A context without a cleanup handler would **silently
  never remove anything**.
- Forcing it true drags storage users onto the cleanup path, where a failed cleanup
  **fails the archive** (`session-cleanup-failed`, `session-service.ts:948-955`).
- It runs under `archiveTimeout`, default **5 seconds** (`runtime.ts:1193`).
  `workers` and `reviewers` store git clones. Removing a multi-gigabyte tree inside
  five seconds is not a bet worth making, and losing it is not a bet worth making
  either — a failed session's workspace is the thing someone wants to read.

Tend gives a *place*. Lifetime stays with the author, who mostly already has an
`onSessionCleanup` to put it in.

One honest limit on that argument, since it was written to be attacked: all three
bullets rule out riding the **existing** cleanup path. They say nothing about a
post-archive background sweep, which would sit outside `isCleanupRequired` and
outside `archiveTimeout` entirely. The evidence forecloses one implementation; the
feature is foreclosed only by the evidence-free half of the case, which is that a
failed session's workspace is the thing someone wants to read. Anyone proposing the
sweep should be met on that ground, not with these three bullets.

**Reachable at runtime, not only at setup.** `companion` sits on
`ContextRuntimeToolkit` and its own doc (`session.ts:404-417`) records why: authors
were "stashing `setup`'s toolkit in a module-level variable and closing over it"
when a command needed it. Provisioning happens at session-arrival and command time.
A setup-only seam re-creates that defect exactly.

**Cross-context is not a special case.** Address a place as
`(contextId, ...segments)` with your own id as the default. `pr-babysitters` reading
`workers` is then the same call with a different first argument, not a bolt-on. The
validation rule simplifies too: one rule (stay under the root) instead of two
(stay under the root *and* be your own id).

## The interface

```ts
// src/storage.ts
export type TendStorageArea = "contexts" | "workspaces" | "sessions"

export interface TendStorageLayout {
  /** `<stateRoot>/<area>/<owner>/<...segments>`. Throws, naming the offender,
   *  on any part that is not a single clean path component. */
  readonly path: (
    area: TendStorageArea,
    owner: string,
    ...segments: readonly string[]
  ) => string
}

export const makeTendStorageLayout = (stateRoot: string): TendStorageLayout

// src/context.ts — defineContext gains a function form; the static form stays legal
export interface ContextEnvironment {
  readonly storage: TendStorageLayout
}
export type ContextDefinitionFactory = (tend: ContextEnvironment) => ContextDefinition
```

Wired where the precedent already sits — `daemon.ts:103` derives `agent-capabilities`
from `dirname(registryPath)` today, and this goes in beside it:

```ts
storage: makeTendStorageLayout(dirname(registryPath))
```

`StartTendRuntimeOptions.storage` is **required, with no default**. A `homedir()`
fallback would rebuild the bug inside the seam meant to remove it.

At the call sites, every context already exposes the path as an option —
`stateDirectory`, `rootDirectory`, `sessionRoot`, `manifestPath`, `cursorPath` — because
tests forced those seams into existence. So each change is: delete the hardcoded
default, make the option required, pass it from the entry file.

```ts
export default defineContext((tend) =>
  createPrBabysittersContextDefinition({
    repository: "brianjmeier/michiadas",
    manifestPath: tend.storage.path("workspaces", "workers", "manifest.json"),
    cursorPath: tend.storage.path("contexts", "pr-babysitters", "comments.json"),
  }),
)
```

The cross-context read is the same call with a different owner — and now greppable at
the definition's front door, where review can see it, instead of buried in a
`defaultWorkersManifestPath()` three hundred lines down.

**The validation rule**, which is the whole traversal guard: every part must be a
single clean path component — non-empty, trimmed, bounded, not `.` or `..`, and
containing no forward slash, no backslash, and no character in `U+0000–U+001F` or
`U+007F` (the class `context.ts:20` already uses, plus the separators). Containment
then holds **by construction**: `join` of parts that contain no separator and are not
`..` cannot leave the root. No `normalize`, no `startsWith` prefix test — that check is
the historically buggy one and is symlink-fragile.

This composes with the existing worker-id convention rather than replacing it:
`id-${encodeURIComponent(sessionId)}` still passes (`..%2F..` holds no separator), while
a *forgotten* encoding — a raw `worker-../../shared` — now throws loudly instead of
traversing silently. The seam turns that guard from a convention into a mechanism.

> The first draft of this validator was written as a regex and **rejected every
> hyphenated context id** — `pr-medics`, `pr-babysitters`, `board-agent`,
> `context-builder` — while accepting `..%2F..`, under a comment claiming it excluded
> control characters, which it did not check at all. It was caught by running it, not
> by reading it. A guard named for behaviour it does not assert, inside the safety
> rule of a document about that exact defect.

## The forks — these want a decision, not a guess

**Fork A — how does a definition built at module-eval time get the root?**
`defineContext` is an identity function over a static object (`context.ts:282`), and
`reviewers/tend.context.ts:12` computes `sessionRoot` *at module scope*, before any
toolkit exists. Three ways out, and they differ in blast radius:

- **A1** — `defineContext` accepts a function of the layout. General; changes the
  shape of every context file.
- **A2** — an importable resolved layout the runtime populates before module
  evaluation. No author churn; ambient global, and awkward to test.
- **A3** — contexts stop computing roots at module scope and resolve inside
  `setup`/`onSessionCreate`. No seam change at all; a userland refactor of
  `reviewers` and the two profile sites.

**Resolved: A1, with the static form kept legal.**

A2 is disqualified by the codebase's own machinery: the `tend` module contexts import
is synthesized off `globalThis[Symbol.for(...)]` (`context-module.ts:33`), a
**per-process singleton**, while tests run multiple runtimes with different roots in
one process. An ambient root races in exactly the tests that would catch it. An
environment variable is the same design with less scoping, so it inherits the defect
rather than escaping it.

A3 is disqualified because there is no later: `SessionLaunchRequest` (`session.ts:168`)
and `SessionCleanupRequest` (`session.ts:464`) carry **no toolkit**, and those hooks
are where `workers`/`reviewers` actually consume paths. Its blast radius was also
understated here in an earlier draft — every `tend.context.ts` calls its factory at
module scope, so the defaulted path options in all five contexts evaluate at
module-eval, not just `reviewers`. And `profile.ts:142` is not a context at all: it is
wired into the daemon as a `ProgramLaunchAdapter` (`daemon-sidecar.ts:60`), so fixing
it means changing adapter construction in `src/` — a seam change, which is precisely
what A3 claimed to avoid.

A1 is the only option where the value exists before everything that needs it. It costs
one guarded call-then-decode step in discovery, one new author-facing error sentence,
and a one-line wrapper in the entry files that were lying about paths. `board-agent`
does not change a byte. Tests gain the ability to pass a stub layout instead of
depending on the tester's real home directory.

**Fork B — does the seam traffic in the config root at all? — RESOLVED: no, and it
is not blocking.**
The seam exposes the state root only. The daemon's four flags are all state-side, so
a `configPath()` would be a promise it cannot keep on Linux — the same species of lie
as putting a daemon-local capability on the wire toolkit.

Appearance stays where it is consumed, and the constraint is real: `profile.ts:131`
passes **both** themes at launch (`--theme light --theme dark`) and
`pi-extension.ts:1138` picks between them at runtime from
`appearanceRuntime.read()`, which is synchronous. A launch-time value goes stale and
a wire round-trip is the wrong shape, so neither replaces it.

But the urgency was overstated. On a remote home there is no `settings.json` and no
Tend app, and the existing `catch → "light"` is already the correct answer there. The
read is right on macOS and degrades gracefully everywhere else, which makes it the
least pressing of the eleven sites rather than a blocker. Give it a platform-aware
path and a comment naming the config/data coincidence, on its own schedule.

**Fork C — what does a remote home's root mean?**
Kept separate deliberately. `START_DAEMON_SCRIPT` launches with
`--repository-path "$HOME"`, so a remote home's "repository" is the home directory
and `workers`/`reviewers` have nothing real to clone from even with storage fixed.
Storage does not fix that and should not pretend to.

## What no test would have caught

Removal test, run rather than reasoned: the macOS root in
`pi-program-adapter.ts` was swapped for a derived-style path and the suites re-run.
**Exactly two failures, both tautological, nothing functional.**

Both assert `join(homedir(), "Library", "Application Support", …)` — rebuilding the
source's own expression, so on Linux both sides compute the same meaningless path
and the test passes. That is why the suite passing on Linux at parity was true and
hollow at once: parity was measured by assertions incapable of telling the platforms
apart. Three such tests exist (`pi-program-adapter.test.ts:18,68`,
`pr-babysitters.test.ts:1772`).

One of them is worse than tautological. `a worker id cannot redirect Pi history
outside Tend App Support` is a real traversal-containment guard — `.`, `..`,
`worker-../../shared` must encode to `id-.`, `id-..`, `id-worker-..%2F..%2Fshared` —
but it pins the macOS root inside the same `toEqual`. So the platform fix red-lights
a **security** guard, and whoever sees that red will be tempted to retarget the
literal rather than ask what the guard is for. Its name bakes a macOS folder into a
property that has nothing to do with macOS.

Fix these first, separately, and for their own reason: assert the encoding, take the
root from wherever the source takes it. A guard that fails when the code is
corrected is a ratchet pointed the wrong way.
