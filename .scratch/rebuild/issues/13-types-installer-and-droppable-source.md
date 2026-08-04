# 13 — The types installer and droppable source

Status: resolved
Blocked by: 12
Plan: §12 (install-context-types), §9 (the deal)

The editor contract and the shadcn distribution model.

## What must be true

- `install-context-types` writes a tsconfig and vendored declarations
  for `tend`, `tend/ui`, `tend/terminals` into the config dir so
  editors typecheck context files against exactly what the daemon
  serves. Carried as a test per §12. (Runs against the real
  `~/.config/tend/` only at cutover.)
- The copy-component affordance: ask the app to copy any default
  component's source into your configuration; Tend never writes there
  unprompted; copying is the act — no scaffolds.
- The same deal covers the shipped terminal adapters.

## Answer

**The vendoring mechanism is generation, not maintenance**
(`src/install-context-types.ts`): the declarations are emitted from the
daemon's own module sources by the TypeScript compiler at install time
(`declaration` + `emitDeclarationOnly` over the three entries; the
compiler pulls the in-repo closure — command schema, canvas types, wire
vocabulary — and the output mirrors the repo layout so emitted relative
imports keep resolving). Chosen over hand-maintained d.ts pinned by
test because generation has no second copy of the truth to pin — drift
is impossible by construction, where the pin test would only be as
strong as its own assertions. The honest cost: installing needs the
repo (sources + node_modules), which the cutover has because the
cutover runs from it.

- `tend/ui`'s declarations name React types, so the repo's
  `@types/react`, `@types/react-dom` and `csstype` are copied in beside
  them and mapped by path — a view file typechecks with real React
  types, not a stub.
- The written `tsconfig.json` maps exactly `tend`, `tend/terminals`,
  `tend/ui` (plus the React trio) and includes `contexts/**`. Ambient
  runtime types are deliberately absent (`types: []`): the served
  modules are the contract; Bun's globals in userland context code are
  the author's own choice to configure.
- The directory is always a parameter; `types/` and `tsconfig.json`
  are the installer's artifacts, regenerated whole on every run; a
  missing directory is refused speakably. Nothing knows `~/.config/tend`.
- Carried as §12 demands: the test installs into a temp dir, writes a
  real `tend.context.ts` + `tend.view.tsx`, and drives a real
  TypeScript program over the installed tsconfig — clean on the served
  surfaces, and an unserved import (`activateHyperdrive` from `tend`,
  `SecretButton` from `tend/ui`) is named in the diagnostic.

**The copy machinery** (`src/droppable-source.ts`): a catalog of the
names a user may ask for — `tend/ui` → `tend-ui.tsx`, `tend/terminals`
→ `terminals.ts` — and `copyDefaultSource(name, targetDirectory)`
writes the real file into the given directory. One transformation rides
the copy and it is fidelity, not scaffolding: inside the repo these
files import neighbors by private relative paths (`./index`,
`./client`, `./controls`), but the module the user was served knows
those names as `tend` and `tend/ui` — a copy keeping the private paths
would be broken in every destination. The catalog pins each specifier's
public name (`tend/ui` grew `IconActionButton` and re-exported its
canvas types so every rewrite lands on a served name); a pinned rewrite
that no longer matches the source refuses loudly as catalog drift, and
the test proves a copy imports nothing relative. Refusals: unknown
names (naming the known ones), a missing target directory (not
created — no scaffolds), an existing file (what you copied, you own —
never overwritten).

- A copied `tend-ui.tsx` builds in a bare context with no install step:
  the view runtime serves exactly the five `lucide-react` exports the
  design system imports (`Archive`, `Check`, `Pencil`, `Play`, `X`),
  pinned both to that import and to the real namespace. Widening that
  surface to all of lucide, or replacing the imports with vendored SVG
  source, remains the templates arc's call.
- **No affordance was wired** — new chrome is Brian's veto. Where it
  could live, for his call: the natural seat is the app side, next to
  the settings dialog (a quiet "copy source…" action listing the
  catalog), or as the Context Builder's tool once ticket 19 lands —
  the machinery is a plain function either could call through a future
  procedure route.

Gates after the arc-C repair pass: 406 bun / 0 fail · tsc clean ·
sidecar + app build · 62 cargo / 0 fail.

## Amendment 02 closure (2026-08-03)

The generated declaration path absorbed the amendment without a second
contract to maintain: the strict canvas context now carries required
`pendingVersion`, and the client port carries the exact reload receipt used
by the renderer handoff. The installer tests regenerated declarations in a
temporary directory and typechecked a real context + view against them;
the implementation never read or wrote `~/.config/tend`.

