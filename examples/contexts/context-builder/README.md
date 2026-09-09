# Context builder

A context whose sessions build contexts: an ordinary, takeable Pi session
with shipped guidance interviews you, copies a template into a draft
directory as ordinary source, previews it with the bundler, and activates it
through `tend.contexts.load`. Copy this directory; it is yours. The app
copies it for you: Settings › Contexts › New context… (also the empty Home's
verb and ⌘K's 'Add a context…') takes this directory's path and installs it
under the contexts directory through the daemon's `contexts.load` — a copy,
never a link; it refuses over an existing directory — then opens its page.

## Configure

`tend.context.ts` reads two paths and refuses to guess either:

- `TEND_CONTEXT_TEMPLATES` — a directory whose subdirectories holding
  `tend.context.ts` are the templates. Point it at the shipped
  `examples/contexts` (or your own contexts directory). Unset, the builder
  offers no templates and its region says so.
- `TEND_CONTEXT_DRAFTS` — where drafts are written, one directory per id.
  Defaults to `~/.local/state/tend/context-drafts`; never inside the
  contexts root the daemon watches. A draft that imports `@ui/…` resolves it
  against the `ui` directory beside the drafts root — the daemon's rule for
  a directory at that depth — so point this beside your shared `ui` when
  drafts use it.

Edit the constants in the default export when you would rather not use the
environment. `contextBuilderContext({ … })` also takes `compiler` to replace
the preview.

## Actions

| Action | Who | What it does |
| --- | --- | --- |
| `start` | you | Spawns the builder conversation (`pi({ guidance })`, `./guidance.ts`) with the drafts root as its working directory. |
| `listTemplates` | you, its agents | The templates as rows: id, the title the entry's `defineContext` declares, README's first line. |
| `create({ id, template, title? })` | you, its agents | Copies the template to `<drafts>/<id>` through a staged rename, rewrites the literal `id: "…"` (and the title) inside the entry's `defineContext({ … })` — a card word earlier in the file is left alone. Refuses a malformed id, an unknown template and an existing draft. |
| `preview({ id })` | you, its agents | Runs Bun's bundler in a bounded child with the daemon's fences: the entry for the daemon target with `tend`, `tend/terminals` and `tend/agents` external and `tend/testing` refused; the view for the browser with React, the icons and `tend/kit` external, `node:`, bare builtins and the daemon SDK refused anywhere in its graph, `@ui/…` resolved against the shared ui roots, and the served size bound. A failure is answered as `{ status: "failed", detail }`, never thrown. |
| `activate({ id, requestId? })` | you, its agents | On the first attempt, checks the declared id and preview, saves the request, then calls `tend.contexts.load` with local source and operation `create`. Later calls recover the saved request **before reading or compiling today's source**, including after edits or restart. An explicit saved `requestId` recovers that historical attempt, even after discard; an explicit initial id is also accepted. A confirmed active draft is not republished; explicit recovery returns its full saved receipt. |
| `startNewAttempt({ id })` | you only | Checks and previews today's draft, then saves and dispatches a new `create` request. Older requests remain in history and may still be pending; this does not cancel them, clear their reservations, or infer a `replace`. The daemon may refuse a reserved or occupied destination. |
| `discard({ id })` | you, its agents | Removes draft files and their row. Publication history remains recoverable; discard neither cancels publication nor removes an activated context. |

Publication intent and full receipts live in `<drafts>/.builder/publications.sqlite`,
outside every draft directory passed to `contexts.load`. Each intent commits
before dispatch. A separate SQLite lock serializes publication and discard
across actions and activations and releases on process death. No database
transaction containing publication history stays open across a load call.
The history retains at most 128 attempts and refuses another before dispatch;
it never evicts an old recovery identity, including on discard. Do not remove
this state directory while an outcome is unconfirmed.

The SDK's plain errors do not prove whether a request was admitted or refused
permanently. The builder therefore calls every rejected outcome **unconfirmed**
and saves its sentence. Retry keeps the original request and inputs; a source
edit never silently abandons it. If correction needs a different request,
the user explicitly chooses **Start new attempt**. Every old request remains
selectable through **Recover** in Publication history or `activate({ id,
requestId })`. A recovered receipt describes the daemon's original capture,
not necessarily the draft's current bytes. A pre-dispatch intent may have
reached no daemon at all; replay then lets the daemon perform its ordinary
admission under that same identity.

## What the region says

Templates and drafts are rows. A draft's word is what the builder actually
established: `written` (copied, nothing run), `compiles`, `compile failed`,
`active` (a receipt came back), `publication unconfirmed`. Chips carry the id, the
template and the receipt's view fact — `view built`, `view failed`, `no
view` — because activation and a working view are two different facts. A
failed draft is a banner row with the bundler's or the daemon's sentence and
a Retry. Verbs sit in the row's hover slot; on a phone, use the builder
conversation or the titled actions in ⌘K.

## Honest limits

- The preview is Bun's bundler run as a child `bun` from PATH (configure
  `compiler` to change that) with the daemon's fences mirrored in
  `compile.ts`, each table naming its source in the daemon. It is not the
  daemon's own compiler: that is reachable from a copied context only once
  CA-03 ships its preview harness and documented command, which is where
  `compiler` will plug in. What the mirror leaves out: the styles pipeline,
  and the full import chain in a refusal — here a refusal names the
  importing file and the specifier. The daemon compiles the captured source
  again inside `tend.contexts.load` and reports the view in the receipt.
  The receipt is the authority.
- `tend.contexts.load` currently accepts local source only and enumerates
  source trees on macOS arm64; on Linux it refuses with "Source tree
  enumeration is unverified on this platform". The builder reports that
  refusal as the draft's activation failure. The tests here drive activation
  through a fake `contexts.load`.
- A template whose `defineContext` names its id another way (a constant,
  as the shipped `pr-reviewers` does) is copied byte for byte; the answer's
  `declaredId` is null, and `activate` refuses until the entry declares the
  draft's id. The readers look at the first `id:` and `title:` after the
  `defineContext(` call — a context that declares an action before its own
  title would be read wrong; the shipped set does not.
