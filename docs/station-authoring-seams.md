# Two seams that make authoring a station harder than it should be

Written 2026-08-16, after authoring a new local station (`toolwrights`) in
Brian's config from scratch. Both findings were hit while doing ordinary work,
not while looking for them. Nothing here is decided — this is evidence and
options for a second reader to judge.

The premise being tested: **adding a station should be contained and
straightforward.** It is something the user does often, and it is the one
authoring surface Tend asks people to use.

Everything below is reproducible. Commands are given so the claims can be
checked rather than believed.

---

## Finding 1 — a region silently gets a fake `node:` module

### The shape of it

A station directory is compiled **twice, by two bundlers, for two targets**:

| entry             | built by                                    | target      |
| ----------------- | ------------------------------------------- | ----------- |
| `tend.station.ts` | `buildAndLoadStation`, `src/station-build.ts:136` | `"bun"`     |
| `tend.view.tsx`   | `buildStationViewModule`, `src/station-view.ts:198` | `"browser"` |

Both walk the same directory and can reach the same modules. **Nothing in the
authoring model marks which side a file belongs to.** A station author writes
one directory of TypeScript; the build silently partitions it.

The daemon side may use `node:` freely — `target: "bun"` leaves builtins
native. (Note: `builtinModulePlugin` at `src/station-build.ts:61` is *not* what
makes this work; it only claims `tend` and `tend/terminals` specifiers.) And
station authors do use them heavily — 10 modules in Brian's config import
`node:`, including two station controllers:

```
rg -c 'from "node:' ~/dev/ai-sharing/brian-setup/tend/{lib,stations/*}/*.ts
```

The view side may not. But when it does, **nothing refuses.**

### What actually happens

Bun's browser target polyfills or stubs each builtin, so the failure mode
depends on which module leaks across — and none of the four is a build error
that names the problem:

| import              | result                        | what the author sees                                       |
| ------------------- | ----------------------------- | ---------------------------------------------------------- |
| `node:os`           | builds, 7.2 KB                | **nothing.** `homedir()` is stubbed to `() => "/"`. The region renders wrong data, forever, silently. |
| `node:fs/promises`  | builds, 7.2 KB                | `readFile` compiles to `undefined`; calling it throws in the renderer, the error boundary catches it, and **the region falls back to the default view with no explanation.** |
| `node:path`         | builds, 17 KB                 | works — `path` is pure, so the polyfill is correct. Passing by luck. |
| `node:crypto`       | **refused at 891 KB**         | `station view is 891646 bytes built, and at most 524288 cross the daemon socket` — a message about *bytes*, saying nothing about node builtins. |

Reproduce the worst one (`node:os`) in three files:

```ts
// deep.ts
import { homedir } from "node:os"
export const where = (): string => homedir()
// middle.ts
import { where } from "./deep"
export const label = (): string => `at ${where()}`
// tend.view.tsx
import { label } from "./middle"
export default function Probe() { return <p>{label()}</p> }
```

```
bun -e 'import { buildStationViewModule } from "./src/station-view"
const s = await buildStationViewModule("./tmp/probe/tend.view.tsx")
console.log(s.slice(s.indexOf("// node:os"), s.indexOf("// node:os") + 90))'
```

emits, verbatim:

```js
// node:os
var homedir = function() {
  return "/";
};
```

### Why this is worse than a normal footgun

- **The constraint is transitive and invisible.** The real chain that caused
  this was `tend.view.tsx → identity.ts → workbench.ts → node:fs/promises`.
  `identity.ts` is pure string parsing; nothing about it looks browser-hostile.
  You must hold the whole import graph in your head to see the hazard.
- **The remedy is restructuring, not an edit.** `workbench.ts` legitimately
  held bench data *and* the git operations on that data — one cohesive module.
  It had to be split into `workbench.ts` / `workbench-git.ts` for no reason a
  reader of the domain would recognise. The build decided the module boundary.
- **It is a recurring tax, and the codebase already shows the scar.** Brian's
  config, written before this station existed, contains
  `lib/specialist-identity.ts:19` (the module has since been deleted as unread; the scar is the point):

  > *"This module is deliberately pure: the region's React imports it too, so
  > it may never reach for the filesystem."*

  and `stations/workers/view-model.ts`, which exists for the same reason. That
  is a hand-written comment doing a compiler's job, in a codebase where the
  same trap has now been stepped in three times.

### The cheapest remedy, for evaluation

`buildStationViewModule` could add one `onResolve` plugin that refuses `node:`
specifiers with a speakable sentence naming the importer:

```ts
build.onResolve({ filter: /^node:/ }, ({ path, importer }) => {
  throw new Error(
    `${importer} imports ${path}, and a region is rendered in the browser. ` +
    `Move what touches the filesystem to a module the view does not import.`,
  )
})
```

