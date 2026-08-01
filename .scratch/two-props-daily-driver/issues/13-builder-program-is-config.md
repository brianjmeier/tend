# 13 — The Context Builder's program is user configuration

Type: task
Status: resolved

## Question

Close the one hole in "no feature gets a special Tend code path because it
appears in Brian's setup" (found + confirmed by Brian 2026-08-01): the shipped
daemon compiles in his Pi profile as the Context Builder's program.

Two offenders:

- `src/daemon-sidecar.ts:5` — `import { createPiPersonalSubscriptionContextBuilderAdapter }
  from "../examples/profiles/pi-personal-subscription/profile"` (core → examples,
  the only such import in the tree).
- `src/context-builder.ts:43` — `export const piContextBuilderAdapter:
  ProgramLaunchAdapter` living IN CORE as the default for `createContextBuilderSession`.

## Spec (directional — design the details in-ticket)

- The builder's `ProgramLaunchAdapter` comes from **trusted user code in the
  profiles directory** (the already-sanctioned import root beside contexts,
  `~/.config/tend/profiles/`), loaded with the same bundling machinery contexts
  use (`src/context-module.ts`) — e.g. a conventional module
  `profiles/context-builder/` default-exporting the adapter (exact convention:
  decide in-ticket; prefer a conventional path over a new settings key unless
  something forces one).
- **Absent config = honestly unavailable.** No compiled-in fallback (Brian's
  standing rule: no legacy coddling, and the doctrine this ticket enforces).
  "Create context" surfaces a clear issue telling the user to install a builder
  profile; the daemon runs fine otherwise.
- The Pi personal-subscription adapter moves wholly into
  `examples/profiles/pi-personal-subscription/` (it mostly already lives
  there) and becomes purely copyable material; `piContextBuilderAdapter`
  leaves core.
- **Doctrine ratchet:** add a test pinning that nothing under `src/` (or
  `ui/src/`, `src-tauri/src/`) imports from `examples/` — so this class of
  hole cannot reopen silently.
- Live install note: Brian's machine needs the profile copied into
  `~/.config/tend/profiles/` before the next installed build, or Create
  context goes honestly unavailable — call it out in HANDOFF for the next
  install round.

## Tests

Daemon starts with no builder profile → builder unavailable with the honest
message (verbatim in the report for veto) · with a temp-dir profile module →
builder session launches through it · the moved example profile still builds
via the examples typecheck · the no-examples-imports ratchet · existing
context-builder prompt tests untouched.

## Answer

**Resolved 2026-08-01** — `aecb3711` (the program becomes user configuration),
`5fe491dd` (the doctrine ratchet). 899 bun / 0 fail, `bun run check-types`
clean on all three projects, `bun run build:sidecar` builds a daemon that no
longer needs `examples/` to exist. No Rust touched.

**The convention.** `<profiles>/context-builder/tend.builder.ts`, where
`<profiles>` is `dirname(contextsDirectory)/profiles` — derived, no settings
key, because that directory already *is* the import root ticket 11 sanctioned
(`../../profiles/<name>/<file>` from a context) and a key would be a second
answer to a settled question. The entry default-exports the
`ProgramLaunchAdapter`, or a function handed the same `ContextEnvironment` a
context factory receives — the two forms `tend.context.ts` already has, for the
same reason: the Pi example needs `stateDirectory` to place the conversation
and must not guess a platform home. Loaded with `context-module.ts`'s bundler,
so `tend`/`effect` are synthesized and a relative import into a sibling profile
works from a builder module exactly as it does from a context.

`examples/profiles/context-builder/` is the copyable material, and the install
is one line:

```sh
cp -R examples/profiles/context-builder ~/.config/tend/profiles/
```

Its entry reaches `../pi-personal-subscription/profile` — the same relative
import a context uses for the same file — and Brian's installed copy of that
profile is byte-identical to the repo's and already exports
`createPiPersonalSubscriptionContextBuilderAdapter`, so nothing else is owed.
`examples/profiles/context-builder/tend.builder.test.ts` loads the example
*through Tend's own loader* with `examples/profiles` standing in for the
installed directory, so the layout cannot drift from what the daemon reads.

**Resolution timing: per builder start, not at boot.** The reuse path returns
before the load, so an existing builder session pays nothing, and an
installation that had no profile when the daemon came up grows one the moment
the directory is filled — no restart. That is what makes the honest
unavailability recoverable rather than a state you have to bounce the daemon
out of.

**Absence and breakage are two sentences, not one.** Two new
`SESSION_OPERATION_WIRE_MESSAGES` codes — `context-builder-unavailable` ("No
Context Builder program is installed.") and `context-builder-load-failed` ("The
Context Builder program could not be loaded.") — with the person-facing copy in
`ui/src/daemon-rpc.ts`, where failed-mutation copy already lives. The renderer
needed no change: the builder's failure banner already shows the safe message
and offers Retry. The daemon prints the bundler's own sentence (file, line,
symbol) on its output, and serves everything else normally — `/v1/health` is
200 with no builder installed.

**Both offenders gone.** `daemon-sidecar.ts` passes no adapter at all;
`piContextBuilderAdapter` is deleted rather than relocated (it was the naive
`pi <prompt>` launch the example profile has a better version of; keeping it
anywhere would be the coddling this ticket exists to end). The
`contextBuilderAdapter` option stays on `runtime.ts`/`daemon.ts` as a test seam
— documented as one — because most of what there is to say about a builder
session is about the session.

**Ratchet.** `src/core-imports.test.ts` scans every non-test file under `src/`,
`ui/src/`, `src-tauri/src/` for import specifiers resolving into `examples/`
(TS forms plus `include_str!`/`include_bytes!`). ~30 ms. Verified red against
the pre-13 tree by putting the sidecar's import back — it fails naming the file
and the specifier — and a second test feeds the regex that exact line plus the
`import()`/`require()` shapes so a regex that stopped matching cannot leave the
sweep passing forever. Test files are deliberately exempt: `daemon.test.ts`
reads the example wire client to prove both halves of the protocol agree.

**Judgment calls inside the spec** (no new decisions; recorded for the record):

1. The entry filename is `tend.builder.ts` beside the directory name
   `context-builder`, mirroring `tend.context.ts` rather than restating
   "context-builder" twice in one path.
2. A builder module whose `launch` *throws* is reported as
   `context-builder-load-failed` too — it is the same program failing at the
   same job, and points at the same directory to fix.
3. `docs/context-storage-seam.md`'s known-ugly row for `daemon-sidecar.ts:4` is
   struck through and marked closed, pointing at the ratchet.

## Comments

**2026-08-01, chartered by Brian:** "yes, add ticket 13 and close that hole" —
after the audit showed core otherwise grep-clean of his context vocabulary
(no id branching anywhere; watcher words live in author code; examples never
loaded by the daemon; the one doc-comment example noted and accepted).