The added global reload chrome does not change the droppable-source catalog
or copy machinery. `tend/ui` keeps its existing authored-view surface and
the bounded reload fallback reuses `DefaultContextView` plus the already
approved view-failure line—no new component source or user-visible sentence
was introduced.

Amendment implementation gates: 465 Bun / 0 fail (1,430 expectations) ·
both TypeScript projects clean · sidecar + app build clean (the existing
large-chunk warning remains) · 62 Cargo / 0 fail. Final simplify and
independent adversarial review are still pending; this does not declare
arc C closed.

## Independent GO-review repair (2026-08-03)

The second-review repair changes no installed declaration, droppable-source
catalog, authored `tend/ui` export, or copy-source behavior. The renderer's
hidden-target acknowledgement remains app-internal and preserves the exact
`TendReloadReceipt` contract already generated and checked here. Both
TypeScript projects, installer/droppable-source tests, sidecar build, and UI
production build are green; the implementation did not read or write
`~/.config/tend`.

Ticket 13 and Arc C remain open pending the fresh simplification, independent
re-review, root gate record, and explicit-path commit.

## Final-review retirement-contract repair (2026-08-04)

Brian's approved retirable-spawn contract changes the generated `tend`
declaration at its source: `Terminal.spawn` now returns the exported
`RetirableTerminalSpawn` operation (`result` plus idempotent `retire`). The
installer fixture implements that operation and carries a compile-time
`@ts-expect-error` pin proving the retired Promise-only adapter shape is no
longer assignable. The declarations are still generated rather than maintained
by hand.

The `tend/terminals` droppable source is likewise still the real shipped file.
Its shared retirement state machine is copied whole, imports only the public
`tend` contract, and the existing copied-source TypeScript program proves both
zellij and tmux clean under the generated declarations. No catalog, target
name, copy affordance, or visible product sentence changed. The implementation
did not read or write `~/.config/tend/`.

## Final GO-review shipped-adapter verification repair (2026-08-04, uncommitted)

The copied/shipped zellij and tmux implementations now fail retirement closed.
zellij recognizes only an exit 0 listing that omits the identity or the exact
exit-1 `No active zellij sessions found.` contract; a listed exited corpse is
not absence. tmux recognizes only
`has-session` exit 0 as present and exit 1 as absent. Cleanup rejection is
retained while independent verification runs: explicit absence may recover it,
but a live session, exit 2 permission failure, command exception, or transport
failure rejects with the actual failure. SessionHost's existing five-second
operation ownership still bounds hangs and its complete stop/late-
materialization matrix remains green.

The public `RetirableTerminalSpawn` declaration and copied-source surface are
unchanged. No catalog entry, target name, installer behavior, copy affordance,
visible/title/ARIA/tooltip text, or approved terminal timeout sentence changed.
Ticket status remains resolved for implementation; Arc C remains IN FLIGHT
pending fresh simplification, independent review, and root gate.

## Zero-finding review repair (2026-08-04, uncommitted)

The generated client declaration now carries the exact reload target as
`reloadContext(contextId, expectedFingerprint, signal?)`; the same source still
drives installed types, so no hand-maintained declaration was added. Durable
retain/ack state is daemon-internal and does not widen `tend`, `tend/ui`, or
`tend/terminals`. The droppable-source catalog, target filenames, copy
machinery, and copied public sources are unchanged. No install or copy ran
against `~/.config/tend/`. Ticket status remains resolved for implementation;
Arc C remains IN FLIGHT pending the root gate and fresh independent review.

## Final zero-review atomic receipt repair (2026-08-04, uncommitted)

Atomic retained reload receipts are daemon-internal RPC/StateWriter mechanics.
The narrow execution context is not SDK input, and no generated declaration,
installed `tend`, `tend/ui`, or `tend/terminals` surface, droppable-source
catalog, target filename, copy affordance, route, or product sentence changed.
No install or copy ran against `~/.config/tend/`. Ticket status remains
resolved for implementation; Arc C remains IN FLIGHT pending mandatory
simplification, independent review, and the root gate.

## Arc C root gate closure (2026-08-04)

The mandatory simplification and fresh independent review closed at zero MUST,
zero SHOULD, and zero NOTE. Root independently passed the generated-declaration
and copied-source coverage within the 591-test Bun suite, both TypeScript
projects, both production builds, 63 Cargo tests, diff/copy audits, and the
real-browser smoke. No live config install or copy occurred. The authoritative
evidence is `../gate-arc-c.md`. Ticket 13 and Arc C are resolved.
