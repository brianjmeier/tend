# IH-03 — `--prepare`, the `.before-` slot and `tend rollback` for both machines (S7)

ID: IH-03
Status: done
Type: task
Created: 2026-10-08
Priority: high — ships before the updater (IH-04b): no install without rollback and the downgrade guard
Blocked by: none (serialize its `daemon-sidecar.ts` and `machine-provisioner.ts` edits after IH-01 merges)
Spec: [install-handover](../spec.md) §2.4, §2.5

## Why

The old build refuses the state document as soon as the new one *saves*:
every save stamps the writer build (`apps/daemon/src/state/state-writer.ts:109`
→ `state-document-store.ts:79-85`) and restore refuses a newer writer
regardless of schema (`state-document-version.ts:478-487`, thrown by the
store at `:131-134`, deliberately — consulting an older generation would
fork what the newer build recorded). `openStateDocumentFile` drops the
file's `writtenBy` (`:88-95, 160-166`), and the first commit lands before
`ready` (`daemon-sidecar.ts:316, 385, 757`). Today rollback is "restore the
json by hand", and a rolled-back Mac judges dev-brian `remote-newer`
(`machine-provisioner.ts:1183-1215`) while the old remote build would refuse
its own newer document and crash-loop. A migration rung that refuses is
discovered only after the swap.

## What

- `tend-daemon --prepare --state-directory <dir>` dry-runs the state
  migration on a copy and exits 0, or exits 1 with the refusing sentence —
  touching nothing. `tend-daemon --build-id` prints the build id.
- Every daemon's store keeps `state-document.json.before-<writtenBy>`, the
  raw bytes of the document as another build last wrote them, taken at open.
- `tend rollback` returns the Mac to `installs/previous/Tend.app` and the
  kept document, writes the downgrade choice for every remote that is newer,
  and the downgrade transaction restores each remote's own slot — no `ssh`.
  It prints what will be lost and asks for `--yes`.

## How

- `apps/daemon/src/bootstrap/daemon-prepare.ts` (new entry), dispatched in
  `daemon-sidecar.ts` **before** the lock (`:295`), the rename migration
  (`:316`) and the artifact capture (`:287`) — none of which a dry run may
  do: copy `state-document.json` to a private temp (0600), `restoreStateDocument`
  it with this build's id (`state-document-version.ts`), exit 0; on
  `StateDocumentNewerError` or a rung failure exit 1 with the message on
  stderr. `--build-id` prints `TEND_BUILD_ID` and exits 0. Filesystem and
  clock injected as in the sidecar.
- `.before-` slot: `restoreStateDocument` returns `writtenBy`; `openStateDocumentFile`
  (`state-document-store.ts:88-166`), when `writtenBy !== options.buildId`,
  copies the **raw on-disk bytes** to `state-document.json.before-<writtenBy>`
  (own inode, synced, same temp+rename discipline as the generations) and
  deletes older `.before-*` slots. Applies on the Mac and on remotes alike
  (same module). The refusal at `:131-134` is unchanged.
- `tend rollback` (`apps/cli`): (1) `launchctl bootout gui/$UID/dev.michiadas.tend.daemon`
  and wait until `launchctl print` no longer lists the job (bootout returns
  before the job is gone); (2) set `state-document.json.1-3` aside as
  `.rolled-back-<build id>.N`, rename the `.before-<target>` slot over
  `state-document.json` (the newer file aside as `.rolled-back-<build id>`);
  (3) move `<state>/installs/previous/Tend.app` back to `/Applications/Tend.app`
  by path (never `open -b`; the current bundle goes to
  `installs/rolled-back/`); (4) for every machine in
  `remote-station-ownership-v1.json` whose last `hello` build is newer than
  the target, write the downgrade choice equal to that remote's **current**
  build id (`remote-downgrade-choice.ts:15`; `judgeRemoteBuild` matches
  `chosen === remoteBuildId`, `machine-provisioner.ts:1197`); (5) `launchctl
  bootstrap`, `open /Applications/Tend.app` by path. Before (1) it prints the
  target build, the documents' revisions and "conversations since <stamp>
  will be lost" and requires `--yes`. Shell-outs through an injected runner.
- Downgrade transaction (`machine-provisioner.ts:2286-2320`, the
  `retireHeldDaemon` path, under the provision lock, before starting the old
  generation): if the remote document's `writtenBy` is newer than the target
  build and `.before-<that writtenBy>` exists, rename it over the document
  and set the remote's `.1-3` aside; else no-op (idempotent). Edges to
  state in the CLI's words: the choice is consumed before converging
  (`:1197-1212`), so a failed downgrade spends it and a second `tend
  rollback` rewrites it; an unreachable remote keeps its choice.
- Words: `daemon-crashed` already names the log; `SettingsPage` (IH-04d) adds
  `alpha.85 is kept: tend rollback`.

## Tests

- `daemon-prepare.test.ts` (new, beside `daemon-sidecar.test.ts`): a
  document one schema behind → exit 0 and the real file's bytes unchanged
  (assert by digest); a document written by a newer build → exit 1 with the
  `StateDocumentNewerError` sentence; a rung that throws (injected ladder) →
  exit 1; no lock file, no `station-pins`, no log line is created.
