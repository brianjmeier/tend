# 13 — The Context Builder's program is user configuration

Type: task
Status: open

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

## Comments

**2026-08-01, chartered by Brian:** "yes, add ticket 13 and close that hole" —
after the audit showed core otherwise grep-clean of his context vocabulary
(no id branching anywhere; watcher words live in author code; examples never
loaded by the daemon; the one doc-comment example noted and accepted).
