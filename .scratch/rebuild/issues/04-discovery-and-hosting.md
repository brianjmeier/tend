# 04 — Discovery, fingerprint, hot reload

Status: resolved
Blocked by: 03
Plan: §6 (discovery + reload), §11 (identity declared; failed reload
keeps last working), §7 (frame kinds)

Hosting: the daemon discovers context dirs, builds and validates them,
activates, watches, and hot-reloads — all machinery, never authored.

## What must be true

- Contexts are direct child dirs of the contexts root holding
  `tend.context.ts`, one level deep. The root is a daemon parameter;
  tests use temp dirs; the default is `~/.config/tend/contexts/` but
  nothing touches it until cutover (18).
- Fingerprint: content hash of every file in the dir; dot-files and
  `.bak` names skipped; dot-dirs and `.bak` dirs skipped whole.
- A change rebuilds and validates before activating; a failed reload
  keeps the last working version and frames the error.
- The build resolves `tend` and `tend/terminals` to the daemon's own
  built-in modules; no install step.
- The file's top level runs once per activation (boot, passing rebuild,
  code arriving).
- Duplicate ids: neither activates; running keeps running; labeled
  frame naming both dirs; never-running shows once, framed.
- Identity is declared: moving/renaming a dir changes nothing; changing
  the id removes one context and adds another. Removal stops code,
  keeps sessions, wears `context-unavailable`.
- View-only changes are noted for 12 (rebundle without reactivation);
  here a `tend.view.tsx` edit must at least not reactivate the context.

## Notes

Salvage: the discovery/fingerprint walk exists in the archive — copy,
trim, own.

## Answer

Landed as `src/context-discovery.ts` (walk + two fingerprints per dir),
`src/context-build.ts` (bundle + evaluate + validate), and
`src/context-hosting.ts` (the reconcile pass). 33 new tests.

How it works, in one breath: a single-flight `tick()` walks the root,
fingerprints every directory (mtimeNs+size stamp cache, salvaged from
the archive; a file that vanishes mid-walk is an editor mid-save and
waits for the next pass), rebuilds what changed, computes the desired
world *purely* (entries + activation actions), writes the document in
one honest update, and only then moves loops — so a first run always
finds its region standing. Brian's two rulings are implemented:
`reload-failing` carries a failed reload beside the still-running last
version, and a directory that has never built shows as a
directory-titled region (`dir:<name>`, display-only).

Builder decisions:

- The `tend` module resolves via the archive's globalThis-symbol
  injection — the bundle shares the daemon's own SDK, identical under
  `bun run` and the compiled binary; `registerBuiltinModule` waits for
  `tend/terminals` (07).
- Two fingerprints from one walk: `whole` (any change) and `activation`
  (everything but `tend.view.tsx`) — the §6 view-only rule, refined to
  the real import graph when views land (12).
- Condition ownership is split by kind: the reconciler owns
  `duplicate-id` / `reload-failing` / `context-unavailable`; the loop
  host owns `loop-failing`; each writer replaces only its own kinds.
- A collision freezes upgrades: the running claimant keeps its version
  until the collision ends.
- Scaffolding, marked in-code: ssh-machine contexts refuse activation
  with the reason named until 17 hosts them.
- After Brian's silent-failure challenge: no swallowed catches — ENOENT
  narrowed everywhere, the stream race is a flag not a catch, reconcile
  failures crash loudly where the probe can see them, and hosting stop()
  drains every loop before the writer may close.

Gates: 450 bun / 0 fail · tsc clean · both builds · 67 cargo / 0 fail.