- `state-document-store` tests (add `state-document-store.test.ts` beside the
  module if absent; `state-writer.test.ts` covers the writer): opening a
  file written by another build creates `.before-<that build>` with
  byte-identical contents and a distinct inode; opening a file written by
  this build creates nothing; an older `.before-*` is removed when a new one
  is taken; the slot survives the next three commits (generations rotate,
  the slot does not).
- `apps/cli/src/cli.test.ts`: `rollback` with an injected runner and fs
  performs the five steps in order, waits for `print` to drop the job,
  writes the downgrade choice only for machines whose last hello is newer,
  refuses without `--yes`, and prints the loss sentence.
- `machine-provisioner.test.ts`: the downgrade transaction restores the
  remote slot when `writtenBy` is newer than the target, is a no-op when
  absent, and sets `.1-3` aside; `remote-downgrade-choice.test.ts` unchanged.

## Done when

- `bun run test core machines` green; `test:gate` green.
- Manual, on a disposable state directory copy (never the daily driver): a
  `--prepare` against today's document exits 0 in under a second; against a
  hand-edited `buildId` of a newer version exits 1.
- On the daily driver (Brian's press, after IH-04): `tend rollback --yes`
  after an install returns both machines to the previous build with the
  pre-install documents; `daemon.log` on both shows the old build `ready`.

## Ref

Spec §2.4, §2.5.

## Comments

- 2026-10-08 (build agent, review round): Second commit after an adversarial review. A second `tend rollback` once the Mac is back now chooses the downgrade again for every remote whose last deployed build (`machines/<id>/remote-build`) is still newer than the Mac's document, touching neither the app nor the documents. The remote downgrade inspects the remote document and picks the kept slot before it retires the newer daemon, so a refusal leaves that daemon standing; a remote or Mac that was rolled back from the same build before sets the newer document aside as `.rolled-back-<build>.~N~` (and the app as `Tend-<build>.~N~.app`) instead of refusing. `tend rollback` refuses a previous Tend whose `CFBundleShortVersionString` is not the kept document's build, and a failure after bootout puts the app back where it was, says which steps were done, and still bootstraps and opens Tend. A versioned document whose `buildId` is no build identity is set aside instead of naming a slot path. `--prepare` dry-runs the first generation present (`.json`, then `.1`–`.3`), as the daemon boots. Notes: the slot is also taken when the daemon boots from a fallback generation, so it can hold that generation's bytes rather than the last-written document. `state-writer.test.ts`, outside the §7 row, carries a fix for a test that already failed plus the new slot log line. `state-document-version.ts` now also validates `buildId` as a build identity. Not changed: the ledger is still read by hand in `rollback.ts` (the owner's decoder in `remote-ownership.ts` is not exported, and that file is outside this row), though a malformed entry is now refused instead of skipped. Design note: the remote restore runs in the rolled-back Mac's provisioner, so a rollback to a target older than IH-03 (alpha.89) downgrades dev-brian without restoring its slot, and that old remote refuses its document; the first rollback covering the devbox needs a target that carries IH-03. Docs follow-up: the on-disk names (`.before-<build>`, `.rolled-back-<build>[.~N~]`, `machines/<id>/remote-build`, `installs/rolled-back/`) and the `tend rollback` verb are not yet in the docs. Left for Brian: the daily-driver `tend rollback --yes` check after IH-04.
- 2026-10-08 (build agent, landed): Landed on main. `tend-daemon --prepare` / `--build-id` (`daemon-prepare.ts`, dispatched before lock, rename migration and artifact capture), the `.before-<writtenBy>` slot in `openStateDocumentFile`, `tend rollback` in `apps/cli/src/rollback.ts` (bootout and wait, documents aside, slot over the document, previous app back by path, downgrade choice for newer remotes, bootstrap and open, `--yes` gate with the loss sentence), and the remote slot restore in the provisioner downgrade transaction. Tests: `daemon-prepare.test.ts`, `state-document-store.test.ts`, `state-writer.test.ts`, `cli.test.ts`, `machine-provisioner.test.ts`; `check-types` and `check-deps` green. Left for Brian: the manual `--prepare` timing check on a disposable state copy, and the daily-driver `tend rollback --yes` after IH-04 (both machines back on the previous build, `ready` in both `daemon.log`s).
- 2026-10-09 (simplify pass): The remote downgrade moved out of `machine-provisioner.ts` into `apps/daemon/src/machines/remote-downgrade.ts` (choice, inspect, kept-slot pick, restore, remote-build note). A deploy that finds no daemon now reads a pending choice, inspects the document and restores the kept slot when the choice names the build that wrote it, so a restore that failed after retire can be finished by a second `tend rollback`; the failure lines say so and name the by-hand step. `tend rollback` now returns the app first and prints every document it moves (a failing document step puts the newer app back), reads the ownership ledger through `remote-ownership.ts`'s decoder, and takes the document's names from `state-document-store.ts`. The on-disk names and the verb are in `docs/architecture.md` and `docs/cli.md`.
