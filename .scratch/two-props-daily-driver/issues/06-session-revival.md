# 06 — Sessions survive restarts (revive verb)

Type: task
Status: open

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
