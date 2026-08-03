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

- Known limit, recorded: a copied `tend-ui.tsx` still imports
  `lucide-react` for its icons, which a context directory cannot
  resolve — the icon dependency needs an answer (vendor the five icons
  as source? serve lucide through the view runtime?) before a copied
  design system builds in userland. Decision deferred to the template
  arc, where the workers proof will hit it for real.
- **No affordance was wired** — new chrome is Brian's veto. Where it
  could live, for his call: the natural seat is the app side, next to
  the settings dialog (a quiet "copy source…" action listing the
  catalog), or as the Context Builder's tool once ticket 19 lands —
  the machinery is a plain function either could call through a future
  procedure route.

Gates: 393 bun / 0 fail · tsc clean · sidecar + app build · cargo not
runnable this session (no Rust touched; last verified 61 / 0).
