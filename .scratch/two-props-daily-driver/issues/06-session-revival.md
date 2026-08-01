# 06 — Sessions survive restarts (revive verb)

Type: task
Status: resolved

## Question

Make a dead session recoverable: persist the launch, add a `revive` verb, and
put a Revive action on the card — so a reboot is a two-click recovery instead
of a dead end.

## Spec

- **Persist the resolved launch at create.** `SessionRecordSchema`
  (`src/session-registry.ts:18`) gains optional
  `launch: {executable, args, cwd?, env?}` captured from `resolvedLaunch` in
  `create` (`src/session-service.ts:427-446`), **pre-capability-env**. Old
  records decode (field optional); old daemons can't read new registries
  (accepted — note in commit). Extend `registriesEqual` with a launch compare.
- **New verb `revive` on `SessionApi`** (`src/session.ts:359`) — same tend
  session id, same `zellijSessionId`. Semantics: idempotent if alive; archived
  or launch-less → new wire code `session-revive-unavailable`
  (`SESSION_OPERATION_WIRE_MESSAGES`, flows to renderer automatically); clears
  any Zellij corpse via new **optional** transport verb `remove`
  (`zellij delete-session`, best-effort, ssh-aware like `close`) then
  re-creates exactly as create does (capability re-mint via `prepare` when
  `runsOnThisMachine`, cwd ?? repositoryPath, transportTimeout). Under the same
  semaphore. No `isContextActive` gate (no author code runs; reviving under a
  broken context is a feature).
- **Why no context hook:** `onSessionCreate` is contractually not re-callable
  (`src/context.ts:264-269`); an opt-in `onSessionRevive` contradicts
  "everything is persistent". Core revives alone from the persisted launch.
  No new "exited" lifecycle — revive-from-record makes the distinction moot;
  `zellij.ts:421` keeps filtering EXITED.
- **Wire:** `POST /v1/sessions/revive` (three-way arm beside archive/restore in
  `daemon-host.ts:1310-1327`) + **`src-tauri/src/uds.rs` allowlist arm**
  (`validate_request` ~:237 — the known shipped-bug hotspot, add fixture) +
  `daemon-client.ts`, `ui/src/client.ts` port + fake, `tauri-client.ts`
  (`mutateSession` path union), `revivable?: true` on
  `SessionView`/`CanvasSession`/decoders (`model.ts`, `canvas-stream.ts`) so
  the 64 legacy launch-less records never show a lying button. Snapshot
  equality must include it so revives re-publish.
- **UI:** "Revive" action on the session card, shown iff
  `lifecycle === "missing" && revivable` (card-local pending/error, rename
  pattern — NOT the sessionMutationCoordinator; `ui/src/App.tsx:423+`).
  Snapshot flip to `alive` re-enables everything else on its own.
- **F-2 re-hydration: persist nothing extra** — daemon restart already
  self-heals (setup re-runs, reconcile re-lists Zellij, capabilities re-mint);
  statuses/activities are live claims that would be lies.
- **Not doing:** auto-revive on boot; Zellij-native resurrection (stale
  serialized layout, untestable via fake transports); backfilling legacy
  records.

## Tests

session-registry round-trip/legacy · session-service revive matrix (idempotent
/ archived / legacy / remove-fails / create-fails-record-intact / ssh no local
capability / adapter-gone) · runtime end-to-end (missing → revive → alive,
snapshot revision advances) · daemon route + invalid body · zellij `remove`
(local + ssh forms) · uds fixture · App card tests (button visibility, error
line) · canvas-stream/tauri-client decoders. Manual smoke: `pkill -9 zellij`,
press Revive, take over. Verify `zellij delete-session` behavior on an EXITED
corpse against real zellij during implementation.

## Answer

Shipped in `12835303` — one commit, because the layers do not type-check apart.

**What shipped.** `SessionRecord` gained optional
`launch: {executable, args, cwd?, env?}`, captured in `create` from
`resolvedLaunch` **before** the capability variable is applied, with a launch
compare added to `registriesEqual`. `SessionApi` gained `revive`: same session
id, same `zellijSessionId`, idempotent while alive, `session-revive-unavailable`
("The session cannot be revived.") for archived or launch-less records, corpse
cleared through the new optional transport verb `remove`
(`zellij delete-session`, ssh-aware like `close`, best-effort), then re-created
with the capability re-minted. It writes nothing to the registry. `SessionView`,
`CanvasSession` and both renderer decoders carry `revivable?: true`, included in
snapshot equality. `POST /v1/sessions/revive` runs through `daemon-host`, the
`uds.rs` allowlist arm (with fixture), `daemon-client`, `tauri-client` and the
fake. The card shows Revive iff `lifecycle === "missing" && revivable`, with
card-local pending/error state on the rename pattern.

**Two deviations from the spec, both noted for Brian.**

1. *Adapter-gone refuses.* The spec's test matrix names the case without saying
   what it should do. `create` and `restore` both refuse a session whose program
   adapter this daemon no longer has, so `revive` refuses too, with their code
   (`session-preparation-failed`). Reviving anyway would trade a session that is
   merely stopped for one that cannot be archived cleanly.
2. *`session-revive-unavailable` answers 503, not 400.* It falls in
   `daemon-host`'s default bucket, beside `session-preparation-failed`. No code
   was written to place it; 400 is defensible (the state forbids it, the request
   is well-formed) and is a one-line change if Brian prefers it.

**The outside assumption, verified against zellij 0.44.3 on this machine** —
and it was stronger than the spec assumed. `delete-session` on an EXITED corpse
exits 0 and removes it; on an unknown name exits 2 ("not found"); on a *running*
session exits 1 and refuses ("use --force"), so a revive can never kill a live
session. Critically: `attach --create-background` over a corpse **exits 0 and
resurrects the serialized layout with the pane `start_suspended`** — the program
never runs. So `remove` is load-bearing, not hygiene: without it a revive would
succeed silently and start nothing.

**Gates.** `bun test` 835 pass / 0 fail (baseline 814, +21). `bun run
check-types` clean. `bun run build:sidecar && bun run build` clean. `cargo test`
97 passed / 0 failed.

**Still owed:** the live smoke (`pkill -9 zellij`, press Revive in the installed
app, take over) at the next install round. Code and tests only, per the ticket.

## Comments

**2026-08-01, Brian's veto round (all four questions decided):**

1. Adapter-gone refusal: KEPT (after the "why would a session lose its
   adapter" explainer — a session whose managing context is gone shouldn't
   restart under a daemon that can't clean it up).
2. `session-revive-unavailable` now answers **400**, not 503 (joined the
   client-error group in daemon-host's SessionOperationError arm).
3. The legacy-narrating card string is gone — "we don't care about legacy
   stuff, the product is not being used; account for the new way and we will
   migrate configuration." Now reads: "This session cannot be revived. Start a
   new session instead." Standing preference recorded: no backwards-compat
   coddling while Tend is pre-use; migrate forward.
4. Archiving keeps the launch: CONFIRMED — restore → revive works.
