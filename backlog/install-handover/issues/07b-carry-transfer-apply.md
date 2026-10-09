# IH-07b — The carried tree reaches its slot on the machine and is applied without overwriting what the machine changed (S8)

ID: IH-07b
Status: done
Type: task
Created: 2026-10-08
Priority: medium
Blocked by: IH-07a
Spec: [install-handover](../spec.md) §2.8 "Transfer", "Applying", "Surfacing"; §5 items 2, 6

## Why

Brian's rule: a refusal that blocks him becomes a needs-you plus an agent,
never a silent failure — and a carry must never silently overwrite a file
the machine changed (`~/.pi/lessons.md`, agent edits). The carried copy is
config, so it lands in Tend's own state on the machine:
`~/.local/share/dev.michiadas.tend/state` (`apps/daemon/src/machines/remote-daemon-plan.ts:62, 80`)
beside `hosted-stations` (`:89`) and `hosted-staging`
(`remote-hosting.ts:447`). Writes can only land inside that slot, so the
remote needs no allow-list of its own. The host writes `0o600`
(`remote-hosting.ts:954`), but `brian-setup/scripts/*` and `pi/agent/bin/*`
need `+x`. `node_modules` must not travel. The staging bound at
`remote-hosting.ts:545` is per generation.

## What

- The carried tree travels in `host.sync` as a second payload kind, staged
  by digest like station source (never re-uploaded when held), and is
  applied at `host.activate` into `<remote state>/carried/<station>/<slot>/`.
- Apply rules per file (ledger = what the host last wrote): absent → write;
  unchanged since last carry → write; already equal → nothing; changed on
  the machine → **left alone and surfaced**. Deletions only of files the
  machine did not change. Files in neither the carry nor the ledger are
  never touched. Exec bits carried.
- Conflicts never block the station or the other files: the frame reads
  `carry-conflict: 2 files changed on dev-brian: lessons.md, skills/foo.md`
  and one request opens from the station to the station the setup names
  (Workers), carrying the paths and both digests, for IH-07c's carry-back.
- A `.tend-carry` `run:` line (e.g. `run: bun install --frozen-lockfile` in
  listed directories, or the setup's `ln -sfn "$TEND_CARRY_SLOT/pi" ~/.pi`)
  runs after a successful apply through the station's machine terminal with
  `TEND_CARRY_SLOT` set; a failure is a frame, `carry-run-failed: <line>`.

## How

- `remote-stations.ts`: the declaration carries each `(slot, digest)`; the
  transfer (`:1537-1543`) adds `carry: { slot, files }` payloads (one per
  slot) only when the host's `host.sync` answer says the digest is not held
  (reuse `isAskedForUpload`); the `publish` path treats a carry digest change
  like a source change.
- `remote-hosting.ts`: stage carries under `hosted-staging/<digest>`
  (`:447, 944-974`) as their own generations; on `host.activate` after the
  station's generation promotes, apply into
  `<state>/carried/<station>/<slot>/`: per file, hash the destination
  (`sha256`, the manifest's digest), decide by the table, write temp in the
  slot → `fsync` → re-`lstat` the target (same inode and mtime as hashed,
  else treat as changed and surface) → rename; mode from the carried bit
  (`0o700`/`0o600`); the ledger `<state>/carried/<station>/<slot>.ledger.json`
  (`StationLoadManifest` shape, `packages/tend/src/handle.ts:514-517`) is a
  per-file append journal written before each rename and compacted after
  the last; deletions as specified; the receipt lists `written`, `deleted`,
  `conflicts`, `skipped`. Then the `run:` lines through the station's
  machine terminal runner with `TEND_CARRY_SLOT=<slot path>` and a bounded
  deadline (injected timers), failure → `carry-run-failed`. The apply order
  is files first, entry points last (the manifest may mark entry points),
  so a half-applied tree still has the old entry points.
- Owner side (`station-hosting.ts` for local declarations is moot — carries
  are remote-only; the owner's `remote-stations.ts` reads the receipt):
  narrate `carry-conflict` with the file list; open one request via
  `station-requests.ts` (kind `carry-conflict`, `to` = the station named in
  the carrying station's settings, input `{ slot, files: [{ path, carried,
  onMachine }] }`); `packages/tend/src/request-rules.ts` admits the kind.
- `FRAME_KINDS`: `carry-conflict`, `carry-run-failed`.

## Tests

- `remote-stations.test.ts`: a changed carry digest triggers a sync; a held
  digest sends no files; the receipt's conflicts become the frame and
  exactly one request with the paths and digests.
- `remote-hosting.test.ts` (injected fs/clock/runner): the apply table —
  absent/unchanged/equal/changed — per row; a changed file is left
  byte-identical and reported; a deletion happens only when unchanged; an
  untracked file in the slot survives; `+x` is preserved; a crash (abort the
  injected fs after N writes) followed by re-apply yields no false conflicts
  (journal replay); a target changed between hash and rename is surfaced,
  not overwritten; `run:` lines execute with `TEND_CARRY_SLOT` and a failing
  one yields `carry-run-failed`; nothing is written outside the slot (assert
  on the fs recording); the staging bound is per generation.
- `station-requests` / `request-rules` tests: the `carry-conflict` kind is
  admitted with its input and refused with a bad shape.

## Done when

- `bun run test machines stations core` green; `test:gate` green.
- With a dev daemon pair (the fault-harness real-socket world or the
  acceptance world), a declared carry lands in the slot, an edit on the
  "machine" side is preserved and surfaced, and the request appears on the
  named station.

## Ref

Spec §2.8 (transfer, applying, surfacing), §5 items 2, 6.

## Comments

- 2026-10-09 (land): Done. Landed on main: carries travel in `host.sync` as their own payload, uploaded only when the host does not hold the digest, and `host.activate` applies them into `<state>/carried/<station>/<slot>/` after the station's generation. The apply table (absent/unchanged → write, equal → nothing, changed on the machine → left byte-identical and reported; deletions only of unchanged files; untracked files never touched; `+x` kept) runs temp → fsync → re-`lstat` → rename with a per-file ledger journal, so a cut-short apply re-applies with no false conflicts. `run:` lines run in the slot with `TEND_CARRY_SLOT` under an injected deadline; failures wear `carry-run-failed` naming the line and why. The owner wears `carry-conflict` and keeps one `carry-conflict` request per slot open to the station the carry's `requestsTo` names (re-asked when refused, replaced once answered); `request-rules` admits the kind only with its input shape. Decisions: carries declare `requestsTo` (required); carry staging lives under `<state>/carried/<station>/.staging/<slot>/<digest>` (hosted-staging recovery refuses unknown entries); `.tend-carry` has no entry-point marker yet, so files apply in path order. Tests: `remote-hosting`, `remote-stations`, `station-hosting`, `station-requests`, `procedures`, `packages/tend` index, acceptance remote-source-publication; `check-types`, `check-deps`. Left for Brian: the dev-daemon-pair line of "Done when" (a declared carry landing on a real machine, an edit preserved and surfaced, the request on Workers) waits for IH-07d's setup declaration and the next alpha install.