`onResolve` supplies `importer`, so this names one hop — enough to walk the
chain, and it converts all four rows of the table above into the same clear
refusal at build time. It is roughly ten lines and needs no law change.

### The deeper question, not a recommendation

`docs/architecture.md` already says React renders plain view models. The flaw
is that the SDK *permits* a view to import daemon-side modules, so authors
naturally do. If a view saw only `draw` / `sessions` / `frame` / `dispatch`,
the seam would be structural rather than disciplinary — the `toolwrights`
view would not import `BENCHES` at all; the draw would carry them.

The cost is real, which is why this is a question and not a proposal: pure
shared helpers like identity parsing are genuinely wanted on both sides, and a
hard wall would forbid them. Worth its own discussion rather than a patch.

---

## Finding 2 — the editor contract does not cover what stations import

`src/install-station-types.ts` already exists and does the right thing: given a
config directory it writes `tsconfig.json` plus vendored declarations so
`tend`, `tend/terminals`, `tend/ui`, React and lucide all resolve
(`installStationTypes`, line 75). Two gaps.

**a) It has never been run against the live config.**

```
find ~/.config/tend -name 'tsconfig*.json'   # → nothing
```

So authoring a station today is a blind write. Every file in the new station
reported `Cannot find module 'tend'`, `Cannot find module 'node:os'`, and a
cascade of downstream implicit-`any`s. No type feedback of any kind until the
daemon builds it. This is the single biggest drag on "contained and
straightforward", and it is already solved in code — just not wired to a
command anyone can run. `installStationTypes(dir)` is a function the cutover
called once; there is no `tend install-types`.

**b) Even when run, it emits `types: []`** (`src/install-station-types.ts:183`),
with this reasoning in the source:

> *"No ambient packages: the served modules and the vendored React types are
> the whole contract. Runtime ambients (Bun's globals) are a userland choice,
> not something the daemon serves."*

That reasoning is coherent for `Bun.*` globals. But it also excludes `node:`
builtins, which the daemon-side bundle **does** support and which every real
station uses. So a controller cannot typecheck even under the intended editor
contract.

There is a neat interaction with Finding 1 worth noticing: if the tsconfig
included node types for `tend.station.ts` and *excluded* them for
`tend.view.tsx`, the editor would enforce the very seam the bundler currently
lets through silently. One fix could serve both findings.

---

## What a second reader should check

Points where the author is uncertain, or where a fresh judgement is wanted:

1. **Is refusing `node:` in views too blunt?** `node:path` currently works
   correctly through the polyfill. Refusing it removes something that
   functions. Is "works by luck" worth keeping?
2. **Does `onResolve` throwing produce a good message** through
   `describeViewBuildFailure` (`src/station-view.ts:245`), which flattens
   bundler logs? Should be verified, not assumed.
3. **Is the 512 KiB cap masking other causes** the same way it masked
   `node:crypto`? The message names bytes; it may be worth naming the largest
   contributors.
4. **Should `install-station-types` become a real command**, run by the app on
   first sight of a stations directory, or stay a cutover-only function?
5. **Is the split-module workaround the right long-term shape**, or is it
   scar tissue that a `view/` + `daemon/` layout — or the stricter "view sees
   only the draw" rule — should replace?

## Reproduction environment

- Tend 0.1.23, local main `2ab29034`, daemon running.
- Bun 1.3.2.
- The station that surfaced all of this:
  `~/dev/ai-sharing/brian-setup/tend/stations/toolwrights/` (uncommitted),
  symlinked into `~/.config/tend/stations/toolwrights`.
- Byte counts above came from `buildStationViewModule` directly; the probe
  files were temporary and have been removed.

## Outcome — 2026-08-16

Both findings are validated on main.

C-soft is chosen: the shared authoring tree remains, while the view entry has
a build-time fence that makes the browser/daemon boundary enforceable.

Finding 1 is answered by the chain-naming fence in `buildStationViewModule`.
Finding 2 is answered by Node types in the editor contract, `bun run
install-types <configDir>`, and boot-time best-effort installation.

1. **`node:path`.** Refuse all `node:` imports, including `node:path`; a
   browser polyfill is not part of the view contract.
2. **`onResolve` errors.** Throwing from `onResolve` is verified to survive
   `describeViewBuildFailure`.
3. **The byte cap.** It no longer masks builtins: the fence refuses them
   before bundling reaches the cap.
4. **The command.** `bun run install-types <configDir>` is now a real command.
5. **Module splitting.** The workaround is retired in spirit: the fence makes
   purity checkable, and a `view/` / `daemon/` layout convention remains
   optional future work.
